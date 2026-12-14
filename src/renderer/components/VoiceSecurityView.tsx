import React, { useState } from 'react';
import { CheckCircle2, Mic, ShieldAlert, ShieldCheck, Square, Trash2, Volume2 } from 'lucide-react';
import type { VoiceConfig, VoiceProfileStatus, VoiceVerificationResult } from '../../shared/types';
import { VoiceVisualizer } from './VoiceVisualizer';

interface VoiceSecurityViewProps {
  voiceStatus: VoiceProfileStatus;
  voiceConfig: VoiceConfig;
  recording: boolean;
  audioLevel: number;
  startCapture: () => Promise<void>;
  stopAndCollectBase64: () => { pcm16Base64: string; transcriptHint: string; durationSec: number };
  onConfigChange: (patch: Partial<VoiceConfig>) => Promise<void>;
  onRefreshStatus: () => Promise<void>;
}

const ENROLLMENT_PROMPTS = [
  'Hey Bumble Bee, verify my voice profile for laptop access.',
  'Hey Bumble Bee, open Chrome and prepare my daily briefing.',
  'Hey Bumble Bee, confirm my identity and lock unauthorized speakers.',
];

export const VoiceSecurityView: React.FC<VoiceSecurityViewProps> = ({
  voiceStatus,
  voiceConfig,
  recording,
  audioLevel,
  startCapture,
  stopAndCollectBase64,
  onConfigChange,
  onRefreshStatus,
}) => {
  const [profileName, setProfileName] = useState(voiceStatus.profileName || 'Primary User');
  const [activeMode, setActiveMode] = useState<'enroll' | 'test' | null>(null);
  const [promptIndex, setPromptIndex] = useState(0);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [lastTestResult, setLastTestResult] = useState<VoiceVerificationResult | null>(null);

  const handleEnrollButton = async () => {
    if (recording && activeMode === 'enroll') {
      const { pcm16Base64, durationSec } = stopAndCollectBase64();
      setActiveMode(null);
      if (durationSec < 0.7) {
        setStatusMsg('Recording too short — please speak for 2 to 4 seconds.');
        return;
      }
      try {
        const res = (await window.bumbleBee.enrollVoiceSample(pcm16Base64, profileName)) as {
          accepted?: boolean;
          reason?: string;
          sample_count?: number;
        };
        if (res.accepted) {
          setStatusMsg(`Enrollment sample #${res.sample_count} stored locally.`);
          setPromptIndex((p) => (p + 1) % ENROLLMENT_PROMPTS.length);
        } else {
          setStatusMsg(`Sample rejected: ${res.reason || 'Please speak clearly into your microphone.'}`);
        }
        await onRefreshStatus();
      } catch (err) {
        setStatusMsg(err instanceof Error ? err.message : 'Enrollment failed');
      }
    } else {
      setActiveMode('enroll');
      setStatusMsg('Recording enrollment phrase... Speak clearly, then click Stop.');
      await startCapture();
    }
  };

  const handleTestVerifyButton = async () => {
    if (recording && activeMode === 'test') {
      const { pcm16Base64 } = stopAndCollectBase64();
      setActiveMode(null);
      try {
        const res = (await window.bumbleBee.verifyVoiceSample(pcm16Base64)) as VoiceVerificationResult;
        setLastTestResult(res);
      } catch (err) {
        setStatusMsg(err instanceof Error ? err.message : 'Verification check failed');
      }
    } else {
      setActiveMode('test');
      setStatusMsg('Recording test voice... Speak a phrase (yours or another speaker), then click Stop.');
      await startCapture();
    }
  };

  const handleClear = async () => {
    await window.bumbleBee.clearVoiceEnrollment();
    setLastTestResult(null);
    setStatusMsg('Enrolled voiceprint deleted from local storage.');
    await onRefreshStatus();
  };

  return (
    <div className="grid grid-cols-12 gap-4 h-full min-h-0">
      {/* Left: Voice Enrollment Wizard */}
      <div className="col-span-7 hud-panel rounded-2xl p-5 flex flex-col gap-4 overflow-y-auto">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-amber-bee uppercase tracking-widest">
              Biometric Voice Enrollment & Lock
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Voiceprints are extracted and stored 100% locally. Record 3 phrases for accurate speaker verification.
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-mono border ${
              voiceStatus.pythonConnected
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                : 'bg-red-500/15 text-red-300 border-red-500/40'
            }`}
          >
            {voiceStatus.pythonConnected ? 'PYTHON ENGINE ONLINE' : 'PYTHON ENGINE OFFLINE'}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-black/40 border border-slate-800">
            <div className="text-slate-400">Profile Status</div>
            <div className={`text-sm font-bold mt-1 ${voiceStatus.enrolled ? 'text-emerald-400' : 'text-amber-bee'}`}>
              {voiceStatus.enrolled ? 'ENROLLED & LOCKED' : 'NOT ENROLLED'}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-black/40 border border-slate-800">
            <div className="text-slate-400">Stored Samples</div>
            <div className="text-sm font-bold text-white mt-1">{voiceStatus.sampleCount} / 3+ recommended</div>
          </div>
          <div className="p-3 rounded-xl bg-black/40 border border-slate-800">
            <div className="text-slate-400">Acoustic Backend</div>
            <div className="text-xs font-mono text-arc-cyan mt-1 truncate" title={voiceStatus.engineBackend}>
              {voiceStatus.engineBackend}
            </div>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-black/45 border border-amber-bee/25 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <label className="text-xs text-slate-300 font-medium">Owner Profile Name</label>
            <input
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              className="bg-black/60 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white w-56"
            />
          </div>

          <div className="p-3 rounded-lg bg-slate-900/90 border border-slate-800">
            <div className="text-[10px] font-mono uppercase text-arc-cyan mb-1">
              Read Phrase #{promptIndex + 1} aloud:
            </div>
            <div className="text-sm font-medium text-white">&ldquo;{ENROLLMENT_PROMPTS[promptIndex]}&rdquo;</div>
          </div>

          <VoiceVisualizer level={audioLevel} state={recording ? 'listening' : 'idle'} micMuted={voiceConfig.micMuted} />

          <div className="flex items-center gap-3">
            <button
              onClick={handleEnrollButton}
              disabled={!voiceStatus.pythonConnected || (recording && activeMode !== 'enroll')}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition ${
                recording && activeMode === 'enroll'
                  ? 'bg-red-500 text-white animate-pulse'
                  : 'bg-amber-bee hover:bg-amber-glow text-black disabled:opacity-40'
              }`}
            >
              {recording && activeMode === 'enroll' ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              <span>{recording && activeMode === 'enroll' ? 'Stop & Save Sample' : 'Record Enrollment Sample'}</span>
            </button>

            <button
              onClick={handleTestVerifyButton}
              disabled={!voiceStatus.enrolled || !voiceStatus.pythonConnected || (recording && activeMode !== 'test')}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold border transition ${
                recording && activeMode === 'test'
                  ? 'bg-red-500/20 text-red-300 border-red-400 animate-pulse'
                  : 'bg-arc-cyan/15 text-arc-cyan border-arc-cyan/40 hover:bg-arc-cyan/25 disabled:opacity-40'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{recording && activeMode === 'test' ? 'Stop & Verify' : 'Test Speaker Verification'}</span>
            </button>

            {voiceStatus.enrolled && (
              <button
                onClick={handleClear}
                className="ml-auto flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs bg-red-500/10 text-red-300 border border-red-500/30 hover:bg-red-500/20"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Reset Voiceprint</span>
              </button>
            )}
          </div>

          {statusMsg && <div className="text-xs font-mono text-amber-glow">{statusMsg}</div>}
        </div>

        {lastTestResult && (
          <div
            className={`p-4 rounded-xl border flex items-center justify-between ${
              lastTestResult.verified
                ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200'
                : 'bg-red-500/10 border-red-500/40 text-red-200'
            }`}
          >
            <div className="flex items-center gap-3">
              {lastTestResult.verified ? <CheckCircle2 className="w-6 h-6 text-emerald-400" /> : <ShieldAlert className="w-6 h-6 text-red-400" />}
              <div>
                <div className="text-sm font-bold">
                  {lastTestResult.verified ? `ACCEPTED: ${lastTestResult.speaker}` : 'REJECTED: Unauthorized Speaker'}
                </div>
                <div className="text-xs opacity-80">{lastTestResult.reason}</div>
              </div>
            </div>
            <div className="text-right font-mono">
              <div className="text-lg font-bold">{(lastTestResult.score * 100).toFixed(1)}%</div>
              <div className="text-[10px] opacity-75">Threshold {(lastTestResult.threshold * 100).toFixed(0)}%</div>
            </div>
          </div>
        )}
      </div>

      {/* Right: Wake Word, Threshold & TTS Controls */}
      <div className="col-span-5 hud-panel-cyan rounded-2xl p-5 flex flex-col gap-4 overflow-y-auto">
        <h3 className="text-sm font-semibold text-arc-cyan uppercase tracking-widest">Voice & Speech Controls</h3>

        <ToggleRow
          label="Require Speaker Verification"
          desc="Reject voice commands from any speaker whose voiceprint does not match yours."
          checked={voiceConfig.speakerVerificationRequired}
          onChange={(v) => onConfigChange({ speakerVerificationRequired: v })}
        />

        <ToggleRow
          label='Wake Word Activation ("Hey Bumble Bee")'
          desc="Listen for the wake phrase when wake monitoring is active."
          checked={voiceConfig.wakeWordEnabled}
          onChange={(v) => onConfigChange({ wakeWordEnabled: v })}
        />

        <ToggleRow
          label="Spoken Voice Responses (Neural TTS)"
          desc="Speak replies aloud via Edge Neural TTS or offline Windows SAPI5."
          checked={voiceConfig.ttsEnabled}
          onChange={(v) => onConfigChange({ ttsEnabled: v })}
        />

        <div className="p-3 rounded-xl bg-black/40 border border-slate-800 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-200 font-medium">Verification Strictness Threshold</span>
            <span className="font-mono text-amber-bee">{Math.round(voiceConfig.verificationThreshold * 100)}%</span>
          </div>
          <input
            type="range"
            min={65}
            max={92}
            value={Math.round(voiceConfig.verificationThreshold * 100)}
            onChange={(e) => onConfigChange({ verificationThreshold: Number(e.target.value) / 100 })}
            className="w-full accent-amber-400"
          />
          <div className="text-[11px] text-slate-400">
            Higher = stricter rejection of other voices (recommended: 76%–82%).
          </div>
        </div>

        <div className="p-3 rounded-xl bg-black/40 border border-slate-800 space-y-2">
          <label className="text-xs text-slate-300 font-medium">Neural TTS Voice</label>
          <select
            value={voiceConfig.ttsVoice}
            onChange={(e) => onConfigChange({ ttsVoice: e.target.value })}
            className="w-full bg-black/60 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
          >
            <option value="en-US-GuyNeural">en-US-GuyNeural (JARVIS-style Male)</option>
            <option value="en-GB-RyanNeural">en-GB-RyanNeural (British Male)</option>
            <option value="en-US-AriaNeural">en-US-AriaNeural (Crisp Female)</option>
            <option value="en-IN-PrabhatNeural">en-IN-PrabhatNeural (Indian English Male)</option>
          </select>
          <button
            onClick={() => window.bumbleBee.synthesizeSpeech('Bumble Bee neural voice calibration online.')}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-arc-cyan/15 text-arc-cyan border border-arc-cyan/30 text-xs hover:bg-arc-cyan/25"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>Test Voice Output</span>
          </button>
        </div>
      </div>
    </div>
  );
};

const ToggleRow: React.FC<{ label: string; desc: string; checked: boolean; onChange: (v: boolean) => void }> = ({
  label,
  desc,
  checked,
  onChange,
}) => (
  <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-black/40 border border-slate-800">
    <div>
      <div className="text-xs font-semibold text-slate-100">{label}</div>
      <div className="text-[11px] text-slate-400 mt-0.5">{desc}</div>
    </div>
    <button
      onClick={() => onChange(!checked)}
      className={`w-11 h-6 rounded-full transition relative shrink-0 ${checked ? 'bg-amber-bee' : 'bg-slate-700'}`}
    >
      <span
        className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${checked ? 'left-5' : 'left-0.5'}`}
      />
    </button>
  </div>
);

