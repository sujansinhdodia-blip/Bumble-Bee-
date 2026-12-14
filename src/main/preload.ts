import { contextBridge, ipcRenderer } from 'electron';
import type {
  AssistantState,
  CalendarEvent,
  LLMConfig,
  MemoryItem,
  PermissionKey,
  ReminderItem,
  VoiceConfig,
  WsEvent,
} from '../shared/types';

export const bumbleBeeAPI = {
  // Window chrome
  windowControl: (action: 'minimize' | 'maximize' | 'close') => ipcRenderer.invoke('window:control', action),

  // Core status & indicators
  getBootstrapState: () => ipcRenderer.invoke('app:bootstrap'),
  emergencyStop: () => ipcRenderer.invoke('app:emergency-stop'),
  clearEmergencyStop: () => ipcRenderer.invoke('app:clear-emergency-stop'),
  setState: (state: AssistantState) => ipcRenderer.invoke('app:set-state', state),

  // Chat & AI Execution
  sendTextCommand: (text: string) => ipcRenderer.invoke('ai:send-text', text),
  clearMessages: () => ipcRenderer.invoke('ai:clear-messages'),
  resolveConfirmation: (id: string, approved: boolean) => ipcRenderer.invoke('confirm:resolve', { id, approved }),
  getToolRegistry: () => ipcRenderer.invoke('tools:list'),

  // Voice & Speaker Verification
  getVoiceStatus: () => ipcRenderer.invoke('voice:status'),
  getVoiceConfig: () => ipcRenderer.invoke('voice:get-config'),
  updateVoiceConfig: (patch: Partial<VoiceConfig>) => ipcRenderer.invoke('voice:update-config', patch),
  enrollVoiceSample: (pcm16Base64: string, profileName?: string) =>
    ipcRenderer.invoke('voice:enroll-sample', { pcm16Base64, profileName }),
  clearVoiceEnrollment: () => ipcRenderer.invoke('voice:clear-enrollment'),
  verifyVoiceSample: (pcm16Base64: string) => ipcRenderer.invoke('voice:verify-sample', { pcm16Base64 }),
  processVoiceUtterance: (pcm16Base64: string, options: { manual?: boolean; transcriptHint?: string }) =>
    ipcRenderer.invoke('voice:process-utterance', { pcm16Base64, ...options }),
  synthesizeSpeech: (text: string) => ipcRenderer.invoke('voice:tts', text),
  stopSpeech: () => ipcRenderer.invoke('voice:stop-tts'),
  setMicMuted: (muted: boolean) => ipcRenderer.invoke('voice:set-mic-muted', muted),

  // Screen Vision & Apps
  captureScreenExplicit: (mode: 'full' | 'active_window' = 'full') => ipcRenderer.invoke('vision:capture', mode),
  launchQuickApp: (target: string) => ipcRenderer.invoke('app:launch', target),
  listWindows: () => ipcRenderer.invoke('windows:list'),
  focusWindow: (query: string) => ipcRenderer.invoke('windows:focus', query),
  windowAction: (action: 'minimize' | 'maximize' | 'restore' | 'close', query: string) =>
    ipcRenderer.invoke('windows:action', { action, query }),
  setVolume: (level?: number, muted?: boolean) => ipcRenderer.invoke('system:set-volume', { level, muted }),

  // Permissions & LLM Settings
  getPermissions: () => ipcRenderer.invoke('permissions:get'),
  setPermission: (key: PermissionKey, granted: boolean) => ipcRenderer.invoke('permissions:set', { key, granted }),
  getLlmConfig: () => ipcRenderer.invoke('llm:get-config'),
  updateLlmConfig: (patch: Partial<LLMConfig> & { apiKey?: string }) => ipcRenderer.invoke('llm:update-config', patch),

  // Memories, Reminders, Calendar, Notes, Briefing
  listMemories: (query?: string) => ipcRenderer.invoke('memory:list', query),
  upsertMemory: (key: string, value: string, category: MemoryItem['category']) =>
    ipcRenderer.invoke('memory:upsert', { key, value, category }),
  deleteMemory: (id: string) => ipcRenderer.invoke('memory:delete', id),

  listReminders: () => ipcRenderer.invoke('reminders:list'),
  addReminder: (title: string, dueAt: string, priority: ReminderItem['priority']) =>
    ipcRenderer.invoke('reminders:add', { title, dueAt, priority }),
  toggleReminder: (id: string, completed: boolean) => ipcRenderer.invoke('reminders:toggle', { id, completed }),
  deleteReminder: (id: string) => ipcRenderer.invoke('reminders:delete', id),

  listEvents: () => ipcRenderer.invoke('calendar:list'),
  addEvent: (ev: Omit<CalendarEvent, 'id' | 'createdAt'>) => ipcRenderer.invoke('calendar:add', ev),
  deleteEvent: (id: string) => ipcRenderer.invoke('calendar:delete', id),
  exportCalendarIcs: () => ipcRenderer.invoke('calendar:export-ics'),

  listNotes: () => ipcRenderer.invoke('notes:list'),
  saveNote: (title: string, content: string, tags: string[], id?: string) =>
    ipcRenderer.invoke('notes:save', { title, content, tags, id }),
  deleteNote: (id: string) => ipcRenderer.invoke('notes:delete', id),
  createWordDocFromNote: (title: string, content: string) => ipcRenderer.invoke('notes:to-word', { title, content }),

  getDailyBriefing: (city?: string) => ipcRenderer.invoke('assistant:briefing', city),

  // Real-time event listener
  onEvent: (handler: (event: WsEvent) => void) => {
    const wrapped = (_evt: unknown, data: WsEvent) => handler(data);
    ipcRenderer.on('bumblebee:event', wrapped);
    return () => {
      ipcRenderer.removeListener('bumblebee:event', wrapped);
    };
  },
};

contextBridge.exposeInMainWorld('bumbleBee', bumbleBeeAPI);
