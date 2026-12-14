import { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, Tray } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AppIndicators,
  AssistantState,
  CalendarEvent,
  ConfirmationRequest,
  LLMConfig,
  MemoryItem,
  PermissionKey,
  ReminderItem,
  SystemTelemetry,
  VoiceConfig,
} from '../shared/types';
import { AIBrain } from './services/aiBrain';
import { AssistantService } from './services/assistantService';
import { BrowserAgent } from './services/browserAgent';
import { BumbleBeeDatabase } from './services/db';
import { DocumentService } from './services/documentService';
import { ExecutionContext, ToolRegistry } from './services/toolRegistry';
import { UiaClient } from './services/uiaClient';
import { SecretVault } from './services/vault';
import { VoiceBridge } from './services/voiceBridge';
import { RealtimeHub } from './services/wsHub';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let telemetryTimer: NodeJS.Timeout | null = null;
let lastCpuTimes = os.cpus().map((c) => c.times);

let db: BumbleBeeDatabase;
let vault: SecretVault;
let hub: RealtimeHub;
let uia: UiaClient;
let browser: BrowserAgent;
let docs: DocumentService;
let assistant: AssistantService;
let voice: VoiceBridge;
let registry: ToolRegistry;
let brain: AIBrain;

const pendingConfirmations = new Map<string, (approved: boolean) => void>();

const indicators: AppIndicators = {
  state: 'idle',
  micActive: false,
  micMuted: false,
  voiceVerified: null,
  lastVoiceScore: null,
  screenVisionActive: false,
  automationActive: false,
  emergencyStopped: false,
  audioLevel: 0,
};

function emitIndicators(patch?: Partial<AppIndicators>): void {
  if (patch) Object.assign(indicators, patch);
  hub?.emit({ type: 'indicators', payload: { ...indicators } });
}

function triggerEmergencyStop(reason = 'Emergency Stop triggered'): void {
  indicators.emergencyStopped = true;
  indicators.automationActive = false;
  indicators.screenVisionActive = false;
  indicators.state = 'emergency_stop';

  for (const [id, resolver] of pendingConfirmations.entries()) {
    resolver(false);
    pendingConfirmations.delete(id);
    hub.emit({ type: 'confirmation:resolved', payload: { id, approved: false } });
  }

  voice?.stopSpeech().catch(() => {});
  hub?.log('security', 'warn', 'EMERGENCY STOP', reason);
  emitIndicators();
}

function createExecutionContext(): ExecutionContext {
  return {
    isEmergencyStopped: () => indicators.emergencyStopped,
    setVisionActive: (active) =>
      emitIndicators({
        screenVisionActive: active,
        state: active ? 'vision_active' : indicators.automationActive ? 'executing' : 'idle',
      }),
    setAutomationActive: (active) =>
      emitIndicators({
        automationActive: active,
        state: active ? 'executing' : indicators.emergencyStopped ? 'emergency_stop' : 'idle',
      }),
    requestConfirmation: (req) => {
      const id = crypto.randomUUID();
      const fullReq: ConfirmationRequest = {
        ...req,
        id,
        createdAt: new Date().toISOString(),
      };
      hub.emit({ type: 'confirmation:request', payload: fullReq });
      hub.log('security', 'info', 'Confirmation Required', `${req.title}: ${req.description}`);
      return new Promise<boolean>((resolve) => {
        pendingConfirmations.set(id, resolve);
      });
    },
  };
}

function computeCpuPercent(): number {
  const cur = os.cpus().map((c) => c.times);
  let idleDelta = 0;
  let totalDelta = 0;
  for (let i = 0; i < cur.length; i++) {
    const prev = lastCpuTimes[i] || cur[i];
    const now = cur[i];
    const idle = now.idle - prev.idle;
    const total = now.user - prev.user + (now.nice - prev.nice) + (now.sys - prev.sys) + (now.irq - prev.irq) + idle;
    idleDelta += idle;
    totalDelta += total;
  }
  lastCpuTimes = cur;
  if (totalDelta <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round(((totalDelta - idleDelta) / totalDelta) * 100)));
}

async function collectTelemetry(): Promise<SystemTelemetry> {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;

  let metrics: Record<string, unknown> = {};
  try {
    metrics = await uia.call<Record<string, unknown>>('system_metrics', {}, 4000);
  } catch {
    metrics = {};
  }

  const diskTotal = Number(metrics.diskTotalBytes || 0);
  const diskFree = Number(metrics.diskFreeBytes || 0);
  const diskUsed = Math.max(0, diskTotal - diskFree);

  return {
    cpuPercent: computeCpuPercent(),
    memoryUsedGb: Number((usedMem / 1024 ** 3).toFixed(2)),
    memoryTotalGb: Number((totalMem / 1024 ** 3).toFixed(2)),
    memoryPercent: Math.round((usedMem / totalMem) * 100),
    diskUsedGb: Number((diskUsed / 1024 ** 3).toFixed(1)),
    diskTotalGb: Number((diskTotal / 1024 ** 3).toFixed(1)),
    diskPercent: diskTotal > 0 ? Math.round((diskUsed / diskTotal) * 100) : 0,
    batteryPercent: metrics.batteryPercent === null || metrics.batteryPercent === undefined ? null : Number(metrics.batteryPercent),
    batteryCharging: metrics.batteryCharging === null || metrics.batteryCharging === undefined ? null : Boolean(metrics.batteryCharging),
    uptimeSeconds: Math.floor(os.uptime()),
    hostname: os.hostname(),
    osVersion: `${os.type()} ${os.release()}`,
    activeWindowTitle: String(metrics.activeWindowTitle || ''),
    activeProcessName: String(metrics.activeProcessName || ''),
    volumePercent: Number(metrics.volumePercent ?? 50),
    isMuted: Boolean(metrics.isMuted ?? false),
    timestamp: new Date().toISOString(),
  };
}

function createMainWindow(): void {
  const iconPath = path.join(app.getAppPath(), 'assets', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1420,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    frame: false,
    backgroundColor: '#07090E',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  hub.attachWindow(mainWindow);

  const isDev = !app.isPackaged && process.env.VITE_DEV !== 'false';
  const devUrl = 'http://127.0.0.1:5173';
  const prodHtml = path.join(app.getAppPath(), 'dist', 'index.html');

  if (isDev && fs.existsSync(prodHtml) === false) {
    mainWindow.loadURL(devUrl);
  } else if (!app.isPackaged) {
    mainWindow
      .loadURL(devUrl)
      .catch(() => mainWindow?.loadFile(prodHtml));
  } else {
    mainWindow.loadFile(prodHtml);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createTray(): void {
  try {
    const iconPath = path.join(app.getAppPath(), 'assets', 'icon.png');
    const img = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
    tray = new Tray(img);
    tray.setToolTip('Bumble Bee AI Assistant');
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Show Bumble Bee', click: () => mainWindow?.show() },
        { label: 'Emergency Stop', click: () => triggerEmergencyStop('Triggered from System Tray') },
        { type: 'separator' },
        { label: 'Quit', click: () => app.quit() },
      ])
    );
    tray.on('double-click', () => mainWindow?.show());
  } catch {
    // ignore tray error if icon missing
  }
}

async function initServices(): Promise<void> {
  const dataDir = path.join(app.getPath('userData'), 'bumblebee-data');
  const appRoot = app.getAppPath();
  const resPath = app.isPackaged ? process.resourcesPath : undefined;

  db = new BumbleBeeDatabase(dataDir);
  vault = new SecretVault(dataDir);
  hub = new RealtimeHub(db, 47820);
  await hub.start();

  uia = new UiaClient(UiaClient.resolveExePath(appRoot, resPath));
  browser = new BrowserAgent();
  docs = new DocumentService();
  assistant = new AssistantService(db, hub);
  voice = new VoiceBridge(db, hub, uia, appRoot, dataDir, resPath);
  registry = new ToolRegistry(db, hub, uia, browser, docs, assistant);
  brain = new AIBrain(db, vault, hub, registry);

  indicators.micMuted = voice.getConfig().micMuted;

  await voice.start();
  assistant.startReminderTicker((msg) => {
    voice.synthesizeSpeech(msg).catch(() => {});
  });

  telemetryTimer = setInterval(async () => {
    try {
      const t = await collectTelemetry();
      hub.emit({ type: 'telemetry', payload: t });
    } catch {
      // ignore telemetry tick errors
    }
  }, 2500);

  hub.log('system', 'success', 'Bumble Bee Core Online', `WebSocket hub listening on ws://127.0.0.1:${hub.port}`);
}

function registerIpcHandlers(): void {
  ipcMain.handle('window:control', (_e, action: 'minimize' | 'maximize' | 'close') => {
    if (!mainWindow) return;
    if (action === 'minimize') mainWindow.minimize();
    else if (action === 'maximize') mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize();
    else if (action === 'close') mainWindow.close();
  });

  ipcMain.handle('app:bootstrap', async () => {
    const [voiceStatus, telemetry] = await Promise.all([voice.getStatus(), collectTelemetry()]);
    return {
      indicators: { ...indicators },
      permissions: db.getPermissions(),
      llmConfig: brain.getConfig(),
      voiceConfig: voice.getConfig(),
      voiceStatus,
      messages: db.listMessages(80),
      logs: db.listActivityLogs(100),
      plans: db.listTaskPlans(10),
      memories: db.listMemories(),
      reminders: db.listReminders(),
      events: db.listEvents(),
      notes: db.listNotes(),
      tools: registry.listMetadata(),
      telemetry,
      wsPort: hub.port,
    };
  });

  ipcMain.handle('app:emergency-stop', () => {
    triggerEmergencyStop('User pressed Emergency Stop');
    return { stopped: true };
  });

  ipcMain.handle('app:clear-emergency-stop', () => {
    emitIndicators({ emergencyStopped: false, state: 'idle' });
    hub.log('security', 'info', 'Emergency Stop Cleared', 'Bumble Bee resumed normal standby.');
    return { cleared: true };
  });

  ipcMain.handle('app:set-state', (_e, state: AssistantState) => {
    if (indicators.emergencyStopped && state !== 'idle') return indicators;
    emitIndicators({ state });
    return indicators;
  });

  ipcMain.handle('ai:send-text', async (_e, text: string) => {
    const clean = (text || '').trim();
    if (!clean) return null;
    if (/^(emergency stop|abort|stop everything)$/i.test(clean)) {
      triggerEmergencyStop('Voice/Text Emergency Stop command');
      return { reply: 'Emergency Stop activated. All operations halted.' };
    }
    if (indicators.emergencyStopped) {
      emitIndicators({ emergencyStopped: false });
    }
    emitIndicators({ state: 'thinking' });
    try {
      const result = await brain.handleUserPrompt(clean, {
        source: 'text',
        ctx: createExecutionContext(),
      });
      return result;
    } finally {
      emitIndicators({ state: 'idle', automationActive: false, screenVisionActive: false });
    }
  });

  ipcMain.handle('ai:clear-messages', () => {
    db.clearMessages();
    return { cleared: true };
  });

  ipcMain.handle('confirm:resolve', (_e, { id, approved }: { id: string; approved: boolean }) => {
    const resolver = pendingConfirmations.get(id);
    if (resolver) {
      pendingConfirmations.delete(id);
      resolver(approved);
      hub.emit({ type: 'confirmation:resolved', payload: { id, approved } });
    }
    return { resolved: true };
  });

  ipcMain.handle('tools:list', () => registry.listMetadata());

  // Voice
  ipcMain.handle('voice:status', () => voice.getStatus());
  ipcMain.handle('voice:get-config', () => voice.getConfig());
  ipcMain.handle('voice:update-config', (_e, patch: Partial<VoiceConfig>) => {
    const updated = voice.updateConfig(patch);
    emitIndicators({ micMuted: updated.micMuted });
    return updated;
  });
  ipcMain.handle('voice:enroll-sample', (_e, { pcm16Base64, profileName }: { pcm16Base64: string; profileName?: string }) =>
    voice.enrollSample(pcm16Base64, profileName)
  );
  ipcMain.handle('voice:clear-enrollment', () => voice.clearEnrollment());
  ipcMain.handle('voice:verify-sample', (_e, { pcm16Base64 }: { pcm16Base64: string }) => voice.verifyAudio(pcm16Base64));

  ipcMain.handle(
    'voice:process-utterance',
    async (_e, payload: { pcm16Base64: string; manual?: boolean; transcriptHint?: string }) => {
      if (!db.getPermissions().microphone) {
        return { allowed: false, reason: 'Microphone permission is disabled.' };
      }
      if (indicators.micMuted) {
        return { allowed: false, reason: 'Microphone is muted.' };
      }

      emitIndicators({ state: 'verifying' });
      const outcome = await voice.processUtterance(payload.pcm16Base64, {
        manual: payload.manual,
        transcriptHint: payload.transcriptHint,
      });

      emitIndicators({
        voiceVerified: outcome.verification.verified,
        lastVoiceScore: outcome.verification.score,
      });

      hub.emit({
        type: 'voice:transcript',
        payload: {
          text: outcome.transcript,
          isFinal: true,
          verified: outcome.verification.verified,
          score: outcome.verification.score,
          wakeDetected: outcome.wakeDetected,
        },
      });

      if (!outcome.verification.verified) {
        emitIndicators({ state: 'idle' });
        return { ...outcome, executed: false };
      }

      if (!outcome.allowed || !outcome.commandText.trim()) {
        emitIndicators({ state: 'idle' });
        return { ...outcome, executed: false };
      }

      if (/^(emergency stop|abort|stop everything)$/i.test(outcome.commandText.trim())) {
        triggerEmergencyStop('Voice Emergency Stop command');
        return { ...outcome, executed: true, reply: 'Emergency Stop activated.' };
      }

      if (indicators.emergencyStopped) {
        emitIndicators({ emergencyStopped: false });
      }

      emitIndicators({ state: 'thinking' });
      try {
        const result = await brain.handleUserPrompt(outcome.commandText, {
          source: 'voice',
          speakerVerified: outcome.verification.verified,
          verificationScore: outcome.verification.score,
          ctx: createExecutionContext(),
        });
        return { ...outcome, executed: true, ...result };
      } finally {
        emitIndicators({ state: 'idle', automationActive: false, screenVisionActive: false });
      }
    }
  );

  ipcMain.handle('voice:tts', async (_e, text: string) => {
    emitIndicators({ state: 'speaking' });
    try {
      return await voice.synthesizeSpeech(text);
    } finally {
      emitIndicators({ state: 'idle' });
    }
  });

  ipcMain.handle('voice:stop-tts', () => voice.stopSpeech());
  ipcMain.handle('voice:set-mic-muted', (_e, muted: boolean) => {
    voice.updateConfig({ micMuted: muted });
    emitIndicators({ micMuted: muted, micActive: !muted && indicators.micActive });
    return { micMuted: muted };
  });

  // Screen Vision & Apps
  ipcMain.handle('vision:capture', async (_e, mode: 'full' | 'active_window' = 'full') => {
    return registry.execute('capture_screen', { mode }, createExecutionContext());
  });
  ipcMain.handle('app:launch', (_e, target: string) => registry.execute('launch_app', { target }, createExecutionContext()));
  ipcMain.handle('windows:list', () => uia.call('list_windows', {}));
  ipcMain.handle('windows:focus', (_e, query: string) => registry.execute('focus_window', { query }, createExecutionContext()));
  ipcMain.handle(
    'windows:action',
    (_e, { action, query }: { action: 'minimize' | 'maximize' | 'restore' | 'close'; query: string }) =>
      registry.execute('window_action', { action, query }, createExecutionContext())
  );
  ipcMain.handle('system:set-volume', (_e, { level, muted }: { level?: number; muted?: boolean }) =>
    registry.execute('set_volume', { level, muted }, createExecutionContext())
  );

  // Permissions & LLM
  ipcMain.handle('permissions:get', () => db.getPermissions());
  ipcMain.handle('permissions:set', (_e, { key, granted }: { key: PermissionKey; granted: boolean }) => {
    const perms = db.setPermission(key, granted);
    hub.emit({ type: 'permissions:updated', payload: perms });
    hub.log('security', 'info', 'Permission Changed', `${key} -> ${granted ? 'GRANTED' : 'REVOKED'}`);
    return perms;
  });
  ipcMain.handle('llm:get-config', () => brain.getConfig());
  ipcMain.handle('llm:update-config', (_e, patch: Partial<LLMConfig> & { apiKey?: string }) => brain.updateConfig(patch));

  // Assistant Data
  ipcMain.handle('memory:list', (_e, query?: string) => db.listMemories(query));
  ipcMain.handle('memory:upsert', (_e, { key, value, category }: { key: string; value: string; category: MemoryItem['category'] }) =>
    db.upsertMemory(key, value, category, 'user')
  );
  ipcMain.handle('memory:delete', (_e, id: string) => db.deleteMemory(id));

  ipcMain.handle('reminders:list', () => db.listReminders());
  ipcMain.handle('reminders:add', (_e, { title, dueAt, priority }: { title: string; dueAt: string; priority: ReminderItem['priority'] }) =>
    db.addReminder(title, dueAt, priority)
  );
  ipcMain.handle('reminders:toggle', (_e, { id, completed }: { id: string; completed: boolean }) => db.toggleReminder(id, completed));
  ipcMain.handle('reminders:delete', (_e, id: string) => db.deleteReminder(id));

  ipcMain.handle('calendar:list', () => db.listEvents());
  ipcMain.handle('calendar:add', (_e, ev: Omit<CalendarEvent, 'id' | 'createdAt'>) => db.addEvent(ev));
  ipcMain.handle('calendar:delete', (_e, id: string) => db.deleteEvent(id));
  ipcMain.handle('calendar:export-ics', () => assistant.exportCalendarToIcs(db.listEvents()));

  ipcMain.handle('notes:list', () => db.listNotes());
  ipcMain.handle('notes:save', (_e, { title, content, tags, id }: { title: string; content: string; tags: string[]; id?: string }) =>
    db.saveNote(title, content, tags, undefined, id)
  );
  ipcMain.handle('notes:delete', (_e, id: string) => db.deleteNote(id));
  ipcMain.handle('notes:to-word', (_e, { title, content }: { title: string; content: string }) =>
    registry.execute(
      'create_word_report',
      {
        title,
        sections: [{ heading: title, paragraphs: content.split(/\n{2,}/) }],
        openAfter: true,
      },
      createExecutionContext()
    )
  );

  ipcMain.handle('assistant:briefing', (_e, city?: string) => assistant.buildDailyBriefing(city));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    await initServices();
    registerIpcHandlers();
    createMainWindow();
    createTray();

    globalShortcut.register('CommandOrControl+Shift+Escape', () => {
      triggerEmergencyStop('Global hotkey Ctrl+Shift+Esc');
    });
    globalShortcut.register('CommandOrControl+Alt+B', () => {
      if (mainWindow) {
        mainWindow.isVisible() ? mainWindow.focus() : mainWindow.show();
      }
    });
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    if (telemetryTimer) clearInterval(telemetryTimer);
    assistant?.stop();
    voice?.stop();
    browser?.close().catch(() => {});
    uia?.stop();
    hub?.stop();
    db?.close();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

