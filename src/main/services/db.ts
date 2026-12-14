import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
// Node 22.5+ / Electron 35+ built-in SQLite (zero native C++ build tools needed)
import { DatabaseSync } from 'node:sqlite';
import type {
  ActivityLogEntry,
  CalendarEvent,
  ChatMessage,
  MemoryItem,
  NoteItem,
  PermissionMap,
  ReminderItem,
  TaskPlan,
} from '../../shared/types';

export const DEFAULT_PERMISSIONS: PermissionMap = {
  microphone: true,
  screen_vision: false, // Explicit opt-in by default for privacy
  mouse_keyboard: true,
  window_control: true,
  file_system: true,
  browser_automation: true,
  office_documents: true,
  system_settings: true,
  web_network: true,
  email_messaging: true,
};

export class BumbleBeeDatabase {
  private db: DatabaseSync;
  public readonly dbPath: string;

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.dbPath = path.join(dataDir, 'bumblebee.db');
    this.db = new DatabaseSync(this.dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS permissions (
        key TEXT PRIMARY KEY,
        granted INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        category TEXT NOT NULL,
        source TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS reminders (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        due_at TEXT NOT NULL,
        completed INTEGER NOT NULL DEFAULT 0,
        notified INTEGER NOT NULL DEFAULT 0,
        priority TEXT NOT NULL DEFAULT 'normal',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS calendar_events (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        start_at TEXT NOT NULL,
        end_at TEXT NOT NULL,
        location TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        tags TEXT NOT NULL DEFAULT '[]',
        file_path TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        source TEXT NOT NULL,
        speaker_verified INTEGER,
        verification_score REAL,
        plan_id TEXT,
        screenshot_preview TEXT,
        timestamp TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS activity_logs (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL,
        level TEXT NOT NULL,
        title TEXT NOT NULL,
        detail TEXT NOT NULL,
        timestamp TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS task_plans (
        id TEXT PRIMARY KEY,
        goal TEXT NOT NULL,
        status TEXT NOT NULL,
        steps_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    const existingPerms = this.getPermissions();
    for (const [k, v] of Object.entries(DEFAULT_PERMISSIONS)) {
      if (!(k in existingPerms)) {
        this.setPermission(k as keyof PermissionMap, v);
      }
    }
  }

  public getSetting<T>(key: string, fallback: T): T {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value?: string } | undefined;
    if (!row?.value) return fallback;
    try {
      return JSON.parse(row.value) as T;
    } catch {
      return fallback;
    }
  }

  public setSetting(key: string, value: unknown): void {
    this.db
      .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, JSON.stringify(value));
  }

  public getPermissions(): PermissionMap {
    const rows = this.db.prepare('SELECT key, granted FROM permissions').all() as Array<{ key: string; granted: number }>;
    const map: Record<string, boolean> = { ...DEFAULT_PERMISSIONS };
    for (const r of rows) {
      map[r.key] = Boolean(r.granted);
    }
    return map as PermissionMap;
  }

  public setPermission(key: keyof PermissionMap, granted: boolean): PermissionMap {
    this.db
      .prepare('INSERT INTO permissions (key, granted) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET granted = excluded.granted')
      .run(key, granted ? 1 : 0);
    return this.getPermissions();
  }

  // --- Memories ---
  public listMemories(query?: string): MemoryItem[] {
    const rows = query
      ? (this.db
          .prepare('SELECT * FROM memories WHERE key LIKE ? OR value LIKE ? ORDER BY updated_at DESC')
          .all(`%${query}%`, `%${query}%`) as Array<Record<string, unknown>>)
      : (this.db.prepare('SELECT * FROM memories ORDER BY updated_at DESC').all() as Array<Record<string, unknown>>);
    return rows.map((r) => ({
      id: String(r.id),
      key: String(r.key),
      value: String(r.value),
      category: String(r.category) as MemoryItem['category'],
      source: String(r.source) as MemoryItem['source'],
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  public upsertMemory(
    key: string,
    value: string,
    category: MemoryItem['category'] = 'preference',
    source: MemoryItem['source'] = 'assistant'
  ): MemoryItem {
    const now = new Date().toISOString();
    const existing = this.db.prepare('SELECT id, created_at FROM memories WHERE lower(key) = lower(?)').get(key) as
      | { id: string; created_at: string }
      | undefined;

    if (existing) {
      this.db
        .prepare('UPDATE memories SET value = ?, category = ?, source = ?, updated_at = ? WHERE id = ?')
        .run(value, category, source, now, existing.id);
      return { id: existing.id, key, value, category, source, createdAt: existing.created_at, updatedAt: now };
    }

    const id = crypto.randomUUID();
    this.db
      .prepare('INSERT INTO memories (id, key, value, category, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, key, value, category, source, now, now);
    return { id, key, value, category, source, createdAt: now, updatedAt: now };
  }

  public deleteMemory(id: string): boolean {
    const res = this.db.prepare('DELETE FROM memories WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  // --- Reminders ---
  public listReminders(includeCompleted = true): ReminderItem[] {
    const sql = includeCompleted
      ? 'SELECT * FROM reminders ORDER BY completed ASC, due_at ASC'
      : 'SELECT * FROM reminders WHERE completed = 0 ORDER BY due_at ASC';
    const rows = this.db.prepare(sql).all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      dueAt: String(r.due_at),
      completed: Boolean(r.completed),
      notified: Boolean(r.notified),
      priority: String(r.priority) as ReminderItem['priority'],
      createdAt: String(r.created_at),
    }));
  }

  public addReminder(title: string, dueAt: string, priority: ReminderItem['priority'] = 'normal'): ReminderItem {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare('INSERT INTO reminders (id, title, due_at, completed, notified, priority, created_at) VALUES (?, ?, ?, 0, 0, ?, ?)')
      .run(id, title, dueAt, priority, now);
    return { id, title, dueAt, completed: false, notified: false, priority, createdAt: now };
  }

  public toggleReminder(id: string, completed: boolean): void {
    this.db.prepare('UPDATE reminders SET completed = ? WHERE id = ?').run(completed ? 1 : 0, id);
  }

  public markReminderNotified(id: string): void {
    this.db.prepare('UPDATE reminders SET notified = 1 WHERE id = ?').run(id);
  }

  public deleteReminder(id: string): void {
    this.db.prepare('DELETE FROM reminders WHERE id = ?').run(id);
  }

  // --- Calendar ---
  public listEvents(): CalendarEvent[] {
    const rows = this.db.prepare('SELECT * FROM calendar_events ORDER BY start_at ASC').all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      startAt: String(r.start_at),
      endAt: String(r.end_at),
      location: String(r.location ?? ''),
      description: String(r.description ?? ''),
      createdAt: String(r.created_at),
    }));
  }

  public addEvent(input: Omit<CalendarEvent, 'id' | 'createdAt'>): CalendarEvent {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare('INSERT INTO calendar_events (id, title, start_at, end_at, location, description, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, input.title, input.startAt, input.endAt, input.location ?? '', input.description ?? '', now);
    return { id, ...input, createdAt: now };
  }

  public deleteEvent(id: string): void {
    this.db.prepare('DELETE FROM calendar_events WHERE id = ?').run(id);
  }

  // --- Notes ---
  public listNotes(): NoteItem[] {
    const rows = this.db.prepare('SELECT * FROM notes ORDER BY updated_at DESC').all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      content: String(r.content),
      tags: JSON.parse(String(r.tags || '[]')) as string[],
      filePath: r.file_path ? String(r.file_path) : undefined,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  public saveNote(title: string, content: string, tags: string[] = [], filePath?: string, id?: string): NoteItem {
    const now = new Date().toISOString();
    if (id) {
      this.db
        .prepare('UPDATE notes SET title = ?, content = ?, tags = ?, file_path = ?, updated_at = ? WHERE id = ?')
        .run(title, content, JSON.stringify(tags), filePath ?? null, now, id);
      return { id, title, content, tags, filePath, createdAt: now, updatedAt: now };
    }
    const newId = crypto.randomUUID();
    this.db
      .prepare('INSERT INTO notes (id, title, content, tags, file_path, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(newId, title, content, JSON.stringify(tags), filePath ?? null, now, now);
    return { id: newId, title, content, tags, filePath, createdAt: now, updatedAt: now };
  }

  public deleteNote(id: string): void {
    this.db.prepare('DELETE FROM notes WHERE id = ?').run(id);
  }

  // --- Messages ---
  public listMessages(limit = 100): ChatMessage[] {
    const rows = this.db
      .prepare('SELECT * FROM (SELECT * FROM messages ORDER BY timestamp DESC LIMIT ?) ORDER BY timestamp ASC')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      role: String(r.role) as ChatMessage['role'],
      content: String(r.content),
      source: String(r.source) as ChatMessage['source'],
      speakerVerified: r.speaker_verified === null || r.speaker_verified === undefined ? undefined : Boolean(r.speaker_verified),
      verificationScore: r.verification_score === null || r.verification_score === undefined ? undefined : Number(r.verification_score),
      planId: r.plan_id ? String(r.plan_id) : undefined,
      screenshotPreview: r.screenshot_preview ? String(r.screenshot_preview) : undefined,
      timestamp: String(r.timestamp),
    }));
  }

  public addMessage(msg: ChatMessage): void {
    this.db
      .prepare(
        'INSERT INTO messages (id, role, content, source, speaker_verified, verification_score, plan_id, screenshot_preview, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        msg.id,
        msg.role,
        msg.content,
        msg.source,
        msg.speakerVerified === undefined ? null : msg.speakerVerified ? 1 : 0,
        msg.verificationScore ?? null,
        msg.planId ?? null,
        msg.screenshotPreview ?? null,
        msg.timestamp
      );
  }

  public clearMessages(): void {
    this.db.prepare('DELETE FROM messages').run();
  }

  // --- Activity Logs ---
  public addActivityLog(entry: ActivityLogEntry): void {
    this.db
      .prepare('INSERT INTO activity_logs (id, category, level, title, detail, timestamp) VALUES (?, ?, ?, ?, ?, ?)')
      .run(entry.id, entry.category, entry.level, entry.title, entry.detail, entry.timestamp);
  }

  public listActivityLogs(limit = 150): ActivityLogEntry[] {
    const rows = this.db
      .prepare('SELECT * FROM activity_logs ORDER BY timestamp DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      category: String(r.category) as ActivityLogEntry['category'],
      level: String(r.level) as ActivityLogEntry['level'],
      title: String(r.title),
      detail: String(r.detail),
      timestamp: String(r.timestamp),
    }));
  }

  // --- Task Plans ---
  public saveTaskPlan(plan: TaskPlan): void {
    this.db
      .prepare(
        'INSERT INTO task_plans (id, goal, status, steps_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET status = excluded.status, steps_json = excluded.steps_json, updated_at = excluded.updated_at'
      )
      .run(plan.id, plan.goal, plan.status, JSON.stringify(plan.steps), plan.createdAt, plan.updatedAt);
  }

  public listTaskPlans(limit = 20): TaskPlan[] {
    const rows = this.db
      .prepare('SELECT * FROM task_plans ORDER BY updated_at DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      goal: String(r.goal),
      status: String(r.status) as TaskPlan['status'],
      steps: JSON.parse(String(r.steps_json)),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  public close(): void {
    this.db.close();
  }
}

