import { safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { LLMProviderId } from '../../shared/types';

const ENV_KEY_MAP: Record<LLMProviderId, string> = {
  openai: 'OPENAI_API_KEY',
  gemini: 'GEMINI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  ollama: 'OLLAMA_API_KEY',
};

export class SecretVault {
  private readonly vaultPath: string;
  private cache: Record<string, string> = {};

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.vaultPath = path.join(dataDir, 'secrets.vault.json');
    this.load();
  }

  private load(): void {
    if (!fs.existsSync(this.vaultPath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.vaultPath, 'utf-8')) as Record<string, string>;
      this.cache = raw;
    } catch {
      this.cache = {};
    }
  }

  private persist(): void {
    fs.writeFileSync(this.vaultPath, JSON.stringify(this.cache, null, 2), 'utf-8');
  }

  public setApiKey(provider: LLMProviderId, apiKey: string): void {
    const clean = apiKey.trim();
    if (!clean) {
      delete this.cache[provider];
      this.persist();
      return;
    }
    if (safeStorage?.isEncryptionAvailable?.()) {
      const encrypted = safeStorage.encryptString(clean).toString('base64');
      this.cache[provider] = `dpapi:${encrypted}`;
    } else {
      // Fallback base64 obfuscation only when Electron safeStorage isn't initialized (e.g. CLI test)
      this.cache[provider] = `plain:${Buffer.from(clean, 'utf-8').toString('base64')}`;
    }
    this.persist();
  }

  public getApiKey(provider: LLMProviderId): string | null {
    const envVar = ENV_KEY_MAP[provider];
    if (envVar && process.env[envVar]) {
      return process.env[envVar]!;
    }
    const stored = this.cache[provider];
    if (!stored) return null;
    try {
      if (stored.startsWith('dpapi:') && safeStorage?.isEncryptionAvailable?.()) {
        return safeStorage.decryptString(Buffer.from(stored.slice(6), 'base64'));
      }
      if (stored.startsWith('plain:')) {
        return Buffer.from(stored.slice(6), 'base64').toString('utf-8');
      }
    } catch {
      return null;
    }
    return null;
  }

  public hasApiKey(provider: LLMProviderId): boolean {
    if (provider === 'ollama') return true;
    return Boolean(this.getApiKey(provider));
  }
}

