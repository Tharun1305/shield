import { useState } from 'react';
import {
  ArrowRight,
  Download,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type {
  AppSettings,
  MemoryCategory,
  MemoryItem,
  NotificationPrefs,
  Priority,
  ServerInfo,
} from '../types/wakeel';
import { createId } from '../lib/date';
import { detectSensitiveData } from '../lib/agentLocal';
import { wakeelApi } from '../lib/api';
import { ConfirmSheet } from './MotionPrimitives';
import { GoogleAccountCard } from './GoogleAccountCard';

type SettingsTab = 'general' | 'google' | 'memory' | 'notifications' | 'security';

interface SettingsViewProps {
  settings: AppSettings;
  memories: MemoryItem[];
  notificationPrefs: NotificationPrefs;
  serverInfo: ServerInfo;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onAddMemory: (item: MemoryItem) => void;
  onUpdateMemory: (id: string, patch: Partial<MemoryItem>) => void;
  onDeleteMemory: (id: string) => void;
  onUpdateNotificationPrefs: (patch: Partial<NotificationPrefs>) => void;
  onRunProactiveCheck: () => void;
  onExportData: () => void;
  onResetSampleData: () => void;
  onClearConversations: () => void;
  onOpenProfile: () => void;
  onRefreshServer: () => void;
  onToast: (msg: string) => void;
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3.5">
      <div className="min-w-0">
        <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{label}</div>
        <div className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>{description}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className="relative h-6 w-11 shrink-0 rounded-full border transition-colors"
        style={{
          backgroundColor: checked ? 'var(--btn-primary-bg)' : 'var(--bg-elevated)',
          borderColor: checked ? 'var(--btn-primary-bg)' : 'var(--border-strong)',
        }}
      >
        <span
          className="absolute top-0.5 block h-4.5 w-4.5 rounded-full transition-transform"
          style={{
            backgroundColor: checked ? 'var(--btn-primary-text)' : 'var(--text-secondary)',
            transform: checked ? 'translateX(21px)' : 'translateX(2px)',
          }}
        />
      </button>
    </div>
  );
}

export function SettingsView({
  settings,
  memories,
  notificationPrefs,
  serverInfo,
  onUpdateSettings,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
  onUpdateNotificationPrefs,
  onRunProactiveCheck,
  onExportData,
  onResetSampleData,
  onClearConversations,
  onOpenProfile,
  onRefreshServer,
  onToast,
}: SettingsViewProps) {
  const [tab, setTab] = useState<SettingsTab>('general');
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  // Memory form
  const [memCategory, setMemCategory] = useState<MemoryCategory>('preferences');
  const [memLabel, setMemLabel] = useState('');
  const [memContent, setMemContent] = useState('');
  const [memWarning, setMemWarning] = useState<string | null>(null);

  // Auth form (when server is reachable)
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  // API vault form
  const [keyProvider, setKeyProvider] = useState<'openai' | 'gemini' | 'google_calendar'>('gemini');
  const [keyInput, setKeyInput] = useState('');

  const handleSaveMemory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!memContent.trim()) return;
    const hits = detectSensitiveData(memContent);
    if (hits.length > 0) {
      setMemWarning(`Blocked: detected sensitive data (${hits.join(', ')}). Never store passwords or ID numbers in Memory.`);
      return;
    }
    setMemWarning(null);
    const now = new Date().toISOString();
    onAddMemory({
      id: createId('mem'),
      category: memCategory,
      label: memLabel.trim() || memCategory.replace(/_/g, ' '),
      content: memContent.trim(),
      consentGiven: true,
      source: 'user',
      createdAt: now,
      updatedAt: now,
    });
    setMemLabel('');
    setMemContent('');
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const res =
      authMode === 'register'
        ? await wakeelApi.register({ name: authName, email: authEmail, password: authPassword })
        : await wakeelApi.login({ email: authEmail, password: authPassword });
    if (!res.ok) {
      setAuthError(res.error);
      return;
    }
    setAuthPassword('');
    onToast(authMode === 'register' ? 'Account created & signed in' : 'Signed in');
    onRefreshServer();
  };

  const handleSaveApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyInput.trim()) return;
    const res = await wakeelApi.saveSecret(keyProvider, keyInput.trim());
    if (!res.ok) {
      onToast(res.error);
      return;
    }
    setKeyInput('');
    onToast(`${keyProvider} key encrypted & stored server-side`);
    onRefreshServer();
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8 wakeel-scroll">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              Settings
            </h2>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
              Appearance, multilingual voice, consented memory, proactive checks, and security.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenProfile}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            Edit profile
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto border-b" style={{ borderColor: 'var(--border-subtle)' }}>
          {[
            { id: 'general' as const, label: 'General & Voice' },
            { id: 'google' as const, label: 'Google & Permissions' },
            { id: 'memory' as const, label: `Memory (${memories.length})` },
            { id: 'notifications' as const, label: 'Notifications' },
            { id: 'security' as const, label: 'Security & APIs' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className="relative shrink-0 px-3 py-2.5 text-sm"
              style={{
                color: tab === item.id ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontWeight: tab === item.id ? 500 : 400,
              }}
            >
              {item.label}
              {tab === item.id && (
                <span className="absolute inset-x-0 bottom-0 h-[2px]" style={{ backgroundColor: 'var(--accent)' }} />
              )}
            </button>
          ))}
        </div>

        {tab === 'general' && (
          <div className="space-y-5">
            <section className="rounded-xl border px-5 py-4" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Appearance &amp; chat</h3>
              <div className="mt-2 divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="flex items-center justify-between gap-4 py-3.5">
                  <div>
                    <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Theme</div>
                    <div className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>Default dark neutral theme.</div>
                  </div>
                  <div className="inline-flex rounded-lg border p-0.5" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}>
                    {(['dark', 'light'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => onUpdateSettings({ theme: mode })}
                        className="rounded-md px-3 py-1 text-xs font-medium capitalize"
                        style={{
                          backgroundColor: settings.theme === mode ? 'var(--bg-elevated)' : 'transparent',
                          color: settings.theme === mode ? 'var(--text-primary)' : 'var(--text-secondary)',
                        }}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>
                <ToggleRow label="Compact message spacing" description="Reduce vertical gap between chat bubbles." checked={settings.compactMessages} onChange={(compactMessages) => onUpdateSettings({ compactMessages })} />
                <ToggleRow label="Press Enter to send" description="Use Shift+Enter for newlines." checked={settings.enterToSend} onChange={(enterToSend) => onUpdateSettings({ enterToSend })} />
                <ToggleRow label="Auto-extract tasks" description="Generate task cards from freeform messages." checked={settings.autoExtractTasks} onChange={(autoExtractTasks) => onUpdateSettings({ autoExtractTasks })} />
                <div className="flex flex-wrap items-center justify-between gap-4 py-3.5">
                  <div>
                    <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Default priority</div>
                  </div>
                  <select
                    value={settings.defaultPriority}
                    onChange={(e) => onUpdateSettings({ defaultPriority: e.target.value as Priority })}
                    className="rounded-lg border px-3 py-1.5 text-xs outline-none"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </div>
              </div>
            </section>

            <section className="rounded-xl border px-5 py-4" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Multilingual voice</h3>
              <div className="mt-2 divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="flex flex-wrap items-center justify-between gap-4 py-3.5">
                  <div>
                    <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Dictation locale</div>
                    <div className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>Supports English, Tamil, Hindi, and mixed speech detection.</div>
                  </div>
                  <select
                    value={settings.voiceLanguage}
                    onChange={(e) => onUpdateSettings({ voiceLanguage: e.target.value as AppSettings['voiceLanguage'] })}
                    className="rounded-lg border px-3 py-1.5 text-xs outline-none"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                  >
                    <option value="auto">Auto (follow preferred)</option>
                    <option value="en-US">English (US)</option>
                    <option value="ta-IN">Tamil (India)</option>
                    <option value="hi-IN">Hindi (India)</option>
                  </select>
                </div>
                <ToggleRow label="Review voice transcript before sending" description="Let you inspect/edit dictated text first." checked={settings.confirmVoiceBeforeSend} onChange={(confirmVoiceBeforeSend) => onUpdateSettings({ confirmVoiceBeforeSend })} />
                <ToggleRow label="Speak AI replies aloud (TTS)" description="Use browser SpeechSynthesis for EN / TA / HI responses." checked={settings.speakResponses} onChange={(speakResponses) => onUpdateSettings({ speakResponses })} />
                <ToggleRow label="Voice conversation mode" description="Send dictated turns immediately upon stopping." checked={settings.voiceConversationMode} onChange={(voiceConversationMode) => onUpdateSettings({ voiceConversationMode })} />
              </div>
            </section>
          </div>
        )}

        {tab === 'google' && (
          <GoogleAccountCard
            permissions={settings.googlePermissions}
            serverInfo={serverInfo}
            onChangePermissions={(googlePermissions) => onUpdateSettings({ googlePermissions })}
            onRefreshServer={onRefreshServer}
            onToast={onToast}
          />
        )}

        {tab === 'memory' && (
          <div className="space-y-5">
            <section className="rounded-xl border px-5 py-4" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
              <ToggleRow
                label="Allow SHIELD to use consented memories"
                description="Sensitive identity numbers (passport, Emirates ID, Aadhaar, passwords, cards) are automatically blocked."
                checked={settings.memoryConsentEnabled}
                onChange={(memoryConsentEnabled) => onUpdateSettings({ memoryConsentEnabled })}
              />
            </section>

            <form
              onSubmit={handleSaveMemory}
              className="rounded-xl border p-4 space-y-3"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Add memory</div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <select
                  value={memCategory}
                  onChange={(e) => setMemCategory(e.target.value as MemoryCategory)}
                  className="rounded-lg border px-2.5 py-2 text-xs outline-none"
                  style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                >
                  <option value="preferences">User preference</option>
                  <option value="contacts">Frequent contact</option>
                  <option value="recurring_tasks">Recurring task</option>
                  <option value="preferred_languages">Preferred language</option>
                  <option value="timezone">Timezone</option>
                  <option value="work_routines">Work routine</option>
                  <option value="long_term_goals">Long-term goal</option>
                </select>
                <input
                  type="text"
                  value={memLabel}
                  onChange={(e) => setMemLabel(e.target.value)}
                  placeholder="Short label"
                  className="rounded-lg border px-3 py-2 text-xs outline-none"
                  style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                />
              </div>
              <input
                type="text"
                required
                value={memContent}
                onChange={(e) => setMemContent(e.target.value)}
                placeholder="e.g., Prefers morning deep work and concise email drafts"
                className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
              {memWarning && <p className="text-xs" style={{ color: 'var(--text-primary)' }}>{memWarning}</p>}
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-lg px-3.5 py-1.5 text-xs font-medium"
                  style={{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Save with consent
                </button>
              </div>
            </form>

            <div className="divide-y rounded-xl border" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
              {memories.length === 0 ? (
                <p className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>No memories stored.</p>
              ) : (
                memories.map((m) => (
                  <div key={m.id} className="flex items-start justify-between gap-3 px-4 py-3 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                        {m.label}{' '}
                        <span className="font-normal" style={{ color: 'var(--text-muted)' }}>
                          · {m.category.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="mt-0.5" style={{ color: 'var(--text-secondary)' }}>{m.content}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onUpdateMemory(m.id, { consentGiven: !m.consentGiven })}
                        className="rounded border px-2 py-0.5 text-[11px]"
                        style={{ borderColor: 'var(--border-subtle)', color: m.consentGiven ? 'var(--text-primary)' : 'var(--text-muted)' }}
                      >
                        {m.consentGiven ? 'Active' : 'Paused'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteMemory(m.id)}
                        aria-label={`Delete ${m.label}`}
                        className="rounded p-1 hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === 'notifications' && (
          <section className="rounded-xl border px-5 py-4 space-y-2" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Proactive background checks</h3>
              <button
                type="button"
                onClick={onRunProactiveCheck}
                className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Run check now
              </button>
            </div>
            <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex flex-wrap items-center justify-between gap-4 py-3.5">
                <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Check frequency</div>
                <select
                  value={notificationPrefs.frequency}
                  onChange={(e) => onUpdateNotificationPrefs({ frequency: e.target.value as NotificationPrefs['frequency'] })}
                  className="rounded-lg border px-3 py-1.5 text-xs outline-none"
                  style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                >
                  <option value="off">Off</option>
                  <option value="minimal">Minimal</option>
                  <option value="normal">Normal</option>
                  <option value="frequent">Frequent</option>
                </select>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-4 py-3.5">
                <div>
                  <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Quiet hours</div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>No background alerts inside this window.</div>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <input
                    type="time"
                    value={notificationPrefs.quietStart}
                    onChange={(e) => onUpdateNotificationPrefs({ quietStart: e.target.value })}
                    className="rounded-lg border px-2 py-1 outline-none"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                  />
                  <span style={{ color: 'var(--text-muted)' }}>to</span>
                  <input
                    type="time"
                    value={notificationPrefs.quietEnd}
                    onChange={(e) => onUpdateNotificationPrefs({ quietEnd: e.target.value })}
                    className="rounded-lg border px-2 py-1 outline-none"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                  />
                </div>
              </div>
              <ToggleRow label="Morning daily briefing" description="Summary of open, due-today, and blocked tasks." checked={notificationPrefs.dailyBriefing} onChange={(dailyBriefing) => onUpdateNotificationPrefs({ dailyBriefing })} />
              <ToggleRow label="Upcoming deadline warnings" description="Alert when confirmed tasks are due within 24 hours." checked={notificationPrefs.deadlineWarnings} onChange={(deadlineWarnings) => onUpdateNotificationPrefs({ deadlineWarnings })} />
              <ToggleRow label="Overdue task alerts" description="Notify once per day for overdue tasks." checked={notificationPrefs.overdueAlerts} onChange={(overdueAlerts) => onUpdateNotificationPrefs({ overdueAlerts })} />
              <ToggleRow label="Blocker notifications" description="Alert when prerequisites block downstream tasks." checked={notificationPrefs.blockerAlerts} onChange={(blockerAlerts) => onUpdateNotificationPrefs({ blockerAlerts })} />
              <ToggleRow label="Weekly progress summary" description="Highlight completed vs remaining tasks weekly." checked={notificationPrefs.weeklySummary} onChange={(weeklySummary) => onUpdateNotificationPrefs({ weeklySummary })} />
            </div>
          </section>
        )}

        {tab === 'security' && (
          <div className="space-y-5">
            <GoogleAccountCard
              permissions={settings.googlePermissions}
              serverInfo={serverInfo}
              onChangePermissions={(googlePermissions) => onUpdateSettings({ googlePermissions })}
              onRefreshServer={onRefreshServer}
              onToast={onToast}
              compact
            />
            {/* Server connection & auth status */}
            <section className="rounded-xl border p-5 space-y-3" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  <Lock className="h-4 w-4" />
                  Backend &amp; authentication
                </div>
                <button
                  type="button"
                  onClick={onRefreshServer}
                  className="text-xs hover:underline"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Recheck status
                </button>
              </div>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {serverInfo.reachable
                  ? serverInfo.authenticated
                    ? `Signed in to SHIELD SQLite server as ${serverInfo.user?.email}. Data isolation, audit logs, and encrypted key vault are active.`
                    : 'SHIELD SQLite server is running. Sign in or create an account to enable server-side persistence, rate-limited auth, and encrypted API key storage.'
                  : 'Currently running in Local Browser Mode (demo/offline). Start the backend with `npm run server` to enable SQLite persistence, multi-user authentication, and encrypted API keys.'}
              </p>

              {serverInfo.reachable && serverInfo.authenticated && (
                <button
                  type="button"
                  onClick={async () => {
                    await wakeelApi.logout();
                    onToast('Signed out');
                    onRefreshServer();
                  }}
                  className="rounded-lg border px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                >
                  Sign out
                </button>
              )}

              {serverInfo.reachable && !serverInfo.authenticated && (
                <form onSubmit={handleAuthSubmit} className="space-y-2.5 pt-2">
                  <div className="inline-flex rounded-lg border p-0.5 text-xs" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}>
                    {(['login', 'register'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setAuthMode(m)}
                        className="rounded-md px-3 py-1 capitalize"
                        style={{
                          backgroundColor: authMode === m ? 'var(--bg-elevated)' : 'transparent',
                          color: authMode === m ? 'var(--text-primary)' : 'var(--text-secondary)',
                        }}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {authMode === 'register' && (
                      <input type="text" required value={authName} onChange={(e) => setAuthName(e.target.value)} placeholder="Full name" className="rounded-lg border px-3 py-2 text-xs outline-none" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }} />
                    )}
                    <input type="email" required value={authEmail} onChange={(e) => setAuthEmail(e.target.value)} placeholder="Email" className="rounded-lg border px-3 py-2 text-xs outline-none" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }} />
                    <input type="password" required minLength={8} value={authPassword} onChange={(e) => setAuthPassword(e.target.value)} placeholder="Password (8+ chars)" className="rounded-lg border px-3 py-2 text-xs outline-none" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }} />
                  </div>
                  {authError && <p className="text-xs" style={{ color: 'var(--text-primary)' }}>{authError}</p>}
                  <button type="submit" className="rounded-lg px-4 py-1.5 text-xs font-medium" style={{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }}>
                    {authMode === 'register' ? 'Create account' : 'Sign in'}
                  </button>
                </form>
              )}
            </section>

            {/* Encrypted API key vault (server-only!) */}
            {serverInfo.reachable && serverInfo.authenticated && (
              <section className="rounded-xl border p-5 space-y-3" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
                <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Encrypted API key vault</h3>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Keys are encrypted with AES-256-GCM on the server and never returned to the browser.
                </p>
                <form onSubmit={handleSaveApiKey} className="flex flex-wrap gap-2">
                  <select value={keyProvider} onChange={(e) => setKeyProvider(e.target.value as typeof keyProvider)} className="rounded-lg border px-2.5 py-2 text-xs outline-none" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}>
                    <option value="gemini">Gemini API Key</option>
                    <option value="openai">OpenAI API Key</option>
                    <option value="google_calendar">Google Calendar Token</option>
                  </select>
                  <input type="password" value={keyInput} onChange={(e) => setKeyInput(e.target.value)} placeholder="Paste key (stored encrypted)" className="min-w-[180px] flex-1 rounded-lg border px-3 py-2 text-xs outline-none" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }} />
                  <button type="submit" className="rounded-lg px-3.5 py-2 text-xs font-medium" style={{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }}>
                    Save key
                  </button>
                </form>
              </section>
            )}

            {/* Data export / reset / clear */}
            <section className="rounded-xl border p-5 space-y-3" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Data export &amp; deletion</h3>
              <div className="flex flex-wrap items-center gap-2.5">
                <button type="button" onClick={onExportData} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium hover:bg-[var(--bg-hover)]" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}>
                  <Download className="h-3.5 w-3.5" />
                  Export JSON
                </button>
                <button type="button" onClick={() => setConfirmReset(true)} className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border px-4 text-xs font-medium hover:bg-[var(--bg-hover)]" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset sample data
                </button>
                <button type="button" onClick={() => setConfirmClear(true)} className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border px-4 text-xs font-medium hover:bg-[var(--bg-hover)]" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear conversations
                </button>
              </div>
            </section>
          </div>
        )}
      </div>

      <ConfirmSheet
        open={confirmReset}
        title="Reset to sample data?"
        description="This restores SHIELD's default conversations, tasks, plans, and reminders in this local workspace."
        confirmLabel="Reset workspace"
        onConfirm={onResetSampleData}
        onCancel={() => setConfirmReset(false)}
      />

      <ConfirmSheet
        open={confirmClear}
        title="Clear all conversations?"
        description="Confirmed tasks, plans, and reminders will stay saved, while unreviewed pending items from chats will be removed."
        confirmLabel="Clear chats"
        onConfirm={onClearConversations}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  );
}
