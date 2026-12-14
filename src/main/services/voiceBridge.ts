import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import type { VoiceConfig, VoiceProfileStatus, VoiceVerificationResult } from '../../shared/types';
import type { BumbleBeeDatabase } from './db';
import type { UiaClient } from './uiaClient';
import type { RealtimeHub } from './wsHub';

export const DEFAULT_VOICE_CONFIG: VoiceConfig = {
  wakeWordEnabled: true,
  wakePhrase: 'hey bumble bee',
  speakerVerificationRequired: true,
  verificationThreshold: 0.78,
  ttsEnabled: true,
  ttsVoice: 'en-US-GuyNeural',
  ttsRate: 0,
  sttLanguage: 'en',
  micMuted: false,
};

interface PendingVoiceRpc {
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

export class VoiceBridge {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ws: WebSocket | null = null;
  private pending = new Map<string, PendingVoiceRpc>();
  private port = 8765;
  private scriptPath: string;
  private dataDir: string;
  private pythonConnected = false;

  constructor(
    private db: BumbleBeeDatabase,
    private hub: RealtimeHub,
    private uia: UiaClient,
    appRoot: string,
    dataDir: string,
    resourcesPath?: string
  ) {
    this.dataDir = dataDir;
    const candidates = [
      resourcesPath ? path.join(resourcesPath, 'python', 'voice_engine', 'server.py') : '',
      path.join(appRoot, 'python', 'voice_engine', 'server.py'),
      path.join(process.cwd(), 'python', 'voice_engine', 'server.py'),
    ].filter(Boolean);
    this.scriptPath = candidates.find((p) => fs.existsSync(p)) || candidates[0];
  }

  public getConfig(): VoiceConfig {
    return { ...DEFAULT_VOICE_CONFIG, ...this.db.getSetting<Partial<VoiceConfig>>('voiceConfig', {}) };
  }

  public updateConfig(patch: Partial<VoiceConfig>): VoiceConfig {
    const next = { ...this.getConfig(), ...patch };
    this.db.setSetting('voiceConfig', next);
    if (this.pythonConnected) {
      this.rpc('set_config', {
        threshold: next.verificationThreshold,
        wakePhrase: next.wakePhrase,
        wakeEnabled: next.wakeWordEnabled,
        requireVerification: next.speakerVerificationRequired,
        ttsVoice: next.ttsVoice,
      }).catch(() => {});
    }
    return next;
  }

  public async start(): Promise<void> {
    if (!fs.existsSync(this.scriptPath)) {
      this.hub.log('voice', 'warn', 'Voice Engine Missing', `Python server not found at ${this.scriptPath}`);
      return;
    }

    const candidates: Array<{ cmd: string; args: string[] }> = [
      { cmd: 'py', args: ['-3.12', this.scriptPath, '--port', String(this.port), '--data-dir', this.dataDir] },
      { cmd: 'python', args: [this.scriptPath, '--port', String(this.port), '--data-dir', this.dataDir] },
    ];

    for (const c of candidates) {
      const started = await this.trySpawnPython(c.cmd, c.args);
      if (started) {
        await this.connectWebSocket();
        return;
      }
    }

    this.hub.log('voice', 'warn', 'Python Voice Engine Unavailable', 'Falling back to Web Speech / Windows SAPI5 TTS.');
  }

  private trySpawnPython(cmd: string, args: string[]): Promise<boolean> {
    return new Promise((resolve) => {
      try {
        const p = spawn(cmd, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
        let settled = false;
        const timer = setTimeout(() => {
          if (!settled) {
            settled = true;
            resolve(true);
          }
        }, 2500);

        p.stdout.on('data', (buf: Buffer) => {
          const text = buf.toString('utf-8');
          if (!settled && text.includes('"ready"')) {
            settled = true;
            clearTimeout(timer);
            this.proc = p;
            resolve(true);
          }
        });

        p.on('error', () => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(false);
          }
        });

        p.on('exit', () => {
          this.pythonConnected = false;
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(false);
          }
        });

        this.proc = p;
      } catch {
        resolve(false);
      }
    });
  }

  private async connectWebSocket(): Promise<void> {
    for (let attempt = 0; attempt < 6; attempt++) {
      const connected = await new Promise<boolean>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${this.port}`);
        ws.on('open', () => {
          this.ws = ws;
          this.pythonConnected = true;
          this.attachWsListeners(ws);
          resolve(true);
        });
        ws.on('error', () => resolve(false));
      });
      if (connected) {
        this.hub.log('voice', 'success', 'Python Voice Engine Online', 'Speaker verification & neural TTS connected.');
        const cfg = this.getConfig();
        await this.rpc('set_config', {
          threshold: cfg.verificationThreshold,
          wakePhrase: cfg.wakePhrase,
          wakeEnabled: cfg.wakeWordEnabled,
          requireVerification: cfg.speakerVerificationRequired,
          ttsVoice: cfg.ttsVoice,
        }).catch(() => {});
        return;
      }
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  private attachWsListeners(ws: WebSocket): void {
    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString('utf-8')) as { id?: string; ok: boolean; data?: unknown; error?: string };
        if (!msg.id) return;
        const call = this.pending.get(msg.id);
        if (!call) return;
        this.pending.delete(msg.id);
        clearTimeout(call.timer);
        if (msg.ok) call.resolve(msg.data);
        else call.reject(new Error(msg.error || 'Voice engine error'));
      } catch {
        // ignore
      }
    });
    ws.on('close', () => {
      this.pythonConnected = false;
      this.ws = null;
    });
  }

  private rpc<T = unknown>(action: string, payload: Record<string, unknown> = {}, timeoutMs = 20000): Promise<T> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('Python voice engine is not connected.'));
    }
    const id = crypto.randomUUID();
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Voice RPC '${action}' timed out.`));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (d: unknown) => void, reject, timer });
      this.ws!.send(JSON.stringify({ id, action, payload }));
    });
  }

  public async getStatus(): Promise<VoiceProfileStatus> {
    if (this.pythonConnected) {
      try {
        return await this.rpc<VoiceProfileStatus>('get_status');
      } catch {
        // fall through
      }
    }
    const vpPath = path.join(this.dataDir, 'voiceprints', 'primary_user.json');
    if (fs.existsSync(vpPath)) {
      try {
        const data = JSON.parse(fs.readFileSync(vpPath, 'utf-8')) as {
          profile_name?: string;
          sample_count?: number;
          enrolled_at?: string;
        };
        return {
          enrolled: Boolean(data.sample_count && data.sample_count > 0),
          profileName: data.profile_name || 'Primary User',
          sampleCount: data.sample_count || 0,
          enrolledAt: data.enrolled_at,
          engineBackend: 'Offline Voiceprint File (Python Offline)',
          pythonConnected: false,
        };
      } catch {
        // ignore
      }
    }
    return {
      enrolled: false,
      profileName: 'Primary User',
      sampleCount: 0,
      engineBackend: 'Offline Fallback',
      pythonConnected: false,
    };
  }

  public async enrollSample(pcm16Base64: string, profileName?: string): Promise<unknown> {
    const res = await this.rpc('enroll_sample', { pcm16Base64, profileName });
    const status = await this.getStatus();
    this.hub.emit({ type: 'voice:status', payload: status });
    this.hub.log('voice', 'success', 'Voiceprint Sample Enrolled', `Samples stored locally: ${status.sampleCount}`);
    return res;
  }

  public async clearEnrollment(): Promise<VoiceProfileStatus> {
    if (this.pythonConnected) {
      await this.rpc('enroll_clear');
    } else {
      const vpPath = path.join(this.dataDir, 'voiceprints', 'primary_user.json');
      if (fs.existsSync(vpPath)) fs.unlinkSync(vpPath);
    }
    const status = await this.getStatus();
    this.hub.emit({ type: 'voice:status', payload: status });
    this.hub.log('security', 'warn', 'Voiceprint Cleared', 'Enrolled speaker profile removed.');
    return status;
  }

  public async verifyAudio(pcm16Base64: string): Promise<VoiceVerificationResult> {
    const cfg = this.getConfig();
    const res = await this.rpc<Omit<VoiceVerificationResult, 'timestamp'>>('verify_audio', {
      pcm16Base64,
      threshold: cfg.verificationThreshold,
    });
    return { ...res, timestamp: new Date().toISOString() };
  }

  public async processUtterance(
    pcm16Base64: string,
    options: { manual?: boolean; transcriptHint?: string }
  ): Promise<{
    transcript: string;
    commandText: string;
    wakeDetected: boolean;
    verification: VoiceVerificationResult;
    allowed: boolean;
  }> {
    if (!this.pythonConnected) {
      // Fail-closed security: if a voiceprint IS enrolled locally but Python verifier is offline, block voice commands!
      const status = await this.getStatus();
      if (status.enrolled && this.getConfig().speakerVerificationRequired) {
        return {
          transcript: options.transcriptHint || '',
          commandText: '',
          wakeDetected: false,
          verification: {
            verified: false,
            score: 0,
            threshold: this.getConfig().verificationThreshold,
            speaker: 'blocked',
            reason: 'Voice verification engine offline while voice lock is enabled.',
            timestamp: new Date().toISOString(),
          },
          allowed: false,
        };
      }
      const transcript = options.transcriptHint || '';
      const wakeDetected = Boolean(options.manual) || /bumble\s*bee/i.test(transcript);
      const commandText = transcript.replace(/^(hey|hi|ok)\s+bumble\s*bee[,:\s]*/i, '').trim();
      return {
        transcript,
        commandText,
        wakeDetected,
        verification: {
          verified: true,
          score: 1,
          threshold: this.getConfig().verificationThreshold,
          speaker: 'unenrolled',
          reason: 'No voice enrolled yet',
          timestamp: new Date().toISOString(),
        },
        allowed: Boolean(transcript && (options.manual || !this.getConfig().wakeWordEnabled || wakeDetected)),
      };
    }

    const res = await this.rpc<{
      transcript: string;
      commandText: string;
      wakeDetected: boolean;
      verification: Omit<VoiceVerificationResult, 'timestamp'>;
      allowed: boolean;
    }>('process_utterance', {
      pcm16Base64,
      manual: Boolean(options.manual),
      transcriptHint: options.transcriptHint,
    });

    const verification: VoiceVerificationResult = {
      ...res.verification,
      timestamp: new Date().toISOString(),
    };

    if (!verification.verified) {
      this.hub.log('security', 'warn', 'Voice Command Rejected', verification.reason);
    }

    return { ...res, verification };
  }

  public async synthesizeSpeech(text: string): Promise<{ format?: string; base64Audio?: string; usedSapi?: boolean }> {
    const cfg = this.getConfig();
    if (!cfg.ttsEnabled || !text.trim()) return {};

    if (this.pythonConnected) {
      try {
        const res = await this.rpc<{ ok: boolean; format?: string; base64Audio?: string }>('tts_speak', {
          text,
          voice: cfg.ttsVoice,
          rate: `${cfg.ttsRate >= 0 ? '+' : ''}${cfg.ttsRate * 5}%`,
        });
        if (res.base64Audio) {
          return { format: res.format, base64Audio: res.base64Audio };
        }
      } catch {
        // fall through to SAPI
      }
    }

    try {
      await this.uia.call('sapi_speak', { text, rate: cfg.ttsRate });
      return { usedSapi: true };
    } catch {
      return {};
    }
  }

  public async stopSpeech(): Promise<void> {
    try {
      await this.uia.call('sapi_stop', {});
    } catch {
      // ignore
    }
  }

  public stop(): void {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
    try {
      this.proc?.kill();
    } catch {
      // ignore
    }
  }
}

