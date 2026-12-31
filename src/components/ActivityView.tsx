import { useState } from 'react';
import { Check, ShieldCheck, X } from 'lucide-react';
import type { AgentRun, ApprovalItem, AuditEntry } from '../types/wakeel';
import { formatMessageTime } from '../lib/date';
import { AgentRunCard } from './AgentRunCard';

interface ActivityViewProps {
  agentRuns: AgentRun[];
  approvals: ApprovalItem[];
  auditLogs: AuditEntry[];
  onDecideApproval: (id: string, decision: 'approved' | 'rejected') => void;
}

export function ActivityView({
  agentRuns,
  approvals,
  auditLogs,
  onDecideApproval,
}: ActivityViewProps) {
  const [tab, setTab] = useState<'approvals' | 'runs' | 'audit'>('approvals');
  const pendingCount = approvals.filter((a) => a.status === 'pending').length;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8 wakeel-scroll">
      <div className="mx-auto max-w-4xl space-y-5">
        <div>
          <h2 className="text-xl font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            Activity &amp; Approvals
          </h2>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
            Inspect agent execution timelines, approve or reject gated actions, and review security audit logs.
          </p>
        </div>

        <div className="flex items-center gap-1 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
          {[
            { id: 'approvals' as const, label: 'Pending approvals', count: pendingCount },
            { id: 'runs' as const, label: 'Agent runs', count: agentRuns.length },
            { id: 'audit' as const, label: 'Audit log', count: auditLogs.length },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className="relative inline-flex items-center gap-2 px-3 py-2.5 text-sm"
              style={{
                color: tab === item.id ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontWeight: tab === item.id ? 500 : 400,
              }}
            >
              {item.label}
              <span
                className="rounded px-1.5 py-0.5 text-[11px] tabular-nums"
                style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)' }}
              >
                {item.count}
              </span>
              {tab === item.id && (
                <span className="absolute inset-x-0 bottom-0 h-[2px]" style={{ backgroundColor: 'var(--text-primary)' }} />
              )}
            </button>
          ))}
        </div>

        {tab === 'approvals' && (
          <div className="space-y-2.5">
            {approvals.length === 0 ? (
              <div
                className="rounded-xl border px-6 py-12 text-center text-xs"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
              >
                <ShieldCheck className="mx-auto mb-2 h-5 w-5" />
                No approvals queued right now. External actions, bookings, and memory updates will appear here.
              </div>
            ) : (
              approvals.map((apr) => (
                <div
                  key={apr.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-xs"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: apr.status === 'pending' ? 'var(--border-strong)' : 'var(--border-subtle)',
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                      {apr.targetSummary}
                    </div>
                    <div className="mt-1" style={{ color: 'var(--text-muted)' }}>
                      {apr.actionType.replace(/_/g, ' ')} · {formatMessageTime(apr.createdAt)}
                    </div>
                  </div>
                  {apr.status === 'pending' ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onDecideApproval(apr.id, 'approved')}
                        className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium"
                        style={{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }}
                      >
                        <Check className="h-3.5 w-3.5" />
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => onDecideApproval(apr.id, 'rejected')}
                        className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs hover:bg-[var(--bg-hover)]"
                        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                      >
                        <X className="h-3.5 w-3.5" />
                        Reject
                      </button>
                    </div>
                  ) : (
                    <span className="rounded border px-2 py-0.5 capitalize" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                      {apr.status}
                    </span>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'runs' && (
          <div className="space-y-3">
            {agentRuns.length === 0 ? (
              <p className="rounded-xl border py-12 text-center text-xs" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                Send a message in Chat (Normal or Agent Mode) to inspect multi-agent execution timelines.
              </p>
            ) : (
              agentRuns.map((run) => (
                <AgentRunCard
                  key={run.id}
                  run={run}
                  approvals={approvals.filter((a) => a.runId === run.id)}
                  onDecideApproval={onDecideApproval}
                />
              ))
            )}
          </div>
        )}

        {tab === 'audit' && (
          <div className="divide-y rounded-xl border" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
            {auditLogs.length === 0 ? (
              <p className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                No audit events recorded yet.
              </p>
            ) : (
              auditLogs.map((a) => (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                  <div>
                    <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                      {a.eventType}
                    </span>
                    <span className="ml-2" style={{ color: 'var(--text-muted)' }}>
                      actor: {a.actor}
                    </span>
                  </div>
                  <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {formatMessageTime(a.createdAt)}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
