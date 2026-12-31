import { useEffect, useState } from 'react';
import { Bell, History, Moon, PanelLeftOpen, Sparkles, Sun } from 'lucide-react';
import type { NavPage, OperatingMode } from '../types/wakeel';

interface TopBarProps {
  activePage: NavPage;
  title: string;
  subtitle?: string;
  operatingMode: OperatingMode;
  heyShieldEnabled: boolean;
  unreadNotifications: number;
  desktopSidebarOpen: boolean;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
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
  heyShieldEnabled,
  unreadNotifications,
  desktopSidebarOpen,
  theme,
  onToggleTheme,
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
      className="liquid-glass-edge flex min-h-[54px] shrink-0 items-center justify-between gap-1.5 border-b px-2 pt-safe sm:gap-2 sm:px-5 lg:mx-3 lg:mt-3 lg:rounded-[22px] lg:border lg:px-4"
      style={{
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
        {/* Always-on SHIELD Agent badge (replaces Normal / Agent toggle) */}
        <button
          type="button"
          onClick={() => (heyShieldEnabled ? onTriggerHeyShield() : onToggleHeyShield())}
          aria-label="SHIELD Agent Mode active — tap to talk"
          title="SHIELD Assistant is always active — tap to talk"
          className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[10.5px] font-semibold transition-colors hover:bg-[var(--bg-hover)] sm:text-[11px]"
          style={{
            backgroundColor: 'var(--accent-soft)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--accent-text)',
          }}
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span>SHIELD</span>
        </button>

        {/* Quick add task shortcut on tablet+ */}
        <button
          type="button"
          onClick={onOpenVoiceTask}
          aria-label="Add task"
          className="hidden h-10 rounded-full border px-3 text-xs font-medium hover:bg-[var(--bg-hover)] md:inline-flex md:items-center md:gap-1.5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          Add task
        </button>

        {/* Global Dark / Light theme toggle */}
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors hover:bg-[var(--bg-hover)] sm:w-auto sm:gap-1.5 sm:px-3"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          {theme === 'dark' ? (
            <>
              <Sun className="h-[17px] w-[17px]" />
              <span className="hidden text-xs font-medium sm:inline">Light</span>
            </>
          ) : (
            <>
              <Moon className="h-[17px] w-[17px]" />
              <span className="hidden text-xs font-medium sm:inline">Dark</span>
            </>
          )}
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
