import type {
  AppIndicators,
  CalendarEvent,
  ChatMessage,
  LLMConfig,
  MemoryItem,
  NoteItem,
  PermissionKey,
  PermissionMap,
  ReminderItem,
  SystemTelemetry,
  VoiceConfig,
  WsEvent,
} from '../shared/types';

/**
 * Browser-safe fallback bridge when the React HUD is opened on the web (e.g. Vercel)
 * outside the Electron Windows desktop shell.
 */
export function ensureWebBridge(): void {
  if (typeof window === 'undefined' || window.bumbleBee) return;

  const listeners = new Set<(ev: WsEvent) => void>();
  const emit = (ev: WsEvent) => listeners.forEach((fn) => fn(ev));

  let permissions: PermissionMap = {
    microphone: true,
    screen_vision: false,
    mouse_keyboard: true,
    window_control: true,
    file_system: true,
    browser_automation: true,
    office_documents: true,
    system_settings: true,
    web_network: true,
    email_messaging: true,
  };

  let llmConfig: LLMConfig = {
    provider: 'openai',
    model: 'gpt-4o-mini',
    hasApiKey: false,
    temperature: 0.3,
  };

  let voiceConfig: VoiceConfig = {
    wakeWordEnabled: true,
    wakePhrase: 'hey bumble bee',
    speakerVerificationRequired: true,
    verificationThreshold: 0.78,
    ttsEnabled: false,
    ttsVoice: 'en-US-GuyNeural',
    ttsRate: 0,
    sttLanguage: 'en',
    micMuted: false,
  };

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

  const memories: MemoryItem[] = [
    {
      id: 'demo-mem-1',
      key: 'runtime_mode',
      value: 'Web HUD Preview (Install Windows .exe for full C# UIA, Python Voice Lock & SQLite)',
      category: 'fact',
      source: 'assistant',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];
  const reminders: ReminderItem[] = [];
  const events: CalendarEvent[] = [];
  const notes: NoteItem[] = [];
  const messages: ChatMessage[] = [
    {
      id: 'welcome-web',
      role: 'assistant',
      content:
        'Bumble Bee Web HUD Preview active.\n\nDesktop-only subsystems (C# Windows UI Automation, Python local speaker verification, SQLite vault, and Playwright Chrome control) run in the Windows desktop app (`Bumble-Bee-Setup-1.0.0.exe`).',
      source: 'text',
      timestamp: new Date().toISOString(),
    },
  ];

  const telemetry: SystemTelemetry = {
    cpuPercent: 14,
    memoryUsedGb: 6.4,
    memoryTotalGb: 16,
    memoryPercent: 40,
    diskUsedGb: 240,
    diskTotalGb: 512,
    diskPercent: 47,
    batteryPercent: 85,
    batteryCharging: true,
    uptimeSeconds: 3600,
    hostname: 'WEB-PREVIEW',
    osVersion: 'Browser Sandbox',
    activeWindowTitle: 'Bumble Bee Web HUD',
    activeProcessName: 'browser',
    volumePercent: 50,
    isMuted: false,
    timestamp: new Date().toISOString(),
  };

  window.bumbleBee = {
    windowControl: async () => {},
    getBootstrapState: async () => ({
      indicators,
      permissions,
      llmConfig,
      voiceConfig,
      voiceStatus: {
        enrolled: false,
        profileName: 'Web Preview',
        sampleCount: 0,
        engineBackend: 'Desktop App Required for Python Biometrics',
        pythonConnected: false,
      },
      messages,
      logs: [
        {
          id: 'web-log-1',
          category: 'system',
          level: 'info',
          title: 'Web HUD Preview Loaded',
          detail: 'Running React + Three.js HUD outside Electron Windows host.',
          timestamp: new Date().toISOString(),
        },
      ],
      plans: [],
      memories,
      reminders,
      events,
      notes,
      tools: [],
      telemetry,
      wsPort: 0,
    }),
    emergencyStop: async () => {
      indicators.emergencyStopped = true;
      indicators.state = 'emergency_stop';
      emit({ type: 'indicators', payload: { ...indicators } });
      return { stopped: true };
    },
    clearEmergencyStop: async () => {
      indicators.emergencyStopped = false;
      indicators.state = 'idle';
      emit({ type: 'indicators', payload: { ...indicators } });
      return { cleared: true };
    },
    setState: async (state) => {
      indicators.state = state;
      emit({ type: 'indicators', payload: { ...indicators } });
      return indicators;
    },
    sendTextCommand: async (text) => {
      const userMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'user',
        content: text,
        source: 'text',
        timestamp: new Date().toISOString(),
      };
      messages.push(userMsg);
      emit({ type: 'chat:message', payload: userMsg });
      const reply =
        'Web Preview Mode: Windows automation, local SQLite memory, and Playwright browser control require running the Bumble Bee Windows desktop app.';
      const botMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: reply,
        source: 'text',
        timestamp: new Date().toISOString(),
      };
      messages.push(botMsg);
      emit({ type: 'chat:message', payload: botMsg });
      return { reply };
    },
    clearMessages: async () => {
      messages.length = 0;
      return { cleared: true };
    },
    resolveConfirmation: async () => ({ resolved: true }),
    getToolRegistry: async () => [],
    getVoiceStatus: async () => ({
      enrolled: false,
      profileName: 'Web Preview',
      sampleCount: 0,
      engineBackend: 'Desktop App Required',
      pythonConnected: false,
    }),
    getVoiceConfig: async () => voiceConfig,
    updateVoiceConfig: async (patch) => {
      voiceConfig = { ...voiceConfig, ...patch };
      return voiceConfig;
    },
    enrollVoiceSample: async () => ({ accepted: false, reason: 'Requires Windows desktop app' }),
    clearVoiceEnrollment: async () => ({
      enrolled: false,
      profileName: 'Web Preview',
      sampleCount: 0,
      engineBackend: 'Desktop App Required',
      pythonConnected: false,
    }),
    verifyVoiceSample: async () => ({
      verified: false,
      score: 0,
      threshold: 0.78,
      speaker: 'web_preview',
      reason: 'Requires Windows desktop app',
      timestamp: new Date().toISOString(),
    }),
    processVoiceUtterance: async () => ({ allowed: false, executed: false }),
    synthesizeSpeech: async () => ({}),
    stopSpeech: async () => {},
    setMicMuted: async (muted) => {
      indicators.micMuted = muted;
      emit({ type: 'indicators', payload: { ...indicators } });
      return { micMuted: muted };
    },
    captureScreenExplicit: async () => ({}),
    launchQuickApp: async () => ({}),
    listWindows: async () => [],
    focusWindow: async () => ({}),
    windowAction: async () => ({}),
    setVolume: async () => ({}),
    getPermissions: async () => permissions,
    setPermission: async (key: PermissionKey, granted: boolean) => {
      permissions = { ...permissions, [key]: granted };
      emit({ type: 'permissions:updated', payload: permissions });
      return permissions;
    },
    getLlmConfig: async () => llmConfig,
    updateLlmConfig: async (patch) => {
      llmConfig = { ...llmConfig, ...patch };
      return llmConfig;
    },
    listMemories: async () => [...memories],
    upsertMemory: async (key, value, category) => {
      const item: MemoryItem = {
        id: crypto.randomUUID(),
        key,
        value,
        category,
        source: 'user',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      memories.unshift(item);
      return item;
    },
    deleteMemory: async (id) => {
      const i = memories.findIndex((m) => m.id === id);
      if (i >= 0) memories.splice(i, 1);
      return true;
    },
    listReminders: async () => [...reminders],
    addReminder: async (title, dueAt, priority) => {
      const r: ReminderItem = {
        id: crypto.randomUUID(),
        title,
        dueAt,
        completed: false,
        notified: false,
        priority,
        createdAt: new Date().toISOString(),
      };
      reminders.push(r);
      return r;
    },
    toggleReminder: async (id, completed) => {
      const r = reminders.find((x) => x.id === id);
      if (r) r.completed = completed;
    },
    deleteReminder: async (id) => {
      const i = reminders.findIndex((x) => x.id === id);
      if (i >= 0) reminders.splice(i, 1);
    },
    listEvents: async () => [...events],
    addEvent: async (ev) => {
      const item: CalendarEvent = { ...ev, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
      events.push(item);
      return item;
    },
    deleteEvent: async (id) => {
      const i = events.findIndex((x) => x.id === id);
      if (i >= 0) events.splice(i, 1);
    },
    exportCalendarIcs: async () => 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR',
    listNotes: async () => [...notes],
    saveNote: async (title, content, tags) => {
      const n: NoteItem = {
        id: crypto.randomUUID(),
        title,
        content,
        tags,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      notes.unshift(n);
      return n;
    },
    deleteNote: async (id) => {
      const i = notes.findIndex((x) => x.id === id);
      if (i >= 0) notes.splice(i, 1);
    },
    createWordDocFromNote: async () => ({}),
    getDailyBriefing: async () => ({}),
    onEvent: (handler) => {
      listeners.add(handler);
      return () => {
        listeners.delete(handler);
      };
    },
  };
}
