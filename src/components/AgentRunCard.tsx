import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { AgentRun, ApprovalItem } from '../types/wakeel';

interface AgentRunCardProps {
  run: AgentRun;
  approvals: ApprovalItem[];
  onDecideApproval: (id: string, decision: 'approved' | 'rejected') => void;
}

export function AgentRunCard({ run, approvals, onDecideApproval }: AgentRunCardProps) {
  const [expanded, setExpanded] = useState(run.status === 'waiting_approval' || run.errors.length > 0);
  const [showSummary, setShowSummary] = useState(false);

  const statusLabel =
    run.status === 'waiting_approval'
      ? 'Awaiting approval'
      : run.status === 'completed_with_warnings'
      ? 'Completed with warnings'
      : run.status === 'failed'
      ? 'Failed'
      : 'Completed';

  return (
    <div
      className="rounded-xl border text-xs"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Header summary */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
      >
        <div className="flex min-w-0 items-center gap-2">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
          )}
          <span className="font-medium capitalize" style={{ color: 'var(--text-primary)' }}>
            {run.mode === 'agent' ? 'Agent Run' : 'Reasoning & Tools'}
          </span>
          <span style={{ color: 'var(--text-muted)' }}>·</span>
          <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
            {run.agentsUsed.join(', ')}
          </span>
        </div>
        <span
          className="shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium"
          style={{
            backgroundColor:
              run.status === 'waiting_approval' ? 'var(--bg-elevated)' : 'transparent',
            borderColor:
              run.status === 'waiting_approval' ? 'var(--border-strong)' : 'var(--border-subtle)',
            color:
              run.status === 'waiting_approval' ? 'var(--text-primary)' : 'var(--text-secondary)',
          }}
        >
          {statusLabel}
        </span>
      </button>

      <AnimatePresence initial={false}>
      {expanded && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="overflow-hidden"
        >
        <div
          className="space-y-3 border-t px-3.5 py-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {/* Current objective & step */}
          <div className="flex flex-wrap justify-between gap-2">
            <div className="min-w-0">
              <span style={{ color: 'var(--text-muted)' }}>Objective: </span>
              <span style={{ color: 'var(--text-primary)' }}>{run.objective}</span>
            </div>
            {run.currentStep && (
              <div style={{ color: 'var(--text-secondary)' }}>{run.currentStep}</div>
            )}
          </div>

          {/* Step timeline */}
          <div className="space-y-1.5">
            {run.steps.map((step) => (
              <div
                key={step.id}
                className="flex items-start gap-2 rounded-lg border px-2.5 py-1.5"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <span className="mt-0.5 shrink-0">
                  {step.status === 'completed' ? (
                    <Check className="h-3.5 w-3.5" style={{ color: 'var(--text-primary)' }} />
                  ) : step.status === 'waiting_approval' ? (
                    <ShieldCheck className="h-3.5 w-3.5" style={{ color: 'var(--text-primary)' }} />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5" style={{ color: 'var(--text-secondary)' }} />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                      {step.agent}
                    </span>
                    <span style={{ color: 'var(--text-muted)' }}>·</span>
                    <span style={{ color: 'var(--text-secondary)' }}>{step.action}</span>
                    {step.tool && (
                      <code
                        className="rounded px-1 py-0.5 text-[10px]"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        {step.tool}
                      </code>
                    )}
                  </div>
                  <p className="mt-0.5 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    {step.detail}
                  </p>
                </div>
              </div>
            ))}
          </div>

          {/* Expandable reasoning summary (safe concise decisions only — no raw chain-of-thought) */}
          {run.reasoningSummary.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setShowSummary((v) => !v)}
                className="inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline"
                style={{ color: 'var(--text-secondary)' }}
              >
                {showSummary ? 'Hide decision summary' : 'Show decision summary'}
              </button>
              {showSummary && (
                <ul
                  className="mt-1.5 space-y-1 rounded-lg border px-3 py-2"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {run.reasoningSummary.map((line, i) => (
                    <li key={i}>• {line}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Verified official sources */}
          {run.sources.length > 0 && (
            <div className="space-y-1.5">
              <div className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                Verified official sources
              </div>
              {run.sources.map((src) => (
                <div
                  key={src.sourceUrl}
                  className="rounded-lg border px-2.5 py-2"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                      {src.title}
                    </span>
                    <a
                      href={src.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 underline-offset-2 hover:underline"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Official portal
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Jurisdiction: {src.jurisdiction} · Verified: {src.verifiedAt}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Safety warnings / errors */}
          {run.errors.length > 0 && (
            <div
              className="rounded-lg border px-3 py-2"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              {run.errors.map((err, i) => (
                <div key={i}>{err}</div>
              ))}
            </div>
          )}

          {/* Pending Approval Cards */}
          {approvals.length > 0 && (
            <div className="space-y-2 pt-1">
              <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                Approval required
              </div>
              {approvals.map((apr) => (
                <div
                  key={apr.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2.5"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor:
                      apr.status === 'pending' ? 'var(--border-strong)' : 'var(--border-subtle)',
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                      {apr.targetSummary}
                    </div>
                    <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Action type: {apr.actionType.replace(/_/g, ' ')}
                    </div>
                  </div>
                  {apr.status === 'pending' ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onDecideApproval(apr.id, 'approved')}
                        className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium hover:opacity-90"
                        style={{
                          backgroundColor: 'var(--btn-primary-bg)',
                          color: 'var(--btn-primary-text)',
                        }}
                      >
                        <Check className="h-3 w-3" />
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => onDecideApproval(apr.id, 'rejected')}
                        className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs hover:bg-[var(--bg-hover)]"
                        style={{
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <X className="h-3 w-3" />
                        Reject
                      </button>
                    </div>
                  ) : (
                    <span
                      className="rounded border px-2 py-0.5 text-[11px] capitalize"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: apr.status === 'approved' ? 'var(--text-primary)' : 'var(--text-muted)',
                      }}
                    >
                      {apr.status}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
}
