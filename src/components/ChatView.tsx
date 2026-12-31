import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, CheckCheck, Copy, FileText, History, Mic, Plus, Sparkles, Trash2 } from 'lucide-react';
import type {
  AgentRun,
  AppSettings,
  ApprovalItem,
  Attachment,
  Conversation,
  DocumentRecord,
  MessageDraft,
  Plan,
  Reminder,
  TaskItem,
} from '../types/wakeel';
import { formatFileSize, formatMessageTime } from '../lib/date';
import { ShieldLogo } from './ShieldLogo';
import { ChatComposer } from './ChatComposer';
import { BottomSheet } from './BottomSheet';
import {
  PlanResultCard,
  ReminderExtractionCard,
  TaskExtractionCard,
} from './ExtractionCards';
import { AgentRunCard } from './AgentRunCard';
import { DraftCard } from './DraftCard';
import { DocumentCard } from './DocumentCard';
import { LoadingSkeleton } from './MotionPrimitives';

interface ChatViewProps {
  conversation: Conversation | null;
  conversations: Conversation[];
  serverEngineActive: boolean;
  tasks: TaskItem[];
  plans: Plan[];
  reminders: Reminder[];
  drafts: MessageDraft[];
  documents: DocumentRecord[];
  agentRuns: AgentRun[];
  approvals: ApprovalItem[];
  settings: AppSettings;
  isResponding: boolean;
  draftPrefill: string | null;
  onClearPrefill: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onSendMessage: (payload: {
    text: string;
    attachments: Attachment[];
    viaVoice: boolean;
  }) => void;
  onNewConversation: () => void;
  onSelectConversation: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  onOpenVoiceTask: () => void;
  onComposerFocusChange?: (focused: boolean) => void;
  onConfirmTask: (id: string) => void;
  onConfirmTasksBulk: (ids: string[]) => void;
  onRejectTask: (id: string) => void;
  onRestoreTask: (id: string) => void;
  onUpdateTask: (id: string, patch: Partial<TaskItem>, confirm?: boolean) => void;
  onConfirmReminder: (id: string) => void;
  onRejectReminder: (id: string) => void;
  onRestoreReminder: (id: string) => void;
  onUpdateReminder: (id: string, patch: Partial<Reminder>, confirm?: boolean) => void;
  onConfirmPlan: (id: string) => void;
  onRejectPlan: (id: string) => void;
  onRestorePlan: (id: string) => void;
  onUpdatePlan: (id: string, patch: Partial<Plan>, confirm?: boolean) => void;
  onDecideApproval: (id: string, decision: 'approved' | 'rejected') => void;
  onUpdateDraftStatus: (id: string, status: MessageDraft['status']) => void;
  onVerifyDocument: (id: string) => void;
  onNavigateTasks: () => void;
  onNavigatePlans: () => void;
  onNavigateReminders: () => void;
}

const STARTER_PROMPTS = [
  {
    title: 'Break down a goal',
    subtitle: 'Passport, visa, flight & meeting',
    prompt: 'I need to renew my passport, book a flight, apply for my visa and attend a meeting next Friday.',
  },
  {
    title: 'Order tasks',
    subtitle: 'Detect what comes first',
    prompt: 'Tomorrow morning I need to visit the bank, but before that I have to collect the documents from my office.',
  },
  {
    title: 'UAE residency chain',
    subtitle: 'Verified official sources',
    prompt: 'Help me organize my Ejari registration, residence visa renewal, and Emirates ID renewal with official sources.',
  },
  {
    title: 'Draft an email',
    subtitle: 'Preview before sending',
    prompt: 'Draft a short professional email to Daniel about the updated proposal timeline.',
  },
];

function StreamingText({ text, shouldStream }: { text: string; shouldStream: boolean }) {
  const [visibleLen, setVisibleLen] = useState(shouldStream ? 0 : text.length);

  useEffect(() => {
    if (!shouldStream) {
      setVisibleLen(text.length);
      return;
    }
    setVisibleLen(0);
    const step = Math.max(3, Math.ceil(text.length / 28));
    const id = window.setInterval(() => {
      setVisibleLen((prev) => {
        if (prev + step >= text.length) {
          window.clearInterval(id);
          return text.length;
        }
        return prev + step;
      });
    }, 18);
    return () => window.clearInterval(id);
  }, [text, shouldStream]);

  return <p className="whitespace-pre-wrap">{text.slice(0, visibleLen)}</p>;
}

export function ChatView({
  conversation,
  conversations,
  serverEngineActive,
  tasks,
  plans,
  reminders,
  drafts,
  documents,
  agentRuns,
  approvals,
  settings,
  isResponding,
  draftPrefill,
  onClearPrefill,
  onUpdateSettings,
  onSendMessage,
  onNewConversation,
  onSelectConversation,
  onDeleteConversation,
  onOpenVoiceTask,
  onComposerFocusChange,
  onConfirmTask,
  onConfirmTasksBulk,
  onRejectTask,
  onRestoreTask,
  onUpdateTask,
  onConfirmReminder,
  onRejectReminder,
  onRestoreReminder,
  onUpdateReminder,
  onConfirmPlan,
  onRejectPlan,
  onRestorePlan,
  onUpdatePlan,
  onDecideApproval,
  onUpdateDraftStatus,
  onVerifyDocument,
  onNavigateTasks,
  onNavigatePlans,
  onNavigateReminders,
}: ChatViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const seenMessageIdsRef = useRef<Set<string>>(new Set());

  const taskMap = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const planMap = useMemo(() => new Map(plans.map((p) => [p.id, p])), [plans]);
  const reminderMap = useMemo(() => new Map(reminders.map((r) => [r.id, r])), [reminders]);
  const draftMap = useMemo(() => new Map(drafts.map((d) => [d.id, d])), [drafts]);
  const docMap = useMemo(() => new Map(documents.map((d) => [d.id, d])), [documents]);
  const runMap = useMemo(() => new Map(agentRuns.map((r) => [r.id, r])), [agentRuns]);
  const aprMap = useMemo(() => new Map(approvals.map((a) => [a.id, a])), [approvals]);

  const messageCount = conversation?.messages.length ?? 0;

  // Snapshot existing message IDs on conversation switch so only newly generated messages stream
  useEffect(() => {
    seenMessageIdsRef.current = new Set(conversation?.messages.map((m) => m.id) ?? []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation?.id]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (messageCount === 0) {
      el.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [conversation?.id, messageCount, isResponding]);

  const copyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Clipboard unavailable.
    }
  };

  const hasMessages = Boolean(conversation && conversation.messages.length > 0);
  const lastMsgId = conversation?.messages[conversation.messages.length - 1]?.id;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Compact mobile/desktop chat toolbar: History, New Chat, real engine badge */}
      <div
        className="flex shrink-0 items-center justify-between gap-2 px-3.5 py-2 sm:px-6"
        style={{ backgroundColor: 'transparent' }}
      >
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 text-xs font-medium hover:bg-[var(--bg-hover)]"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            <History className="h-3.5 w-3.5" />
            History ({conversations.length})
          </button>
          <button
            type="button"
            onClick={onNewConversation}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-full border px-3 text-xs font-semibold hover:bg-[var(--bg-hover)]"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            <Plus className="h-3.5 w-3.5" />
            New
          </button>
        </div>
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10.5px] font-semibold"
          style={{
            backgroundColor: serverEngineActive ? 'var(--accent-soft)' : 'var(--bg-surface)',
            color: serverEngineActive ? 'var(--accent-text)' : 'var(--text-muted)',
          }}
        >
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: serverEngineActive ? 'var(--accent)' : 'var(--text-muted)' }}
          />
          {serverEngineActive ? 'API Agent' : 'Local Engine'}
        </span>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-3.5 sm:px-6 wakeel-scroll">
        {!hasMessages ? (
          <div className="mx-auto flex min-h-full max-w-xl flex-col items-center justify-center py-5 text-center">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 320, damping: 24 }}
            >
              <ShieldLogo size={48} className="mb-3.5" />
            </motion.div>
            <div
              className="text-[11px] font-semibold uppercase tracking-[0.16em]"
              style={{ color: 'var(--accent-text)' }}
            >
              SHIELD · Think. Plan. Protect. Execute.
            </div>
            <h2 className="heading-hero mt-2" style={{ color: 'var(--text-primary)' }}>
              How can I help?
            </h2>
            <p className="mt-2 max-w-sm text-[12.5px] leading-relaxed sm:text-[14px]" style={{ color: 'var(--text-secondary)' }}>
              Ask anything, create tasks, build plans, or check your schedule. Every external action asks for your approval.
            </p>

            <div className="mt-5 grid w-full grid-cols-1 gap-2 text-left sm:grid-cols-2">
              {STARTER_PROMPTS.map((item) => (
                <motion.button
                  key={item.title}
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={() => onSendMessage({ text: item.prompt, attachments: [], viaVoice: false })}
                  className="flex min-h-[54px] flex-col justify-center rounded-2xl border px-3.5 py-2 transition-colors hover:bg-[var(--bg-elevated)] sm:min-h-[60px] sm:px-4 sm:py-2.5"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex items-center gap-1.5 text-[13px] font-semibold sm:text-[14.5px]" style={{ color: 'var(--text-primary)' }}>
                    <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
                    {item.title}
                  </div>
                  <div className="mt-0.5 text-[11px] sm:text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                    {item.subtitle}
                  </div>
                </motion.button>
              ))}
            </div>
          </div>
        ) : (
          <div className={`mx-auto max-w-2xl py-4 lg:max-w-3xl ${settings.compactMessages ? 'space-y-4' : 'space-y-6'}`}>
            {conversation?.messages.map((message) => {
              if (message.role === 'user') {
                return (
                  <motion.div
                    key={message.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.18 }}
                    className="flex flex-col items-end"
                  >
                    <div
                      className="max-w-[88%] rounded-[22px] rounded-br-md px-3.5 py-2.5 text-[13.5px] leading-relaxed sm:max-w-[78%] sm:px-4 sm:py-3 sm:text-[15px]"
                      style={{
                        backgroundColor: 'var(--bg-user-bubble)',
                        color: 'var(--text-user-bubble)',
                      }}
                    >
                      {message.attachments && message.attachments.length > 0 && (
                        <div className="mb-2 flex flex-wrap gap-1.5">
                          {message.attachments.map((att) => (
                            <span
                              key={att.id}
                              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px]"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              <FileText className="h-3 w-3 shrink-0" />
                              <span className="max-w-[130px] truncate">{att.name}</span>
                              <span className="tabular-nums opacity-75">{formatFileSize(att.size)}</span>
                            </span>
                          ))}
                        </div>
                      )}
                      <p className="whitespace-pre-wrap">{message.content}</p>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 px-1 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {message.viaVoice && (
                        <span className="inline-flex items-center gap-0.5">
                          <Mic className="h-2.5 w-2.5" />
                          Voice
                        </span>
                      )}
                      <span>{formatMessageTime(message.createdAt)}</span>
                    </div>
                  </motion.div>
                );
              }

              const isFreshAssistantMsg =
                message.id === lastMsgId && !seenMessageIdsRef.current.has(message.id);
              const msgTasks = (message.extractedTaskIds ?? [])
                .map((id) => taskMap.get(id))
                .filter((t): t is TaskItem => Boolean(t));
              const pendingMsgTaskIds = msgTasks.filter((t) => t.reviewStatus === 'pending').map((t) => t.id);
              const msgReminders = (message.extractedReminderIds ?? [])
                .map((id) => reminderMap.get(id))
                .filter((r): r is Reminder => Boolean(r));
              const msgPlan = message.extractedPlanId ? planMap.get(message.extractedPlanId) : undefined;
              const msgDrafts = (message.draftIds ?? [])
                .map((id) => draftMap.get(id))
                .filter((d): d is MessageDraft => Boolean(d));
              const msgDocs = (message.documentIds ?? [])
                .map((id) => docMap.get(id))
                .filter((d): d is DocumentRecord => Boolean(d));
              const msgRun = message.agentRunId ? runMap.get(message.agentRunId) : undefined;
              const msgApprovals = (message.approvalIds ?? [])
                .map((id) => aprMap.get(id))
                .filter((a): a is ApprovalItem => Boolean(a));

              return (
                <motion.div
                  key={message.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22 }}
                  className="flex items-start gap-2.5 sm:gap-3"
                >
                  <div className="mt-1 hidden shrink-0 sm:block">
                    <ShieldLogo size={26} />
                  </div>

                  <div className="min-w-0 flex-1 space-y-3">
                    <div>
                      <div
                        className="inline-block max-w-full rounded-[22px] rounded-tl-md border px-3.5 py-2.5 text-[13.5px] leading-[1.55] sm:px-4 sm:py-3 sm:text-[15px] sm:leading-[1.6]"
                        style={{
                          backgroundColor: 'var(--bg-ai-bubble)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <div className="mb-1.5 flex items-center gap-2 sm:hidden">
                          <ShieldLogo size={18} />
                          <span className="font-display text-xs font-bold tracking-wide">SHIELD</span>
                        </div>
                        <StreamingText text={message.content} shouldStream={isFreshAssistantMsg} />
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-2 px-1 text-[10.5px] tabular-nums sm:text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                        <span>{formatMessageTime(message.createdAt)}</span>
                        {message.languageLabel && <span>· {message.languageLabel}</span>}
                        <button
                          type="button"
                          onClick={() => copyMessage(message.id, message.content)}
                          className="inline-flex min-h-[28px] items-center gap-1 rounded-full px-2 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                        >
                          {copiedId === message.id ? (
                            <>
                              <Check className="h-3 w-3" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              Copy
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {msgRun && (
                      <AgentRunCard
                        run={msgRun}
                        approvals={msgApprovals}
                        onDecideApproval={onDecideApproval}
                      />
                    )}

                    {msgDocs.length > 0 && (
                      <div className="space-y-2">
                        {msgDocs.map((doc) => (
                          <DocumentCard key={doc.id} doc={doc} onVerify={onVerifyDocument} />
                        ))}
                      </div>
                    )}

                    {msgDrafts.length > 0 && (
                      <div className="space-y-2">
                        {msgDrafts.map((draft) => (
                          <DraftCard
                            key={draft.id}
                            draft={draft}
                            onUpdateStatus={onUpdateDraftStatus}
                          />
                        ))}
                      </div>
                    )}

                    {msgTasks.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                          <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                            Extracted tasks ({msgTasks.length})
                          </span>
                          {pendingMsgTaskIds.length > 1 && (
                            <button
                              type="button"
                              onClick={() => onConfirmTasksBulk(pendingMsgTaskIds)}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-full px-3 text-xs font-semibold"
                              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
                            >
                              <CheckCheck className="h-3.5 w-3.5" />
                              Confirm all
                            </button>
                          )}
                        </div>
                        <div className="space-y-2">
                          {msgTasks.map((task) => (
                            <TaskExtractionCard
                              key={task.id}
                              task={task}
                              onConfirm={onConfirmTask}
                              onReject={onRejectTask}
                              onRestore={onRestoreTask}
                              onUpdate={onUpdateTask}
                              onViewInTasks={onNavigateTasks}
                            />
                          ))}
                        </div>
                      </div>
                    )}

                    {msgReminders.length > 0 && (
                      <div className="space-y-2">
                        <span className="block px-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                          Reminders ({msgReminders.length})
                        </span>
                        <div className="space-y-2">
                          {msgReminders.map((reminder) => (
                            <ReminderExtractionCard
                              key={reminder.id}
                              reminder={reminder}
                              onConfirm={onConfirmReminder}
                              onReject={onRejectReminder}
                              onRestore={onRestoreReminder}
                              onUpdate={onUpdateReminder}
                              onViewInReminders={onNavigateReminders}
                            />
                          ))}
                        </div>
                      </div>
                    )}

                    {msgPlan && (
                      <div className="space-y-2">
                        <span className="block px-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                          Suggested plan
                        </span>
                        <PlanResultCard
                          plan={msgPlan}
                          onConfirm={onConfirmPlan}
                          onReject={onRejectPlan}
                          onRestore={onRestorePlan}
                          onUpdate={onUpdatePlan}
                          onViewInPlans={onNavigatePlans}
                        />
                      </div>
                    )}
                  </div>
                </motion.div>
              );
            })}

            {isResponding && (
              <div className="space-y-2.5 px-1">
                <div className="flex items-center gap-2.5">
                  <ShieldLogo size={24} className="shrink-0" />
                  <div
                    className="inline-flex items-center gap-2 rounded-full border px-4 py-2.5"
                    style={{ backgroundColor: 'var(--bg-ai-bubble)', borderColor: 'var(--border-subtle)' }}
                  >
                    {[0, 0.18, 0.36].map((delay, i) => (
                      <span
                        key={i}
                        className="typing-dot h-2 w-2 rounded-full"
                        style={{
                          backgroundColor: 'var(--accent)',
                          animationDelay: `${delay}s`,
                        }}
                      />
                    ))}
                    <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                      Shield is working…
                    </span>
                  </div>
                </div>
                <div className="max-w-sm pl-8">
                  <LoadingSkeleton rows={1} />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <ChatComposer
        settings={settings}
        disabled={isResponding}
        draftPrefill={draftPrefill}
        onClearPrefill={onClearPrefill}
        onUpdateSettings={onUpdateSettings}
        onOpenVoiceTask={onOpenVoiceTask}
        onSend={onSendMessage}
        onFocusChange={onComposerFocusChange}
      />

      {/* Conversation History Bottom Sheet */}
      <BottomSheet
        open={historyOpen}
        title="Conversations"
        description="Switch chats or start a fresh thread."
        onClose={() => setHistoryOpen(false)}
      >
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => {
              onNewConversation();
              setHistoryOpen(false);
            }}
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full text-sm font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            <Plus className="h-4 w-4" strokeWidth={2.5} />
            New conversation
          </button>

          {conversations.length === 0 ? (
            <p className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              No conversations yet.
            </p>
          ) : (
            <div className="space-y-1.5">
              {conversations
                .slice()
                .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
                .map((c) => {
                  const active = c.id === conversation?.id;
                  return (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-canvas)',
                        borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectConversation(c.id);
                          setHistoryOpen(false);
                        }}
                        className="min-w-0 flex-1 py-1.5 text-left"
                      >
                        <div
                          className="truncate text-sm font-semibold"
                          style={{ color: active ? 'var(--accent-text)' : 'var(--text-primary)' }}
                        >
                          {c.title}
                        </div>
                        <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {c.messages.length} message{c.messages.length === 1 ? '' : 's'}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteConversation(c.id)}
                        aria-label={`Delete ${c.title}`}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      </BottomSheet>
    </div>
  );
}
