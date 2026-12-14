import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Chrome,
  Clock,
  Code2,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Loader2,
  MessageSquare,
  Mic,
  Presentation,
  Radio,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  XCircle,
} from 'lucide-react';
import type {
  AppIndicators,
  ChatMessage,
  PermissionMap,
  TaskPlan,
  VoiceConfig,
  VoiceProfileStatus,
} from '../../shared/types';
import { JarvisCore3D } from './JarvisCore3D';
import { VoiceVisualizer } from './VoiceVisualizer';

interface CommandCoreViewProps {
  indicators: AppIndicators;
  messages: ChatMessage[];
  activePlan: TaskPlan | null;
  voiceConfig: VoiceConfig;
  voiceStatus: VoiceProfileStatus;
  permissions: PermissionMap;
  audioLevel: number;
  recording: boolean;
  wakeMonitoring: boolean;
  onSendText: (text: string) => Promise<void>;
  onTogglePushToTalk: () => void;
  onToggleWakeMonitor: () => void;
  onClearMessages: () => void;
  onCaptureVision: () => void;
  onLaunchApp: (target: string) => void;
  onSpeakText: (text: string) => void;
}

const QUICK_APPS = [
  { label: 'Chrome', target: 'chrome', icon: Chrome },
  { label: 'Word', target: 'word', icon: FileText },
  { label: 'Excel', target: 'excel', icon: FileSpreadsheet },
  { label: 'PowerPoint', target: 'powerpoint', icon: Presentation },
  { label: 'VS Code', target: 'vscode', icon: Code2 },
  { label: 'WhatsApp', target: 'whatsapp', icon: MessageSquare },
  { label: 'Notepad', target: 'notepad', icon: FileText },
  { label: 'Explorer', target: 'explorer', icon: FolderOpen },
];

export const CommandCoreView: React.FC<CommandCoreViewProps> = ({
  indicators,
  messages,
  activePlan,
  voiceConfig,
  voiceStatus,
  permissions,
  audioLevel,
  recording,
  wakeMonitoring,
  onSendText,
  onTogglePushToTalk,
  onToggleWakeMonitor,
  onClearMessages,
  onCaptureVision,
  onLaunchApp,
  onSpeakText,
}) => {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = input.trim();
    if (!clean || sending) return;
    setInput('');
    setSending(true);
    try {
      await onSendText(clean);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid grid-cols-12 gap-4 h-full min-h-0">
      {/* Left Column: 3D Core + Voice Controls + Quick Shortcuts */}
      <div className="col-span-4 flex flex-col gap-4 min-h-0">
        <div className="hud-panel rounded-2xl p-4 flex flex-col items-center relative overflow-hidden">
          <div className="w-full flex items-center justify-between text-xs font-mono mb-1">
            <span className="text-amber-bee uppercase tracking-widest">Neural Core</span>
            <span className="text-arc-cyan uppercase">{indicators.state.replace('_', ' ')}</span>
          </div>

          <div className="w-full h-56">
            <JarvisCore3D state={indicators.state} audioLevel={audioLevel || indicators.audioLevel} />
          </div>

          <div className="w-full mt-2">
            <VoiceVisualizer level={audioLevel || indicators.audioLevel} state={indicators.state} micMuted={indicators.micMuted} />
          </div>

          <div className="w-full grid grid-cols-2 gap-2 mt-3">
            <button
              onClick={onTogglePushToTalk}
              disabled={indicators.micMuted || !permissions.microphone}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-semibold transition border ${
                recording
                  ? 'bg-red-500/20 text-red-300 border-red-400 animate-pulse'
                  : 'bg-amber-bee text-black border-amber-glow hover:bg-amber-glow disabled:opacity-40'
              }`}
            >
              {recording ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              <span>{recording ? 'Stop & Run' : 'Push to Talk'}</span>
            </button>

            <button
              onClick={onToggleWakeMonitor}
              disabled={indicators.micMuted || !permissions.microphone}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-semibold transition border ${
                wakeMonitoring
                  ? 'bg-arc-cyan/20 text-arc-cyan border-arc-cyan/60'
                  : 'bg-slate-900 text-slate-200 border-slate-700 hover:border-arc-cyan/50 disabled:opacity-40'
              }`}
            >
              <Radio className={`w-3.5 h-3.5 ${wakeMonitoring ? 'animate-pulse' : ''}`} />
              <span>{wakeMonitoring ? 'Wake Active' : 'Hey Bumble Bee'}</span>
            </button>
          </div>

          <div className="w-full mt-2.5 flex items-center justify-between text-[11px] font-mono text-slate-400 px-1">
            <span className="flex items-center gap-1">
              <ShieldCheck className={`w-3.5 h-3.5 ${voiceStatus.enrolled ? 'text-emerald-400' : 'text-amber-bee'}`} />
              {voiceStatus.enrolled ? `Enrolled: ${voiceStatus.profileName}` : 'Voice Lock: Unenrolled'}
            </span>
            <span>{voiceConfig.wakeWordEnabled ? 'Wake ON' : 'Manual Only'}</span>
          </div>
        </div>

        {/* App Shortcuts & Explicit Screen Vision */}
        <div className="hud-panel-cyan rounded-2xl p-4 flex-1 flex flex-col min-h-0 overflow-auto">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-mono uppercase tracking-widest text-arc-cyan">App Launchpad</span>
            <button
              onClick={onCaptureVision}
              disabled={!permissions.screen_vision}
              title={permissions.screen_vision ? 'Explicitly capture & analyze screen' : 'Enable Screen Vision in Settings first'}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-mono bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/25 disabled:opacity-40 transition"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Analyze Screen</span>
            </button>
          </div>

          <div className="grid grid-cols-4 gap-2">
            {QUICK_APPS.map((app) => {
              const Icon = app.icon;
              return (
                <button
                  key={app.target}
                  onClick={() => onLaunchApp(app.target)}
                  className="flex flex-col items-center justify-center gap-1.5 p-2.5 rounded-xl bg-black/40 border border-slate-800 hover:border-amber-bee/50 hover:bg-amber-bee/10 transition group"
                >
                  <Icon className="w-4 h-4 text-slate-300 group-hover:text-amber-bee" />
                  <span className="text-[10px] text-slate-300 truncate w-full text-center">{app.label}</span>
                </button>
              );
            })}
          </div>

          {/* Active Task Execution Timeline */}
          <div className="mt-4 pt-3 border-t border-slate-800/80 flex-1 min-h-0 flex flex-col">
            <div className="flex items-center justify-between text-xs font-mono mb-2">
              <span className="text-amber-bee uppercase tracking-wider">Task Execution Timeline</span>
              {activePlan && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 uppercase">
                  {activePlan.status}
                </span>
              )}
            </div>

            {!activePlan ? (
              <div className="text-xs text-slate-500 italic py-4 text-center">
                No active autonomous task plan yet. Give Bumble Bee a multi-step goal to see live step tracking.
              </div>
            ) : (
              <div className="space-y-2 overflow-auto pr-1">
                <div className="text-xs text-slate-200 font-medium truncate" title={activePlan.goal}>
                  Goal: {activePlan.goal}
                </div>
                {activePlan.steps.map((s, idx) => (
                  <div key={s.id} className="flex items-start gap-2 text-xs bg-black/30 p-2 rounded-lg border border-slate-800/80">
                    {s.status === 'completed' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : s.status === 'failed' ? (
                      <XCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    ) : s.status === 'running' ? (
                      <Loader2 className="w-4 h-4 text-amber-bee animate-spin shrink-0 mt-0.5" />
                    ) : (
                      <Clock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-slate-200 font-medium">
                        {idx + 1}. {s.title}
                      </div>
                      {s.error && <div className="text-[11px] text-red-400 mt-0.5">{s.error}</div>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Right Column: Conversation Stream & Prompt Composer */}
      <div className="col-span-8 hud-panel rounded-2xl p-4 flex flex-col min-h-0">
        <div className="flex items-center justify-between pb-3 border-b border-slate-800/80">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-bee" />
            <h2 className="text-sm font-semibold tracking-wide text-slate-100">Command & Conversation Channel</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => onSendText('Daily briefing')}
              className="text-xs px-2.5 py-1 rounded-lg bg-arc-cyan/10 text-arc-cyan border border-arc-cyan/30 hover:bg-arc-cyan/20 transition"
            >
              Daily Briefing
            </button>
            <button
              onClick={onClearMessages}
              title="Clear chat history"
              className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-slate-800 transition"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Message List */}
        <div className="flex-1 overflow-y-auto py-4 space-y-3 pr-2">
          {messages.length === 0 && (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto text-slate-400">
              <div className="w-12 h-12 rounded-2xl bg-amber-bee/10 border border-amber-bee/30 flex items-center justify-center mb-3">
                <Sparkles className="w-6 h-6 text-amber-bee" />
              </div>
              <p className="text-sm text-slate-200 font-medium">Bumble Bee is online and awaiting your command.</p>
              <p className="text-xs text-slate-400 mt-1">
                Try: &ldquo;Open Chrome, research the best laptops for engineering students, compare five options, and prepare a report in Word.&rdquo;
              </p>
            </div>
          )}

          {messages.map((m) => (
            <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm ${
                  m.role === 'user'
                    ? 'bg-amber-bee/15 border border-amber-bee/40 text-slate-100'
                    : 'bg-slate-900/90 border border-slate-800 text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-4 mb-1 text-[10px] font-mono text-slate-400">
                  <span className="uppercase tracking-wider">
                    {m.role === 'user' ? `YOU (${m.source})` : 'BUMBLE BEE'}
                    {m.speakerVerified !== undefined && (
                      <span className={m.speakerVerified ? ' text-emerald-400 ml-2' : ' text-red-400 ml-2'}>
                        {m.speakerVerified ? '• VOICE VERIFIED' : '• VOICE REJECTED'}
                      </span>
                    )}
                  </span>
                  <div className="flex items-center gap-2">
                    <span>{new Date(m.timestamp).toLocaleTimeString()}</span>
                    {m.role === 'assistant' && (
                      <button
                        onClick={() => onSpeakText(m.content)}
                        title="Read aloud"
                        className="text-slate-400 hover:text-amber-bee"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="whitespace-pre-wrap leading-relaxed">{m.content}</div>
                {m.screenshotPreview && (
                  <img
                    src={m.screenshotPreview}
                    alt="Explicitly captured screen"
                    className="mt-2 rounded-xl border border-emerald-500/40 max-h-56 object-contain"
                  />
                )}
              </div>
            </div>
          ))}
          <div ref={endRef} />
        </div>

        {/* Prompt Input */}
        <form onSubmit={handleSubmit} className="pt-3 border-t border-slate-800/80 flex items-center gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Command Bumble Bee (e.g., 'Open VS Code', 'Weather in Pune', 'Research AI laptops and prepare Word report')..."
            className="flex-1 bg-black/50 border border-slate-700 focus:border-amber-bee rounded-xl px-4 py-3 text-sm text-slate-100 placeholder:text-slate-500 outline-none transition"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="flex items-center gap-2 px-5 py-3 rounded-xl bg-amber-bee hover:bg-amber-glow text-black font-semibold text-sm disabled:opacity-40 transition"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            <span>Execute</span>
          </button>
        </form>
      </div>
    </div>
  );
};

