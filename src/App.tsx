import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { Mic } from 'lucide-react';
import type {
  AppSettings,
  AppState,
  Attachment,
  CalendarEvent,
  ChatMessage,
  Conversation,
  DocumentRecord,
  MemoryItem,
  MessageDraft,
  NavPage,
  NotificationPrefs,
  OperatingMode,
  Plan,
  PlanBlock,
  PlanScope,
  Priority,
  Reminder,
  RepeatCadence,
  ServerInfo,
  TaskItem,
  UserProfile,
} from './types/wakeel';
import { createId, formatShortDate, formatTime12h, offsetDateISO } from './lib/date';
import { exportStateAsJson, loadState, saveState } from './lib/storage';
import { createSeedState } from './lib/seed';
import { probeServer, wakeelApi } from './lib/api';
import { runLocalOrchestrator, runLocalProactiveCheck } from './lib/agentLocal';
import { computePriorityFromDeadline, inferDateForTime, speakText } from './lib/multilingual';
import { bindAudioUnlock, playAlarmSound, unlockAudio } from './lib/sound';
import { DeadlineAlarmOverlay, type ActiveDeadlineAlarm } from './components/DeadlineAlarmOverlay';
import type { VoiceAgentExecutionResult } from './lib/voiceAgent';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { DashboardView } from './components/DashboardView';
import { NotificationCenter } from './components/NotificationCenter';
import { HeyShieldController } from './components/HeyShieldController';
import { BottomNav } from './components/BottomNav';
import { Toast, type ToastItem } from './components/Toast';
import { AuthGate, type AuthenticatedSession } from './components/AuthGate';
import { AmbientBackdrop, LoadingSkeleton } from './components/MotionPrimitives';
import { PAGE_TRANSITION } from './lib/motion';

// Lazy-load secondary views so the initial mobile bundle stays lean and fast
const ChatView = lazy(() => import('./components/ChatView').then((m) => ({ default: m.ChatView })));
const TasksView = lazy(() => import('./components/TasksView').then((m) => ({ default: m.TasksView })));
const DailyTasksView = lazy(() => import('./components/DailyTasksView').then((m) => ({ default: m.DailyTasksView })));
const PlansView = lazy(() => import('./components/PlansView').then((m) => ({ default: m.PlansView })));
const RemindersView = lazy(() => import('./components/RemindersView').then((m) => ({ default: m.RemindersView })));
const DependenciesView = lazy(() => import('./components/DependenciesView').then((m) => ({ default: m.DependenciesView })));
const DocumentsView = lazy(() => import('./components/DocumentsView').then((m) => ({ default: m.DocumentsView })));
const DraftsView = lazy(() => import('./components/DraftsView').then((m) => ({ default: m.DraftsView })));
const CalendarView = lazy(() => import('./components/CalendarView').then((m) => ({ default: m.CalendarView })));
const ActivityView = lazy(() => import('./components/ActivityView').then((m) => ({ default: m.ActivityView })));
const SettingsView = lazy(() => import('./components/SettingsView').then((m) => ({ default: m.SettingsView })));
const ProfileView = lazy(() => import('./components/ProfileView').then((m) => ({ default: m.ProfileView })));
const VoiceTaskModal = lazy(() => import('./components/VoiceTaskModal').then((m) => ({ default: m.VoiceTaskModal })));

export default function App() {
  const [state, setState] = useState<AppState>(() => loadState());
  const [activePage, setActivePage] = useState<NavPage>('chat');
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [composerFocused, setComposerFocused] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [notifOpen, setNotifOpen] = useState(false);
  const [voiceTaskOpen, setVoiceTaskOpen] = useState(false);
  const [voiceModalMounted, setVoiceModalMounted] = useState(false);

  useEffect(() => {
    if (voiceTaskOpen) setVoiceModalMounted(true);
  }, [voiceTaskOpen]);
  const [heyShieldEnabled, setHeyShieldEnabled] = useState(false);
  const [heyShieldTick, setHeyShieldTick] = useState(0);
  const [isResponding, setIsResponding] = useState(false);
  const [draftPrefill, setDraftPrefill] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastItem | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [localSessionActive, setLocalSessionActive] = useState(() => {
    try {
      const raw = window.localStorage.getItem('shield_session_active_v1');
      if (!raw) return false;
      const parsed = JSON.parse(raw) as { name?: string };
      return Boolean(parsed.name && parsed.name.trim().toLowerCase() !== 'tharun balaji');
    } catch {
      return false;
    }
  });
  const [serverInfo, setServerInfo] = useState<ServerInfo>({
    reachable: false,
    authenticated: false,
    user: null,
    googleCalendarOAuthConfigured: false,
    envLlmConfigured: false,
    configuredProviders: [],
  });

  const toastTimerRef = useRef<number | null>(null);
  const responseTimerRef = useRef<number | null>(null);
  const isRespondingRef = useRef(false);
  const navFromPopstateRef = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  const [activeAlarms, setActiveAlarms] = useState<ActiveDeadlineAlarm[]>([]);
  const [alarmNowMs, setAlarmNowMs] = useState<number>(() => Date.now());
  const [alarmMuted, setAlarmMuted] = useState(false);

  // Unlock Web Audio on first user interaction so continuous alarms play reliably
  useEffect(() => {
    bindAudioUnlock();
  }, []);

  useEffect(() => {
    const validPages: NavPage[] = [
      'dashboard', 'chat', 'daily', 'tasks', 'plans', 'reminders',
      'dependencies', 'documents', 'drafts', 'calendar', 'activity', 'settings', 'profile',
    ];
    if (typeof window !== 'undefined' && !window.history.state?.shieldPage) {
      window.history.replaceState({ shieldPage: 'chat' }, '');
    }
    const onPopState = (ev: PopStateEvent) => {
      const target = ev.state?.shieldPage as NavPage | undefined;
      if (target && validPages.includes(target)) {
        navFromPopstateRef.current = true;
        setMobileSidebarOpen(false);
        setNotifOpen(false);
        setActivePage(target);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (navFromPopstateRef.current) {
      navFromPopstateRef.current = false;
      return;
    }
    if (window.history.state?.shieldPage !== activePage) {
      window.history.pushState({ shieldPage: activePage }, '');
    }
  }, [activePage]);

  const refreshServer = useCallback(async () => {
    const info = await probeServer();
    setServerInfo(info);
    if (info.authenticated && info.user) {
      setState((prev) => ({
        ...prev,
        profile: {
          ...prev.profile,
          name: info.user!.name,
          email: info.user!.email,
        },
      }));
      setLocalSessionActive(true);
      try {
        window.localStorage.setItem(
          'shield_session_active_v1',
          JSON.stringify({ name: info.user.name, email: info.user.email })
        );
      } catch {
        // Ignore storage error
      }
    }
    setAuthReady(true);
  }, []);

  useEffect(() => {
    void refreshServer();
    // Warm primary lazy route chunks during browser idle time for instant tab switches
    const prefetch = () => {
      void import('./components/ChatView');
      void import('./components/DailyTasksView');
      void import('./components/TasksView');
      void import('./components/PlansView');
      void import('./components/ProfileView');
      void import('./components/SettingsView');
    };
    const w = window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(prefetch, { timeout: 1200 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(prefetch, 400);
    return () => window.clearTimeout(timer);
  }, [refreshServer]);

  useEffect(() => {
    const onResize = () => {
      const vv = window.visualViewport;
      if (vv) {
        const shrink = window.innerHeight - vv.height;
        setKeyboardOpen(shrink > 120);
        setViewportHeight(shrink > 60 ? Math.round(vv.height) : null);
      } else {
        setKeyboardOpen(false);
        setViewportHeight(null);
      }
    };
    window.visualViewport?.addEventListener('resize', onResize);
    window.addEventListener('resize', onResize);
    return () => {
      window.visualViewport?.removeEventListener('resize', onResize);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    saveState(state);
  }, [state]);

  useEffect(() => {
    const root = document.documentElement;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (state.settings.theme === 'light') {
      root.classList.add('light');
      root.classList.remove('dark');
      metaTheme?.setAttribute('content', '#fafafa');
    } else {
      root.classList.add('dark');
      root.classList.remove('light');
      metaTheme?.setAttribute('content', '#090909');
    }
  }, [state.settings.theme]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (responseTimerRef.current) window.clearTimeout(responseTimerRef.current);
    };
  }, []);

  const showToast = useCallback(
    (message: string, actionLabel?: string, onAction?: () => void) => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      setToast({ id: createId('tst'), message, actionLabel, onAction });
      toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
    },
    []
  );

  useEffect(() => {
    const hash = window.location.hash;
    if (hash.startsWith('#google=')) {
      const val = decodeURIComponent(hash.slice('#google='.length));
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
      if (val === 'connected') {
        showToast('Google account connected — check your Google ID & permissions in Settings.');
        setActivePage('settings');
        void refreshServer();
      } else if (val.startsWith('error:')) {
        showToast(`Google sign-in failed: ${val.slice(6)}`);
      }
    }
  }, [refreshServer, showToast]);

  const appendAudit = useCallback((eventType: string, actor: string, targetType?: string, targetId?: string) => {
    setState((prev) => ({
      ...prev,
      auditLogs: [
        {
          id: createId('aud'),
          eventType,
          actor,
          targetType,
          targetId,
          details: {},
          createdAt: new Date().toISOString(),
        },
        ...prev.auditLogs.slice(0, 99),
      ],
    }));
  }, []);

  const handleNewConversation = useCallback(() => {
    setActivePage('chat');
    setActiveConversationId(null);
    setDraftPrefill(null);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        handleNewConversation();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNewConversation]);

  const activeConversation = useMemo(
    () => state.conversations.find((c) => c.id === activeConversationId) ?? null,
    [state.conversations, activeConversationId]
  );

  const counts = useMemo(() => {
    const openTaskCount = state.tasks.filter(
      (t) => t.reviewStatus === 'confirmed' && !t.completed && t.repeat !== 'daily' && t.repeat !== 'weekdays'
    ).length;
    const confirmedTaskCount = state.tasks.filter((t) => t.reviewStatus === 'confirmed').length;
    const activeReminderCount = state.reminders.filter((r) => r.reviewStatus === 'confirmed' && !r.done).length;
    const pendingReviewCount =
      state.tasks.filter((t) => t.reviewStatus === 'pending').length +
      state.reminders.filter((r) => r.reviewStatus === 'pending').length +
      state.plans.filter((p) => p.reviewStatus === 'pending').length;
    const pendingApprovalCount = state.approvals.filter((a) => a.status === 'pending').length;
    const unreadNotifications = state.notifications.filter((n) => !n.read).length;
    return { openTaskCount, confirmedTaskCount, activeReminderCount, pendingReviewCount, pendingApprovalCount, unreadNotifications };
  }, [state.tasks, state.reminders, state.plans, state.approvals, state.notifications]);

  const pendingCountInActiveChat = useMemo(() => {
    if (!activeConversation) return 0;
    return (
      state.tasks.filter((t) => t.conversationId === activeConversation.id && t.reviewStatus === 'pending').length +
      state.reminders.filter((r) => r.conversationId === activeConversation.id && r.reviewStatus === 'pending').length +
      state.plans.filter((p) => p.conversationId === activeConversation.id && p.reviewStatus === 'pending').length
    );
  }, [activeConversation, state.tasks, state.reminders, state.plans]);

  /* ---------------------------- Conversations ---------------------------- */

  const handleSelectConversation = useCallback((id: string) => {
    setActiveConversationId(id);
    setActivePage('chat');
  }, []);

  const handleRenameConversation = useCallback((id: string, title: string) => {
    setState((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === id ? { ...c, title, updatedAt: new Date().toISOString() } : c
      ),
    }));
  }, []);

  const handleDeleteConversation = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        conversations: prev.conversations.filter((c) => c.id !== id),
        tasks: prev.tasks
          .filter((t) => !(t.conversationId === id && t.reviewStatus === 'pending'))
          .map((t) => (t.conversationId === id ? { ...t, conversationId: undefined } : t)),
        reminders: prev.reminders
          .filter((r) => !(r.conversationId === id && r.reviewStatus === 'pending'))
          .map((r) => (r.conversationId === id ? { ...r, conversationId: undefined } : r)),
        plans: prev.plans
          .filter((p) => !(p.conversationId === id && p.reviewStatus === 'pending'))
          .map((p) => (p.conversationId === id ? { ...p, conversationId: undefined } : p)),
      }));
      if (activeConversationId === id) setActiveConversationId(null);
      showToast('Conversation deleted');
    },
    [activeConversationId, showToast]
  );

  const handleSendMessage = useCallback(
    (payload: { text: string; attachments: Attachment[]; viaVoice: boolean }) => {
      if (isRespondingRef.current) return;
      isRespondingRef.current = true;
      const nowIso = new Date().toISOString();
      const current = stateRef.current;
      const isNew = !activeConversationId;
      const convId = activeConversationId ?? createId('conv');
      const userMsgId = createId('msg');
      const assistantMsgId = createId('msg');
      const mode: OperatingMode = 'agent';

      const userMessage: ChatMessage = {
        id: userMsgId,
        role: 'user',
        content:
          payload.text ||
          `Attached ${payload.attachments.length} ${payload.attachments.length === 1 ? 'file' : 'files'}.`,
        createdAt: nowIso,
        attachments: payload.attachments.length > 0 ? payload.attachments : undefined,
        viaVoice: payload.viaVoice || undefined,
      };

      const draftTitle = (payload.text || payload.attachments[0]?.name || 'New conversation')
        .replace(/\s+/g, ' ')
        .trim()
        .split(' ')
        .slice(0, 5)
        .join(' ');

      if (isNew) {
        const newConv: Conversation = {
          id: convId,
          title: draftTitle.charAt(0).toUpperCase() + draftTitle.slice(1),
          mode,
          messages: [userMessage],
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        setState((prev) => ({ ...prev, conversations: [newConv, ...prev.conversations] }));
        setActiveConversationId(convId);
      } else {
        setState((prev) => ({
          ...prev,
          conversations: prev.conversations.map((c) =>
            c.id === convId ? { ...c, mode, messages: [...c.messages, userMessage], updatedAt: nowIso } : c
          ),
        }));
      }

      setIsResponding(true);
      const idempotencyKey = createId('idem');

      const finishWithResult = (params: {
        assistantId: string;
        targetConvId: string;
        replyText: string;
        suggestedTitle?: string;
        detectedLanguage: 'en' | 'ta' | 'hi';
        languageLabel: string;
        tasks: TaskItem[];
        dependencies: AppState['dependencies'];
        reminders: Reminder[];
        plan?: Plan;
        drafts: AppState['drafts'];
        documents: AppState['documents'];
        approvals: AppState['approvals'];
        agentRun: AppState['agentRuns'][number];
      }) => {
        const replyTime = new Date().toISOString();
        const assistantMessage: ChatMessage = {
          id: params.assistantId,
          role: 'assistant',
          content: params.replyText,
          createdAt: replyTime,
          language: params.detectedLanguage,
          languageLabel: params.languageLabel,
          extractedTaskIds: params.tasks.length > 0 ? params.tasks.map((t) => t.id) : undefined,
          extractedReminderIds: params.reminders.length > 0 ? params.reminders.map((r) => r.id) : undefined,
          extractedPlanId: params.plan?.id,
          draftIds: params.drafts.length > 0 ? params.drafts.map((d) => d.id) : undefined,
          documentIds: params.documents.length > 0 ? params.documents.map((d) => d.id) : undefined,
          approvalIds: params.approvals.length > 0 ? params.approvals.map((a) => a.id) : undefined,
          agentRunId: params.agentRun.id,
        };

        setState((prev) => ({
          ...prev,
          conversations: prev.conversations.map((c) =>
            c.id === convId
              ? {
                  ...c,
                  id: params.targetConvId,
                  title: isNew && params.suggestedTitle ? params.suggestedTitle : c.title,
                  messages: [...c.messages, assistantMessage],
                  updatedAt: replyTime,
                }
              : c
          ),
          tasks: [...params.tasks, ...prev.tasks],
          dependencies: [...params.dependencies, ...prev.dependencies],
          reminders: [...params.reminders, ...prev.reminders],
          plans: params.plan ? [params.plan, ...prev.plans] : prev.plans,
          drafts: [...params.drafts, ...prev.drafts],
          documents: [...params.documents, ...prev.documents],
          approvals: [...params.approvals, ...prev.approvals],
          agentRuns: [params.agentRun, ...prev.agentRuns.slice(0, 49)],
          auditLogs: [
            {
              id: createId('aud'),
              eventType: `agent.run.${mode}`,
              actor: 'agent',
              targetType: 'agent_run',
              targetId: params.agentRun.id,
              details: { tasks: params.tasks.length, approvals: params.approvals.length },
              createdAt: replyTime,
            },
            ...prev.auditLogs.slice(0, 99),
          ],
        }));

        if (params.targetConvId !== convId) {
          setActiveConversationId(params.targetConvId);
        }
        if (current.settings.speakResponses) {
          speakText(params.replyText, params.detectedLanguage);
        }
        isRespondingRef.current = false;
        setIsResponding(false);
      };

      const runFallbackLocal = () => {
        const priorMessages = (
          current.conversations.find((c) => c.id === convId)?.messages ?? []
        ).slice(-12).map((m) => ({ role: m.role, content: m.content }));
        const result = runLocalOrchestrator({
          prompt: payload.text,
          attachments: payload.attachments,
          conversationId: convId,
          messageId: assistantMsgId,
          mode,
          existingTasks: current.tasks,
          existingDeps: current.dependencies,
          memories: current.memories,
          verifiedRules: current.verifiedRules,
          settings: current.settings,
          profile: current.profile,
          conversationHistory: priorMessages,
        });
        if (responseTimerRef.current) window.clearTimeout(responseTimerRef.current);
        responseTimerRef.current = window.setTimeout(() => {
          finishWithResult({
            assistantId: assistantMsgId,
            targetConvId: convId,
            replyText: result.replyText,
            suggestedTitle: result.suggestedTitle,
            detectedLanguage: result.detectedLanguage,
            languageLabel: result.languageLabel,
            tasks: result.tasks,
            dependencies: result.dependencies,
            reminders: result.reminders,
            plan: result.plan,
            drafts: result.drafts,
            documents: result.documents,
            approvals: result.approvals,
            agentRun: result.agentRun,
          });
        }, 260);
      };

      // Use real SQLite + multi-agent backend API when authenticated (falls back cleanly if offline)
      if (serverInfo.authenticated && payload.attachments.length === 0) {
        void wakeelApi
          .runAgent({
            prompt: payload.text,
            conversationId: convId,
            mode,
            language: current.settings.preferredLanguage,
            viaVoice: payload.viaVoice,
            idempotencyKey,
          })
          .then((res) => {
            if (!res.ok) {
              runFallbackLocal();
              return;
            }
            finishWithResult({
              assistantId: res.data.assistantMsgId,
              targetConvId: res.data.conversationId,
              replyText: res.data.replyText,
              suggestedTitle: res.data.suggestedTitle,
              detectedLanguage: res.data.detectedLanguage,
              languageLabel: res.data.languageLabel,
              tasks: res.data.tasks as unknown as TaskItem[],
              dependencies: res.data.dependencies as unknown as AppState['dependencies'],
              reminders: res.data.reminders as unknown as Reminder[],
              plan: (res.data.plans[0] as unknown as Plan | undefined) ?? undefined,
              drafts: res.data.drafts as unknown as AppState['drafts'],
              documents: [],
              approvals: res.data.approvals as unknown as AppState['approvals'],
              agentRun: res.data.agentRun as unknown as AppState['agentRuns'][number],
            });
          });
      } else {
        runFallbackLocal();
      }
    },
    [activeConversationId, serverInfo.authenticated]
  );

  /* -------------------------- Approvals & Agents ------------------------- */

  const handleDecideApproval = useCallback(
    (id: string, decision: 'approved' | 'rejected') => {
      const now = new Date().toISOString();
      setState((prev) => {
        const target = prev.approvals.find((a) => a.id === id);
        if (!target) return prev;
        let memories = prev.memories;
        let drafts = prev.drafts;
        if (decision === 'approved' && target.actionType === 'save_memory' && typeof target.payload.content === 'string') {
          memories = [
            {
              id: createId('mem'),
              category: 'preferences',
              label: String(target.payload.label || 'Preference'),
              content: target.payload.content,
              consentGiven: true,
              source: 'approved_from_chat',
              createdAt: now,
              updatedAt: now,
            },
            ...memories,
          ];
        }
        if (target.actionType === 'send_message' && typeof target.payload.draftId === 'string') {
          drafts = drafts.map((d) =>
            d.id === target.payload.draftId
              ? { ...d, status: decision === 'approved' ? 'approved_to_copy' : 'rejected' }
              : d
          );
        }
        return {
          ...prev,
          memories,
          drafts,
          approvals: prev.approvals.map((a) =>
            a.id === id ? { ...a, status: decision, decidedAt: now } : a
          ),
          agentRuns: prev.agentRuns.map((r) =>
            r.id === target.runId
              ? { ...r, status: decision === 'approved' ? 'completed' : 'completed_with_warnings', currentStep: `Approval ${decision}` }
              : r
          ),
          auditLogs: [
            {
              id: createId('aud'),
              eventType: `approval.${decision}`,
              actor: 'user',
              targetType: 'approval',
              targetId: id,
              details: { actionType: target.actionType },
              createdAt: now,
            },
            ...prev.auditLogs.slice(0, 99),
          ],
        };
      });
      if (serverInfo.authenticated) {
        void wakeelApi.decideApproval(id, decision).then((res) => {
          if (!res.ok) {
            showToast(res.error);
            return;
          }
          const gRes = (res.data as { googleResult?: { summary: string } }).googleResult;
          if (gRes?.summary) showToast(gRes.summary);
        });
      } else {
        showToast(decision === 'approved' ? 'Approved' : 'Rejected');
      }
    },
    [serverInfo.authenticated, showToast]
  );

  /* -------------------------------- Tasks -------------------------------- */

  const handleConfirmTask = useCallback(
    (id: string) => {
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) => (t.id === id ? { ...t, reviewStatus: 'confirmed', updatedAt: now } : t)),
      }));
      showToast('Task added to My Tasks', 'View', () => setActivePage('tasks'));
    },
    [showToast]
  );

  const handleConfirmTasksBulk = useCallback(
    (ids: string[]) => {
      const set = new Set(ids);
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) => (set.has(t.id) ? { ...t, reviewStatus: 'confirmed', updatedAt: now } : t)),
      }));
      showToast(`${ids.length} tasks confirmed`, 'View', () => setActivePage('tasks'));
    },
    [showToast]
  );

  const handleRejectTask = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) => (t.id === id ? { ...t, reviewStatus: 'rejected', updatedAt: new Date().toISOString() } : t)),
      }));
      showToast('Task rejected', 'Undo', () => {
        setState((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) => (t.id === id ? { ...t, reviewStatus: 'pending', updatedAt: new Date().toISOString() } : t)),
        }));
      });
    },
    [showToast]
  );

  const handleRestoreTask = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => (t.id === id ? { ...t, reviewStatus: 'pending', updatedAt: new Date().toISOString() } : t)),
    }));
  }, []);

  const handleUpdateTask = useCallback(
    (id: string, patch: Partial<TaskItem>, confirm?: boolean) => {
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === id ? { ...t, ...patch, reviewStatus: confirm ? 'confirmed' : t.reviewStatus, updatedAt: now } : t
        ),
      }));
      if (serverInfo.authenticated) {
        void wakeelApi.updateTask(id, { ...patch, ...(confirm ? { reviewStatus: 'confirmed' } : {}) });
      }
      showToast(confirm ? 'Task updated & confirmed' : 'Task updated');
    },
    [serverInfo.authenticated, showToast]
  );

  const dismissedAlertsRef = useRef<Set<string>>(new Set());
  const snoozedAlertsRef = useRef<Map<string, number>>(new Map());
  const announcedAlertsRef = useRef<Set<string>>(new Set());
  const lastBrowserNotifRef = useRef<Map<string, number>>(new Map());
  const lastAlarmBeepRef = useRef<number>(0);
  const lastAlarmSpeechRef = useRef<number>(0);
  const alarmMutedRef = useRef(false);
  alarmMutedRef.current = alarmMuted;

  // Load previously dismissed and snoozed alert keys
  useEffect(() => {
    try {
      const rawDismissed = window.localStorage.getItem('shield_dismissed_alerts_v1');
      if (rawDismissed) {
        const list = JSON.parse(rawDismissed) as string[];
        dismissedAlertsRef.current = new Set(Array.isArray(list) ? list : []);
      }
      const rawSnoozed = window.localStorage.getItem('shield_snoozed_alerts_v1');
      if (rawSnoozed) {
        const obj = JSON.parse(rawSnoozed) as Record<string, number>;
        const now = Date.now();
        const next = new Map<string, number>();
        for (const [k, ts] of Object.entries(obj || {})) {
          if (typeof ts === 'number' && ts > now) next.set(k, ts);
        }
        snoozedAlertsRef.current = next;
      }
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const persistDismissedAlerts = useCallback(() => {
    try {
      window.localStorage.setItem(
        'shield_dismissed_alerts_v1',
        JSON.stringify(Array.from(dismissedAlertsRef.current).slice(-300))
      );
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const persistSnoozedAlerts = useCallback(() => {
    try {
      const obj: Record<string, number> = {};
      const now = Date.now();
      for (const [k, ts] of snoozedAlertsRef.current.entries()) {
        if (ts > now) obj[k] = ts;
      }
      window.localStorage.setItem('shield_snoozed_alerts_v1', JSON.stringify(obj));
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const sendBrowserDeadlineNotif = useCallback((alarm: ActiveDeadlineAlarm, isRepeat: boolean) => {
    if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
      return;
    }
    const prefix = isRepeat ? 'OVERDUE REMINDER' : 'DEADLINE ALERT';
    const body = `${alarm.title} — scheduled ${formatShortDate(alarm.date)} · ${formatTime12h(alarm.time)}. Tap Mark done or Stop alert in SHIELD.`;
    try {
      new Notification(`SHIELD — ${prefix}`, {
        body,
        tag: alarm.key,
        requireInteraction: true,
        renotify: true,
      } as NotificationOptions);
    } catch {
      try {
        new Notification(`SHIELD — ${prefix}`, { body });
      } catch {
        // Browser popup suppressed.
      }
    }
  }, []);

  // Continuous real-time deadline & reminder alarm engine (ticks every 1s)
  useEffect(() => {
    const checkDueAlerts = () => {
      const current = stateRef.current;
      const now = Date.now();
      if (!current.settings.reminderNotifications) {
        setActiveAlarms((prev) => (prev.length === 0 ? prev : []));
        return;
      }

      const windowPastMs = 24 * 60 * 60 * 1000; // catch deadlines due now or within past 24h
      const candidates: ActiveDeadlineAlarm[] = [];
      const seenFingerprints = new Set<string>();

      // Confirmed incomplete tasks with exact dueDate + dueTime first (primary source)
      for (const t of current.tasks) {
        if (t.reviewStatus !== 'confirmed' || t.completed || !t.dueDate || !t.dueTime) continue;
        const targetMs = new Date(`${t.dueDate}T${t.dueTime}:00`).getTime();
        if (Number.isNaN(targetMs)) continue;
        const key = `task:${t.id}:${t.dueDate}T${t.dueTime}`;
        const fingerprint = `${t.title.trim().toLowerCase()}|${t.dueDate}T${t.dueTime}`;
        if (now >= targetMs && now - targetMs <= windowPastMs) {
          seenFingerprints.add(fingerprint);
          const snoozeUntil = snoozedAlertsRef.current.get(key) ?? 0;
          if (!dismissedAlertsRef.current.has(key) && now >= snoozeUntil) {
            candidates.push({
              key,
              sourceType: 'task',
              sourceId: t.id,
              title: t.title,
              date: t.dueDate,
              time: t.dueTime,
              targetMs,
            });
          }
        }
      }

      // Confirmed incomplete reminders (deduplicated against matching tasks at same time)
      for (const r of current.reminders) {
        if (r.reviewStatus !== 'confirmed' || r.done) continue;
        const targetMs = new Date(`${r.date}T${r.time}:00`).getTime();
        if (Number.isNaN(targetMs)) continue;
        const key = `rem:${r.id}:${r.date}T${r.time}`;
        const fingerprint = `${r.title.trim().toLowerCase()}|${r.date}T${r.time}`;
        if (seenFingerprints.has(fingerprint)) continue;
        if (now >= targetMs && now - targetMs <= windowPastMs) {
          const snoozeUntil = snoozedAlertsRef.current.get(key) ?? 0;
          if (!dismissedAlertsRef.current.has(key) && now >= snoozeUntil) {
            candidates.push({
              key,
              sourceType: 'reminder',
              sourceId: r.id,
              title: r.title,
              date: r.date,
              time: r.time,
              targetMs,
            });
          }
        }
      }

      candidates.sort((a, b) => a.targetMs - b.targetMs);
      setAlarmNowMs(now);
      setActiveAlarms((prev) => {
        if (
          prev.length === candidates.length &&
          prev.every((item, idx) => item.key === candidates[idx].key && item.title === candidates[idx].title)
        ) {
          return prev;
        }
        return candidates;
      });

      if (candidates.length === 0) return;

      // Record first-time notifications in Notification Center
      const fresh = candidates.filter((c) => !announcedAlertsRef.current.has(c.key));
      if (fresh.length > 0) {
        const nowIso = new Date().toISOString();
        for (const item of fresh) {
          announcedAlertsRef.current.add(item.key);
        }
        setState((prev) => ({
          ...prev,
          notifications: [
            ...fresh.map((item) => ({
              id: createId('ntf'),
              kind: (item.sourceType === 'task' ? 'deadline' : 'reminder') as 'deadline' | 'reminder',
              title:
                item.sourceType === 'task'
                  ? `Deadline reached: ${item.title}`
                  : `Reminder: ${item.title}`,
              body: `Scheduled for ${formatShortDate(item.date)} · ${formatTime12h(item.time)}`,
              severity: 'warning' as const,
              read: false,
              actionPage: (item.sourceType === 'task' ? 'tasks' : 'reminders') as NavPage,
              createdAt: nowIso,
            })),
            ...prev.notifications,
          ],
        }));
      }

      // Repeat browser notifications immediately and every 30s while overdue & active
      for (const alarm of candidates) {
        const lastAt = lastBrowserNotifRef.current.get(alarm.key) ?? 0;
        if (now - lastAt >= 30_000) {
          sendBrowserDeadlineNotif(alarm, lastAt > 0);
          lastBrowserNotifRef.current.set(alarm.key, now);
        }
      }

      // Continuous alarm sound every 4s while unmuted
      if (!alarmMutedRef.current && now - lastAlarmBeepRef.current >= 4_000) {
        lastAlarmBeepRef.current = now;
        playAlarmSound();
      }

      // Optional spoken alert on initial trigger & every 60s
      if (
        (current.settings.speakResponses || current.settings.voiceConversationMode) &&
        !alarmMutedRef.current &&
        now - lastAlarmSpeechRef.current >= 60_000
      ) {
        lastAlarmSpeechRef.current = now;
        const first = candidates[0];
        speakText(`Deadline alert: ${first.title} is due now.`, 'en');
      }
    };

    checkDueAlerts();
    const id = window.setInterval(checkDueAlerts, 1_000);
    const onWake = () => checkDueAlerts();
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
    };
  }, [sendBrowserDeadlineNotif]);

  const handleDismissAlarm = useCallback(
    (alarm: ActiveDeadlineAlarm) => {
      dismissedAlertsRef.current.add(alarm.key);
      snoozedAlertsRef.current.delete(alarm.key);
      persistDismissedAlerts();
      persistSnoozedAlerts();
      setActiveAlarms((prev) => prev.filter((a) => a.key !== alarm.key));
      showToast(`Alert stopped for "${alarm.title}"`);
    },
    [persistDismissedAlerts, persistSnoozedAlerts, showToast]
  );

  const handleDismissAllAlarms = useCallback(() => {
    for (const alarm of activeAlarms) {
      dismissedAlertsRef.current.add(alarm.key);
      snoozedAlertsRef.current.delete(alarm.key);
    }
    persistDismissedAlerts();
    persistSnoozedAlerts();
    setActiveAlarms([]);
    showToast('All active alerts stopped');
  }, [activeAlarms, persistDismissedAlerts, persistSnoozedAlerts, showToast]);

  const handleSnoozeAlarm = useCallback(
    (alarm: ActiveDeadlineAlarm, minutes: number) => {
      snoozedAlertsRef.current.set(alarm.key, Date.now() + minutes * 60_000);
      lastBrowserNotifRef.current.delete(alarm.key);
      persistSnoozedAlerts();
      setActiveAlarms((prev) => prev.filter((a) => a.key !== alarm.key));
      showToast(`Snoozed "${alarm.title}" for ${minutes} min`);
    },
    [persistSnoozedAlerts, showToast]
  );

  const handleMarkAlarmDone = useCallback(
    (alarm: ActiveDeadlineAlarm) => {
      dismissedAlertsRef.current.add(alarm.key);
      snoozedAlertsRef.current.delete(alarm.key);
      persistDismissedAlerts();
      persistSnoozedAlerts();
      setActiveAlarms((prev) => prev.filter((a) => a.key !== alarm.key));

      const now = new Date().toISOString();
      if (alarm.sourceType === 'task') {
        const target = stateRef.current.tasks.find((t) => t.id === alarm.sourceId);
        if (target && !target.completed) {
          setState((prev) => ({
            ...prev,
            tasks: prev.tasks.map((t) =>
              t.id === target.id ? { ...t, completed: true, completedAt: now, updatedAt: now } : t
            ),
            reminders: prev.reminders.map((r) =>
              r.title.trim().toLowerCase() === target.title.trim().toLowerCase() &&
              r.date === target.dueDate &&
              r.time === target.dueTime
                ? { ...r, done: true, updatedAt: now }
                : r
            ),
          }));
          if (serverInfo.authenticated) void wakeelApi.updateTask(target.id, { completed: true });
        }
      } else {
        setState((prev) => ({
          ...prev,
          reminders: prev.reminders.map((r) =>
            r.id === alarm.sourceId ? { ...r, done: true, updatedAt: now } : r
          ),
          tasks: prev.tasks.map((t) =>
            !t.completed &&
            t.title.trim().toLowerCase() === alarm.title.trim().toLowerCase() &&
            t.dueDate === alarm.date &&
            t.dueTime === alarm.time
              ? { ...t, completed: true, completedAt: now, updatedAt: now }
              : t
          ),
        }));
      }
      showToast(`Completed "${alarm.title}"`);
    },
    [persistDismissedAlerts, persistSnoozedAlerts, serverInfo.authenticated, showToast]
  );

  const handleSaveVoiceTask = useCallback(
    (payload: {
      title: string;
      notes: string;
      dueDate: string;
      dueTime: string;
      durationMinutes?: number;
      priority: Priority;
      category: string;
      notifyOffsetMinutes: number;
      enableNotification: boolean;
    }) => {
      // Unlock Web Audio and ask for browser notification permission on this user gesture
      unlockAudio();
      if (
        payload.enableNotification &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'default'
      ) {
        void Notification.requestPermission().catch(() => undefined);
      }

      const nowIso = new Date().toISOString();
      const taskId = createId('task');
      const autoPriority = computePriorityFromDeadline(
        payload.dueDate,
        payload.dueTime,
        payload.priority
      );
      const task: TaskItem = {
        id: taskId,
        title: payload.title,
        notes: payload.notes,
        dueDate: payload.dueDate,
        dueTime: payload.dueTime,
        durationMinutes: payload.durationMinutes,
        priority: autoPriority,
        category: payload.category,
        completed: false,
        reviewStatus: 'confirmed',
        sourceLabel: 'Voice control',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      let reminder: Reminder | null = null;
      if (payload.enableNotification) {
        const dueMs = new Date(`${payload.dueDate}T${payload.dueTime}:00`).getTime();
        const alertDate = Number.isNaN(dueMs)
          ? new Date()
          : new Date(dueMs - payload.notifyOffsetMinutes * 60_000);
        const alertIsoDate = `${alertDate.getFullYear()}-${String(alertDate.getMonth() + 1).padStart(
          2,
          '0'
        )}-${String(alertDate.getDate()).padStart(2, '0')}`;
        const alertTime = `${String(alertDate.getHours()).padStart(2, '0')}:${String(
          alertDate.getMinutes()
        ).padStart(2, '0')}`;

        reminder = {
          id: createId('rem'),
          title: payload.title,
          notes:
            payload.notifyOffsetMinutes > 0
              ? `Early warning (${payload.notifyOffsetMinutes}m before ${formatShortDate(payload.dueDate)} · ${formatTime12h(payload.dueTime)})`
              : `Time limit alert from voice task.`,
          date: alertIsoDate,
          time: alertTime,
          repeat: 'none',
          done: false,
          reviewStatus: 'confirmed',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      }

      setState((prev) => ({
        ...prev,
        tasks: [task, ...prev.tasks],
        reminders: reminder ? [reminder, ...prev.reminders] : prev.reminders,
        auditLogs: [
          {
            id: createId('aud'),
            eventType: 'task.voice_create',
            actor: 'user',
            targetType: 'task',
            targetId: taskId,
            details: { dueDate: payload.dueDate, dueTime: payload.dueTime, notify: payload.enableNotification },
            createdAt: nowIso,
          },
          ...prev.auditLogs.slice(0, 99),
        ],
      }));

      showToast(
        payload.enableNotification
          ? `Task saved · Alert set for ${formatShortDate(payload.dueDate)} · ${formatTime12h(payload.dueTime)}`
          : 'Voice task saved',
        'View',
        () => setActivePage('tasks')
      );
      return taskId;
    },
    [showToast]
  );

  const handleRunAgentFromVoice = useCallback(
    async (prompt: string): Promise<VoiceAgentExecutionResult> => {
      const nowIso = new Date().toISOString();
      const current = stateRef.current;
      const convId = activeConversationId ?? createId('conv');
      const isNew = !activeConversationId;
      const userMsgId = createId('msg');
      const assistantMsgId = createId('msg');
      const mode: OperatingMode = 'agent';

      const userMessage: ChatMessage = {
        id: userMsgId,
        role: 'user',
        content: prompt,
        createdAt: nowIso,
        viaVoice: true,
      };

      const draftTitle = prompt
        .replace(/\s+/g, ' ')
        .trim()
        .split(' ')
        .slice(0, 5)
        .join(' ');

      if (isNew) {
        const newConv: Conversation = {
          id: convId,
          title: draftTitle ? draftTitle.charAt(0).toUpperCase() + draftTitle.slice(1) : 'Voice request',
          mode,
          messages: [userMessage],
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        setState((prev) => ({ ...prev, conversations: [newConv, ...prev.conversations] }));
        setActiveConversationId(convId);
      } else {
        setState((prev) => ({
          ...prev,
          conversations: prev.conversations.map((c) =>
            c.id === convId ? { ...c, mode, messages: [...c.messages, userMessage], updatedAt: nowIso } : c
          ),
        }));
      }

      const applyResult = (params: {
        assistantId: string;
        targetConvId: string;
        replyText: string;
        suggestedTitle?: string;
        detectedLanguage: 'en' | 'ta' | 'hi';
        languageLabel: string;
        tasks: TaskItem[];
        dependencies: AppState['dependencies'];
        reminders: Reminder[];
        plan?: Plan;
        drafts: AppState['drafts'];
        documents: AppState['documents'];
        approvals: AppState['approvals'];
        agentRun: AppState['agentRuns'][number];
      }): VoiceAgentExecutionResult => {
        const replyTime = new Date().toISOString();
        const assistantMessage: ChatMessage = {
          id: params.assistantId,
          role: 'assistant',
          content: params.replyText,
          createdAt: replyTime,
          language: params.detectedLanguage,
          languageLabel: params.languageLabel,
          extractedTaskIds: params.tasks.length > 0 ? params.tasks.map((t) => t.id) : undefined,
          extractedReminderIds: params.reminders.length > 0 ? params.reminders.map((r) => r.id) : undefined,
          extractedPlanId: params.plan?.id,
          draftIds: params.drafts.length > 0 ? params.drafts.map((d) => d.id) : undefined,
          documentIds: params.documents.length > 0 ? params.documents.map((d) => d.id) : undefined,
          approvalIds: params.approvals.length > 0 ? params.approvals.map((a) => a.id) : undefined,
          agentRunId: params.agentRun.id,
        };

        setState((prev) => ({
          ...prev,
          conversations: prev.conversations.map((c) =>
            c.id === convId
              ? {
                  ...c,
                  id: params.targetConvId,
                  title: isNew && params.suggestedTitle ? params.suggestedTitle : c.title,
                  messages: [...c.messages, assistantMessage],
                  updatedAt: replyTime,
                }
              : c
          ),
          tasks: [...params.tasks, ...prev.tasks],
          dependencies: [...params.dependencies, ...prev.dependencies],
          reminders: [...params.reminders, ...prev.reminders],
          plans: params.plan ? [params.plan, ...prev.plans] : prev.plans,
          drafts: [...params.drafts, ...prev.drafts],
          documents: [...params.documents, ...prev.documents],
          approvals: [...params.approvals, ...prev.approvals],
          agentRuns: [params.agentRun, ...prev.agentRuns.slice(0, 49)],
          auditLogs: [
            {
              id: createId('aud'),
              eventType: `agent.voice.${mode}`,
              actor: 'agent',
              targetType: 'agent_run',
              targetId: params.agentRun.id,
              details: { tasks: params.tasks.length, approvals: params.approvals.length },
              createdAt: replyTime,
            },
            ...prev.auditLogs.slice(0, 99),
          ],
        }));

        if (params.targetConvId !== convId) {
          setActiveConversationId(params.targetConvId);
        }

        return {
          conversationId: params.targetConvId,
          replyText: params.replyText,
          tasksCount: params.tasks.length,
          remindersCount: params.reminders.length,
          hasPlan: Boolean(params.plan),
          hasDraft: params.drafts.length > 0,
          approvalsCount: params.approvals.length,
          detectedLanguage: params.detectedLanguage,
        };
      };

      if (serverInfo.authenticated) {
        const res = await wakeelApi.runAgent({
          prompt,
          conversationId: convId,
          mode,
          language: current.settings.preferredLanguage,
          viaVoice: true,
          idempotencyKey: createId('idem'),
        });
        if (res.ok) {
          return applyResult({
            assistantId: res.data.assistantMsgId,
            targetConvId: res.data.conversationId,
            replyText: res.data.replyText,
            suggestedTitle: res.data.suggestedTitle,
            detectedLanguage: res.data.detectedLanguage,
            languageLabel: res.data.languageLabel,
            tasks: res.data.tasks as unknown as TaskItem[],
            dependencies: res.data.dependencies as unknown as AppState['dependencies'],
            reminders: res.data.reminders as unknown as Reminder[],
            plan: (res.data.plans[0] as unknown as Plan | undefined) ?? undefined,
            drafts: res.data.drafts as unknown as AppState['drafts'],
            documents: [],
            approvals: res.data.approvals as unknown as AppState['approvals'],
            agentRun: res.data.agentRun as unknown as AppState['agentRuns'][number],
          });
        }
      }

      const local = runLocalOrchestrator({
        prompt,
        attachments: [],
        conversationId: convId,
        messageId: assistantMsgId,
        mode,
        existingTasks: current.tasks,
        existingDeps: current.dependencies,
        memories: current.memories,
        verifiedRules: current.verifiedRules,
        settings: current.settings,
        profile: current.profile,
      });

      return applyResult({
        assistantId: assistantMsgId,
        targetConvId: convId,
        replyText: local.replyText,
        suggestedTitle: local.suggestedTitle,
        detectedLanguage: local.detectedLanguage,
        languageLabel: local.languageLabel,
        tasks: local.tasks,
        dependencies: local.dependencies,
        reminders: local.reminders,
        plan: local.plan,
        drafts: local.drafts,
        documents: local.documents,
        approvals: local.approvals,
        agentRun: local.agentRun,
      });
    },
    [activeConversationId, serverInfo.authenticated]
  );

  const handleCreateTask = useCallback(
    (data: { title: string; notes?: string; dueDate?: string; dueTime?: string; durationMinutes?: number; priority: Priority; category: string }) => {
      const now = new Date().toISOString();
      const next: TaskItem = {
        id: createId('task'),
        ...data,
        completed: false,
        reviewStatus: 'confirmed',
        createdAt: now,
        updatedAt: now,
      };
      setState((prev) => ({ ...prev, tasks: [next, ...prev.tasks] }));
      if (serverInfo.authenticated) void wakeelApi.createTask(next as unknown as Record<string, unknown>);
      showToast('Task added');
    },
    [serverInfo.authenticated, showToast]
  );

  const isLinkedTaskReminder = (r: Reminder, task: TaskItem): boolean => {
    const isTaskAlert =
      r.notes === 'Time limit alert from voice task.' ||
      Boolean(r.notes?.startsWith('Early warning ('));
    if (!isTaskAlert) return false;
    return (
      r.createdAt === task.createdAt ||
      r.title.trim().toLowerCase() === task.title.trim().toLowerCase()
    );
  };

  const handleToggleTask = useCallback(
    (id: string) => {
      const now = new Date().toISOString();
      const target = stateRef.current.tasks.find((t) => t.id === id);
      const nextCompleted = target ? !target.completed : true;
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === id
            ? {
                ...t,
                completed: !t.completed,
                completedAt: !t.completed ? now : undefined,
                updatedAt: now,
              }
            : t
        ),
        reminders: target
          ? prev.reminders.map((r) =>
              isLinkedTaskReminder(r, target)
                ? { ...r, done: nextCompleted, updatedAt: now }
                : r
            )
          : prev.reminders,
      }));
      if (serverInfo.authenticated) void wakeelApi.updateTask(id, { completed: nextCompleted });
    },
    [serverInfo.authenticated]
  );

  const handleDeleteTask = useCallback(
    (id: string) => {
      const target = stateRef.current.tasks.find((t) => t.id === id);
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.filter((t) => t.id !== id),
        dependencies: prev.dependencies.filter((d) => d.taskId !== id && d.dependsOnTaskId !== id),
        reminders: target
          ? prev.reminders.filter((r) => !isLinkedTaskReminder(r, target))
          : prev.reminders,
      }));
      if (serverInfo.authenticated) void wakeelApi.deleteTask(id);
      showToast('Task deleted');
    },
    [serverInfo.authenticated, showToast]
  );

  const handleClearCompletedTasks = useCallback(() => {
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => !(t.reviewStatus === 'confirmed' && t.completed)),
    }));
    showToast('Completed tasks cleared');
  }, [showToast]);

  const handleConvertTaskToReminder = useCallback(
    (task: TaskItem) => {
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        reminders: [
          {
            id: createId('rem'),
            title: task.title,
            notes: task.notes,
            date: task.dueDate || offsetDateISO(1),
            time: task.dueTime || '09:00',
            repeat: 'none',
            done: false,
            reviewStatus: 'confirmed',
            conversationId: task.conversationId,
            createdAt: now,
            updatedAt: now,
          },
          ...prev.reminders,
        ],
      }));
      showToast('Reminder created', 'View', () => setActivePage('reminders'));
    },
    [showToast]
  );

  /* ----------------------------- Dependencies ---------------------------- */

  const handleAddDependency = useCallback(
    (taskId: string, dependsOnTaskId: string) => {
      setState((prev) => {
        if (prev.dependencies.some((d) => d.taskId === taskId && d.dependsOnTaskId === dependsOnTaskId)) return prev;
        return {
          ...prev,
          dependencies: [
            ...prev.dependencies,
            { id: createId('dep'), taskId, dependsOnTaskId, kind: 'user_confirmed', createdAt: new Date().toISOString() },
          ],
        };
      });
      if (serverInfo.authenticated) void wakeelApi.addDependency(taskId, dependsOnTaskId);
      appendAudit('dependency.create', 'user', 'dependency');
      showToast('Dependency linked');
    },
    [appendAudit, serverInfo.authenticated, showToast]
  );

  const handleRemoveDependency = useCallback(
    (id: string) => {
      setState((prev) => ({ ...prev, dependencies: prev.dependencies.filter((d) => d.id !== id) }));
      if (serverInfo.authenticated) void wakeelApi.removeDependency(id);
      showToast('Dependency removed');
    },
    [serverInfo.authenticated, showToast]
  );

  /* ------------------------------ Reminders ------------------------------ */

  const handleConfirmReminder = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        reminders: prev.reminders.map((r) => (r.id === id ? { ...r, reviewStatus: 'confirmed', updatedAt: new Date().toISOString() } : r)),
      }));
      showToast('Reminder confirmed', 'View', () => setActivePage('reminders'));
    },
    [showToast]
  );

  const handleRejectReminder = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        reminders: prev.reminders.map((r) => (r.id === id ? { ...r, reviewStatus: 'rejected', updatedAt: new Date().toISOString() } : r)),
      }));
      showToast('Reminder rejected', 'Undo', () => {
        setState((prev) => ({
          ...prev,
          reminders: prev.reminders.map((r) => (r.id === id ? { ...r, reviewStatus: 'pending', updatedAt: new Date().toISOString() } : r)),
        }));
      });
    },
    [showToast]
  );

  const handleRestoreReminder = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      reminders: prev.reminders.map((r) => (r.id === id ? { ...r, reviewStatus: 'pending', updatedAt: new Date().toISOString() } : r)),
    }));
  }, []);

  const handleUpdateReminder = useCallback(
    (id: string, patch: Partial<Reminder>, confirm?: boolean) => {
      setState((prev) => ({
        ...prev,
        reminders: prev.reminders.map((r) =>
          r.id === id ? { ...r, ...patch, reviewStatus: confirm ? 'confirmed' : r.reviewStatus, updatedAt: new Date().toISOString() } : r
        ),
      }));
      showToast(confirm ? 'Reminder updated & confirmed' : 'Reminder updated');
    },
    [showToast]
  );

  const handleCreateReminder = useCallback(
    (data: { title: string; notes?: string; date: string; time: string; repeat: RepeatCadence }) => {
      unlockAudio();
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
        void Notification.requestPermission().catch(() => undefined);
      }
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        reminders: [{ id: createId('rem'), ...data, done: false, reviewStatus: 'confirmed', createdAt: now, updatedAt: now }, ...prev.reminders],
      }));
      showToast('Reminder added');
    },
    [showToast]
  );

  const handleToggleReminderDone = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      reminders: prev.reminders.map((r) => (r.id === id ? { ...r, done: !r.done, updatedAt: new Date().toISOString() } : r)),
    }));
  }, []);

  const handleSnoozeReminderTomorrow = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        reminders: prev.reminders.map((r) => (r.id === id ? { ...r, date: offsetDateISO(1), updatedAt: new Date().toISOString() } : r)),
      }));
      showToast('Snoozed to tomorrow');
    },
    [showToast]
  );

  const handleDeleteReminder = useCallback(
    (id: string) => {
      setState((prev) => ({ ...prev, reminders: prev.reminders.filter((r) => r.id !== id) }));
      showToast('Reminder deleted');
    },
    [showToast]
  );

  /* -------------------------------- Plans -------------------------------- */

  const handleConfirmPlan = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        plans: prev.plans.map((p) => (p.id === id ? { ...p, reviewStatus: 'confirmed', updatedAt: new Date().toISOString() } : p)),
      }));
      showToast('Plan saved to My Plans', 'Open', () => setActivePage('plans'));
    },
    [showToast]
  );

  const handleRejectPlan = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        plans: prev.plans.map((p) => (p.id === id ? { ...p, reviewStatus: 'rejected', updatedAt: new Date().toISOString() } : p)),
      }));
      showToast('Plan rejected', 'Undo', () => {
        setState((prev) => ({
          ...prev,
          plans: prev.plans.map((p) => (p.id === id ? { ...p, reviewStatus: 'pending', updatedAt: new Date().toISOString() } : p)),
        }));
      });
    },
    [showToast]
  );

  const handleRestorePlan = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      plans: prev.plans.map((p) => (p.id === id ? { ...p, reviewStatus: 'pending', updatedAt: new Date().toISOString() } : p)),
    }));
  }, []);

  const handleUpdatePlan = useCallback(
    (id: string, patch: Partial<Plan>, confirm?: boolean) => {
      setState((prev) => ({
        ...prev,
        plans: prev.plans.map((p) =>
          p.id === id ? { ...p, ...patch, reviewStatus: confirm ? 'confirmed' : p.reviewStatus, updatedAt: new Date().toISOString() } : p
        ),
      }));
      showToast(confirm ? 'Plan updated & saved' : 'Plan updated');
    },
    [showToast]
  );

  const handleCreatePlan = useCallback(
    (data: { title: string; summary: string; scope: PlanScope; dateLabel: string; blocks: PlanBlock[] }) => {
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        plans: [{ id: createId('plan'), ...data, reviewStatus: 'confirmed', createdAt: now, updatedAt: now }, ...prev.plans],
      }));
      showToast('Plan created');
    },
    [showToast]
  );

  const handleTogglePlanBlock = useCallback((planId: string, blockId: string) => {
    setState((prev) => ({
      ...prev,
      plans: prev.plans.map((p) =>
        p.id === planId ? { ...p, blocks: p.blocks.map((b) => (b.id === blockId ? { ...b, done: !b.done } : b)), updatedAt: new Date().toISOString() } : p
      ),
    }));
  }, []);

  const handleAddPlanBlock = useCallback((planId: string, block: PlanBlock) => {
    setState((prev) => ({
      ...prev,
      plans: prev.plans.map((p) => (p.id === planId ? { ...p, blocks: [...p.blocks, block], updatedAt: new Date().toISOString() } : p)),
    }));
  }, []);

  const handleRemovePlanBlock = useCallback((planId: string, blockId: string) => {
    setState((prev) => ({
      ...prev,
      plans: prev.plans.map((p) => (p.id === planId ? { ...p, blocks: p.blocks.filter((b) => b.id !== blockId), updatedAt: new Date().toISOString() } : p)),
    }));
  }, []);

  const handleDeletePlan = useCallback(
    (id: string) => {
      setState((prev) => ({ ...prev, plans: prev.plans.filter((p) => p.id !== id) }));
      showToast('Plan deleted');
    },
    [showToast]
  );

  const handleCreateDailyTask = useCallback(
    (data: { title: string; time: string; repeat: 'daily' | 'weekdays'; notes?: string }) => {
      unlockAudio();
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
        void Notification.requestPermission().catch(() => undefined);
      }
      const now = new Date().toISOString();
      const nextDueDate = inferDateForTime(data.time);
      const task: TaskItem = {
        id: createId('task'),
        title: data.title,
        notes: data.notes,
        dueDate: nextDueDate,
        dueTime: data.time,
        priority: 'medium',
        category: 'Daily Routine',
        completed: false,
        repeat: data.repeat,
        reviewStatus: 'confirmed',
        sourceLabel: 'Daily Tasks',
        createdAt: now,
        updatedAt: now,
      };
      setState((prev) => ({ ...prev, tasks: [task, ...prev.tasks] }));
      showToast('Daily task added');
    },
    [showToast]
  );

  const handleResetDailyChecklist = useCallback(() => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      plans: prev.plans.map((p) =>
        p.scope === 'daily'
          ? { ...p, blocks: p.blocks.map((b) => ({ ...b, done: false })), updatedAt: now }
          : p
      ),
      tasks: prev.tasks.map((t) =>
        t.repeat === 'daily' || t.repeat === 'weekdays'
          ? { ...t, completed: false, completedAt: undefined, updatedAt: now }
          : t
      ),
      reminders: prev.reminders.map((r) =>
        r.repeat === 'daily' || r.repeat === 'weekdays'
          ? { ...r, done: false, updatedAt: now }
          : r
      ),
    }));
    showToast('Daily checklist reset for today');
  }, [showToast]);

  const handleAskWakeelAboutPlan = useCallback((plan: Plan) => {
    setActiveConversationId(plan.conversationId ?? null);
    setActivePage('chat');
    setDraftPrefill(`Adjust my "${plan.title}" (${plan.dateLabel}) to `);
  }, []);

  /* -------------------- Documents / Drafts / Calendar -------------------- */

  const handleAddDocument = useCallback(
    (doc: DocumentRecord) => {
      setState((prev) => ({ ...prev, documents: [doc, ...prev.documents] }));
      appendAudit('document.upload', 'user', 'document', doc.id);
      showToast('Document analyzed — confirm extracted fields');
    },
    [appendAudit, showToast]
  );

  const handleVerifyDocument = useCallback(
    (id: string) => {
      setState((prev) => ({ ...prev, documents: prev.documents.map((d) => (d.id === id ? { ...d, verified: true } : d)) }));
      showToast('Document fields verified');
    },
    [showToast]
  );

  const handleUpdateDraftStatus = useCallback(
    (id: string, status: MessageDraft['status']) => {
      setState((prev) => ({ ...prev, drafts: prev.drafts.map((d) => (d.id === id ? { ...d, status } : d)) }));
      showToast(status === 'approved_to_copy' ? 'Draft approved to copy' : 'Draft updated');
    },
    [showToast]
  );

  const handleRunProactiveCheck = useCallback(() => {
    const fresh = runLocalProactiveCheck({
      tasks: stateRef.current.tasks,
      dependencies: stateRef.current.dependencies,
      prefs: stateRef.current.notificationPrefs,
      existing: stateRef.current.notifications,
      ignoreQuietHours: true,
    });
    if (fresh.length > 0) {
      setState((prev) => ({ ...prev, notifications: [...fresh, ...prev.notifications] }));
      showToast(`${fresh.length} new proactive notification(s)`);
    } else {
      showToast('No new alerts right now');
    }
    if (serverInfo.authenticated) void wakeelApi.runProactiveCheck();
  }, [serverInfo.authenticated, showToast]);

  /* ------------------------- Settings & Profile -------------------------- */

  const handleUpdateSettings = useCallback((patch: Partial<AppSettings>) => {
    setState((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }));
  }, []);

  const handleUpdateNotificationPrefs = useCallback((patch: Partial<NotificationPrefs>) => {
    setState((prev) => ({ ...prev, notificationPrefs: { ...prev.notificationPrefs, ...patch } }));
  }, []);

  const handleSaveProfile = useCallback(
    (next: UserProfile) => {
      setState((prev) => ({ ...prev, profile: next }));
      showToast('Profile saved');
    },
    [showToast]
  );

  const handleResetSampleData = useCallback(() => {
    const fresh = createSeedState();
    setState((prev) => ({
      ...fresh,
      profile: {
        ...fresh.profile,
        name: prev.profile.name,
        email: prev.profile.email,
      },
    }));
    setActiveConversationId(null);
    setActivePage('chat');
    showToast('Workspace cleared');
  }, [showToast]);

  const handleAuthenticated = useCallback(
    (session: AuthenticatedSession) => {
      setState((prev) => ({
        ...prev,
        profile: {
          ...prev.profile,
          name: session.name,
          email: session.email,
        },
      }));
      setLocalSessionActive(true);
      try {
        window.localStorage.setItem(
          'shield_session_active_v1',
          JSON.stringify({ name: session.name, email: session.email })
        );
      } catch {
        // Ignore storage error
      }
      setActiveConversationId(null);
      setActivePage('chat');
      if (session.serverAuthenticated) {
        void refreshServer();
      }
      showToast(`Welcome, ${session.name}`);
    },
    [refreshServer, showToast]
  );

  const handleSignOut = useCallback(async () => {
    if (serverInfo.reachable) {
      await wakeelApi.logout();
    }
    setLocalSessionActive(false);
    try {
      window.localStorage.removeItem('shield_session_active_v1');
    } catch {
      // Ignore storage error
    }
    setServerInfo((prev) => ({ ...prev, authenticated: false, user: null }));
    setState((prev) => ({
      ...prev,
      profile: { ...prev.profile, name: '', email: '', role: '' },
    }));
  }, [serverInfo.reachable]);

  const handleClearConversations = useCallback(() => {
    setState((prev) => ({
      ...prev,
      conversations: [],
      tasks: prev.tasks.filter((t) => t.reviewStatus !== 'pending').map((t) => ({ ...t, conversationId: undefined })),
      reminders: prev.reminders.filter((r) => r.reviewStatus !== 'pending').map((r) => ({ ...r, conversationId: undefined })),
      plans: prev.plans.filter((p) => p.reviewStatus !== 'pending').map((p) => ({ ...p, conversationId: undefined })),
    }));
    setActiveConversationId(null);
    showToast('Conversations cleared');
  }, [showToast]);

  const topBarMeta = useMemo(() => {
    const map: Record<NavPage, { title: string; subtitle?: string }> = {
      chat: { title: activeConversation?.title ?? 'New chat', subtitle: activeConversation ? undefined : 'SHIELD · Think. Plan. Protect. Execute.' },
      dashboard: { title: 'Home' },
      daily: { title: 'Daily Tasks' },
      tasks: { title: 'Tasks' },
      plans: { title: 'Plans' },
      reminders: { title: 'Reminders' },
      dependencies: { title: 'Dependencies' },
      documents: { title: 'Documents' },
      drafts: { title: 'Message Drafts' },
      calendar: { title: 'Calendar' },
      activity: { title: 'Activity & Approvals' },
      settings: { title: 'Settings' },
      profile: { title: 'Profile' },
    };
    return map[activePage];
  }, [activePage, activeConversation]);

  const hideBottomNav = activePage === 'chat' && (keyboardOpen || composerFocused);

  const isAuthenticated =
    (serverInfo.authenticated && Boolean(serverInfo.user?.name)) ||
    (localSessionActive && Boolean(state.profile.name.trim()));

  if (!isAuthenticated) {
    return (
      <MotionConfig reducedMotion="user">
        <div
          className="relative flex h-screen-dvh w-full max-w-full overflow-hidden px-safe"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            backgroundImage: 'var(--canvas-glow)',
            color: 'var(--text-primary)',
          }}
        >
          <AmbientBackdrop />
          {authReady ? (
            <AuthGate
              serverReachable={serverInfo.reachable}
              theme={state.settings.theme}
              onToggleTheme={() =>
                handleUpdateSettings({ theme: state.settings.theme === 'dark' ? 'light' : 'dark' })
              }
              onAuthenticated={handleAuthenticated}
            />
          ) : (
            <div className="relative z-10 flex h-full w-full items-center justify-center" aria-busy="true">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--border-subtle)] border-t-[var(--text-primary)]" />
            </div>
          )}
        </div>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
    <div
      className="relative flex h-screen-dvh w-full max-w-full overflow-hidden px-safe"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        backgroundImage: 'var(--canvas-glow)',
        color: 'var(--text-primary)',
        height: viewportHeight ? `${viewportHeight}px` : undefined,
      }}
    >
      <AmbientBackdrop />
      <div className="relative z-10 flex h-full min-w-0 flex-1 overflow-hidden">
      <Sidebar
        activePage={activePage}
        activeConversationId={activeConversationId}
        conversations={state.conversations}
        profile={state.profile}
        openTaskCount={counts.openTaskCount}
        pendingReviewCount={counts.pendingReviewCount}
        activeReminderCount={counts.activeReminderCount}
        pendingApprovalCount={counts.pendingApprovalCount}
        desktopOpen={desktopSidebarOpen}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onToggleDesktop={() => setDesktopSidebarOpen((v) => !v)}
        onNewConversation={handleNewConversation}
        onSelectConversation={handleSelectConversation}
        onRenameConversation={handleRenameConversation}
        onDeleteConversation={handleDeleteConversation}
        onNavigate={(page) => setActivePage(page)}
      />

      <main className="relative flex min-w-0 flex-1 flex-col">
        <TopBar
          activePage={activePage}
          title={topBarMeta.title}
          subtitle={topBarMeta.subtitle}
          operatingMode={state.settings.operatingMode}
          heyShieldEnabled={heyShieldEnabled}
          unreadNotifications={counts.unreadNotifications}
          desktopSidebarOpen={desktopSidebarOpen}
          theme={state.settings.theme}
          onToggleTheme={() =>
            handleUpdateSettings({ theme: state.settings.theme === 'dark' ? 'light' : 'dark' })
          }
          onChangeMode={(mode) => handleUpdateSettings({ operatingMode: mode })}
          onToggleHeyShield={() =>
            setHeyShieldEnabled((v) => {
              const next = !v;
              showToast(next ? 'Listening for "Hey SHIELD"' : '"Hey SHIELD" paused');
              return next;
            })
          }
          onTriggerHeyShield={() => setHeyShieldTick((t) => t + 1)}
          onToggleNotifications={() => setNotifOpen((v) => !v)}
          onOpenVoiceTask={() => setVoiceTaskOpen(true)}
          onExpandDesktopSidebar={() => setDesktopSidebarOpen(true)}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          onNewConversation={handleNewConversation}
          onRenameActiveConversation={activeConversation ? (next) => handleRenameConversation(activeConversation.id, next) : undefined}
          pendingCountInChat={pendingCountInActiveChat}
        />

        {!isOnline && (
          <div
            className="shrink-0 border-b px-3 py-1.5 text-center text-[11px] font-medium"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            role="status"
          >
            Offline — changes stay safely saved on this device.
          </div>
        )}

        <AnimatePresence mode="wait">
        <motion.div
          key={activePage}
          {...PAGE_TRANSITION}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
        <Suspense fallback={<div className="mx-auto w-full max-w-xl p-5"><LoadingSkeleton rows={4} /></div>}>

        <NotificationCenter
          open={notifOpen}
          notifications={state.notifications}
          onClose={() => setNotifOpen(false)}
          onMarkRead={(id) =>
            setState((prev) => ({
              ...prev,
              notifications: prev.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
            }))
          }
          onMarkAllRead={() =>
            setState((prev) => ({
              ...prev,
              notifications: prev.notifications.map((n) => ({ ...n, read: true })),
            }))
          }
          onRunCheck={handleRunProactiveCheck}
          onNavigate={(page) => setActivePage(page)}
        />

        {activePage === 'chat' && (
          <ChatView
            conversation={activeConversation}
            conversations={state.conversations}
            serverEngineActive={serverInfo.authenticated}
            tasks={state.tasks}
            plans={state.plans}
            reminders={state.reminders}
            drafts={state.drafts}
            documents={state.documents}
            agentRuns={state.agentRuns}
            approvals={state.approvals}
            settings={state.settings}
            isResponding={isResponding}
            draftPrefill={draftPrefill}
            onClearPrefill={() => setDraftPrefill(null)}
            onUpdateSettings={handleUpdateSettings}
            onSendMessage={handleSendMessage}
            onNewConversation={handleNewConversation}
            onSelectConversation={handleSelectConversation}
            onDeleteConversation={handleDeleteConversation}
            onOpenVoiceTask={() => setVoiceTaskOpen(true)}
            onComposerFocusChange={setComposerFocused}
            onConfirmTask={handleConfirmTask}
            onConfirmTasksBulk={handleConfirmTasksBulk}
            onRejectTask={handleRejectTask}
            onRestoreTask={handleRestoreTask}
            onUpdateTask={handleUpdateTask}
            onConfirmReminder={handleConfirmReminder}
            onRejectReminder={handleRejectReminder}
            onRestoreReminder={handleRestoreReminder}
            onUpdateReminder={handleUpdateReminder}
            onConfirmPlan={handleConfirmPlan}
            onRejectPlan={handleRejectPlan}
            onRestorePlan={handleRestorePlan}
            onUpdatePlan={handleUpdatePlan}
            onDecideApproval={handleDecideApproval}
            onUpdateDraftStatus={handleUpdateDraftStatus}
            onVerifyDocument={handleVerifyDocument}
            onNavigateTasks={() => setActivePage('tasks')}
            onNavigatePlans={() => setActivePage('plans')}
            onNavigateReminders={() => setActivePage('reminders')}
          />
        )}

        {activePage === 'dashboard' && (
          <DashboardView
            profile={state.profile}
            tasks={state.tasks}
            dependencies={state.dependencies}
            plans={state.plans}
            reminders={state.reminders}
            agentRuns={state.agentRuns}
            auditLogs={state.auditLogs}
            onNavigate={setActivePage}
            onNewConversation={handleNewConversation}
            onOpenConversation={handleSelectConversation}
            onOpenVoiceTask={() => setVoiceTaskOpen(true)}
            onToggleTask={handleToggleTask}
            onConfirmTask={handleConfirmTask}
            onRejectTask={handleRejectTask}
            onRestoreTask={handleRestoreTask}
            onUpdateTask={handleUpdateTask}
            onToggleReminderDone={handleToggleReminderDone}
            onDeleteReminder={handleDeleteReminder}
            onTogglePlanBlock={handleTogglePlanBlock}
          />
        )}

        {activePage === 'daily' && (
          <DailyTasksView
            plans={state.plans}
            tasks={state.tasks}
            reminders={state.reminders}
            onTogglePlanBlock={handleTogglePlanBlock}
            onAddPlanBlock={handleAddPlanBlock}
            onRemovePlanBlock={handleRemovePlanBlock}
            onDeletePlan={handleDeletePlan}
            onToggleTask={handleToggleTask}
            onDeleteTask={handleDeleteTask}
            onToggleReminderDone={handleToggleReminderDone}
            onDeleteReminder={handleDeleteReminder}
            onCreateDailyTask={handleCreateDailyTask}
            onResetDailyChecklist={handleResetDailyChecklist}
            onBuildScheduleInChat={() => {
              setActiveConversationId(null);
              setActivePage('chat');
              setDraftPrefill('I want a daily schedule for 9:00 a.m. to 5:00 p.m.');
            }}
          />
        )}

        {activePage === 'tasks' && (
          <TasksView
            tasks={state.tasks}
            dependencies={state.dependencies}
            defaultCategory={state.settings.defaultCategory}
            defaultPriority={state.settings.defaultPriority}
            onCreateTask={handleCreateTask}
            onToggleTask={handleToggleTask}
            onUpdateTask={handleUpdateTask}
            onConfirmTask={handleConfirmTask}
            onRejectTask={handleRejectTask}
            onDeleteTask={handleDeleteTask}
            onClearCompleted={handleClearCompletedTasks}
            onConvertToReminder={handleConvertTaskToReminder}
            onOpenConversation={handleSelectConversation}
            onOpenVoiceTask={() => setVoiceTaskOpen(true)}
            onAddDependency={handleAddDependency}
          />
        )}

        {activePage === 'plans' && (
          <PlansView
            plans={state.plans}
            tasks={state.tasks}
            dependencies={state.dependencies}
            onCreatePlan={handleCreatePlan}
            onToggleBlock={handleTogglePlanBlock}
            onAddBlock={handleAddPlanBlock}
            onRemoveBlock={handleRemovePlanBlock}
            onConfirmPlan={handleConfirmPlan}
            onRejectPlan={handleRejectPlan}
            onDeletePlan={handleDeletePlan}
            onAskWakeelAboutPlan={handleAskWakeelAboutPlan}
            onOpenConversation={handleSelectConversation}
            onNavigate={setActivePage}
            onUpdateTask={handleUpdateTask}
            onToggleTask={handleToggleTask}
            onDeleteTask={handleDeleteTask}
            onAddDependency={handleAddDependency}
            onTriggerReplan={() => {
              setActiveConversationId(null);
              setActivePage('chat');
              setDraftPrefill('Re-plan my open tasks and resolve any blocked or conflicting deadlines around my working hours.');
            }}
          />
        )}

        {activePage === 'reminders' && (
          <RemindersView
            reminders={state.reminders}
            onCreateReminder={handleCreateReminder}
            onUpdateReminder={handleUpdateReminder}
            onToggleDone={handleToggleReminderDone}
            onSnoozeTomorrow={handleSnoozeReminderTomorrow}
            onConfirmReminder={handleConfirmReminder}
            onRejectReminder={handleRejectReminder}
            onDeleteReminder={handleDeleteReminder}
            onOpenConversation={handleSelectConversation}
          />
        )}

        {activePage === 'dependencies' && (
          <DependenciesView
            tasks={state.tasks}
            dependencies={state.dependencies}
            verifiedRules={state.verifiedRules}
            onAddDependency={handleAddDependency}
            onRemoveDependency={handleRemoveDependency}
            onApplySuggestedDate={(taskId, nextDate) => handleUpdateTask(taskId, { dueDate: nextDate })}
          />
        )}

        {activePage === 'documents' && (
          <DocumentsView
            documents={state.documents}
            tasks={state.tasks}
            onAddDocument={handleAddDocument}
            onVerifyDocument={handleVerifyDocument}
            onLinkTask={(docId, taskId) =>
              setState((prev) => ({
                ...prev,
                documents: prev.documents.map((d) => (d.id === docId ? { ...d, linkedTaskId: taskId || undefined } : d)),
              }))
            }
            onDeleteDocument={(id) => {
              setState((prev) => ({ ...prev, documents: prev.documents.filter((d) => d.id !== id) }));
              showToast('Document removed');
            }}
            onCreateTaskFromAction={(title, sourceDoc) =>
              handleCreateTask({ title, notes: `From document: ${sourceDoc}`, priority: 'medium', category: 'Admin & Legal' })
            }
          />
        )}

        {activePage === 'drafts' && (
          <DraftsView
            drafts={state.drafts}
            senderName={state.profile.name}
            onSaveDraft={(draft) => {
              setState((prev) => ({ ...prev, drafts: [draft, ...prev.drafts] }));
              showToast('Draft saved');
            }}
            onUpdateDraftStatus={handleUpdateDraftStatus}
            onDeleteDraft={(id) => {
              setState((prev) => ({ ...prev, drafts: prev.drafts.filter((d) => d.id !== id) }));
              showToast('Draft deleted');
            }}
          />
        )}

        {activePage === 'calendar' && (
          <CalendarView
            events={state.calendarEvents}
            tasks={state.tasks}
            profile={state.profile}
            googleOAuthConfigured={serverInfo.googleCalendarOAuthConfigured}
            onAddEvent={(ev: CalendarEvent) => {
              setState((prev) => ({ ...prev, calendarEvents: [...prev.calendarEvents, ev] }));
              showToast(ev.status === 'proposed' ? 'Slot proposed — authorize to confirm' : 'Event added');
            }}
            onConfirmEvent={(id) => {
              setState((prev) => ({
                ...prev,
                calendarEvents: prev.calendarEvents.map((e) => (e.id === id ? { ...e, status: 'confirmed' } : e)),
              }));
              appendAudit('calendar.authorize', 'user', 'calendar_event', id);
              showToast('Event authorized');
            }}
            onDeleteEvent={(id) => {
              setState((prev) => ({ ...prev, calendarEvents: prev.calendarEvents.filter((e) => e.id !== id) }));
              showToast('Event removed');
            }}
          />
        )}

        {activePage === 'activity' && (
          <ActivityView
            agentRuns={state.agentRuns}
            approvals={state.approvals}
            auditLogs={state.auditLogs}
            onDecideApproval={handleDecideApproval}
          />
        )}

        {activePage === 'settings' && (
          <SettingsView
            settings={state.settings}
            memories={state.memories}
            notificationPrefs={state.notificationPrefs}
            serverInfo={serverInfo}
            onUpdateSettings={handleUpdateSettings}
            onAddMemory={(item: MemoryItem) => {
              setState((prev) => ({ ...prev, memories: [item, ...prev.memories] }));
              appendAudit('memory.create', 'user', 'memory', item.id);
              showToast('Memory saved');
            }}
            onUpdateMemory={(id, patch) =>
              setState((prev) => ({
                ...prev,
                memories: prev.memories.map((m) => (m.id === id ? { ...m, ...patch, updatedAt: new Date().toISOString() } : m)),
              }))
            }
            onDeleteMemory={(id) => {
              setState((prev) => ({ ...prev, memories: prev.memories.filter((m) => m.id !== id) }));
              appendAudit('memory.delete', 'user', 'memory', id);
              showToast('Memory deleted');
            }}
            onUpdateNotificationPrefs={handleUpdateNotificationPrefs}
            onRunProactiveCheck={handleRunProactiveCheck}
            onExportData={() => {
              exportStateAsJson(state);
              showToast('Workspace exported');
            }}
            onResetSampleData={handleResetSampleData}
            onClearConversations={handleClearConversations}
            onOpenProfile={() => setActivePage('profile')}
            onRefreshServer={() => void refreshServer()}
            onToast={(msg) => showToast(msg)}
          />
        )}

        {activePage === 'profile' && (
          <ProfileView
            profile={state.profile}
            conversationCount={state.conversations.length}
            confirmedTaskCount={counts.confirmedTaskCount}
            planCount={state.plans.filter((p) => p.reviewStatus === 'confirmed').length}
            onSaveProfile={handleSaveProfile}
            onNavigate={setActivePage}
            googlePermissions={state.settings.googlePermissions}
            serverInfo={serverInfo}
            onChangeGooglePermissions={(googlePermissions) => handleUpdateSettings({ googlePermissions })}
            onRefreshServer={() => void refreshServer()}
            onToast={(msg) => showToast(msg)}
            onSignOut={() => void handleSignOut()}
          />
        )}
        </Suspense>
        </motion.div>
        </AnimatePresence>

        {!hideBottomNav && (
          <BottomNav
            activePage={activePage}
            openTaskCount={counts.openTaskCount}
            pendingReviewCount={counts.pendingReviewCount}
            onNavigate={(page) => setActivePage(page)}
          />
        )}
      </main>

      {voiceModalMounted && (
        <Suspense fallback={null}>
          <VoiceTaskModal
            open={voiceTaskOpen}
            voiceLanguage={state.settings.voiceLanguage}
            defaultPriority={state.settings.defaultPriority}
            defaultCategory={state.settings.defaultCategory}
            onClose={() => setVoiceTaskOpen(false)}
            onSaveVoiceTask={handleSaveVoiceTask}
          />
        </Suspense>
      )}

      {activePage !== 'chat' && !keyboardOpen && (
        <motion.button
          type="button"
          initial={{ scale: 0.88, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 440, damping: 28 }}
          whileTap={{ scale: 0.92 }}
          onClick={() => {
            if (!heyShieldEnabled) setHeyShieldEnabled(true);
            setHeyShieldTick((t) => t + 1);
          }}
          aria-label="Talk to SHIELD assistant"
          title="Ask SHIELD — speak naturally and get tasks done"
          className="fixed bottom-[calc(88px+env(safe-area-inset-bottom,0px))] right-[calc(0.875rem+env(safe-area-inset-right,0px))] z-30 inline-flex h-12 w-12 items-center justify-center gap-2 rounded-full border font-display text-sm font-bold sm:h-12 sm:w-auto sm:px-5 lg:bottom-6 lg:right-[calc(1.5rem+env(safe-area-inset-right,0px))]"
          style={{
            backgroundColor: 'var(--accent)',
            borderColor: 'var(--border-strong)',
            color: 'var(--accent-ink)',
            boxShadow:
              'inset 0 1px 0 rgba(255, 255, 255, 0.45), 0 14px 32px rgba(0, 0, 0, 0.34)',
          }}
        >
          <Mic className="h-5 w-5" strokeWidth={2.4} />
          <span className="hidden sm:inline">Ask SHIELD</span>
        </motion.button>
      )}

      <HeyShieldController
        enabled={heyShieldEnabled}
        manualTriggerTick={heyShieldTick}
        voiceLanguage={state.settings.voiceLanguage}
        defaultPriority={state.settings.defaultPriority}
        defaultCategory={state.settings.defaultCategory}
        userName={state.profile.name}
        tasks={state.tasks}
        reminders={state.reminders}
        plans={state.plans}
        dependencies={state.dependencies}
        onEnabledChange={setHeyShieldEnabled}
        onNavigate={(page) => setActivePage(page)}
        onCompleteTask={(taskId) => {
          const target = stateRef.current.tasks.find((t) => t.id === taskId);
          if (target && !target.completed) handleToggleTask(taskId);
        }}
        onDeleteTask={handleDeleteTask}
        onRunAgentPrompt={handleRunAgentFromVoice}
        onSaveTask={handleSaveVoiceTask}
      />

      <DeadlineAlarmOverlay
        alarms={activeAlarms}
        nowMs={alarmNowMs}
        muted={alarmMuted}
        onToggleMute={() => setAlarmMuted((v) => !v)}
        onMarkDone={handleMarkAlarmDone}
        onSnooze={handleSnoozeAlarm}
        onDismiss={handleDismissAlarm}
        onDismissAll={handleDismissAllAlarms}
      />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
      </div>
    </div>
    </MotionConfig>
  );
}
