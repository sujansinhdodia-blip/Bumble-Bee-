import React, { useState } from 'react';
import { KeyRound, Lock, Shield, Wrench } from 'lucide-react';
import type {
  LLMConfig,
  LLMProviderId,
  PermissionKey,
  PermissionMap,
  ToolRegistryMetadata,
} from '../../shared/types';

interface SettingsPrivacyViewProps {
  permissions: PermissionMap;
  llmConfig: LLMConfig;
  tools: ToolRegistryMetadata[];
  onTogglePermission: (key: PermissionKey, granted: boolean) => Promise<void>;
  onSaveLlm: (patch: Partial<LLMConfig> & { apiKey?: string }) => Promise<void>;
}

const PERMISSION_LABELS: Record<PermissionKey, { title: string; desc: string }> = {
  microphone: { title: 'Microphone & Voice Input', desc: 'Allow listening for Push-to-Talk and "Hey Bumble Bee".' },
  screen_vision: { title: 'Screen Vision (Explicit Only)', desc: 'Allow screen captures ONLY when explicitly requested.' },
  mouse_keyboard: { title: 'Mouse & Keyboard Automation', desc: 'Allow typing dictated text, shortcuts, and UI clicks.' },
  window_control: { title: 'Application & Window Control', desc: 'Open, focus, minimize, maximize, and inspect app windows.' },
  file_system: { title: 'Local Files & Memory', desc: 'Read, search, organize files, and store local memories.' },
  browser_automation: { title: 'Browser Automation (Playwright)', desc: 'Control Chrome/Edge for research and web tasks.' },
  office_documents: { title: 'Office Documents (Word / Excel)', desc: 'Create formatted .docx reports and insert text into Word.' },
  system_settings: { title: 'Windows Settings & Audio', desc: 'Adjust volume, open Windows Settings, and manage reminders.' },
  web_network: { title: 'Internet Search & Weather', desc: 'Search the web and fetch weather/news summaries.' },
  email_messaging: { title: 'Email & Messaging Drafts', desc: 'Prepare email drafts and WhatsApp messages (with confirmation).' },
};

const DEFAULT_MODELS: Record<LLMProviderId, string> = {
  openai: 'gpt-4o-mini',
  gemini: 'gemini-2.5-flash',
  anthropic: 'claude-3-5-sonnet-latest',
  openrouter: 'openai/gpt-4o-mini',
  ollama: 'llama3.1',
};

export const SettingsPrivacyView: React.FC<SettingsPrivacyViewProps> = ({
  permissions,
  llmConfig,
  tools,
  onTogglePermission,
  onSaveLlm,
}) => {
  const [provider, setProvider] = useState<LLMProviderId>(llmConfig.provider);
  const [model, setModel] = useState(llmConfig.model);
  const [baseUrl, setBaseUrl] = useState(llmConfig.baseUrl || '');
  const [apiKey, setApiKey] = useState('');
  const [savedNotice, setSavedNotice] = useState('');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveLlm({ provider, model, baseUrl, apiKey: apiKey.trim() || undefined });
    setApiKey('');
    setSavedNotice('Encrypted credentials & AI configuration saved via Windows DPAPI.');
    setTimeout(() => setSavedNotice(''), 4000);
  };

  return (
    <div className="grid grid-cols-12 gap-4 h-full min-h-0">
      {/* Left: Granular Revocable Permissions */}
      <div className="col-span-6 hud-panel rounded-2xl p-5 flex flex-col min-h-0">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-mono uppercase tracking-widest text-amber-bee flex items-center gap-2">
            <Shield className="w-4 h-4" />
            <span>Transparent & Revocable Permissions</span>
          </h3>
          <span className="text-[11px] font-mono text-emerald-400">Live Enforced</span>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          {(Object.keys(PERMISSION_LABELS) as PermissionKey[]).map((key) => {
            const info = PERMISSION_LABELS[key];
            const granted = permissions[key];
            return (
              <div
                key={key}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-black/40 border border-slate-800"
              >
                <div>
                  <div className="text-xs font-semibold text-slate-100">{info.title}</div>
                  <div className="text-[11px] text-slate-400">{info.desc}</div>
                </div>
                <button
                  onClick={() => onTogglePermission(key, !granted)}
                  className={`w-11 h-6 rounded-full transition relative shrink-0 ${granted ? 'bg-emerald-500' : 'bg-slate-700'}`}
                >
                  <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${granted ? 'left-5' : 'left-0.5'}`} />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right: AI Brain Vault + Controlled Tool Registry */}
      <div className="col-span-6 flex flex-col gap-4 min-h-0">
        <form onSubmit={handleSave} className="hud-panel-cyan rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-mono uppercase tracking-widest text-arc-cyan flex items-center gap-2">
              <KeyRound className="w-4 h-4" />
              <span>AI Brain & Encrypted API Vault</span>
            </h3>
            <span className="flex items-center gap-1 text-[11px] font-mono text-emerald-300">
              <Lock className="w-3 h-3" />
              {llmConfig.hasApiKey ? 'KEY STORED (DPAPI)' : 'LOCAL MODE'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">Provider</label>
              <select
                value={provider}
                onChange={(e) => {
                  const p = e.target.value as LLMProviderId;
                  setProvider(p);
                  setModel(DEFAULT_MODELS[p]);
                }}
                className="w-full bg-black/60 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
              >
                <option value="openai">OpenAI (GPT-4o / Vision)</option>
                <option value="gemini">Google Gemini (2.5 Flash / Pro)</option>
                <option value="anthropic">Anthropic Claude</option>
                <option value="openrouter">OpenRouter</option>
                <option value="ollama">Ollama (Local Offline LLM)</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">Model Name</label>
              <input
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full bg-black/60 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
              />
            </div>
          </div>

          {provider !== 'ollama' && (
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">
                API Key (stored encrypted via Windows DPAPI, never in source code)
              </label>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={llmConfig.hasApiKey ? '•••••••••••••••• (leave blank to keep existing)' : 'Paste API key...'}
                className="w-full bg-black/60 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
              />
            </div>
          )}

          {(provider === 'ollama' || provider === 'openai') && (
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">Custom Base URL (optional)</label>
              <input
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder={provider === 'ollama' ? 'http://127.0.0.1:11434' : 'https://api.openai.com/v1'}
                className="w-full bg-black/60 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
              />
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] text-emerald-300 font-mono">{savedNotice}</span>
            <button type="submit" className="px-4 py-2 rounded-lg bg-arc-cyan text-black text-xs font-semibold hover:opacity-90">
              Save Encrypted Config
            </button>
          </div>
        </form>

        {/* Controlled Tool Registry Inspector */}
        <div className="hud-panel rounded-2xl p-4 flex-1 flex flex-col min-h-0">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-mono uppercase tracking-widest text-amber-bee flex items-center gap-2">
              <Wrench className="w-4 h-4" />
              <span>Controlled Tool Registry ({tools.length} Permitted Actions)</span>
            </h3>
            <span className="text-[10px] font-mono text-red-300">Arbitrary Shell Blocked</span>
          </div>
          <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
            {tools.map((t) => (
              <div key={t.name} className="p-2 rounded-lg bg-black/40 border border-slate-800/80 flex items-center justify-between text-xs">
                <div className="min-w-0 pr-2">
                  <span className="font-mono text-slate-100 font-semibold">{t.name}</span>
                  <span className="text-[10px] text-slate-400 ml-2">({t.category})</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
                  <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">{t.permissionKey}</span>
                  {t.requiresConfirmation && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-bee/20 text-amber-bee">CONFIRM</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

