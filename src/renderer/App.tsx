import React, { useCallback, useEffect, useState } from 'react';
import { Activity, CalendarCheck, Cpu, Mic, Settings } from 'lucide-react';
import type {
  ActivityLogEntry,
  AppIndicators,
  CalendarEvent,
  ChatMessage,
  ConfirmationRequest,
  LLMConfig,
  MemoryItem,
  NoteItem,
  PermissionKey,
  PermissionMap,
  ReminderItem,
  SystemTelemetry,
  TaskPlan,
  ToolRegistryMetadata,
  VoiceConfig,
  VoiceProfileStatus,
} from '../shared/types';
import { AssistantHubView } from './components/AssistantHubView';
import { CommandCoreView } from './components/CommandCoreView';
import { ConfirmationModal } from './components/ConfirmationModal';
import { SettingsPrivacyView } from './components/SettingsPrivacyView';
import { TelemetryView } from './components/TelemetryView';
import { TitleBar } from './components/TitleBar';
import { VoiceSecurityView } from './components/VoiceSecurityView';
import { useVoiceCapture } from './hooks/useVoiceCapture';

type NavTab = 'core' | 'telemetry' | 'assistant' | 'voice' | 'settings';

export function App() {
  const [tab, setTab] = useState<NavTab>('core');
  const [loaded, setLoaded] = useState(false);

  const [indicators, setIndicators] = useState<AppIndicators>({
    state: 'idle',
    micActive: false,
    micMuted: false,
    voiceVerified: null,
    lastVoiceScore: null,
    screenVisionActive: false,
    automationActive: false,
    emergencyStopped: false,
    audioLevel: 0,
  });
  const [permissions, setPermissions] = useState<PermissionMap>({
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
  });
  const [llmConfig, setLlmConfig] = useState<LLMConfig>({
    provider: 'openai',
    model: 'gpt-4o-mini',
    hasApiKey: false,
    temperature: 0.3,
  });
  const [voiceConfig, setVoiceConfig] = useState<VoiceConfig>({
    wakeWordEnabled: true,
    wakePhrase: 'hey bumble bee',
    speakerVerificationRequired: true,
    verificationThreshold: 0.78,
    ttsEnabled: true,
    ttsVoice: 'en-US-GuyNeural',
    ttsRate: 0,
    sttLanguage: 'en',
    micMuted: false,
  });
  const [voiceStatus, setVoiceStatus] = useState<VoiceProfileStatus>({
    enrolled: false,
    profileName: 'Primary User',
    sampleCount: 0,
    engineBackend: 'Initializing...',
    pythonConnected: false,
  });
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [logs, setLogs] = useState<ActivityLogEntry[]>([]);
  const [activePlan, setActivePlan] = useState<TaskPlan | null>(null);
  const [confirmation, setConfirmation] = useState<ConfirmationRequest | null>(null);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [tools, setTools] = useState<ToolRegistryMetadata[]>([]);
  const [telemetry, setTelemetry] = useState<SystemTelemetry>({
    cpuPercent: 0,
    memoryUsedGb: 0,
    memoryTotalGb: 0,
    memoryPercent: 0,
    diskUsedGb: 0,
    diskTotalGb: 0,
    diskPercent: 0,
    batteryPercent: null,
    batteryCharging: null,
    uptimeSeconds: 0,
    hostname: 'WINDOWS-PC',
    osVersion: 'Windows',
    activeWindowTitle: '',
    activeProcessName: '',
    volumePercent: 50,
    isMuted: false,
    timestamp: new Date().toISOString(),
  });

  const voiceCap = useVoiceCapture();

  const refreshAssistantData = useCallback(async () => {
    const [mem, rem, ev, n] = await Promise.all([
      window.bumbleBee.listMemories(),
      window.bumbleBee.listReminders(),
      window.bumbleBee.listEvents(),
      window.bumbleBee.listNotes(),
    ]);
    setMemories(mem);
    setReminders(rem);
    setEvents(ev);
    setNotes(n);
  }, []);

  useEffect(() => {
    window.bumbleBee.getBootstrapState().then((data) => {
      setIndicators(data.indicators);
      setPermissions(data.permissions);
      setLlmConfig(data.llmConfig);
      setVoiceConfig(data.voiceConfig);
      setVoiceStatus(data.voiceStatus);
      setMessages(data.messages);
      setLogs(data.logs);
      setActivePlan(data.plans?.[0] || null);
      setMemories(data.memories);
      setReminders(data.reminders);
      setEvents(data.events);
      setNotes(data.notes);
      setTools(data.tools);
      setTelemetry(data.telemetry);
      setLoaded(true);
    });

    const unsub = window.bumbleBee.onEvent((ev) => {
      switch (ev.type) {
        case 'indicators':
          setIndicators(ev.payload);
          break;
        case 'telemetry':
          setTelemetry(ev.payload);
          break;
        case 'chat:message':
          setMessages((prev) => [...prev, ev.payload]);
          break;
        case 'task:plan':
          setActivePlan(ev.payload);
          break;
        case 'activity:log':
          setLogs((prev) => [ev.payload, ...prev].slice(0, 150));
          break;
        case 'confirmation:request':
          setConfirmation(ev.payload);
          break;
        case 'confirmation:resolved':
          setConfirmation((cur) => (cur?.id === ev.payload.id ? null : cur));
          break;
        case 'voice:status':
          setVoiceStatus(ev.payload);
          break;
        case 'permissions:updated':
          setPermissions(ev.payload);
          break;
        case 'reminder:fired':
          refreshAssistantData();
          break;
      }
    });

    return () => unsub();
  }, [refreshAssistantData]);

  const speakReply = async (text: string) => {
    if (!voiceConfig.ttsEnabled || !text) return;
    const res = (await window.bumbleBee.synthesizeSpeech(text)) as { format?: string; base64Audio?: string };
    if (res?.format && res?.base64Audio) {
      await voiceCap.playBase64Audio(res.format, res.base64Audio).catch(() => {});
    }
  };

  const handleSendText = async (text: string) => {
    const res = (await window.bumbleBee.sendTextCommand(text)) as { reply?: string } | null;
    await refreshAssistantData();
    if (res?.reply && voiceConfig.ttsEnabled) {
      await speakReply(res.reply);
    }
  };

  const handleTogglePushToTalk = async () => {
    if (voiceCap.recording) {
      const { pcm16Base64, transcriptHint } = voiceCap.stopAndCollectBase64();
      await window.bumbleBee.setState('idle');
      const res = (await window.bumbleBee.processVoiceUtterance(pcm16Base64, {
        manual: true,
        transcriptHint,
      })) as { reply?: string; executed?: boolean };
      await refreshAssistantData();
      if (res?.reply && voiceConfig.ttsEnabled) {
        await speakReply(res.reply);
      }
    } else {
      await window.bumbleBee.setState('listening');
      await voiceCap.startCapture();
    }
  };

  const handleToggleWakeMonitor = async () => {
    if (voiceCap.wakeMonitoring) {
      voiceCap.stopWakeMonitor();
      await window.bumbleBee.setState('idle');
    } else {
      await voiceCap.startWakeMonitor(async (pcm16Base64, transcriptHint) => {
        const res = (await window.bumbleBee.processVoiceUtterance(pcm16Base64, {
          manual: false,
          transcriptHint,
        })) as { reply?: string; executed?: boolean };
        await refreshAssistantData();
        if (res?.reply && voiceConfig.ttsEnabled) {
          await speakReply(res.reply);
        }
      });
    }
  };

  const handleCaptureVision = async () => {
    await handleSendText('Analyze my screen');
  };

  const navItems: Array<{ id: NavTab; label: string; icon: React.FC<{ className?: string }> }> = [
    { id: 'core', label: 'Command Core', icon: Cpu },
    { id: 'telemetry', label: 'System & Logs', icon: Activity },
    { id: 'assistant', label: 'Assistant Hub', icon: CalendarCheck },
    { id: 'voice', label: 'Voice Lock', icon: Mic },
    { id: 'settings', label: 'Privacy & AI', icon: Settings },
  ];

  return (
    <div className="h-screen w-screen flex flex-col bg-void text-slate-100 select-none overflow-hidden">
      <TitleBar
        indicators={indicators}
        onToggleMute={async () => {
          const next = !indicators.micMuted;
          await window.bumbleBee.setMicMuted(next);
          if (next && voiceCap.wakeMonitoring) voiceCap.stopWakeMonitor();
        }}
        onEmergencyStop={() => {
          if (voiceCap.wakeMonitoring) voiceCap.stopWakeMonitor();
          window.bumbleBee.emergencyStop();
        }}
        onClearEmergency={() => window.bumbleBee.clearEmergencyStop()}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Futuristic Navigation Rail */}
        <nav className="w-20 border-r border-slate-800/80 bg-obsidian/70 flex flex-col items-center py-4 gap-3 shrink-0">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`w-16 py-2.5 px-1 rounded-xl flex flex-col items-center gap-1 transition border ${
                  active
                    ? 'bg-amber-bee/15 border-amber-bee/60 text-amber-bee shadow-[0_0_16px_rgba(245,183,0,0.2)]'
                    : 'bg-transparent border-transparent text-slate-400 hover:text-slate-100 hover:bg-slate-900'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium text-center leading-tight">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Active Workspace View */}
        <main className="flex-1 p-4 min-h-0 overflow-hidden">
          {!loaded ? (
            <div className="h-full flex items-center justify-center font-mono text-sm text-amber-bee">
              Initializing Bumble Bee Systems...
            </div>
          ) : tab === 'core' ? (
            <CommandCoreView
              indicators={indicators}
              messages={messages}
              activePlan={activePlan}
              voiceConfig={voiceConfig}
              voiceStatus={voiceStatus}
              permissions={permissions}
              audioLevel={voiceCap.audioLevel}
              recording={voiceCap.recording}
              wakeMonitoring={voiceCap.wakeMonitoring}
              onSendText={handleSendText}
              onTogglePushToTalk={handleTogglePushToTalk}
              onToggleWakeMonitor={handleToggleWakeMonitor}
              onClearMessages={async () => {
                await window.bumbleBee.clearMessages();
                setMessages([]);
              }}
              onCaptureVision={handleCaptureVision}
              onLaunchApp={(target) => window.bumbleBee.launchQuickApp(target)}
              onSpeakText={speakReply}
            />
          ) : tab === 'telemetry' ? (
            <TelemetryView
              telemetry={telemetry}
              logs={logs}
              onSetVolume={(lvl, muted) => window.bumbleBee.setVolume(lvl, muted)}
            />
          ) : tab === 'assistant' ? (
            <AssistantHubView
              memories={memories}
              reminders={reminders}
              events={events}
              notes={notes}
              onRefresh={refreshAssistantData}
            />
          ) : tab === 'voice' ? (
            <VoiceSecurityView
              voiceStatus={voiceStatus}
              voiceConfig={voiceConfig}
              recording={voiceCap.recording}
              audioLevel={voiceCap.audioLevel}
              startCapture={voiceCap.startCapture}
              stopAndCollectBase64={voiceCap.stopAndCollectBase64}
              onConfigChange={async (patch) => {
                const updated = await window.bumbleBee.updateVoiceConfig(patch);
                setVoiceConfig(updated);
              }}
              onRefreshStatus={async () => {
                const st = await window.bumbleBee.getVoiceStatus();
                setVoiceStatus(st);
              }}
            />
          ) : (
            <SettingsPrivacyView
              permissions={permissions}
              llmConfig={llmConfig}
              tools={tools}
              onTogglePermission={async (key: PermissionKey, granted: boolean) => {
                const updated = await window.bumbleBee.setPermission(key, granted);
                setPermissions(updated);
              }}
              onSaveLlm={async (patch) => {
                const updated = await window.bumbleBee.updateLlmConfig(patch);
                setLlmConfig(updated);
              }}
            />
          )}
        </main>
      </div>

      <ConfirmationModal
        request={confirmation}
        onResolve={async (id, approved) => {
          await window.bumbleBee.resolveConfirmation(id, approved);
          setConfirmation(null);
        }}
      />
    </div>
  );
}

export default App;

