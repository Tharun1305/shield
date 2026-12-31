import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, Bell, CheckCheck, RefreshCw, X } from 'lucide-react';
import type { AppNotification, NavPage } from '../types/wakeel';
import { formatMessageTime } from '../lib/date';

interface NotificationCenterProps {
  open: boolean;
  notifications: AppNotification[];
  onClose: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onRunCheck: () => void;
  onNavigate: (page: NavPage) => void;
}

export function NotificationCenter({
  open,
  notifications,
  onClose,
  onMarkRead,
  onMarkAllRead,
  onRunCheck,
  onNavigate,
}: NotificationCenterProps) {
  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0, y: -8, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.18, ease: [0.32, 0.72, 0, 1] } }}
          exit={{ opacity: 0, y: -6, scale: 0.97, transition: { duration: 0.13, ease: [0.4, 0, 1, 1] } }}
          className="liquid-glass-overlay fixed right-3 top-[64px] z-40 w-[min(360px,calc(100vw-24px))] rounded-2xl border p-3 lg:top-[76px]"
          style={{
            borderColor: 'var(--border-strong)',
            willChange: 'transform, opacity',
          }}
          role="dialog"
          aria-label="Notification center"
        >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4" style={{ color: 'var(--text-primary)' }} />
          <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            Notifications
          </span>
          {unreadCount > 0 && (
            <span
              className="rounded px-1.5 py-0.5 text-[10px] font-medium tabular-nums"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--text-primary)',
              }}
            >
              {unreadCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onRunCheck}
            title="Run proactive check now"
            aria-label="Run proactive check now"
            className="rounded p-1 hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              title="Mark all read"
              aria-label="Mark all read"
              className="rounded p-1 hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              <CheckCheck className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close notifications"
            className="rounded p-1 hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="max-h-[340px] space-y-1.5 overflow-y-auto wakeel-scroll">
        {notifications.length === 0 ? (
          <p className="py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
            No notifications right now.
          </p>
        ) : (
          notifications.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => {
                onMarkRead(n.id);
                if (n.actionPage) {
                  onNavigate(n.actionPage);
                  onClose();
                }
              }}
              className="flex w-full items-start gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: n.read ? 'transparent' : 'var(--bg-canvas)',
                borderColor: n.read ? 'var(--border-subtle)' : 'var(--border-strong)',
              }}
            >
              {n.severity === 'warning' ? (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-primary)' }} />
              ) : (
                <Bell className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                    {n.title}
                  </span>
                  <span className="shrink-0 text-[10px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {formatMessageTime(n.createdAt)}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                  {n.body}
                </p>
              </div>
            </button>
          ))
        )}
      </div>

      <div className="mt-2.5 flex justify-end border-t pt-2" style={{ borderColor: 'var(--border-subtle)' }}>
        <button
          type="button"
          onClick={() => {
            onNavigate('settings');
            onClose();
          }}
          className="text-[11px] hover:underline"
          style={{ color: 'var(--text-muted)' }}
        >
          Configure frequency &amp; quiet hours
        </button>
      </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
