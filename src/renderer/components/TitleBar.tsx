import React from 'react';
import {
  Activity,
  Bot,
  Cpu,
  Eye,
  Mic,
  MicOff,
  Minus,
  OctagonAlert,
  ShieldCheck,
  ShieldAlert,
  Square,
  X,
} from 'lucide-react';
import type { AppIndicators } from '../../shared/types';

interface TitleBarProps {
  indicators: AppIndicators;
  onToggleMute: () => void;
  onEmergencyStop: () => void;
  onClearEmergency: () => void;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  indicators,
  onToggleMute,
  onEmergencyStop,
  onClearEmergency,
}) => {
  return (
    <header className="h-12 px-4 flex items-center justify-between border-b border-amber-bee/20 bg-obsidian/95 drag-region select-none shrink-0">
      <div className="flex items-center gap-3">
        <div className="w-7 h-7 rounded-md bg-amber-bee/15 border border-amber-bee/50 flex items-center justify-center shadow-[0_0_12px_rgba(245,183,0,0.3)]">
          <Bot className="w-4 h-4 text-amber-bee" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <span className="font-bold tracking-[0.2em] text-xs text-amber-bee">BUMBLE BEE</span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-arc-cyan/10 text-arc-cyan border border-arc-cyan/30">
              v1.0 JARVIS HUD
            </span>
          </div>
        </div>
      </div>

      {/* Live Privacy & Security Indicators */}
      <div className="flex items-center gap-2 no-drag">
        <button
          onClick={onToggleMute}
          title={indicators.micMuted ? 'Unmute Microphone' : 'Mute Microphone'}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono border transition ${
            indicators.micMuted
              ? 'bg-slate-900 text-slate-400 border-slate-700'
              : indicators.micActive
              ? 'bg-arc-cyan/15 text-arc-cyan border-arc-cyan/50 animate-pulse'
              : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
          }`}
        >
          {indicators.micMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
          <span>{indicators.micMuted ? 'MIC MUTED' : indicators.micActive ? 'MIC LIVE' : 'MIC READY'}</span>
        </button>

        <div
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono border ${
            indicators.voiceVerified === false
              ? 'bg-red-500/15 text-red-300 border-red-500/40'
              : indicators.voiceVerified === true
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
              : 'bg-slate-900/80 text-slate-400 border-slate-700/70'
          }`}
        >
          {indicators.voiceVerified === false ? (
            <ShieldAlert className="w-3.5 h-3.5" />
          ) : (
            <ShieldCheck className="w-3.5 h-3.5" />
          )}
          <span>
            {indicators.voiceVerified === false
              ? 'VOICE REJECTED'
              : indicators.voiceVerified === true
              ? `VOICE OK ${indicators.lastVoiceScore ? Math.round(indicators.lastVoiceScore * 100) + '%' : ''}`
              : 'VOICE LOCK'}
          </span>
        </div>

        <div
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono border ${
            indicators.screenVisionActive
              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400 animate-pulse'
              : 'bg-slate-900/80 text-slate-500 border-slate-800'
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          <span>{indicators.screenVisionActive ? 'VISION CAPTURING' : 'VISION IDLE'}</span>
        </div>

        <div
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono border ${
            indicators.automationActive
              ? 'bg-amber-bee/20 text-amber-glow border-amber-bee animate-pulse'
              : 'bg-slate-900/80 text-slate-500 border-slate-800'
          }`}
        >
          <Cpu className="w-3.5 h-3.5" />
          <span>{indicators.automationActive ? 'AUTOMATING' : 'STANDBY'}</span>
        </div>

        {indicators.emergencyStopped ? (
          <button
            onClick={onClearEmergency}
            className="flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-mono font-semibold bg-red-600 text-white border border-red-400 animate-pulse hover:bg-red-500"
          >
            <Activity className="w-3.5 h-3.5" />
            <span>HALTED • RESUME</span>
          </button>
        ) : (
          <button
            onClick={onEmergencyStop}
            title="Emergency Stop (Ctrl+Shift+Esc)"
            className="flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-mono font-semibold bg-red-500/15 text-red-400 border border-red-500/40 hover:bg-red-600 hover:text-white transition"
          >
            <OctagonAlert className="w-3.5 h-3.5" />
            <span>STOP</span>
          </button>
        )}
      </div>

      {/* Window Controls */}
      <div className="flex items-center gap-1 no-drag">
        <button
          onClick={() => window.bumbleBee.windowControl('minimize')}
          className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          onClick={() => window.bumbleBee.windowControl('maximize')}
          className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
        >
          <Square className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => window.bumbleBee.windowControl('close')}
          className="p-1.5 rounded hover:bg-red-600/80 text-slate-400 hover:text-white"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};

