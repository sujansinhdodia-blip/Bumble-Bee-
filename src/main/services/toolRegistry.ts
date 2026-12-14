import crypto from 'node:crypto';
import { z } from 'zod';
import type {
  ConfirmationRequest,
  PermissionKey,
  ToolRegistryMetadata,
} from '../../shared/types';
import type { AssistantService } from './assistantService';
import type { BrowserAgent } from './browserAgent';
import type { BumbleBeeDatabase } from './db';
import type { DocumentService } from './documentService';
import type { UiaClient } from './uiaClient';
import type { RealtimeHub } from './wsHub';

export interface RegisteredTool {
  name: string;
  category: string;
  description: string;
  permissionKey: PermissionKey;
  requiresConfirmation: boolean | ((args: Record<string, unknown>) => boolean);
  schema: z.ZodTypeAny;
  jsonSchema: Record<string, unknown>;
  execute: (args: Record<string, unknown>) => Promise<unknown>;
}

export interface ExecutionContext {
  isEmergencyStopped: () => boolean;
  setVisionActive: (active: boolean) => void;
  setAutomationActive: (active: boolean) => void;
  requestConfirmation: (req: Omit<ConfirmationRequest, 'id' | 'createdAt'>) => Promise<boolean>;
}

export class ToolRegistry {
  private tools = new Map<string, RegisteredTool>();

  constructor(
    private db: BumbleBeeDatabase,
    private hub: RealtimeHub,
    private uia: UiaClient,
    private browser: BrowserAgent,
    private docs: DocumentService,
    private assistant: AssistantService
  ) {
    this.registerAll();
  }

  private add(tool: RegisteredTool): void {
    this.tools.set(tool.name, tool);
  }

  public listMetadata(): ToolRegistryMetadata[] {
    return Array.from(this.tools.values()).map((t) => ({
      name: t.name,
      category: t.category,
      description: t.description,
      permissionKey: t.permissionKey,
      requiresConfirmation: typeof t.requiresConfirmation === 'boolean' ? t.requiresConfirmation : true,
    }));
  }

  public getOpenAiTools(): Array<{ type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } }> {
    return Array.from(this.tools.values()).map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.jsonSchema,
      },
    }));
  }

  public async execute(name: string, rawArgs: Record<string, unknown>, ctx: ExecutionContext): Promise<unknown> {
    if (ctx.isEmergencyStopped()) {
      throw new Error('Aborted: Emergency Stop is active.');
    }

    const tool = this.tools.get(name);
    if (!tool) {
      throw new Error(`Security policy blocked unknown or unregistered tool: ${name}`);
    }

    const perms = this.db.getPermissions();
    if (!perms[tool.permissionKey]) {
      this.hub.log('security', 'warn', 'Permission Blocked', `Tool '${name}' requires permission '${tool.permissionKey}'.`);
      throw new Error(`Permission '${tool.permissionKey}' is disabled. Enable it in Settings & Privacy to run '${name}'.`);
    }

    const parsed = tool.schema.safeParse(rawArgs ?? {});
    if (!parsed.success) {
      throw new Error(`Invalid arguments for '${name}': ${parsed.error.issues.map((i) => i.message).join('; ')}`);
    }

    const args = parsed.data as Record<string, unknown>;
    const needsConfirm =
      typeof tool.requiresConfirmation === 'function' ? tool.requiresConfirmation(args) : tool.requiresConfirmation;

    if (needsConfirm) {
      const approved = await ctx.requestConfirmation({
        toolName: tool.name,
        title: `Confirm ${tool.name.replace(/_/g, ' ')}`,
        description: `Bumble Bee is requesting confirmation to run '${tool.name}'.`,
        riskLevel: tool.name === 'delete_file' || tool.name === 'lock_workstation' ? 'high' : 'medium',
        paramsSummary: args,
      });
      if (!approved) {
        this.hub.log('security', 'warn', 'Action Denied by User', `User declined '${tool.name}'.`);
        throw new Error(`User declined confirmation for '${tool.name}'.`);
      }
    }

    if (ctx.isEmergencyStopped()) {
      throw new Error('Aborted: Emergency Stop triggered.');
    }

    const isVision = tool.permissionKey === 'screen_vision';
    if (isVision) ctx.setVisionActive(true);
    ctx.setAutomationActive(true);

    try {
      this.hub.log('tool', 'info', `Executing ${tool.name}`, JSON.stringify(args).slice(0, 220));
      const result = await tool.execute(args);
      this.hub.log('tool', 'success', `Completed ${tool.name}`, 'Action succeeded');
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.hub.log('error', 'error', `Tool Failed: ${tool.name}`, msg);
      throw err;
    } finally {
      if (isVision) ctx.setVisionActive(false);
      ctx.setAutomationActive(false);
    }
  }

  private registerAll(): void {
    // --- Applications & Windows ---
    this.add({
      name: 'launch_app',
      category: 'Windows & Apps',
      description: 'Open an installed Windows application (chrome, word, excel, powerpoint, vscode, notepad, whatsapp, explorer, calculator) or open a document path.',
      permissionKey: 'window_control',
      requiresConfirmation: false,
      schema: z.object({ target: z.string().min(1), args: z.string().optional() }),
      jsonSchema: {
        type: 'object',
        properties: {
          target: { type: 'string', description: 'App name (e.g. chrome, word, excel, vscode, notepad, whatsapp) or file path' },
          args: { type: 'string', description: 'Optional arguments' },
        },
        required: ['target'],
      },
      execute: (a) => this.uia.call('launch_app', a),
    });

    this.add({
      name: 'list_windows',
      category: 'Windows & Apps',
      description: 'List all currently open visible application windows with title, process name, and handle.',
      permissionKey: 'window_control',
      requiresConfirmation: false,
      schema: z.object({}),
      jsonSchema: { type: 'object', properties: {} },
      execute: () => this.uia.call('list_windows', {}),
    });

    this.add({
      name: 'focus_window',
      category: 'Windows & Apps',
      description: 'Switch to and bring an open application window to the foreground by title or process name.',
      permissionKey: 'window_control',
      requiresConfirmation: false,
      schema: z.object({ query: z.string().optional(), hwnd: z.string().optional() }),
      jsonSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Partial window title or process name (e.g. Chrome, Word, Code)' },
          hwnd: { type: 'string', description: 'Optional hex window handle' },
        },
      },
      execute: (a) => this.uia.call('focus_window', a),
    });

    this.add({
      name: 'window_action',
      category: 'Windows & Apps',
      description: 'Minimize, maximize, restore, or close a window. Closing requires user confirmation.',
      permissionKey: 'window_control',
      requiresConfirmation: (a) => String(a.action).toLowerCase() === 'close',
      schema: z.object({
        action: z.enum(['minimize', 'maximize', 'restore', 'close']),
        query: z.string().optional(),
        hwnd: z.string().optional(),
      }),
      jsonSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['minimize', 'maximize', 'restore', 'close'] },
          query: { type: 'string' },
          hwnd: { type: 'string' },
        },
        required: ['action'],
      },
      execute: (a) => this.uia.call('window_action', a),
    });

    // --- Windows UI Automation ---
    this.add({
      name: 'inspect_ui',
      category: 'UI Automation',
      description: 'Inspect interactive UI controls (buttons, inputs, tabs, menus) in an application window using Windows UI Automation.',
      permissionKey: 'window_control',
      requiresConfirmation: false,
      schema: z.object({ query: z.string().optional(), hwnd: z.string().optional(), maxElements: z.number().int().min(5).max(120).optional() }),
      jsonSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          hwnd: { type: 'string' },
          maxElements: { type: 'number' },
        },
      },
      execute: (a) => this.uia.call('inspect_ui', a),
    });

    this.add({
      name: 'uia_click',
      category: 'UI Automation',
      description: 'Click or invoke a native Windows UI element by name, automationId, or controlType.',
      permissionKey: 'mouse_keyboard',
      requiresConfirmation: false,
      schema: z.object({
        query: z.string().optional(),
        hwnd: z.string().optional(),
        name: z.string().optional(),
        automationId: z.string().optional(),
        controlType: z.string().optional(),
      }),
      jsonSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          name: { type: 'string' },
          automationId: { type: 'string' },
          controlType: { type: 'string' },
        },
      },
      execute: (a) => this.uia.call('uia_click', a),
    });

    this.add({
      name: 'uia_set_text',
      category: 'UI Automation',
      description: 'Enter text into a specific Windows UI element identified by name or automationId.',
      permissionKey: 'mouse_keyboard',
      requiresConfirmation: false,
      schema: z.object({
        query: z.string().optional(),
        name: z.string().optional(),
        automationId: z.string().optional(),
        text: z.string(),
      }),
      jsonSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          name: { type: 'string' },
          automationId: { type: 'string' },
          text: { type: 'string' },
        },
        required: ['text'],
      },
      execute: (a) => this.uia.call('uia_set_text', a),
    });

    // --- Mouse & Keyboard ---
    this.add({
      name: 'mouse_click',
      category: 'Mouse & Keyboard',
      description: 'Click mouse (left, right, double, middle) optionally at screen coordinates (x, y).',
      permissionKey: 'mouse_keyboard',
      requiresConfirmation: false,
      schema: z.object({
        button: z.enum(['left', 'right', 'double', 'middle']).default('left'),
        x: z.number().int().optional(),
        y: z.number().int().optional(),
      }),
      jsonSchema: {
        type: 'object',
        properties: {
          button: { type: 'string', enum: ['left', 'right', 'double', 'middle'] },
          x: { type: 'number' },
          y: { type: 'number' },
        },
      },
      execute: (a) => this.uia.call('mouse_click', a),
    });

    this.add({
      name: 'mouse_scroll',
      category: 'Mouse & Keyboard',
      description: 'Scroll mouse wheel vertically (negative scrolls down, positive scrolls up).',
      permissionKey: 'mouse_keyboard',
      requiresConfirmation: false,
      schema: z.object({ delta: z.number().int(), x: z.number().int().optional(), y: z.number().int().optional() }),
      jsonSchema: {
        type: 'object',
        properties: { delta: { type: 'number' }, x: { type: 'number' }, y: { type: 'number' } },
        required: ['delta'],
      },
      execute: (a) => this.uia.call('mouse_scroll', a),
    });

    this.add({
      name: 'keyboard_type',
      category: 'Mouse & Keyboard',
      description: 'Type dictated text directly into whichever application is currently focused.',
      permissionKey: 'mouse_keyboard',
      requiresConfirmation: false,
      schema: z.object({ text: z.string(), delayMs: z.number().int().min(0).max(50).optional() }),
      jsonSchema: {
        type: 'object',
        properties: { text: { type: 'string' }, delayMs: { type: 'number' } },
        required: ['text'],
      },
      execute: (a) => this.uia.call('keyboard_type', a),
    });

    this.add({
      name: 'keyboard_shortcut',
      category: 'Mouse & Keyboard',
      description: 'Send a keyboard shortcut chord such as ["ctrl","c"], ["ctrl","v"], ["ctrl","s"], ["alt","tab"].',
      permissionKey: 'mouse_keyboard',
      requiresConfirmation: false,
      schema: z.object({ keys: z.array(z.string()).min(1).max(4) }),
      jsonSchema: {
        type: 'object',
        properties: { keys: { type: 'array', items: { type: 'string' } } },
        required: ['keys'],
      },
      execute: (a) => this.uia.call('keyboard_shortcut', a),
    });

    // --- Screen Vision (Explicit Only) ---
    this.add({
      name: 'capture_screen',
      category: 'Screen Vision',
      description: 'Explicitly capture the full screen or active window for Screen Vision inspection (never used secretly).',
      permissionKey: 'screen_vision',
      requiresConfirmation: false,
      schema: z.object({ mode: z.enum(['full', 'active_window']).default('full') }),
      jsonSchema: {
        type: 'object',
        properties: { mode: { type: 'string', enum: ['full', 'active_window'] } },
      },
      execute: (a) => this.uia.call('capture_screen', a),
    });

    // --- Browser & Web Research ---
    this.add({
      name: 'browser_open_url',
      category: 'Browser & Web',
      description: 'Open Chrome/Edge via Playwright and navigate to a URL, returning the page title and text preview.',
      permissionKey: 'browser_automation',
      requiresConfirmation: false,
      schema: z.object({ url: z.string().min(1), headless: z.boolean().optional() }),
      jsonSchema: {
        type: 'object',
        properties: { url: { type: 'string' }, headless: { type: 'boolean' } },
        required: ['url'],
      },
      execute: (a) => this.browser.openUrl(String(a.url), Boolean(a.headless)),
    });

    this.add({
      name: 'web_search',
      category: 'Browser & Web',
      description: 'Search the internet for information and return top structured search results.',
      permissionKey: 'web_network',
      requiresConfirmation: false,
      schema: z.object({ query: z.string().min(1), limit: z.number().int().min(1).max(10).optional(), openVisible: z.boolean().optional() }),
      jsonSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          limit: { type: 'number' },
          openVisible: { type: 'boolean' },
        },
        required: ['query'],
      },
      execute: (a) => this.browser.searchWeb(String(a.query), Number(a.limit || 6), a.openVisible !== false),
    });

    this.add({
      name: 'web_fetch_page',
      category: 'Browser & Web',
      description: 'Fetch and extract clean readable text from a web URL for research and summarization.',
      permissionKey: 'web_network',
      requiresConfirmation: false,
      schema: z.object({ url: z.string().url() }),
      jsonSchema: {
        type: 'object',
        properties: { url: { type: 'string' } },
        required: ['url'],
      },
      execute: (a) => this.browser.fetchReadablePage(String(a.url)),
    });

    this.add({
      name: 'browser_click',
      category: 'Browser & Web',
      description: 'Click an element or link on the active Playwright browser page.',
      permissionKey: 'browser_automation',
      requiresConfirmation: false,
      schema: z.object({ selectorOrText: z.string().min(1) }),
      jsonSchema: { type: 'object', properties: { selectorOrText: { type: 'string' } }, required: ['selectorOrText'] },
      execute: (a) => this.browser.clickElement(String(a.selectorOrText)),
    });

    this.add({
      name: 'browser_fill',
      category: 'Browser & Web',
      description: 'Fill a form field in the active Playwright browser page.',
      permissionKey: 'browser_automation',
      requiresConfirmation: false,
      schema: z.object({ selector: z.string().min(1), value: z.string() }),
      jsonSchema: {
        type: 'object',
        properties: { selector: { type: 'string' }, value: { type: 'string' } },
        required: ['selector', 'value'],
      },
      execute: (a) => this.browser.fillInput(String(a.selector), String(a.value)),
    });

    this.add({
      name: 'browser_submit_form',
      category: 'Browser & Web',
      description: 'Submit a web form in the active browser page. Always requires user confirmation.',
      permissionKey: 'browser_automation',
      requiresConfirmation: true,
      schema: z.object({ selector: z.string().optional() }),
      jsonSchema: { type: 'object', properties: { selector: { type: 'string' } } },
      execute: (a) => this.browser.submitForm(a.selector ? String(a.selector) : undefined),
    });

    // --- Files & Office Documents ---
    this.add({
      name: 'create_word_report',
      category: 'Office & Files',
      description: 'Generate a formatted Microsoft Word (.docx) report with sections, bullet lists, and optional comparison table, and open it in Word.',
      permissionKey: 'office_documents',
      requiresConfirmation: false,
      schema: z.object({
        title: z.string().min(1),
        subtitle: z.string().optional(),
        fileName: z.string().optional(),
        openAfter: z.boolean().default(true),
        sections: z.array(
          z.object({
            heading: z.string(),
            paragraphs: z.array(z.string()).optional(),
            bullets: z.array(z.string()).optional(),
          })
        ),
        comparisonTable: z
          .object({
            headers: z.array(z.string()),
            rows: z.array(z.array(z.string())),
          })
          .optional(),
      }),
      jsonSchema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          subtitle: { type: 'string' },
          fileName: { type: 'string' },
          openAfter: { type: 'boolean' },
          sections: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                heading: { type: 'string' },
                paragraphs: { type: 'array', items: { type: 'string' } },
                bullets: { type: 'array', items: { type: 'string' } },
              },
              required: ['heading'],
            },
          },
          comparisonTable: {
            type: 'object',
            properties: {
              headers: { type: 'array', items: { type: 'string' } },
              rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
            },
          },
        },
        required: ['title', 'sections'],
      },
      execute: async (a) => {
        const res = await this.docs.createWordReport(a as never);
        if (a.openAfter !== false) {
          await this.uia.call('launch_app', { target: res.filePath }).catch(() => {});
        }
        return res;
      },
    });

    this.add({
      name: 'office_word_insert',
      category: 'Office & Files',
      description: 'Insert text directly into the currently open Microsoft Word document or specified .docx file.',
      permissionKey: 'office_documents',
      requiresConfirmation: false,
      schema: z.object({ text: z.string().min(1), filePath: z.string().optional() }),
      jsonSchema: {
        type: 'object',
        properties: { text: { type: 'string' }, filePath: { type: 'string' } },
        required: ['text'],
      },
      execute: (a) => this.uia.call('office_word_insert', a),
    });

    this.add({
      name: 'create_file',
      category: 'Office & Files',
      description: 'Create or update a text, markdown, CSV, or code file on the user file system.',
      permissionKey: 'file_system',
      requiresConfirmation: false,
      schema: z.object({ path: z.string().min(1), content: z.string() }),
      jsonSchema: {
        type: 'object',
        properties: { path: { type: 'string' }, content: { type: 'string' } },
        required: ['path', 'content'],
      },
      execute: async (a) => this.docs.createOrWriteFile(String(a.path), String(a.content)),
    });

    this.add({
      name: 'read_file',
      category: 'Office & Files',
      description: 'Read contents of a text/markdown/code file.',
      permissionKey: 'file_system',
      requiresConfirmation: false,
      schema: z.object({ path: z.string().min(1) }),
      jsonSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
      execute: async (a) => this.docs.readTextFile(String(a.path)),
    });

    this.add({
      name: 'rename_or_move_file',
      category: 'Office & Files',
      description: 'Rename or move a file or folder.',
      permissionKey: 'file_system',
      requiresConfirmation: false,
      schema: z.object({ srcPath: z.string().min(1), destPath: z.string().min(1) }),
      jsonSchema: {
        type: 'object',
        properties: { srcPath: { type: 'string' }, destPath: { type: 'string' } },
        required: ['srcPath', 'destPath'],
      },
      execute: async (a) => this.docs.renameOrMoveFile(String(a.srcPath), String(a.destPath)),
    });

    this.add({
      name: 'delete_file',
      category: 'Office & Files',
      description: 'Delete a file or directory. Always requires explicit user confirmation.',
      permissionKey: 'file_system',
      requiresConfirmation: true,
      schema: z.object({ path: z.string().min(1) }),
      jsonSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
      execute: async (a) => this.docs.deleteFile(String(a.path)),
    });

    this.add({
      name: 'list_directory',
      category: 'Office & Files',
      description: 'List files and folders inside a directory (defaults to Desktop).',
      permissionKey: 'file_system',
      requiresConfirmation: false,
      schema: z.object({ dirPath: z.string().optional() }),
      jsonSchema: { type: 'object', properties: { dirPath: { type: 'string' } } },
      execute: async (a) => this.docs.listDirectory(a.dirPath ? String(a.dirPath) : undefined),
    });

    this.add({
      name: 'search_files',
      category: 'Office & Files',
      description: 'Search files and folders by name inside the user home directory or specified folder.',
      permissionKey: 'file_system',
      requiresConfirmation: false,
      schema: z.object({ query: z.string().min(1), rootDir: z.string().optional() }),
      jsonSchema: {
        type: 'object',
        properties: { query: { type: 'string' }, rootDir: { type: 'string' } },
        required: ['query'],
      },
      execute: async (a) => this.docs.searchFiles(String(a.query), a.rootDir ? String(a.rootDir) : undefined),
    });

    // --- Windows Settings & System ---
    this.add({
      name: 'set_volume',
      category: 'System Settings',
      description: 'Set Windows master audio volume (0 to 100) or mute/unmute audio.',
      permissionKey: 'system_settings',
      requiresConfirmation: false,
      schema: z.object({ level: z.number().int().min(0).max(100).optional(), muted: z.boolean().optional() }),
      jsonSchema: {
        type: 'object',
        properties: { level: { type: 'number' }, muted: { type: 'boolean' } },
      },
      execute: async (a) => {
        if (typeof a.muted === 'boolean') await this.uia.call('set_mute', { muted: a.muted });
        if (typeof a.level === 'number') return this.uia.call('set_volume', { level: a.level });
        return this.uia.call('get_audio_status', {});
      },
    });

    this.add({
      name: 'open_windows_settings',
      category: 'System Settings',
      description: 'Open a specific Windows Settings page (display, sound, network-wifi, bluetooth, batterysaver, privacy, windowsupdate, personalization).',
      permissionKey: 'system_settings',
      requiresConfirmation: false,
      schema: z.object({ page: z.string().min(1) }),
      jsonSchema: { type: 'object', properties: { page: { type: 'string' } }, required: ['page'] },
      execute: (a) => this.uia.call('open_settings', a),
    });

    this.add({
      name: 'lock_workstation',
      category: 'System Settings',
      description: 'Lock the Windows workstation screen. Requires user confirmation.',
      permissionKey: 'system_settings',
      requiresConfirmation: true,
      schema: z.object({}),
      jsonSchema: { type: 'object', properties: {} },
      execute: () => this.uia.call('lock_workstation', {}),
    });

    // --- Personal Assistant: Memory, Reminders, Calendar, Notes, Weather, Email ---
    this.add({
      name: 'save_memory',
      category: 'Personal Assistant',
      description: 'Store a user preference, fact, or contact in local SQLite memory.',
      permissionKey: 'file_system',
      requiresConfirmation: false,
      schema: z.object({
        key: z.string().min(1),
        value: z.string().min(1),
        category: z.enum(['preference', 'fact', 'contact', 'workflow']).default('preference'),
      }),
      jsonSchema: {
        type: 'object',
        properties: {
          key: { type: 'string' },
          value: { type: 'string' },
          category: { type: 'string', enum: ['preference', 'fact', 'contact', 'workflow'] },
        },
        required: ['key', 'value'],
      },
      execute: async (a) => this.db.upsertMemory(String(a.key), String(a.value), (a.category as never) || 'preference', 'assistant'),
    });

    this.add({
      name: 'add_reminder',
      category: 'Personal Assistant',
      description: 'Create a timed reminder for the user.',
      permissionKey: 'system_settings',
      requiresConfirmation: false,
      schema: z.object({
        title: z.string().min(1),
        dueAt: z.string().optional(),
        minutesFromNow: z.number().min(0.1).optional(),
        priority: z.enum(['low', 'normal', 'high']).default('normal'),
      }),
      jsonSchema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          dueAt: { type: 'string', description: 'ISO timestamp' },
          minutesFromNow: { type: 'number', description: 'Alternative: minutes from now' },
          priority: { type: 'string', enum: ['low', 'normal', 'high'] },
        },
        required: ['title'],
      },
      execute: async (a) => {
        const due = a.dueAt
          ? String(a.dueAt)
          : new Date(Date.now() + Number(a.minutesFromNow || 10) * 60000).toISOString();
        return this.db.addReminder(String(a.title), due, (a.priority as never) || 'normal');
      },
    });

    this.add({
      name: 'add_calendar_event',
      category: 'Personal Assistant',
      description: 'Add an event to the local Bumble Bee calendar.',
      permissionKey: 'system_settings',
      requiresConfirmation: false,
      schema: z.object({
        title: z.string().min(1),
        startAt: z.string().min(1),
        endAt: z.string().optional(),
        location: z.string().optional(),
        description: z.string().optional(),
      }),
      jsonSchema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          startAt: { type: 'string' },
          endAt: { type: 'string' },
          location: { type: 'string' },
          description: { type: 'string' },
        },
        required: ['title', 'startAt'],
      },
      execute: async (a) => {
        const start = String(a.startAt);
        const end = a.endAt ? String(a.endAt) : new Date(Date.parse(start) + 3600000).toISOString();
        return this.db.addEvent({
          title: String(a.title),
          startAt: start,
          endAt: end,
          location: String(a.location || ''),
          description: String(a.description || ''),
        });
      },
    });

    this.add({
      name: 'save_note',
      category: 'Personal Assistant',
      description: 'Create and store a structured note in the Bumble Bee Notes vault.',
      permissionKey: 'file_system',
      requiresConfirmation: false,
      schema: z.object({ title: z.string().min(1), content: z.string().min(1), tags: z.array(z.string()).optional() }),
      jsonSchema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          content: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } },
        },
        required: ['title', 'content'],
      },
      execute: async (a) => this.db.saveNote(String(a.title), String(a.content), (a.tags as string[]) || []),
    });

    this.add({
      name: 'get_weather',
      category: 'Personal Assistant',
      description: 'Get real-time weather conditions for a city.',
      permissionKey: 'web_network',
      requiresConfirmation: false,
      schema: z.object({ city: z.string().min(1) }),
      jsonSchema: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] },
      execute: (a) => this.assistant.getWeather(String(a.city)),
    });

    this.add({
      name: 'get_daily_briefing',
      category: 'Personal Assistant',
      description: 'Compile a daily briefing with weather, pending reminders, today calendar events, and system status.',
      permissionKey: 'web_network',
      requiresConfirmation: false,
      schema: z.object({ city: z.string().optional() }),
      jsonSchema: { type: 'object', properties: { city: { type: 'string' } } },
      execute: (a) => this.assistant.buildDailyBriefing(a.city ? String(a.city) : undefined),
    });

    this.add({
      name: 'compose_email',
      category: 'Personal Assistant',
      description: 'Prepare and open an email draft in the default Windows mail app. Requires user confirmation.',
      permissionKey: 'email_messaging',
      requiresConfirmation: true,
      schema: z.object({ to: z.string().min(1), subject: z.string().min(1), body: z.string().min(1) }),
      jsonSchema: {
        type: 'object',
        properties: { to: { type: 'string' }, subject: { type: 'string' }, body: { type: 'string' } },
        required: ['to', 'subject', 'body'],
      },
      execute: (a) => this.assistant.composeEmailDraft(String(a.to), String(a.subject), String(a.body)),
    });

    this.add({
      name: 'send_whatsapp_message',
      category: 'Personal Assistant',
      description: 'Open WhatsApp and prepare/type a message to a contact. Always requires user confirmation before sending.',
      permissionKey: 'email_messaging',
      requiresConfirmation: true,
      schema: z.object({ contact: z.string().min(1), message: z.string().min(1) }),
      jsonSchema: {
        type: 'object',
        properties: { contact: { type: 'string' }, message: { type: 'string' } },
        required: ['contact', 'message'],
      },
      execute: async (a) => {
        await this.uia.call('launch_app', { target: 'whatsapp' });
        await new Promise((r) => setTimeout(r, 1200));
        await this.uia.call('focus_window', { query: 'WhatsApp' }).catch(() => {});
        await this.uia.call('keyboard_shortcut', { keys: ['ctrl', 'f'] });
        await this.uia.call('keyboard_type', { text: String(a.contact), delayMs: 15 });
        await new Promise((r) => setTimeout(r, 700));
        await this.uia.call('keyboard_shortcut', { keys: ['enter'] });
        await new Promise((r) => setTimeout(r, 400));
        await this.uia.call('keyboard_type', { text: String(a.message), delayMs: 8 });
        await this.uia.call('keyboard_shortcut', { keys: ['enter'] });
        return { sentTo: a.contact, message: a.message };
      },
    });
  }
}

export function createPlanStepId(): string {
  return crypto.randomUUID().slice(0, 8);
}

