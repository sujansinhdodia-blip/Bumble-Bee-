import crypto from 'node:crypto';
import type {
  ChatMessage,
  LLMConfig,
  PlanStep,
  TaskPlan,
} from '../../shared/types';
import type { BumbleBeeDatabase } from './db';
import type { ExecutionContext, ToolRegistry } from './toolRegistry';
import type { SecretVault } from './vault';
import type { RealtimeHub } from './wsHub';

export const DEFAULT_LLM_CONFIG: LLMConfig = {
  provider: 'openai',
  model: 'gpt-4o-mini',
  baseUrl: '',
  hasApiKey: false,
  temperature: 0.3,
};

interface LlmMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | Array<Record<string, unknown>>;
  tool_call_id?: string;
  tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }>;
}

export class AIBrain {
  constructor(
    private db: BumbleBeeDatabase,
    private vault: SecretVault,
    private hub: RealtimeHub,
    private tools: ToolRegistry
  ) {}

  public getConfig(): LLMConfig {
    const saved = this.db.getSetting<Partial<LLMConfig>>('llmConfig', {});
    const merged: LLMConfig = {
      ...DEFAULT_LLM_CONFIG,
      ...saved,
      hasApiKey: this.vault.hasApiKey(saved.provider || DEFAULT_LLM_CONFIG.provider),
    };
    return merged;
  }

  public updateConfig(patch: Partial<LLMConfig> & { apiKey?: string }): LLMConfig {
    const cur = this.getConfig();
    const provider = patch.provider ?? cur.provider;
    if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) {
      this.vault.setApiKey(provider, patch.apiKey);
    }
    const next: LLMConfig = {
      provider,
      model: patch.model ?? cur.model,
      baseUrl: patch.baseUrl ?? cur.baseUrl,
      temperature: patch.temperature ?? cur.temperature,
      hasApiKey: this.vault.hasApiKey(provider),
    };
    this.db.setSetting('llmConfig', next);
    return next;
  }

  public async handleUserPrompt(
    userText: string,
    options: {
      source: 'text' | 'voice';
      speakerVerified?: boolean;
      verificationScore?: number;
      ctx: ExecutionContext;
    }
  ): Promise<{ reply: string; plan?: TaskPlan; screenshotPreview?: string }> {
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: userText,
      source: options.source,
      speakerVerified: options.speakerVerified,
      verificationScore: options.verificationScore,
      timestamp: new Date().toISOString(),
    };
    this.db.addMessage(userMsg);
    this.hub.emit({ type: 'chat:message', payload: userMsg });

    const cfg = this.getConfig();
    const apiKey = this.vault.getApiKey(cfg.provider);
    const hasModelAccess = cfg.provider === 'ollama' || Boolean(apiKey);

    let reply = '';
    let plan: TaskPlan | undefined;
    let screenshotPreview: string | undefined;

    if (!hasModelAccess) {
      const localResult = await this.runLocalCommandRouter(userText, options.ctx);
      reply = localResult.reply;
      plan = localResult.plan;
      screenshotPreview = localResult.screenshotPreview;
    } else {
      const llmResult = await this.runAutonomousLlmLoop(userText, cfg, apiKey || '', options.ctx);
      reply = llmResult.reply;
      plan = llmResult.plan;
      screenshotPreview = llmResult.screenshotPreview;
    }

    const assistantMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: reply,
      source: options.source,
      planId: plan?.id,
      screenshotPreview,
      timestamp: new Date().toISOString(),
    };
    this.db.addMessage(assistantMsg);
    this.hub.emit({ type: 'chat:message', payload: assistantMsg });
    return { reply, plan, screenshotPreview };
  }

  private emitPlan(plan: TaskPlan): void {
    plan.updatedAt = new Date().toISOString();
    this.db.saveTaskPlan(plan);
    this.hub.emit({ type: 'task:plan', payload: plan });
  }

  private async runAutonomousLlmLoop(
    userText: string,
    cfg: LLMConfig,
    apiKey: string,
    ctx: ExecutionContext
  ): Promise<{ reply: string; plan?: TaskPlan; screenshotPreview?: string }> {
    const memories = this.db.listMemories().slice(0, 20);
    const memoryBlock =
      memories.length > 0
        ? memories.map((m) => `- [${m.category}] ${m.key}: ${m.value}`).join('\n')
        : 'No saved preferences yet.';

    const perms = this.db.getPermissions();
    const permSummary = Object.entries(perms)
      .map(([k, v]) => `${k}=${v ? 'ENABLED' : 'DISABLED'}`)
      .join(', ');

    const history = this.db
      .listMessages(12)
      .slice(0, -1)
      .map((m) => ({ role: m.role === 'system' ? 'assistant' : m.role, content: m.content }));

    const systemPrompt = `You are BUMBLE BEE, a JARVIS-inspired Windows desktop AI assistant.
Current time: ${new Date().toISOString()}.
Active Permissions: ${permSummary}.
User Memories & Preferences:
${memoryBlock}

Rules:
1. You operate ONLY through the provided controlled tools. Never claim to run arbitrary PowerShell or terminal commands.
2. Screen Vision: ONLY call 'capture_screen' when the user explicitly asks to see, analyze, or inspect their screen, or troubleshoot something visible on screen. Never capture secretly.
3. For multi-step requests (e.g. research laptops in Chrome and create a Word report), break the task into logical steps, call tools sequentially, verify each result, recover from errors if possible, and summarize clearly when done.
4. When information needed for an action is missing, ask a concise clarifying question instead of guessing.
5. Keep responses crisp, intelligent, respectful, and helpful like JARVIS.`;

    const messages: LlmMessage[] = [
      { role: 'system', content: systemPrompt },
      ...history.map((h) => ({ role: h.role as 'user' | 'assistant', content: h.content })),
      { role: 'user', content: userText },
    ];

    const plan: TaskPlan = {
      id: crypto.randomUUID(),
      goal: userText,
      status: 'running',
      steps: [
        {
          id: crypto.randomUUID().slice(0, 8),
          title: 'Analyze request & build execution plan',
          status: 'running',
          startedAt: new Date().toISOString(),
        },
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.emitPlan(plan);

    let lastScreenshot: string | undefined;
    const maxTurns = 10;

    try {
      for (let turn = 0; turn < maxTurns; turn++) {
        if (ctx.isEmergencyStopped()) {
          plan.status = 'aborted';
          this.emitPlan(plan);
          return { reply: 'Emergency Stop activated. All operations halted.', plan, screenshotPreview: lastScreenshot };
        }

        const response = await this.callProvider(cfg, apiKey, messages);

        if (turn === 0) {
          plan.steps[0].status = 'completed';
          plan.steps[0].completedAt = new Date().toISOString();
          this.emitPlan(plan);
        }

        if (!response.toolCalls || response.toolCalls.length === 0) {
          plan.status = 'completed';
          this.emitPlan(plan);
          return { reply: response.content || 'Done.', plan, screenshotPreview: lastScreenshot };
        }

        messages.push({
          role: 'assistant',
          content: response.content || '',
          tool_calls: response.toolCalls,
        });

        for (const tc of response.toolCalls) {
          const step: PlanStep = {
            id: tc.id.slice(0, 8),
            title: `Execute ${tc.function.name.replace(/_/g, ' ')}`,
            tool: tc.function.name,
            status: 'running',
            startedAt: new Date().toISOString(),
          };
          plan.steps.push(step);
          this.emitPlan(plan);

          let args: Record<string, unknown> = {};
          try {
            args = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
          } catch {
            args = {};
          }

          let toolResultPayload: unknown;
          try {
            const rawResult = await this.tools.execute(tc.function.name, args, ctx);
            step.status = 'completed';
            step.completedAt = new Date().toISOString();

            // If screenshot captured, strip huge base64 from text history and inject multimodal image message!
            if (tc.function.name === 'capture_screen' && rawResult && typeof rawResult === 'object' && 'base64Png' in rawResult) {
              const r = rawResult as { base64Png: string; width: number; height: number; mode: string };
              lastScreenshot = `data:image/png;base64,${r.base64Png}`;
              toolResultPayload = { width: r.width, height: r.height, mode: r.mode, captured: true };
            } else {
              toolResultPayload = rawResult;
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            step.status = 'failed';
            step.error = msg;
            step.completedAt = new Date().toISOString();
            toolResultPayload = { error: msg };
          }
          this.emitPlan(plan);

          messages.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: JSON.stringify(toolResultPayload).slice(0, 12000),
          });

          if (tc.function.name === 'capture_screen' && lastScreenshot) {
            messages.push({
              role: 'user',
              content: [
                { type: 'text', text: 'Here is the explicitly requested screen capture. Analyze visible text, UI elements, windows, and errors to answer or determine next steps.' },
                { type: 'image_url', image_url: { url: lastScreenshot } },
              ],
            });
          }
        }
      }

      plan.status = 'completed';
      this.emitPlan(plan);
      return { reply: 'Completed the execution sequence.', plan, screenshotPreview: lastScreenshot };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      plan.status = 'failed';
      plan.steps.push({
        id: crypto.randomUUID().slice(0, 8),
        title: 'Execution error',
        status: 'failed',
        error: msg,
      });
      this.emitPlan(plan);
      return {
        reply: `I encountered an issue calling the AI provider (${msg}). You can configure your API key in Settings or use built-in local commands.`,
        plan,
        screenshotPreview: lastScreenshot,
      };
    }
  }

  private async callProvider(
    cfg: LLMConfig,
    apiKey: string,
    messages: LlmMessage[]
  ): Promise<{
    content: string;
    toolCalls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }>;
  }> {
    const tools = this.tools.getOpenAiTools();

    if (cfg.provider === 'anthropic') {
      const sys = messages.find((m) => m.role === 'system')?.content;
      const nonSys = messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({
          role: m.role === 'tool' ? 'user' : m.role,
          content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
        }));
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: cfg.model || 'claude-3-5-sonnet-latest',
          max_tokens: 2048,
          system: typeof sys === 'string' ? sys : '',
          messages: nonSys,
          tools: tools.map((t) => ({
            name: t.function.name,
            description: t.function.description,
            input_schema: t.function.parameters,
          })),
        }),
      });
      const json = (await res.json()) as {
        error?: { message?: string };
        content?: Array<{ type: string; text?: string; id?: string; name?: string; input?: unknown }>;
      };
      if (!res.ok) throw new Error(json.error?.message || `Anthropic HTTP ${res.status}`);
      const textParts = (json.content || []).filter((c) => c.type === 'text').map((c) => c.text || '');
      const toolUses = (json.content || []).filter((c) => c.type === 'tool_use');
      return {
        content: textParts.join('\n'),
        toolCalls:
          toolUses.length > 0
            ? toolUses.map((tu) => ({
                id: tu.id || crypto.randomUUID(),
                type: 'function',
                function: { name: tu.name || '', arguments: JSON.stringify(tu.input || {}) },
              }))
            : undefined,
      };
    }

    // OpenAI, OpenRouter, Gemini OpenAI-compat endpoint, or Ollama OpenAI-compat endpoint
    let endpoint = 'https://api.openai.com/v1/chat/completions';
    if (cfg.provider === 'openrouter') endpoint = 'https://openrouter.ai/api/v1/chat/completions';
    else if (cfg.provider === 'gemini') endpoint = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
    else if (cfg.provider === 'ollama') endpoint = `${(cfg.baseUrl || 'http://127.0.0.1:11434').replace(/\/$/, '')}/v1/chat/completions`;
    else if (cfg.baseUrl) endpoint = `${cfg.baseUrl.replace(/\/$/, '')}/chat/completions`;

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: cfg.model || (cfg.provider === 'gemini' ? 'gemini-2.5-flash' : cfg.provider === 'ollama' ? 'llama3.1' : 'gpt-4o-mini'),
        messages,
        tools,
        tool_choice: 'auto',
        temperature: cfg.temperature ?? 0.3,
      }),
    });

    const json = (await res.json()) as {
      error?: { message?: string };
      choices?: Array<{
        message?: {
          content?: string;
          tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }>;
        };
      }>;
    };
    if (!res.ok) {
      throw new Error(json.error?.message || `Provider HTTP ${res.status}`);
    }
    const msg = json.choices?.[0]?.message;
    return {
      content: msg?.content || '',
      toolCalls: msg?.tool_calls,
    };
  }

  /**
   * Built-in deterministic command engine so Bumble Bee works immediately out-of-the-box
   * for core Windows control, web research, Word reports, weather, reminders & screen capture
   * even before an LLM API key is configured.
   */
  private async runLocalCommandRouter(
    text: string,
    ctx: ExecutionContext
  ): Promise<{ reply: string; plan?: TaskPlan; screenshotPreview?: string }> {
    const lower = text.toLowerCase().trim();
    const plan: TaskPlan = {
      id: crypto.randomUUID(),
      goal: text,
      status: 'running',
      steps: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const runStep = async (title: string, tool: string, args: Record<string, unknown>) => {
      const s: PlanStep = { id: crypto.randomUUID().slice(0, 8), title, tool, status: 'running', startedAt: new Date().toISOString() };
      plan.steps.push(s);
      this.emitPlan(plan);
      try {
        const res = await this.tools.execute(tool, args, ctx);
        s.status = 'completed';
        s.completedAt = new Date().toISOString();
        this.emitPlan(plan);
        return res;
      } catch (err) {
        s.status = 'failed';
        s.error = err instanceof Error ? err.message : String(err);
        s.completedAt = new Date().toISOString();
        plan.status = 'failed';
        this.emitPlan(plan);
        throw err;
      }
    };

    try {
      // Multi-step autonomous demo workflow: Chrome + research + Word report (works even offline/no API key!)
      if (lower.includes('research') && (lower.includes('word') || lower.includes('report'))) {
        const topic = text.replace(/.*research\s+/i, '').replace(/\s+(and|then)\s+(prepare|create|write).*$/i, '').trim() || 'best laptops for engineering students';
        await runStep('Open Google Chrome', 'launch_app', { target: 'chrome' });
        const results = (await runStep(`Research: ${topic}`, 'web_search', { query: topic, limit: 5, openVisible: true })) as Array<{
          title: string;
          url: string;
          snippet: string;
        }>;
        const rows = results.slice(0, 5).map((r, i) => [String(i + 1), r.title.slice(0, 55), r.snippet.slice(0, 110) || 'Web source', r.url]);
        const report = (await runStep('Generate Word (.docx) report & open in Word', 'create_word_report', {
          title: `Research Report: ${topic}`,
          subtitle: 'Automated Web Research & Comparison prepared by Bumble Bee',
          openAfter: true,
          sections: [
            {
              heading: 'Executive Summary',
              paragraphs: [`Bumble Bee researched "${topic}" across ${results.length} live web sources and compiled the top findings below.`],
            },
            {
              heading: 'Key Findings',
              bullets: results.map((r) => `${r.title} — ${r.snippet || r.url}`),
            },
          ],
          comparisonTable: rows.length > 0 ? { headers: ['#', 'Option / Source', 'Summary', 'URL'], rows } : undefined,
        })) as { filePath: string };
        plan.status = 'completed';
        this.emitPlan(plan);
        return { reply: `Research complete. I searched "${topic}" in Chrome and prepared your Word report at:\n${report.filePath}`, plan };
      }

      // Open / Launch app
      const openMatch = lower.match(/^(?:open|launch|start)\s+(.+)$/);
      if (openMatch) {
        const target = openMatch[1].trim();
        await runStep(`Open ${target}`, 'launch_app', { target });
        plan.status = 'completed';
        this.emitPlan(plan);
        return { reply: `Opened ${target}.`, plan };
      }

      // Focus / Switch window
      const focusMatch = lower.match(/^(?:switch to|focus)\s+(.+)$/);
      if (focusMatch) {
        const q = focusMatch[1].trim();
        await runStep(`Focus ${q}`, 'focus_window', { query: q });
        plan.status = 'completed';
        this.emitPlan(plan);
        return { reply: `Switched focus to ${q}.`, plan };
      }

      // Volume
      const volMatch = lower.match(/(?:volume|sound)\s+(?:to\s+)?(\d{1,3})/);
      if (volMatch) {
        const level = Math.max(0, Math.min(100, Number(volMatch[1])));
        await runStep(`Set volume to ${level}%`, 'set_volume', { level });
        plan.status = 'completed';
        this.emitPlan(plan);
        return { reply: `Master volume set to ${level}%.`, plan };
      }
      if (lower === 'mute' || lower.includes('mute audio')) {
        await runStep('Mute audio', 'set_volume', { muted: true });
        plan.status = 'completed';
        this.emitPlan(plan);
        return { reply: 'Audio muted.', plan };
      }
      if (lower === 'unmute' || lower.includes('unmute audio')) {
        await runStep('Unmute audio', 'set_volume', { muted: false });
        plan.status = 'completed';
        this.emitPlan(plan);
        return { reply: 'Audio unmuted.', plan };
      }

      // Screen Vision explicit capture
      if (lower.includes('screenshot') || lower.includes('see my screen') || lower.includes('analyze my screen') || lower.includes('what is on my screen')) {
        const cap = (await runStep('Capture screen (explicit request)', 'capture_screen', { mode: 'full' })) as {
          width: number;
          height: number;
          base64Png: string;
        };
        const windows = (await runStep('Inspect open windows', 'list_windows', {})) as Array<{ title: string; processName: string; isForeground: boolean }>;
        const fg = windows.find((w) => w.isForeground);
        plan.status = 'completed';
        this.emitPlan(plan);
        return {
          reply: `Captured ${cap.width}×${cap.height} screenshot. Active window: ${fg ? `${fg.title} (${fg.processName})` : 'Desktop'}. Add an AI provider key (OpenAI, Gemini, or Anthropic) in Settings for full multimodal visual analysis of on-screen text and UI errors.`,
          plan,
          screenshotPreview: `data:image/png;base64,${cap.base64Png}`,
        };
      }

      // Weather
      const wxMatch = lower.match(/weather(?:\s+in)?\s+([a-zA-Z\s]+)$/);
      if (wxMatch) {
        const city = wxMatch[1].trim();
        const w = (await runStep(`Fetch weather for ${city}`, 'get_weather', { city })) as {
          location: string;
          temperatureC: number;
          condition: string;
          humidityPercent: number;
          windKmh: number;
        };
        plan.status = 'completed';
        this.emitPlan(plan);
        return { reply: `Weather in ${w.location}: ${w.temperatureC}°C, ${w.condition}, humidity ${w.humidityPercent}%, wind ${w.windKmh} km/h.`, plan };
      }

      // Daily briefing
      if (lower.includes('briefing')) {
        const b = (await runStep('Compile daily briefing', 'get_daily_briefing', {})) as {
          greeting: string;
          date: string;
          weather: string;
          pendingReminders: Array<{ title: string }>;
          systemSummary: string;
        };
        plan.status = 'completed';
        this.emitPlan(plan);
        return {
          reply: `${b.greeting} Today is ${b.date}.\n• Weather: ${b.weather}\n• Pending Reminders: ${b.pendingReminders.length}\n• System: ${b.systemSummary}`,
          plan,
        };
      }

      // Reminder
      const remMatch = lower.match(/remind me (?:in (\d+) minutes? )?to (.+)/);
      if (remMatch) {
        const mins = remMatch[1] ? Number(remMatch[1]) : 10;
        const title = remMatch[2].trim();
        await runStep(`Create reminder: ${title}`, 'add_reminder', { title, minutesFromNow: mins });
        plan.status = 'completed';
        this.emitPlan(plan);
        return { reply: `Reminder scheduled in ${mins} minute(s): "${title}".`, plan };
      }

      // Search files
      const fileMatch = lower.match(/(?:find|search)\s+files?\s+(?:for|named)?\s*(.+)/);
      if (fileMatch) {
        const q = fileMatch[1].trim();
        const files = (await runStep(`Search files for "${q}"`, 'search_files', { query: q })) as Array<{ name: string; path: string }>;
        plan.status = 'completed';
        this.emitPlan(plan);
        return {
          reply: files.length > 0 ? `Found ${files.length} file(s):\n` + files.slice(0, 10).map((f) => `• ${f.path}`).join('\n') : `No files found matching "${q}".`,
          plan,
        };
      }

      // Web search
      const searchMatch = lower.match(/^(?:search|google|look up)\s+(.+)$/);
      if (searchMatch) {
        const q = searchMatch[1].trim();
        const results = (await runStep(`Web search: ${q}`, 'web_search', { query: q, limit: 5 })) as Array<{ title: string; url: string; snippet: string }>;
        plan.status = 'completed';
        this.emitPlan(plan);
        return {
          reply: results.length > 0 ? results.map((r, i) => `${i + 1}. ${r.title}\n   ${r.snippet}\n   ${r.url}`).join('\n\n') : `No search results returned for "${q}".`,
          plan,
        };
      }

      // List open windows
      if (lower.includes('open windows') || lower.includes('running apps')) {
        const wins = (await runStep('List open windows', 'list_windows', {})) as Array<{ title: string; processName: string }>;
        plan.status = 'completed';
        this.emitPlan(plan);
        return { reply: wins.slice(0, 15).map((w) => `• ${w.title} (${w.processName})`).join('\n'), plan };
      }

      return {
        reply:
          'Bumble Bee Local Command Engine is ready. To unlock full natural-language reasoning, coding assistance, and multimodal Screen Vision, add an OpenAI, Google Gemini, Anthropic, OpenRouter, or local Ollama model in **Settings → AI Brain**.\n\nTry built-in commands right now:\n• "Open Chrome"\n• "Research best laptops for engineering students and prepare a report in Word"\n• "Set volume to 50"\n• "Daily briefing"\n• "Weather in Mumbai"\n• "Remind me in 5 minutes to stretch"',
      };
    } catch (err) {
      return { reply: `Action could not be completed: ${err instanceof Error ? err.message : String(err)}`, plan };
    }
  }
}

