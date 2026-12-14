import React from 'react';
import type { AssistantState } from '../../shared/types';

interface VoiceVisualizerProps {
  level: number;
  state: AssistantState;
  micMuted: boolean;
}

export const VoiceVisualizer: React.FC<VoiceVisualizerProps> = ({ level, state, micMuted }) => {
  const bars = 28;
  const activeColor =
    state === 'emergency_stop'
      ? 'bg-red-500'
      : state === 'vision_active'
      ? 'bg-emerald-400'
      : state === 'listening'
      ? 'bg-arc-cyan'
      : 'bg-amber-bee';

  return (
    <div className="flex items-center justify-center gap-1 h-10 px-3 rounded-lg bg-black/40 border border-slate-800/80">
      {Array.from({ length: bars }).map((_, idx) => {
        const distFromCenter = Math.abs(idx - bars / 2) / (bars / 2);
        const wave = micMuted
          ? 0.08
          : Math.max(0.1, Math.min(1, level * 3.2 * (1 - distFromCenter * 0.55) + (state === 'speaking' ? 0.35 : 0)));
        const heightPct = Math.round(wave * 100);
        return (
          <div
            key={idx}
            className={`w-1 rounded-full transition-all duration-75 ${micMuted ? 'bg-slate-700' : activeColor}`}
            style={{ height: `${Math.max(14, heightPct)}%`, opacity: micMuted ? 0.35 : 0.6 + wave * 0.4 }}
          />
        );
      })}
    </div>
  );
};

