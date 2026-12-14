export type AssistantState =
  | 'idle'
  | 'listening'
  | 'verifying'
  | 'thinking'
  | 'speaking'
  | 'executing'
  | 'vision_active'
  | 'emergency_stop';

export type PermissionKey =
  | 'microphone'
  | 'screen_vision'
  | 'mouse_keyboard'
  | 'window_control'
  | 'file_system'
  | 'browser_automation'
  | 'office_documents'
  | 'system_settings'
  | 'web_network'
  | 'email_messaging';

export type PermissionMap = Record<PermissionKey, boolean>;

export type LLMProviderId =
  | 'openai'
  | 'gemini'
  | 'anthropic'
  | 'openrouter'
  | 'ollama';

export interface LLMConfig {
  provider: LLMProviderId;
  model: string;
  baseUrl?: string;
  hasApiKey: boolean;
  temperature: number;
}

export interface VoiceConfig {
  wakeWordEnabled: boolean;
  wakePhrase: string;
  speakerVerificationRequired: boolean;
  verificationThreshold: number;
  ttsEnabled: boolean;
  ttsVoice: string;
  ttsRate: number;
  sttLanguage: string;
  micMuted: boolean;
}

export interface VoiceProfileStatus {
  enrolled: boolean;
  profileName: string;
  sampleCount: number;
  enrolledAt?: string;
  engineBackend: string;
  pythonConnected: boolean;
}

export interface VoiceVerificationResult {
  verified: boolean;
  score: number;
  threshold: number;
  speaker: string;
  reason: string;
  timestamp: string;
}

export interface PlanStep {
  id: string;
  title: string;
  tool?: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'awaiting_confirmation' | 'skipped';
  detail?: string;
  error?: string;
  startedAt?: string;
  completedAt?: string;
}

export interface TaskPlan {
  id: string;
  goal: string;
  status: 'planning' | 'running' | 'paused_confirmation' | 'completed' | 'failed' | 'aborted';
  steps: PlanStep[];
  createdAt: string;
  updatedAt: string;
}

export interface ConfirmationRequest {
  id: string;
  toolName: string;
  title: string;
  description: string;
  riskLevel: 'medium' | 'high';
  paramsSummary: Record<string, unknown>;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  source: 'text' | 'voice';
  speakerVerified?: boolean;
  verificationScore?: number;
  planId?: string;
  screenshotPreview?: string;
  timestamp: string;
}

export interface ActivityLogEntry {
  id: string;
  category: 'system' | 'voice' | 'tool' | 'security' | 'vision' | 'browser' | 'error';
  level: 'info' | 'warn' | 'error' | 'success';
  title: string;
  detail: string;
  timestamp: string;
}

export interface MemoryItem {
  id: string;
  key: string;
  value: string;
  category: 'preference' | 'fact' | 'contact' | 'workflow';
  source: 'user' | 'assistant';
  createdAt: string;
  updatedAt: string;
}

export interface ReminderItem {
  id: string;
  title: string;
  dueAt: string;
  completed: boolean;
  notified: boolean;
  priority: 'low' | 'normal' | 'high';
  createdAt: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  startAt: string;
  endAt: string;
  location: string;
  description: string;
  createdAt: string;
}

export interface NoteItem {
  id: string;
  title: string;
  content: string;
  tags: string[];
  filePath?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WindowInfo {
  hwnd: string;
  pid: number;
  processName: string;
  title: string;
  isMinimized: boolean;
  isForeground: boolean;
  bounds: { x: number; y: number; width: number; height: number };
}

export interface UIElementInfo {
  name: string;
  automationId: string;
  controlType: string;
  className: string;
  isEnabled: boolean;
  bounds: { x: number; y: number; width: number; height: number };
}

export interface SystemTelemetry {
  cpuPercent: number;
  memoryUsedGb: number;
  memoryTotalGb: number;
  memoryPercent: number;
  diskUsedGb: number;
  diskTotalGb: number;
  diskPercent: number;
  batteryPercent: number | null;
  batteryCharging: boolean | null;
  uptimeSeconds: number;
  hostname: string;
  osVersion: string;
  activeWindowTitle: string;
  activeProcessName: string;
  volumePercent: number;
  isMuted: boolean;
  timestamp: string;
}

export interface AppIndicators {
  state: AssistantState;
  micActive: boolean;
  micMuted: boolean;
  voiceVerified: boolean | null;
  lastVoiceScore: number | null;
  screenVisionActive: boolean;
  automationActive: boolean;
  emergencyStopped: boolean;
  audioLevel: number;
}

export interface ToolRegistryMetadata {
  name: string;
  category: string;
  description: string;
  permissionKey: PermissionKey;
  requiresConfirmation: boolean;
}

export type WsEvent =
  | { type: 'indicators'; payload: AppIndicators }
  | { type: 'telemetry'; payload: SystemTelemetry }
  | { type: 'chat:message'; payload: ChatMessage }
  | { type: 'chat:stream'; payload: { id: string; delta: string; done: boolean } }
  | { type: 'task:plan'; payload: TaskPlan }
  | { type: 'confirmation:request'; payload: ConfirmationRequest }
  | { type: 'confirmation:resolved'; payload: { id: string; approved: boolean } }
  | { type: 'activity:log'; payload: ActivityLogEntry }
  | { type: 'voice:status'; payload: VoiceProfileStatus }
  | { type: 'voice:transcript'; payload: { text: string; isFinal: boolean; verified: boolean; score: number; wakeDetected: boolean } }
  | { type: 'voice:level'; payload: { level: number } }
  | { type: 'reminder:fired'; payload: ReminderItem }
  | { type: 'permissions:updated'; payload: PermissionMap };

