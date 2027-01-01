export type NavPage =
  | 'chat'
  | 'dashboard'
  | 'daily'
  | 'tasks'
  | 'plans'
  | 'reminders'
  | 'dependencies'
  | 'documents'
  | 'drafts'
  | 'calendar'
  | 'activity'
  | 'settings'
  | 'profile';

export type Priority = 'low' | 'medium' | 'high';
export type ReviewStatus = 'pending' | 'confirmed' | 'rejected';
export type RepeatCadence = 'none' | 'daily' | 'weekdays' | 'weekly';
export type PlanScope = 'daily' | 'weekly' | 'project';
export type OperatingMode = 'normal' | 'agent';
export type LanguageCode = 'en' | 'ta' | 'hi';

export type AgentName =
  | 'Planner'
  | 'Research'
  | 'Scheduler'
  | 'Communication'
  | 'Memory'
  | 'Verification';

export interface Attachment {
  id: string;
  name: string;
  size: number;
  type: string;
  textPreview?: string;
}

export interface TaskItem {
  id: string;
  title: string;
  notes?: string;
  dueDate?: string; // YYYY-MM-DD
  dueTime?: string; // HH:mm
  durationMinutes?: number;
  priority: Priority;
  category: string;
  completed: boolean;
  completedAt?: string;
  repeat?: RepeatCadence;
  reviewStatus: ReviewStatus;
  blockerReason?: string;
  conversationId?: string;
  messageId?: string;
  sourceLabel?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TaskDependency {
  id: string;
  taskId: string; // dependent task
  dependsOnTaskId: string; // prerequisite task
  kind: 'explicit' | 'user_confirmed' | 'verified_rule';
  sourceUrl?: string;
  verifiedAt?: string;
  jurisdiction?: string;
  createdAt: string;
}

export interface VerifiedRule {
  id: string;
  ruleKey: string;
  jurisdiction: string;
  title: string;
  chain: string[];
  sourceUrl: string;
  verifiedAt: string;
  notes: string;
}

export interface PlanBlock {
  id: string;
  time: string;
  duration: string;
  title: string;
  notes?: string;
  done: boolean;
}

export interface Plan {
  id: string;
  title: string;
  summary: string;
  scope: PlanScope;
  dateLabel: string;
  blocks: PlanBlock[];
  reviewStatus: ReviewStatus;
  conversationId?: string;
  messageId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Reminder {
  id: string;
  title: string;
  notes?: string;
  date: string;
  time: string;
  repeat: RepeatCadence;
  done: boolean;
  reviewStatus: ReviewStatus;
  conversationId?: string;
  messageId?: string;
  createdAt: string;
  updatedAt: string;
}

export type MemoryCategory =
  | 'preferences'
  | 'contacts'
  | 'recurring_tasks'
  | 'preferred_languages'
  | 'timezone'
  | 'work_routines'
  | 'long_term_goals';

export interface MemoryItem {
  id: string;
  category: MemoryCategory;
  label: string;
  content: string;
  consentGiven: boolean;
  source: string;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentRecord {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  docType: string;
  ocrStatus: 'extracted' | 'partial_pdf' | 'needs_ocr_provider';
  ocrNote: string;
  extractedDates: string[];
  expiryDate?: string;
  actionItems: string[];
  missingChecklist: string[];
  linkedTaskId?: string;
  contentRetained: boolean;
  textSnippet?: string;
  summary: string;
  verified: boolean;
  createdAt: string;
}

export interface MessageDraft {
  id: string;
  channel: 'email' | 'whatsapp' | 'followup' | 'appointment';
  language: LanguageCode;
  tone: 'professional' | 'friendly' | 'concise' | 'formal';
  lengthMode: 'short' | 'detailed';
  recipient: string;
  subject?: string;
  body: string;
  status: 'draft' | 'approved_to_copy' | 'rejected';
  sourceTaskId?: string;
  createdAt: string;
}

export interface AgentStepLog {
  id: string;
  agent: AgentName;
  action: string;
  tool?: string;
  status: 'completed' | 'waiting_approval' | 'warning' | 'failed';
  detail: string;
  timestamp: string;
}

export interface VerifiedSourceRef {
  title: string;
  jurisdiction: string;
  sourceUrl: string;
  verifiedAt: string;
  notes: string;
}

export interface AgentRun {
  id: string;
  conversationId?: string;
  objective: string;
  mode: OperatingMode;
  status: 'completed' | 'waiting_approval' | 'completed_with_warnings' | 'failed';
  currentStep?: string;
  agentsUsed: AgentName[];
  steps: AgentStepLog[];
  reasoningSummary: string[];
  clarifications: string[];
  sources: VerifiedSourceRef[];
  errors: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ApprovalItem {
  id: string;
  runId?: string;
  actionType: 'external_booking' | 'send_message' | 'save_memory' | 'calendar_change' | 'document_action';
  targetSummary: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected';
  decisionNote?: string;
  createdAt: string;
  decidedAt?: string;
}

export interface AppNotification {
  id: string;
  kind: string;
  title: string;
  body: string;
  severity: 'info' | 'warning';
  read: boolean;
  actionPage?: NavPage;
  createdAt: string;
}

export interface NotificationPrefs {
  frequency: 'off' | 'minimal' | 'normal' | 'frequent';
  quietStart: string;
  quietEnd: string;
  dailyBriefing: boolean;
  deadlineWarnings: boolean;
  overdueAlerts: boolean;
  blockerAlerts: boolean;
  weeklySummary: boolean;
}

export interface CalendarEvent {
  id: string;
  externalId?: string;
  provider: 'local' | 'google';
  title: string;
  startIso: string;
  endIso: string;
  status: 'confirmed' | 'proposed';
  taskId?: string;
  createdAt: string;
}

export interface AuditEntry {
  id: string;
  eventType: string;
  actor: string;
  targetType?: string;
  targetId?: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  attachments?: Attachment[];
  viaVoice?: boolean;
  language?: LanguageCode;
  languageLabel?: string;
  extractedTaskIds?: string[];
  extractedPlanId?: string;
  extractedReminderIds?: string[];
  draftIds?: string[];
  documentIds?: string[];
  approvalIds?: string[];
  agentRunId?: string;
}

export interface Conversation {
  id: string;
  title: string;
  mode?: OperatingMode;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface UserProfile {
  name: string;
  email: string;
  role: string;
  location: string;
  timezone: string;
  bio: string;
  workStart: string;
  workEnd: string;
  memberSince: string;
}

export interface GoogleAppPermissions {
  gmail: boolean;
  calendar: boolean;
  youtube: boolean;
}

export interface GoogleConnectionStatus {
  oauthConfigured: boolean;
  configSource: 'env' | 'vault' | null;
  clientIdTail: string | null;
  redirectUri: string;
  connected: boolean;
  googleId: string | null;
  email: string | null;
  name: string | null;
  picture: string | null;
  grantedScopes: string[];
  enabledApps: GoogleAppPermissions;
  effectivePermissions: GoogleAppPermissions;
  needsReconsent: Array<'gmail' | 'calendar' | 'youtube'>;
}

export interface AppSettings {
  theme: 'dark' | 'light';
  compactMessages: boolean;
  enterToSend: boolean;
  operatingMode: OperatingMode;
  autoExtractTasks: boolean;
  autoDetectReminders: boolean;
  defaultPriority: Priority;
  defaultCategory: string;
  voiceLanguage: 'auto' | 'en-US' | 'ta-IN' | 'hi-IN';
  preferredLanguage: 'auto' | LanguageCode;
  voiceConversationMode: boolean;
  speakResponses: boolean;
  confirmVoiceBeforeSend: boolean;
  reminderNotifications: boolean;
  dailyDigest: boolean;
  soundEffects: boolean;
  memoryConsentEnabled: boolean;
  googlePermissions: GoogleAppPermissions;
}

export interface ConfiguredProvider {
  provider: string;
  lastFour: string;
  updatedAt: string;
}

export interface ServerInfo {
  reachable: boolean;
  authenticated: boolean;
  user: { id: string; email: string; name: string } | null;
  googleCalendarOAuthConfigured: boolean;
  envLlmConfigured: boolean;
  configuredProviders: ConfiguredProvider[];
}

export interface AppState {
  version: 2;
  conversations: Conversation[];
  tasks: TaskItem[];
  dependencies: TaskDependency[];
  plans: Plan[];
  reminders: Reminder[];
  memories: MemoryItem[];
  documents: DocumentRecord[];
  drafts: MessageDraft[];
  agentRuns: AgentRun[];
  approvals: ApprovalItem[];
  notifications: AppNotification[];
  notificationPrefs: NotificationPrefs;
  calendarEvents: CalendarEvent[];
  verifiedRules: VerifiedRule[];
  auditLogs: AuditEntry[];
  profile: UserProfile;
  settings: AppSettings;
}
