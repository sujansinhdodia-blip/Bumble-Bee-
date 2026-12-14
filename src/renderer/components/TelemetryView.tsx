import React, { useEffect, useState } from 'react';
import {
  Activity,
  BatteryCharging,
  Cpu,
  HardDrive,
  Maximize2,
  Minimize2,
  RefreshCw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { ActivityLogEntry, SystemTelemetry, WindowInfo } from '../../shared/types';

interface TelemetryViewProps {
  telemetry: SystemTelemetry;
  logs: ActivityLogEntry[];
  onSetVolume: (level?: number, muted?: boolean) => void;
}

export const TelemetryView: React.FC<TelemetryViewProps> = ({ telemetry, logs, onSetVolume }) => {
  const [windows, setWindows] = useState<WindowInfo[]>([]);
  const [loadingWin, setLoadingWin] = useState(false);

  const refreshWindows = async () => {
    setLoadingWin(true);
    try {
      const list = (await window.bumbleBee.listWindows()) as WindowInfo[];
      setWindows(list || []);
    } catch {
      setWindows([]);
    } finally {
      setLoadingWin(false);
    }
  };

  useEffect(() => {
    refreshWindows();
  }, []);

  const handleWinAction = async (action: 'focus' | 'minimize' | 'maximize' | 'close', title: string) => {
    if (action === 'focus') {
      await window.bumbleBee.focusWindow(title);
    } else {
      await window.bumbleBee.windowAction(action, title);
    }
    setTimeout(refreshWindows, 400);
  };

  return (
    <div className="grid grid-cols-12 gap-4 h-full min-h-0">
      {/* System Hardware & Audio Controls */}
      <div className="col-span-5 flex flex-col gap-4 min-h-0">
        <div className="hud-panel rounded-2xl p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-mono uppercase tracking-widest text-amber-bee flex items-center gap-2">
              <Cpu className="w-4 h-4" />
              <span>System Telemetry</span>
            </h3>
            <span className="text-[11px] font-mono text-slate-400">{telemetry.hostname}</span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <MetricCard label="CPU Load" value={`${telemetry.cpuPercent}%`} pct={telemetry.cpuPercent} accent="amber" />
            <MetricCard
              label="Memory"
              value={`${telemetry.memoryUsedGb} / ${telemetry.memoryTotalGb} GB`}
              pct={telemetry.memoryPercent}
              accent="cyan"
            />
            <MetricCard
              label="Disk (System)"
              value={`${telemetry.diskUsedGb} / ${telemetry.diskTotalGb} GB`}
              pct={telemetry.diskPercent}
              accent="amber"
            />
            <div className="p-3 rounded-xl bg-black/40 border border-slate-800">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Battery</span>
                <BatteryCharging className="w-3.5 h-3.5 text-emerald-400" />
              </div>
              <div className="text-lg font-bold text-white mt-1">
                {telemetry.batteryPercent !== null ? `${telemetry.batteryPercent}%` : 'AC Desktop'}
              </div>
              <div className="text-[11px] text-slate-400">
                {telemetry.batteryCharging ? 'Charging / Plugged in' : telemetry.batteryPercent !== null ? 'On Battery' : 'Direct Power'}
              </div>
            </div>
          </div>

          {/* Volume Slider */}
          <div className="p-3 rounded-xl bg-black/40 border border-slate-800">
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="text-slate-300 font-medium">Master Audio Volume ({telemetry.volumePercent}%)</span>
              <button
                onClick={() => onSetVolume(undefined, !telemetry.isMuted)}
                className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 text-slate-200 hover:text-amber-bee"
              >
                {telemetry.isMuted ? <VolumeX className="w-3.5 h-3.5 text-red-400" /> : <Volume2 className="w-3.5 h-3.5 text-arc-cyan" />}
                <span>{telemetry.isMuted ? 'Unmute' : 'Mute'}</span>
              </button>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={telemetry.volumePercent}
              onChange={(e) => onSetVolume(Number(e.target.value), undefined)}
              className="w-full accent-amber-400"
            />
          </div>

          <div className="text-xs font-mono text-slate-400 flex items-center justify-between pt-1">
            <span>Active: {telemetry.activeProcessName || 'Desktop'}</span>
            <span>Uptime: {Math.floor(telemetry.uptimeSeconds / 3600)}h {Math.floor((telemetry.uptimeSeconds % 3600) / 60)}m</span>
          </div>
        </div>

        {/* Open Windows Manager */}
        <div className="hud-panel-cyan rounded-2xl p-4 flex-1 flex flex-col min-h-0">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-mono uppercase tracking-widest text-arc-cyan flex items-center gap-2">
              <HardDrive className="w-4 h-4" />
              <span>Active Windows ({windows.length})</span>
            </h3>
            <button
              onClick={refreshWindows}
              className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300"
              title="Refresh open windows"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingWin ? 'animate-spin' : ''}`} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto space-y-2 pr-1">
            {windows.map((w) => (
              <div
                key={w.hwnd}
                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-black/40 border border-slate-800 hover:border-arc-cyan/40"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-slate-100 truncate">{w.title}</div>
                  <div className="text-[10px] font-mono text-slate-400">
                    {w.processName} • PID {w.pid} {w.isForeground ? '• FOREGROUND' : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => handleWinAction('focus', w.title)}
                    className="px-2 py-1 text-[10px] rounded bg-arc-cyan/15 text-arc-cyan hover:bg-arc-cyan/30"
                  >
                    Focus
                  </button>
                  <button
                    onClick={() => handleWinAction('minimize', w.title)}
                    title="Minimize"
                    className="p-1 rounded hover:bg-slate-800 text-slate-400"
                  >
                    <Minimize2 className="w-3 h-3" />
                  </button>
                  <button
                    onClick={() => handleWinAction('maximize', w.title)}
                    title="Maximize"
                    className="p-1 rounded hover:bg-slate-800 text-slate-400"
                  >
                    <Maximize2 className="w-3 h-3" />
                  </button>
                  <button
                    onClick={() => handleWinAction('close', w.title)}
                    title="Close (Requires Confirmation)"
                    className="p-1 rounded hover:bg-red-500/20 text-red-400"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Real-time Activity & Audit Log */}
      <div className="col-span-7 hud-panel rounded-2xl p-4 flex flex-col min-h-0">
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <h3 className="text-xs font-mono uppercase tracking-widest text-amber-bee flex items-center gap-2">
            <Activity className="w-4 h-4" />
            <span>Real-Time Security & Activity Audit Log</span>
          </h3>
          <span className="text-[11px] font-mono text-slate-400">{logs.length} events</span>
        </div>

        <div className="flex-1 overflow-y-auto mt-3 space-y-2 pr-1 font-mono text-xs">
          {logs.map((l) => (
            <div key={l.id} className="p-2.5 rounded-xl bg-black/40 border border-slate-800/90 flex items-start gap-3">
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] uppercase shrink-0 ${
                  l.level === 'error'
                    ? 'bg-red-500/20 text-red-300'
                    : l.level === 'warn'
                    ? 'bg-amber-bee/20 text-amber-bee'
                    : l.level === 'success'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-arc-cyan/15 text-arc-cyan'
                }`}
              >
                {l.category}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-100 font-semibold">{l.title}</span>
                  <span className="text-[10px] text-slate-500">{new Date(l.timestamp).toLocaleTimeString()}</span>
                </div>
                <div className="text-slate-400 text-[11px] break-words mt-0.5">{l.detail}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const MetricCard: React.FC<{ label: string; value: string; pct: number; accent: 'amber' | 'cyan' }> = ({
  label,
  value,
  pct,
  accent,
}) => (
  <div className="p-3 rounded-xl bg-black/40 border border-slate-800">
    <div className="text-xs text-slate-400">{label}</div>
    <div className="text-base font-bold text-white mt-1">{value}</div>
    <div className="w-full h-1.5 bg-slate-800 rounded-full mt-2 overflow-hidden">
      <div
        className={`h-full rounded-full transition-all duration-500 ${accent === 'amber' ? 'bg-amber-bee' : 'bg-arc-cyan'}`}
        style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
      />
    </div>
  </div>
);
