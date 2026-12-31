import { X } from 'lucide-react';

export interface ToastItem {
  id: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastProps {
  toast: ToastItem | null;
  onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  if (!toast) return null;

  return (
    <div
      className="pointer-events-none fixed left-[calc(1rem+env(safe-area-inset-left,0px))] right-[calc(1rem+env(safe-area-inset-right,0px))] top-[calc(10px+env(safe-area-inset-top,0px))] z-[45] mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-sm animate-wakeel-in lg:bottom-5 lg:left-auto lg:right-[calc(1.25rem+env(safe-area-inset-right,0px))] lg:top-auto lg:mx-0 lg:w-auto"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderColor: 'var(--border-strong)',
        color: 'var(--text-primary)',
      }}
      role="status"
      aria-live="polite"
    >
      <span className="min-w-0 break-words">{toast.message}</span>
      {toast.actionLabel && toast.onAction && (
        <button
          type="button"
          onClick={() => {
            toast.onAction?.();
            onDismiss();
          }}
          className="pointer-events-auto min-h-[36px] shrink-0 rounded-lg px-2 text-xs font-semibold underline underline-offset-2 transition-opacity hover:opacity-80"
          style={{ color: 'var(--accent-text)' }}
        >
          {toast.actionLabel}
        </button>
      )}
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="pointer-events-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)]"
        style={{ color: 'var(--text-secondary)' }}
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
