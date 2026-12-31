import { AlertTriangle, Check, FileText } from 'lucide-react';
import type { DocumentRecord } from '../types/wakeel';
import { formatFileSize } from '../lib/date';

interface DocumentCardProps {
  doc: DocumentRecord;
  onVerify: (id: string) => void;
}

export function DocumentCard({ doc, onVerify }: DocumentCardProps) {
  return (
    <div
      className="rounded-xl border p-3.5 text-xs"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <FileText className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--text-secondary)' }} />
          <div className="min-w-0">
            <div className="truncate font-semibold" style={{ color: 'var(--text-primary)' }}>
              {doc.filename}
            </div>
            <div className="mt-0.5 tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {doc.docType} · {formatFileSize(doc.size)} ·{' '}
              {doc.contentRetained ? 'Snippet retained' : 'Raw text not retained'}
            </div>
          </div>
        </div>
        <span
          className="inline-flex shrink-0 items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium"
          style={{
            borderColor: doc.verified ? 'var(--border-strong)' : 'var(--border-subtle)',
            color: doc.verified ? 'var(--text-primary)' : 'var(--text-secondary)',
          }}
        >
          {doc.verified ? (
            <>
              <Check className="h-3 w-3" />
              Verified
            </>
          ) : (
            'Confirm extracted data'
          )}
        </span>
      </div>

      {doc.ocrStatus === 'needs_ocr_provider' && (
        <div
          className="mt-2.5 flex items-start gap-2 rounded-lg border px-2.5 py-2"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{doc.ocrNote}</span>
        </div>
      )}

      {(doc.extractedDates.length > 0 || doc.expiryDate) && (
        <div className="mt-2.5 flex flex-wrap gap-2" style={{ color: 'var(--text-secondary)' }}>
          {doc.expiryDate && (
            <span
              className="rounded border px-2 py-0.5 font-medium"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
            >
              Expiry: {doc.expiryDate}
            </span>
          )}
          {doc.extractedDates.map((d) => (
            <span
              key={d}
              className="rounded border px-2 py-0.5 tabular-nums"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              Date: {d}
            </span>
          ))}
        </div>
      )}

      {doc.actionItems.length > 0 && (
        <div className="mt-2.5">
          <div className="mb-1 font-medium" style={{ color: 'var(--text-secondary)' }}>
            Detected action items
          </div>
          <ul className="space-y-0.5" style={{ color: 'var(--text-primary)' }}>
            {doc.actionItems.map((item, i) => (
              <li key={i}>• {item}</li>
            ))}
          </ul>
        </div>
      )}

      {!doc.verified && (
        <div className="mt-3 flex justify-end border-t pt-2" style={{ borderColor: 'var(--border-subtle)' }}>
          <button
            type="button"
            onClick={() => onVerify(doc.id)}
            className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium hover:opacity-90"
            style={{
              backgroundColor: 'var(--btn-primary-bg)',
              color: 'var(--btn-primary-text)',
            }}
          >
            <Check className="h-3 w-3" />
            I verified against original
          </button>
        </div>
      )}
    </div>
  );
}
