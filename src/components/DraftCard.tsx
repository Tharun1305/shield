import { useState } from 'react';
import { Check, Copy, Mail, MessageCircle } from 'lucide-react';
import type { MessageDraft } from '../types/wakeel';

interface DraftCardProps {
  draft: MessageDraft;
  onUpdateStatus?: (id: string, status: MessageDraft['status']) => void;
}

const LANG_NAME: Record<MessageDraft['language'], string> = {
  en: 'English',
  ta: 'Tamil',
  hi: 'Hindi',
};

export function DraftCard({ draft, onUpdateStatus }: DraftCardProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const content = draft.subject ? `Subject: ${draft.subject}\n\n${draft.body}` : draft.body;
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable.
    }
  };

  return (
    <div
      className="rounded-xl border p-3.5 text-xs"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {draft.channel === 'whatsapp' ? (
            <MessageCircle className="h-3.5 w-3.5" style={{ color: 'var(--text-secondary)' }} />
          ) : (
            <Mail className="h-3.5 w-3.5" style={{ color: 'var(--text-secondary)' }} />
          )}
          <span className="font-semibold capitalize" style={{ color: 'var(--text-primary)' }}>
            {draft.channel} draft (preview only)
          </span>
          <span style={{ color: 'var(--text-muted)' }}>
            {LANG_NAME[draft.language]} · {draft.tone} · {draft.lengthMode}
          </span>
        </div>
        <span
          className="rounded border px-1.5 py-0.5 text-[10px]"
          style={{
            borderColor: 'var(--border-subtle)',
            color: draft.status === 'approved_to_copy' ? 'var(--text-primary)' : 'var(--text-muted)',
          }}
        >
          {draft.status === 'approved_to_copy' ? 'Approved' : draft.status === 'rejected' ? 'Rejected' : 'Not sent'}
        </span>
      </div>

      {draft.subject && (
        <div className="mt-2 font-medium" style={{ color: 'var(--text-primary)' }}>
          Subject: {draft.subject}
        </div>
      )}

      <pre
        className="mt-2 whitespace-pre-wrap rounded-lg border p-3 font-sans text-xs leading-relaxed"
        style={{
          backgroundColor: 'var(--bg-canvas)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-primary)',
        }}
      >
        {draft.body}
      </pre>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          SHIELD never sends external messages automatically.
        </span>
        <div className="flex items-center gap-1.5">
          {draft.status === 'draft' && onUpdateStatus && (
            <button
              type="button"
              onClick={() => onUpdateStatus(draft.id, 'approved_to_copy')}
              className="rounded-md px-2.5 py-1 text-xs font-medium hover:opacity-90"
              style={{
                backgroundColor: 'var(--btn-primary-bg)',
                color: 'var(--btn-primary-text)',
              }}
            >
              Approve draft
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs hover:bg-[var(--bg-hover)]"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>
    </div>
  );
}
