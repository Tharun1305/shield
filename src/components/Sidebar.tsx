import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  Bell,
  Calendar,
  CalendarRange,
  Check,
  CheckSquare,
  FileText,
  GitBranch,
  LayoutDashboard,
  Mail,
  MessageSquare,
  PanelLeftClose,
  Pencil,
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
  if (parts.length === 0) return 'W';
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
  activeReminderCount,
  pendingApprovalCount,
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

  const sortedConversations = useMemo(
    () =>
      [...conversations].sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      ),
    [conversations]
  );

  const initials = useMemo(() => getInitials(profile.name), [profile.name]);

  const workspaceItems: Array<{
    id: NavPage;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, badge: pendingReviewCount > 0 ? pendingReviewCount : undefined },
    { id: 'tasks', label: 'My Tasks', icon: CheckSquare, badge: openTaskCount > 0 ? openTaskCount : undefined },
    { id: 'plans', label: 'My Plans', icon: CalendarRange },
    { id: 'reminders', label: 'Reminders', icon: Bell, badge: activeReminderCount > 0 ? activeReminderCount : undefined },
  ];

  const agentItems: Array<{
    id: NavPage;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }> = [
    { id: 'dependencies', label: 'Dependencies', icon: GitBranch },
    { id: 'documents', label: 'Documents', icon: FileText },
    { id: 'drafts', label: 'Drafts', icon: Mail },
    { id: 'calendar', label: 'Calendar', icon: Calendar },
    { id: 'activity', label: 'Activity', icon: Activity, badge: pendingApprovalCount > 0 ? pendingApprovalCount : undefined },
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

  const renderNavList = (items: typeof workspaceItems) => (
    <ul className="space-y-0.5">
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = activePage === item.id;
        return (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => {
                onNavigate(item.id);
                onCloseMobile();
              }}
              className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-[13px] transition-all hover:bg-[var(--bg-hover)] ${isActive ? 'glass-active-pill' : ''}`}
            style={{
              backgroundColor: isActive ? 'var(--accent-soft)' : 'transparent',
              color: isActive ? 'var(--accent-text)' : 'var(--text-secondary)',
              fontWeight: isActive ? 600 : 500,
            }}
            >
              <span className="flex items-center gap-2.5">
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </span>
              {item.badge !== undefined && (
                <span
                  className="rounded px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums"
                  style={{
                    backgroundColor: isActive ? 'var(--bg-hover)' : 'var(--bg-surface)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {item.badge}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );

  const sidebarContent = (
    <aside
      className="flex h-full w-[264px] shrink-0 flex-col rounded-r-[28px] border-r lg:rounded-[26px] lg:border"
      style={{
        backgroundColor: 'var(--bg-sidebar)',
        borderColor: 'var(--border-subtle)',
      }}
      aria-label="Primary navigation"
    >
      {/* Header / SHIELD logo */}
      <div className="flex h-[54px] shrink-0 items-center justify-between px-3.5">
        <button
          type="button"
          onClick={() => {
            onNavigate('chat');
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 rounded-lg px-1.5 py-1 transition-colors hover:bg-[var(--bg-hover)]"
        >
          <ShieldLogo size={24} />
          <span className="text-[15px] font-semibold tracking-wide" style={{ color: 'var(--text-primary)' }}>
            SHIELD
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleDesktop}
          title="Collapse sidebar"
          aria-label="Collapse sidebar"
          className="hidden rounded-lg p-1.5 transition-colors hover:bg-[var(--bg-hover)] lg:flex"
          style={{ color: 'var(--text-secondary)' }}
        >
          <PanelLeftClose className="h-4 w-4" />
        </button>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)] lg:hidden"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="h-5 w-5" />
          </button>
      </div>

      {/* New conversation */}
      <div className="px-3 pb-2.5 pt-1">
        <button
          type="button"
          onClick={() => {
            onNewConversation();
            onCloseMobile();
          }}
          className="flex w-full items-center justify-between rounded-lg border px-3 py-2 text-sm font-medium transition-colors hover:bg-[var(--bg-hover)]"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          <span className="flex items-center gap-2.5">
            <SquarePen className="h-4 w-4" />
            New conversation
          </span>
          <span className="hidden text-[11px] font-normal sm:inline" style={{ color: 'var(--text-muted)' }}>
            Ctrl K
          </span>
        </button>
      </div>

      {/* Scrollable middle */}
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 pb-3 wakeel-scroll">
        {/* Recent conversations */}
        <section aria-label="Recent conversations" className="min-h-0">
          <div className="mb-1 px-2 text-[10.5px] font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Recent conversations
          </div>

          {sortedConversations.length === 0 ? (
            <p className="px-2 py-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              No conversations yet.
            </p>
          ) : (
            <ul className="max-h-[24vh] space-y-0.5 overflow-y-auto pr-0.5 wakeel-scroll">
              {sortedConversations.map((conv) => {
                const isActive = activePage === 'chat' && activeConversationId === conv.id;
                const isEditing = editingId === conv.id;
                return (
                  <li key={conv.id} className="group relative">
                    {isEditing ? (
                      <div
                        className="flex items-center gap-1 rounded-lg border px-2 py-1"
                        style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-strong)' }}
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
                          className="min-w-0 flex-1 bg-transparent text-xs outline-none"
                          style={{ color: 'var(--text-primary)' }}
                          aria-label="Rename conversation"
                        />
                        <button
                          type="button"
                          onClick={commitRename}
                          aria-label="Save name"
                          className="rounded p-0.5 hover:bg-[var(--bg-hover)]"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div
                        className="flex items-center rounded-lg transition-colors"
                        style={{ backgroundColor: isActive ? 'var(--bg-elevated)' : 'transparent' }}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectConversation(conv.id);
                            onCloseMobile();
                          }}
                          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] transition-colors hover:bg-[var(--bg-hover)]"
                          style={{
                            color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                            fontWeight: isActive ? 500 : 400,
                          }}
                        >
                          <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-75" />
                          <span className="truncate">{conv.title}</span>
                        </button>
                        <div className="flex shrink-0 items-center gap-0.5 pr-1 opacity-70 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100">
                          <button
                            type="button"
                            onClick={() => startRename(conv)}
                            title="Rename"
                            aria-label={`Rename ${conv.title}`}
                            className="rounded p-1 hover:bg-[var(--bg-hover)]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteConversation(conv.id)}
                            title="Delete"
                            aria-label={`Delete ${conv.title}`}
                            className="rounded p-1 hover:bg-[var(--bg-hover)]"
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

        <nav aria-label="Workspace pages" className="border-t pt-3">
          <div className="mb-1 px-2 text-[10.5px] font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Workspace
          </div>
          {renderNavList(workspaceItems)}
        </nav>

        <nav aria-label="Agent tools" className="border-t pt-3">
          <div className="mb-1 px-2 text-[10.5px] font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Agent Tools
          </div>
          {renderNavList(agentItems)}
        </nav>
      </div>

      {/* Bottom: Settings + Profile */}
      <div className="shrink-0 space-y-0.5 border-t px-3 py-2" style={{ borderColor: 'var(--border-subtle)' }}>
        <button
          type="button"
          onClick={() => {
            onNavigate('settings');
            onCloseMobile();
          }}
          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] transition-colors hover:bg-[var(--bg-hover)]"
          style={{
            backgroundColor: activePage === 'settings' ? 'var(--bg-elevated)' : 'transparent',
            color: activePage === 'settings' ? 'var(--text-primary)' : 'var(--text-secondary)',
            fontWeight: activePage === 'settings' ? 500 : 400,
          }}
        >
          <Settings className="h-4 w-4 shrink-0" />
          Settings
        </button>

        <button
          type="button"
          onClick={() => {
            onNavigate('profile');
            onCloseMobile();
          }}
          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
          style={{ backgroundColor: activePage === 'profile' ? 'var(--bg-elevated)' : 'transparent' }}
        >
          <div
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
          >
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12.5px] font-medium leading-tight" style={{ color: 'var(--text-primary)' }}>
              {profile.name}
            </div>
            <div className="truncate text-[10.5px] leading-tight" style={{ color: 'var(--text-muted)' }}>
              {profile.role || profile.email}
            </div>
          </div>
        </button>
      </div>
    </aside>
  );

  return (
    <>
      <div className={`hidden h-full lg:block lg:p-3 lg:pr-0 ${desktopOpen ? '' : 'lg:hidden'}`}>{sidebarContent}</div>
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
