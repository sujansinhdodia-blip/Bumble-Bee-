import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

interface PendingCall {
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

export class UiaClient {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private pending = new Map<string, PendingCall>();
  private exePath: string;

  constructor(exePath: string) {
    this.exePath = exePath;
  }

  public static resolveExePath(appRoot: string, resourcesPath?: string): string {
    const candidates = [
      resourcesPath ? path.join(resourcesPath, 'native', 'BumbleBee.UIA.exe') : '',
      path.join(appRoot, 'native', 'BumbleBee.UIA', 'bin', 'BumbleBee.UIA.exe'),
      path.join(process.cwd(), 'native', 'BumbleBee.UIA', 'bin', 'BumbleBee.UIA.exe'),
    ].filter(Boolean);

    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    return candidates[0];
  }

  private ensureStarted(): void {
    if (this.proc && !this.proc.killed) return;
    if (!fs.existsSync(this.exePath)) {
      throw new Error(`BumbleBee.UIA.exe not found at ${this.exePath}. Run npm run build:uia.`);
    }

    this.proc = spawn(this.exePath, ['--daemon'], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const rl = readline.createInterface({ input: this.proc.stdout });
    rl.on('line', (line) => {
      if (!line.trim()) return;
      try {
        const msg = JSON.parse(line) as { id?: string; ok: boolean; data?: unknown; error?: string };
        if (!msg.id) return;
        const call = this.pending.get(msg.id);
        if (!call) return;
        this.pending.delete(msg.id);
        clearTimeout(call.timer);
        if (msg.ok) {
          call.resolve(msg.data);
        } else {
          call.reject(new Error(msg.error || 'UIA command failed'));
        }
      } catch {
        // ignore non-json noise
      }
    });

    this.proc.on('exit', () => {
      this.proc = null;
      for (const [id, call] of this.pending.entries()) {
        clearTimeout(call.timer);
        call.reject(new Error('UIA bridge process exited'));
        this.pending.delete(id);
      }
    });
  }

  public call<T = unknown>(command: string, payload: Record<string, unknown> = {}, timeoutMs = 15000): Promise<T> {
    this.ensureStarted();
    const id = crypto.randomUUID();

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`UIA command '${command}' timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: resolve as (data: unknown) => void,
        reject,
        timer,
      });

      const line = JSON.stringify({ id, command, payload }) + '\n';
      this.proc!.stdin.write(line, 'utf-8');
    });
  }

  public stop(): void {
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = null;
    }
  }
}

