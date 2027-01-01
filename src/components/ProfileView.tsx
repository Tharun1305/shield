import { useEffect, useState } from 'react';
import {
  Activity,
  Calendar,
  Check,
  ChevronRight,
  FileText,
  GitBranch,
  LogOut,
  Mail,
  Settings,
} from 'lucide-react';
import type { GoogleAppPermissions, NavPage, ServerInfo, UserProfile } from '../types/wakeel';
import { GoogleAccountCard } from './GoogleAccountCard';

interface ProfileViewProps {
  profile: UserProfile;
  conversationCount: number;
  confirmedTaskCount: number;
  planCount: number;
  onSaveProfile: (next: UserProfile) => void;
  onNavigate?: (page: NavPage) => void;
  googlePermissions?: GoogleAppPermissions;
  serverInfo?: ServerInfo;
  onChangeGooglePermissions?: (next: GoogleAppPermissions) => void;
  onRefreshServer?: () => void;
  onToast?: (msg: string) => void;
  onSignOut?: () => void;
}

function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'S';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function ProfileView({
  profile,
  conversationCount,
  confirmedTaskCount,
  planCount,
  onSaveProfile,
  onNavigate,
  googlePermissions,
  serverInfo,
  onChangeGooglePermissions,
  onRefreshServer,
  onToast,
  onSignOut,
}: ProfileViewProps) {
  const [form, setForm] = useState<UserProfile>(profile);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setForm(profile);
  }, [profile]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    onSaveProfile({ ...form, name: form.name.trim(), email: form.email.trim() });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2000);
  };

  const quickLinks: Array<{ page: NavPage; label: string; subtitle: string; icon: typeof Settings }> = [
    { page: 'settings', label: 'Settings & Privacy', subtitle: 'Theme, voice, memory & API vault', icon: Settings },
    { page: 'activity', label: 'Activity & Approvals', subtitle: 'Agent timelines and security audit log', icon: Activity },
    { page: 'documents', label: 'Documents', subtitle: 'Receipts, letters, PDFs & checklists', icon: FileText },
    { page: 'drafts', label: 'Message Drafts', subtitle: 'Email & message previews', icon: Mail },
    { page: 'dependencies', label: 'Dependency Graph', subtitle: 'Prerequisites & official rules', icon: GitBranch },
    { page: 'calendar', label: 'Calendar & Slots', subtitle: 'Schedule & .ics export', icon: Calendar },
  ];

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-4 sm:px-6 lg:px-8 wakeel-scroll">
      <div className="mx-auto max-w-2xl space-y-6 lg:max-w-3xl">
        <h1 className="heading-hero" style={{ color: 'var(--text-primary)' }}>
          Profile
        </h1>

        {/* Identity card */}
        <div
          className="flex flex-col gap-4 rounded-3xl border p-5 sm:flex-row sm:items-center sm:justify-between"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-4">
            <div
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full font-display text-xl font-bold"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
            >
              {initialsFromName(form.name)}
            </div>
            <div className="min-w-0">
              <div className="truncate font-display text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                {profile.name || 'Account'}
              </div>
              <div className="truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                {profile.role ? `${profile.role} · ` : ''}
                {profile.email && !profile.email.endsWith('@local.shield') ? profile.email : 'Personal account'}
              </div>
              {onSignOut && (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="mt-2 inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 border-t pt-3 text-center sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0" style={{ borderColor: 'var(--border-subtle)' }}>
            {[
              { label: 'Chats', value: conversationCount },
              { label: 'Tasks', value: confirmedTaskCount },
              { label: 'Plans', value: planCount },
            ].map((s) => (
              <div key={s.label}>
                <div className="font-display text-lg font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                  {s.value}
                </div>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {s.label}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Google Sign-In & Per-App Permission Checkboxes */}
        {googlePermissions && serverInfo && onChangeGooglePermissions && onRefreshServer && onToast && (
          <GoogleAccountCard
            permissions={googlePermissions}
            serverInfo={serverInfo}
            onChangePermissions={onChangeGooglePermissions}
            onRefreshServer={onRefreshServer}
            onToast={onToast}
            compact
          />
        )}

        {/* Mobile-first quick access menu to all Settings & Agent Tools */}
        {onNavigate && (
          <div
            className="divide-y overflow-hidden rounded-3xl border"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            {quickLinks.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.page}
                  type="button"
                  onClick={() => onNavigate(item.page)}
                  className="flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
                      style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--accent-text)' }}
                    >
                      <Icon className="h-4.5 w-4.5" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {item.label}
                      </div>
                      <div className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                        {item.subtitle}
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                </button>
              );
            })}
          </div>
        )}

        {/* Editable profile form */}
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-3xl border p-5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <h2 className="heading-card" style={{ color: 'var(--text-primary)' }}>
            Personal details
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Full name</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="min-h-[46px] w-full rounded-2xl border px-3.5 text-sm outline-none focus:border-[var(--accent)]"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Email</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="min-h-[46px] w-full rounded-2xl border px-3.5 text-sm outline-none focus:border-[var(--accent)]"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Role</label>
              <input
                type="text"
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
                className="min-h-[46px] w-full rounded-2xl border px-3.5 text-sm outline-none"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Work starts</label>
                <input
                  type="time"
                  value={form.workStart}
                  onChange={(e) => setForm({ ...form, workStart: e.target.value })}
                  className="min-h-[46px] w-full rounded-2xl border px-2.5 text-sm outline-none"
                  style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Work ends</label>
                <input
                  type="time"
                  value={form.workEnd}
                  onChange={(e) => setForm({ ...form, workEnd: e.target.value })}
                  className="min-h-[46px] w-full rounded-2xl border px-2.5 text-sm outline-none"
                  style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                />
              </div>
            </div>
          </div>
          <div className="flex items-center justify-end gap-3 pt-1">
            {savedNotice && (
              <span className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: 'var(--accent-text)' }}>
                <Check className="h-3.5 w-3.5" />
                Saved
              </span>
            )}
            <button
              type="submit"
              className="min-h-[46px] rounded-full px-5 text-sm font-semibold"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              Save profile
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
