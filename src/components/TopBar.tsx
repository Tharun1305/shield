import { useEffect, useState } from 'react';
import { Bell, History, Mic, PanelLeftOpen } from 'lucide-react';
import type { NavPage, OperatingMode } from '../types/wakeel';

interface TopBarProps {
  activePage: NavPage;
  title: string;
  subtitle?: string;
  operatingMode: OperatingMode;
  heyShieldEnabled: boolean;
  unreadNotifications: number;
  desktopSidebarOpen: boolean;
  onChangeMode: (mode: OperatingMode) => void;
  onToggleHeyShield: () => void;
  onTriggerHeyShield: () => void;
  onToggleNotifications: () => void;
  onOpenVoiceTask: () => void;
  onExpandDesktopSidebar: () => void;
  onOpenMobileSidebar: () => void;
  onNewConversation: () => void;
  onRenameActiveConversation?: (nextTitle: string) => void;
  pendingCountInChat?: number;
}

export function TopBar({
  activePage,
  title,
  operatingMode,
  heyShieldEnabled,
  unreadNotifications,
  desktopSidebarOpen,
  onChangeMode,
  onToggleHeyShield,
  onTriggerHeyShield,
  onToggleNotifications,
  onOpenVoiceTask,
  onExpandDesktopSidebar,
  onOpenMobileSidebar,
  onRenameActiveConversation,
}: TopBarProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);

  useEffect(() => {
    setDraft(title);
    setEditing(false);
  }, [title]);

  const commit = () => {
    setEditing(false);
    const trimmed = draft.trim();
    if (trimmed && trimmed !== title && onRenameActiveConversation) {
      onRenameActiveConversation(trimmed);
    } else {
      setDraft(title);
    }
  };

  return (
    <header
      className="flex min-h-[54px] shrink-0 items-center justify-between gap-1.5 border-b px-2 pt-safe sm:gap-2 sm:px-5"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        {/* On mobile, Chat history drawer button (bottom nav handles main routes) */}
        <button
          type="button"
          onClick={onOpenMobileSidebar}
          aria-label="Open menu and conversation history"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)] lg:hidden"
          style={{ color: 'var(--text-secondary)' }}
        >
          <History className="h-5 w-5" />
        </button>

        {!desktopSidebarOpen && (
          <button
            type="button"
            onClick={onExpandDesktopSidebar}
            title="Expand sidebar"
            aria-label="Expand sidebar"
            className="hidden h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)] lg:flex"
            style={{ color: 'var(--text-secondary)' }}
          >
            <PanelLeftOpen className="h-4.5 w-4.5" />
          </button>
        )}

        {activePage === 'chat' && onRenameActiveConversation && editing ? (
          <input
            type="text"
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit();
              if (e.key === 'Escape') {
                setDraft(title);
                setEditing(false);
              }
            }}
            className="w-40 max-w-full rounded-xl border px-2.5 py-1.5 text-sm font-semibold outline-none sm:w-64"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          />
        ) : activePage === 'chat' && onRenameActiveConversation ? (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="truncate rounded-xl px-1.5 py-1 font-display text-[15px] font-bold tracking-tight hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-primary)' }}
          >
            {title}
          </button>
        ) : (
          <span
            className="truncate font-display text-[15px] font-bold tracking-tight"
            style={{ color: 'var(--text-primary)' }}
          >
            {title}
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {/* Compact Normal / Agent mode switch (fits cleanly down to 320px!) */}
        <div
          className="inline-flex shrink-0 rounded-full border p-0.5 text-[10.5px] sm:text-[11px]"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
          role="group"
          aria-label="Operating mode"
        >
          {(['normal', 'agent'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => onChangeMode(m)}
              className="min-h-[34px] rounded-full px-2 font-semibold capitalize transition-colors sm:px-2.5"
              style={{
                backgroundColor: operatingMode === m ? 'var(--accent-soft)' : 'transparent',
                color: operatingMode === m ? 'var(--accent-text)' : 'var(--text-muted)',
              }}
            >
              {m === 'agent' ? 'Agent' : 'Normal'}
            </button>
          ))}
        </div>

        {/* Hey SHIELD mic pill */}
        <button
          type="button"
          onClick={() => (heyShieldEnabled ? onTriggerHeyShield() : onToggleHeyShield())}
          onContextMenu={(e) => {
            e.preventDefault();
            onToggleHeyShield();
          }}
          aria-label={heyShieldEnabled ? 'Activate Hey SHIELD' : 'Enable Hey SHIELD'}
          title={
            heyShieldEnabled
              ? 'Listening for "Hey SHIELD" — tap to speak, right-click to pause'
              : 'Enable "Hey SHIELD" wake word'
          }
          className="flex h-11 w-11 shrink-0 items-center justify-center gap-1.5 rounded-full transition-colors hover:bg-[var(--bg-hover)] sm:w-auto sm:px-3"
          style={{
            color: heyShieldEnabled ? 'var(--accent-text)' : 'var(--text-secondary)',
          }}
        >
          <span className="relative flex h-5 w-5 items-center justify-center">
            <Mic className="h-[18px] w-[18px]" />
            {heyShieldEnabled && (
              <span
                className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full"
                style={{ backgroundColor: 'var(--accent)' }}
              />
            )}
          </span>
          <span className="hidden text-xs font-semibold sm:inline">Hey SHIELD</span>
        </button>

        {/* Quick voice task shortcut on tablet+ */}
        <button
          type="button"
          onClick={onOpenVoiceTask}
          aria-label="Create task by voice"
          className="hidden h-10 rounded-full border px-3 text-xs font-medium hover:bg-[var(--bg-hover)] md:inline-flex md:items-center md:gap-1.5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          Voice task
        </button>

        {/* Notifications */}
        <button
          type="button"
          onClick={onToggleNotifications}
          aria-label={unreadNotifications > 0 ? `Notifications, ${unreadNotifications} unread` : 'Notifications'}
          className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-secondary)' }}
        >
          <Bell className="h-[19px] w-[19px]" />
          {unreadNotifications > 0 && (
            <span
              className="absolute right-2 top-2 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[9.5px] font-bold tabular-nums"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-ink)',
              }}
            >
              {unreadNotifications > 9 ? '9+' : unreadNotifications}
            </span>
          )}
        </button>
      </div>
    </header>
  );
}
