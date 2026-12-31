import { useState } from 'react';
import { Check, Copy, Mail, Trash2 } from 'lucide-react';
import type { LanguageCode, MessageDraft } from '../types/wakeel';
import { buildDraftMessage } from '../lib/multilingual';
import { createId } from '../lib/date';

interface DraftsViewProps {
  drafts: MessageDraft[];
  senderName: string;
  onSaveDraft: (draft: MessageDraft) => void;
  onUpdateDraftStatus: (id: string, status: MessageDraft['status']) => void;
  onDeleteDraft: (id: string) => void;
}

export function DraftsView({
  drafts,
  senderName,
  onSaveDraft,
  onUpdateDraftStatus,
  onDeleteDraft,
}: DraftsViewProps) {
  const [channel, setChannel] = useState<MessageDraft['channel']>('email');
  const [language, setLanguage] = useState<LanguageCode>('en');
  const [tone, setTone] = useState<MessageDraft['tone']>('professional');
  const [lengthMode, setLengthMode] = useState<MessageDraft['lengthMode']>('short');
  const [recipient, setRecipient] = useState('');
  const [topic, setTopic] = useState('');
  const [dateHint, setDateHint] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const preview = buildDraftMessage({
    channel,
    language,
    tone,
    lengthMode,
    recipient,
    topic: topic || 'our upcoming follow-up',
    dateHint: dateHint || undefined,
    senderName,
  });

  const handleSave = () => {
    onSaveDraft({
      id: createId('drf'),
      channel,
      language,
      tone,
      lengthMode,
      recipient,
      subject: preview.subject,
      body: preview.body,
      status: 'draft',
      createdAt: new Date().toISOString(),
    });
  };

  const copyText = async (id: string, subject: string | undefined, body: string) => {
    try {
      await navigator.clipboard.writeText(subject ? `Subject: ${subject}\n\n${body}` : body);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Clipboard unavailable.
    }
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8 wakeel-scroll">
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <h2 className="text-xl font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            Message Drafts
          </h2>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
            Draft emails, WhatsApp messages, follow-ups, and appointment requests in English, Tamil, or Hindi. All drafts require preview before sending.
          </p>
        </div>

        {/* Builder */}
        <section
          className="rounded-xl border p-5 space-y-4"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <select
              value={channel}
              onChange={(e) => setChannel(e.target.value as MessageDraft['channel'])}
              className="rounded-lg border px-2.5 py-2 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              aria-label="Message channel"
            >
              <option value="email">Email</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="followup">Follow-up</option>
              <option value="appointment">Appointment</option>
            </select>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as LanguageCode)}
              className="rounded-lg border px-2.5 py-2 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              aria-label="Language"
            >
              <option value="en">English</option>
              <option value="ta">Tamil (தமிழ்)</option>
              <option value="hi">Hindi (हिन्दी)</option>
            </select>
            <select
              value={tone}
              onChange={(e) => setTone(e.target.value as MessageDraft['tone'])}
              className="rounded-lg border px-2.5 py-2 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              aria-label="Tone"
            >
              <option value="professional">Professional</option>
              <option value="friendly">Friendly</option>
              <option value="concise">Concise</option>
              <option value="formal">Formal</option>
            </select>
            <select
              value={lengthMode}
              onChange={(e) => setLengthMode(e.target.value as MessageDraft['lengthMode'])}
              className="rounded-lg border px-2.5 py-2 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              aria-label="Length"
            >
              <option value="short">Short</option>
              <option value="detailed">Detailed</option>
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="text"
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="Recipient name"
              className="rounded-lg border px-3 py-2 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Topic (e.g., proposal timeline)"
              className="rounded-lg border px-3 py-2 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
            <input
              type="text"
              value={dateHint}
              onChange={(e) => setDateHint(e.target.value)}
              placeholder="Timing hint (e.g., Friday 10 AM)"
              className="rounded-lg border px-3 py-2 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
          </div>

          <div
            className="rounded-lg border p-3.5 text-xs"
            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
          >
            {preview.subject && (
              <div className="mb-2 font-semibold" style={{ color: 'var(--text-primary)' }}>
                Subject: {preview.subject}
              </div>
            )}
            <pre className="whitespace-pre-wrap font-sans leading-relaxed" style={{ color: 'var(--text-primary)' }}>
              {preview.body}
            </pre>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => void copyText('preview', preview.subject, preview.body)}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium hover:bg-[var(--bg-hover)]"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            >
              {copiedId === 'preview' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedId === 'preview' ? 'Copied' : 'Copy preview'}
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="rounded-lg px-4 py-2 text-xs font-medium hover:opacity-90"
              style={{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }}
            >
              Save draft
            </button>
          </div>
        </section>

        {/* Saved drafts */}
        <section className="space-y-3">
          <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            Saved drafts ({drafts.length})
          </h3>
          {drafts.length === 0 ? (
            <div
              className="rounded-xl border px-6 py-10 text-center text-xs"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
            >
              <Mail className="mx-auto mb-2 h-4 w-4" />
              No saved drafts yet.
            </div>
          ) : (
            drafts.map((d) => (
              <div
                key={d.id}
                className="rounded-xl border p-4 text-xs space-y-2"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold capitalize" style={{ color: 'var(--text-primary)' }}>
                    {d.channel} · {d.language.toUpperCase()} · {d.tone} ({d.lengthMode})
                  </div>
                  <div className="flex items-center gap-2">
                    {d.status === 'draft' && (
                      <button
                        type="button"
                        onClick={() => onUpdateDraftStatus(d.id, 'approved_to_copy')}
                        className="rounded-md px-2 py-1 text-[11px] font-medium"
                        style={{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }}
                      >
                        Approve
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void copyText(d.id, d.subject, d.body)}
                      className="rounded-md border px-2 py-1 text-[11px] hover:bg-[var(--bg-hover)]"
                      style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                    >
                      {copiedId === d.id ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteDraft(d.id)}
                      aria-label="Delete draft"
                      className="rounded p-1 hover:bg-[var(--bg-hover)]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                {d.subject && (
                  <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                    Subject: {d.subject}
                  </div>
                )}
                <pre className="whitespace-pre-wrap rounded-lg border p-3 font-sans leading-relaxed" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                  {d.body}
                </pre>
              </div>
            ))
          )}
        </section>
      </div>
    </div>
  );
}
