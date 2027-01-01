import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  CheckSquare,
  LayoutGrid,
  PanelLeft,
  Pencil,
  Repeat,
  Search,
  Settings,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react';
import type { Conversation, NavPage, UserProfile } from '../types/wakeel';
import { ShieldLogo } from './ShieldLogo';

interface SidebarProps {
  activePage: NavPage;
  activeConversationId: string | null;
  conversations: Conversation[];
  profile: UserProfile;
  openTaskCount: number;
  pendingReviewCount: number;
  activeReminderCount: number;
  pendingApprovalCount: number;
  desktopOpen: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onToggleDesktop: () => void;
  onNewConversation: () => void;
  onSelectConversation: (id: string) => void;
  onRenameConversation: (id: string, title: string) => void;
  onDeleteConversation: (id: string) => void;
  onNavigate: (page: NavPage) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function Sidebar({
  activePage,
  activeConversationId,
  conversations,
  profile,
  openTaskCount,
  pendingReviewCount,
  desktopOpen,
  mobileOpen,
  onCloseMobile,
  onToggleDesktop,
  onNewConversation,
  onSelectConversation,
  onRenameConversation,
  onDeleteConversation,
  onNavigate,
}: SidebarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (searchOpen) {
      window.setTimeout(() => searchInputRef.current?.focus(), 40);
    }
  }, [searchOpen]);

  const sortedConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...conversations]
      .filter((c) => {
        if (!q) return true;
        if (c.title.toLowerCase().includes(q)) return true;
        return c.messages.some((m) => m.content.toLowerCase().includes(q));
      })
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }, [conversations, searchQuery]);

  const initials = useMemo(() => getInitials(profile.name), [profile.name]);

  const primaryActions: Array<{
    key: string;
    label: string;
    icon: typeof LayoutGrid;
    active: boolean;
    badge?: number;
    onClick: () => void;
  }> = [
    {
      key: 'new-chat',
      label: 'New chat',
      icon: SquarePen,
      active: false,
      onClick: () => {
        onNewConversation();
        onCloseMobile();
      },
    },
    {
      key: 'dashboard',
      label: 'Dashboard',
      icon: LayoutGrid,
      active: activePage === 'dashboard',
      badge: pendingReviewCount > 0 ? pendingReviewCount : undefined,
      onClick: () => {
        onNavigate('dashboard');
        onCloseMobile();
      },
    },
    {
      key: 'daily',
      label: 'Daily Tasks',
      icon: Repeat,
      active: activePage === 'daily',
      onClick: () => {
        onNavigate('daily');
        onCloseMobile();
      },
    },
    {
      key: 'tasks',
      label: 'My Tasks',
      icon: CheckSquare,
      active: activePage === 'tasks',
      badge: openTaskCount > 0 ? openTaskCount : undefined,
      onClick: () => {
        onNavigate('tasks');
        onCloseMobile();
      },
    },
    {
      key: 'settings',
      label: 'Settings',
      icon: Settings,
      active: activePage === 'settings',
      onClick: () => {
        onNavigate('settings');
        onCloseMobile();
      },
    },
  ];

  const startRename = (conv: Conversation) => {
    setEditingId(conv.id);
    setDraftTitle(conv.title);
  };

  const commitRename = () => {
    if (editingId && draftTitle.trim()) {
      onRenameConversation(editingId, draftTitle.trim());
    }
    setEditingId(null);
    setDraftTitle('');
  };

  const closeSearch = () => {
    setSearchOpen(false);
    setSearchQuery('');
  };

  const sidebarContent = (
    <aside
      className="flex h-full w-[260px] shrink-0 flex-col border-r"
      style={{
        backgroundColor: 'var(--bg-sidebar)',
        borderColor: 'var(--border-subtle)',
        backgroundImage: 'none',
      }}
      aria-label="Primary navigation"
    >
      {/* Top header: SHIELD wordmark + Search + Collapse */}
      <div className="flex h-[52px] shrink-0 items-center justify-between px-3">
        <button
          type="button"
          onClick={() => {
            onNavigate('chat');
            onCloseMobile();
          }}
          className="flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-[var(--bg-hover)]"
        >
          <ShieldLogo size={20} />
          <span className="text-[15.5px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            SHIELD
          </span>
        </button>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
            title="Search chats"
            aria-label={searchOpen ? 'Close search' : 'Search chats'}
            className="flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: searchOpen ? 'var(--text-primary)' : 'var(--text-secondary)' }}
          >
            <Search className="h-[17px] w-[17px]" strokeWidth={1.8} />
          </button>

          <button
            type="button"
            onClick={onToggleDesktop}
            title="Collapse sidebar"
            aria-label="Collapse sidebar"
            className="hidden h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)] lg:flex"
            style={{ color: 'var(--text-secondary)' }}
          >
            <PanelLeft className="h-[17px] w-[17px]" strokeWidth={1.8} />
          </button>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="flex h-9 w-9 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)] lg:hidden"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Inline search input (toggled by header magnifying glass) */}
      <AnimatePresence initial={false}>
        {searchOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="overflow-hidden px-3 pb-2"
          >
            <div
              className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') closeSearch();
                }}
                placeholder="Search chats..."
                className="min-w-0 flex-1 bg-transparent text-[13px] outline-none"
                style={{ color: 'var(--text-primary)' }}
                aria-label="Search conversations"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="rounded p-0.5 hover:bg-[var(--bg-hover)]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Scrollable ChatGPT-style nav + Recents */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2 wakeel-scroll">
        <nav aria-label="Primary actions" className="space-y-0.5 pb-4 pt-1">
          {primaryActions.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={item.onClick}
                className="flex w-full items-center justify-between rounded-[10px] px-2.5 py-2 text-[14px] transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: item.active ? 'var(--bg-elevated)' : 'transparent',
                  color: item.active ? 'var(--text-primary)' : 'var(--text-primary)',
                  fontWeight: item.active ? 500 : 400,
                }}
              >
                <span className="flex items-center gap-3">
                  <Icon
                    className="h-[17px] w-[17px] shrink-0"
                    strokeWidth={1.75}
                    style={{ color: item.active ? 'var(--text-primary)' : 'var(--text-secondary)' }}
                  />
                  {item.label}
                </span>
                {item.badge !== undefined && (
                  <span
                    className="rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Recents list — stretches to fill remaining sidebar height */}
        <section aria-label="Recents" className="flex min-h-0 flex-1 flex-col pt-1">
          <div
            className="px-2.5 pb-1.5 text-[12.5px] font-normal"
            style={{ color: 'var(--text-muted)' }}
          >
            Recents
          </div>

          {sortedConversations.length === 0 ? (
            <p className="px-2.5 py-2 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
              {searchQuery.trim() ? 'No matching chats.' : 'No chats yet.'}
            </p>
          ) : (
            <ul className="space-y-0.5">
              {sortedConversations.map((conv) => {
                const isActive = activePage === 'chat' && activeConversationId === conv.id;
                const isEditing = editingId === conv.id;
                return (
                  <li key={conv.id} className="group relative">
                    {isEditing ? (
                      <div
                        className="flex items-center gap-1 rounded-[10px] px-2.5 py-1.5"
                        style={{ backgroundColor: 'var(--bg-elevated)' }}
                      >
                        <input
                          type="text"
                          autoFocus
                          value={draftTitle}
                          onChange={(e) => setDraftTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename();
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="min-w-0 flex-1 bg-transparent text-[13.5px] outline-none"
                          style={{ color: 'var(--text-primary)' }}
                          aria-label="Rename conversation"
                        />
                        <button
                          type="button"
                          onClick={commitRename}
                          aria-label="Save name"
                          className="rounded p-1 hover:bg-[var(--bg-hover)]"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div
                        className="flex items-center rounded-[10px] transition-colors hover:bg-[var(--bg-hover)]"
                        style={{
                          backgroundColor: isActive ? 'var(--bg-elevated)' : 'transparent',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectConversation(conv.id);
                            onCloseMobile();
                          }}
                          className="min-w-0 flex-1 rounded-[10px] px-2.5 py-2 text-left text-[13.5px] leading-snug"
                          style={{
                            color: isActive ? 'var(--text-primary)' : 'var(--text-primary)',
                            fontWeight: isActive ? 500 : 400,
                            opacity: isActive ? 1 : 0.88,
                          }}
                        >
                          <span className="block truncate">{conv.title}</span>
                        </button>
                        <div className="flex shrink-0 items-center gap-0.5 pr-1.5 opacity-70 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100">
                          <button
                            type="button"
                            onClick={() => startRename(conv)}
                            title="Rename"
                            aria-label={`Rename ${conv.title}`}
                            className="rounded-md p-1 hover:bg-[var(--bg-hover)]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteConversation(conv.id)}
                            title="Delete"
                            aria-label={`Delete ${conv.title}`}
                            className="rounded-md p-1 hover:bg-[var(--bg-hover)]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Bottom Profile row — minimal ChatGPT footer */}
      <div className="shrink-0 px-2 pb-3 pt-1">
        <button
          type="button"
          onClick={() => {
            onNavigate('profile');
            onCloseMobile();
          }}
          className="flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left transition-colors hover:bg-[var(--bg-hover)]"
          style={{
            backgroundColor: activePage === 'profile' ? 'var(--bg-elevated)' : 'transparent',
          }}
        >
          <div
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
            }}
          >
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13.5px] font-medium leading-tight" style={{ color: 'var(--text-primary)' }}>
              {profile.name || 'Account'}
            </div>
            <div className="truncate text-[11.5px] leading-tight" style={{ color: 'var(--text-muted)' }}>
              {profile.role || (profile.email && !profile.email.endsWith('@local.shield') ? profile.email : 'Personal account')}
            </div>
          </div>
        </button>
      </div>
    </aside>
  );

  return (
    <>
      <div className={`hidden h-full lg:block ${desktopOpen ? '' : 'lg:hidden'}`}>{sidebarContent}</div>
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: 0.18, ease: 'easeOut' } }}
              exit={{ opacity: 0, transition: { duration: 0.15, ease: 'easeIn' } }}
              className="absolute inset-0"
              style={{ backgroundColor: 'var(--backdrop)', willChange: 'opacity' }}
              onClick={onCloseMobile}
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0, transition: { duration: 0.24, ease: [0.32, 0.72, 0, 1] } }}
              exit={{ x: '-100%', transition: { duration: 0.18, ease: [0.4, 0, 1, 1] } }}
              className="relative z-10 h-full"
              style={{ willChange: 'transform' }}
            >
              {sidebarContent}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
