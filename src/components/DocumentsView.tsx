import { useRef, useState } from 'react';
import { AlertTriangle, Check, FileText, Trash2, Upload } from 'lucide-react';
import type { DocumentRecord, TaskItem } from '../types/wakeel';
import { formatFileSize } from '../lib/date';
import { readAttachmentPreview } from '../lib/assistant';
import { analyzeLocalDocument } from '../lib/agentLocal';

interface DocumentsViewProps {
  documents: DocumentRecord[];
  tasks: TaskItem[];
  onAddDocument: (doc: DocumentRecord) => void;
  onVerifyDocument: (id: string) => void;
  onLinkTask: (docId: string, taskId: string) => void;
  onDeleteDocument: (id: string) => void;
  onCreateTaskFromAction: (title: string, sourceDoc: string) => void;
}

export function DocumentsView({
  documents,
  tasks,
  onAddDocument,
  onVerifyDocument,
  onLinkTask,
  onDeleteDocument,
  onCreateTaskFromAction,
}: DocumentsViewProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [retainContent, setRetainContent] = useState(false);
  const [pastedText, setPastedText] = useState('');

  const handleUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    for (const file of Array.from(files)) {
      const preview = await readAttachmentPreview(file);
      const doc = analyzeLocalDocument({
        file,
        plainText: pastedText.trim() || preview,
        retainContent,
      });
      onAddDocument(doc);
    }
    setPastedText('');
  };

  const openTasks = tasks.filter((t) => t.reviewStatus !== 'rejected');

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8 wakeel-scroll">
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <h2 className="text-xl font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            Documents
          </h2>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
            Upload PDFs, images, receipts, letters, or notes to classify, detect dates, and surface missing checklist items.
          </p>
        </div>

        {/* Upload panel */}
        <section
          className="rounded-xl border p-5 space-y-4"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={retainContent}
                onChange={(e) => setRetainContent(e.target.checked)}
              />
              Retain extracted snippet (off by default to protect sensitive documents)
            </label>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.csv,.json"
              className="hidden"
              onChange={(e) => {
                void handleUpload(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium hover:opacity-90"
              style={{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }}
            >
              <Upload className="h-4 w-4" />
              Upload document
            </button>
          </div>

          <div>
            <label className="mb-1 block text-xs" style={{ color: 'var(--text-muted)' }}>
              Optional OCR transcript / pasted text (for scanned PDFs or images without an OCR provider key)
            </label>
            <textarea
              rows={2}
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              placeholder="Paste text before selecting an image/PDF to extract dates, expiry, and action items locally…"
              className="w-full resize-none rounded-lg border px-3 py-2 text-xs outline-none focus:border-[var(--border-strong)]"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
          </div>
        </section>

        {/* Uploaded records */}
        <div className="space-y-3">
          {documents.length === 0 ? (
            <div
              className="rounded-xl border px-6 py-12 text-center"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <FileText className="mx-auto mb-2 h-5 w-5" style={{ color: 'var(--text-muted)' }} />
              <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                No documents analyzed yet
              </p>
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                SHIELD always asks you to confirm extracted dates and never fabricates OCR text.
              </p>
            </div>
          ) : (
            documents.map((doc) => (
              <div
                key={doc.id}
                className="rounded-xl border p-4 space-y-3 text-xs"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {doc.filename}
                    </div>
                    <div className="mt-0.5 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {doc.docType} · {formatFileSize(doc.size)} ·{' '}
                      {doc.contentRetained ? 'Snippet retained' : 'Raw text discarded'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {!doc.verified ? (
                      <button
                        type="button"
                        onClick={() => onVerifyDocument(doc.id)}
                        className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium"
                        style={{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }}
                      >
                        <Check className="h-3 w-3" />
                        Confirm fields
                      </button>
                    ) : (
                      <span
                        className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px]"
                        style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                      >
                        <Check className="h-3 w-3" />
                        Verified
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteDocument(doc.id)}
                      aria-label={`Delete ${doc.filename}`}
                      className="rounded p-1 hover:bg-[var(--bg-hover)]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {doc.ocrStatus === 'needs_ocr_provider' && (
                  <div
                    className="flex items-start gap-2 rounded-lg border px-3 py-2"
                    style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{doc.ocrNote}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <div className="mb-1 font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Dates &amp; expiry
                    </div>
                    {doc.expiryDate || doc.extractedDates.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {doc.expiryDate && (
                          <span className="rounded border px-2 py-0.5 font-medium" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}>
                            Expiry: {doc.expiryDate}
                          </span>
                        )}
                        {doc.extractedDates.map((d) => (
                          <span key={d} className="rounded border px-2 py-0.5 tabular-nums" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                            {d}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span style={{ color: 'var(--text-muted)' }}>None detected</span>
                    )}
                  </div>

                  <div>
                    <label className="mb-1 block font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Link to task
                    </label>
                    <select
                      value={doc.linkedTaskId ?? ''}
                      onChange={(e) => onLinkTask(doc.id, e.target.value)}
                      className="w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                      style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                    >
                      <option value="">Not linked</option>
                      {openTasks.map((t) => (
                        <option key={t.id} value={t.id}>{t.title}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {doc.actionItems.length > 0 && (
                  <div>
                    <div className="mb-1 font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Extracted action items
                    </div>
                    <div className="space-y-1">
                      {doc.actionItems.map((item, i) => (
                        <div key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}>
                          <span style={{ color: 'var(--text-primary)' }}>{item}</span>
                          <button
                            type="button"
                            onClick={() => onCreateTaskFromAction(item, doc.filename)}
                            className="text-[11px] font-medium hover:underline"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            + Add task
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {doc.missingChecklist.length > 0 && (
                  <div>
                    <div className="mb-1 font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Verification checklist
                    </div>
                    <ul className="space-y-0.5" style={{ color: 'var(--text-muted)' }}>
                      {doc.missingChecklist.map((c, i) => (
                        <li key={i}>• {c}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
