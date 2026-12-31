import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  LogOut,
  Mail,
  Calendar,
  PlaySquare,
  ShieldCheck,
  ChevronDown,
} from 'lucide-react';
import type { GoogleAppPermissions, GoogleConnectionStatus, ServerInfo } from '../types/wakeel';
import { wakeelApi } from '../lib/api';

interface GoogleAccountCardProps {
  permissions: GoogleAppPermissions;
  serverInfo: ServerInfo;
  onChangePermissions: (next: GoogleAppPermissions) => void;
  onRefreshServer: () => void;
  onToast: (msg: string) => void;
  compact?: boolean;
}

const APP_META: Array<{
  key: keyof GoogleAppPermissions;
  label: string;
  scope: string;
  description: string;
  icon: typeof Mail;
}> = [
  {
    key: 'gmail',
    label: 'Gmail',
    scope: 'gmail.readonly',
    description: 'Read recent emails & prepare draft replies (never sends without approval).',
    icon: Mail,
  },
  {
    key: 'calendar',
    label: 'Google Calendar',
    scope: 'calendar.readonly',
    description: 'Read upcoming meetings & detect conflicts (never creates or edits without approval).',
    icon: Calendar,
  },
  {
    key: 'youtube',
    label: 'YouTube',
    scope: 'youtube.readonly',
    description: 'Read your subscriptions & channels for reminders and learning plans.',
    icon: PlaySquare,
  },
];

export function GoogleAccountCard({
  permissions,
  serverInfo,
  onChangePermissions,
  onRefreshServer,
  onToast,
  compact = false,
}: GoogleAccountCardProps) {
  const [status, setStatus] = useState<GoogleConnectionStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [copiedUri, setCopiedUri] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const onChangePermissionsRef = useRef(onChangePermissions);
  onChangePermissionsRef.current = onChangePermissions;

  const fetchStatus = useCallback(async () => {
    if (!serverInfo.reachable) {
      setStatus(null);
      return;
    }
    setLoading(true);
    const res = await wakeelApi.googleStatus();
    setLoading(false);
    if (res.ok) {
      setStatus(res.data);
      if (serverInfo.authenticated && res.data.connected) {
        onChangePermissionsRef.current(res.data.enabledApps);
      }
    }
  }, [serverInfo.authenticated, serverInfo.reachable]);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  const handleToggleApp = async (key: keyof GoogleAppPermissions) => {
    const nextValue = !permissions[key];
    const next: GoogleAppPermissions = { ...permissions, [key]: nextValue };
    onChangePermissions(next);
    setErrorMsg(null);

    if (serverInfo.reachable && serverInfo.authenticated) {
      const res = await wakeelApi.googleUpdatePermissions({ [key]: nextValue });
      if (res.ok) {
        setStatus(res.data);
      } else {
        setErrorMsg(res.error);
      }
    }

    const label = APP_META.find((a) => a.key === key)?.label ?? key;
    onToast(
      nextValue
        ? status?.connected && !status.effectivePermissions[key]
          ? `${label} ticked — click "Grant on Google" to finish consent.`
          : `${label} permission ticked.`
        : `${label} unticked — permission revoked. Agents cannot access ${label}.`
    );
  };

  const handleContinueWithGoogle = async () => {
    setErrorMsg(null);
    if (!serverInfo.reachable) {
      setErrorMsg('Start the SHIELD backend (`npm run server`) to sign in with Google OAuth 2.0.');
      return;
    }
    if (!status?.oauthConfigured) {
      setSetupOpen(true);
      setErrorMsg('Enter your Google OAuth Client ID & Secret below (or set env vars) to open the real Google sign-in page.');
      return;
    }
    setConnecting(true);
    const res = await wakeelApi.googleAuthUrl(permissions, window.location.origin);
    setConnecting(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      setSetupOpen(true);
      return;
    }
    window.location.assign(res.data.authUrl);
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const res = await wakeelApi.googleSaveConfig({
      clientId: clientId.trim(),
      clientSecret: clientSecret.trim(),
    });
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setClientSecret('');
    setSetupOpen(false);
    onToast('Google OAuth client saved (secret encrypted with AES-256-GCM).');
    await fetchStatus();
    onRefreshServer();
  };

  const handleDisconnect = async () => {
    const res = await wakeelApi.googleDisconnect();
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setStatus(res.data);
    onChangePermissions({ gmail: false, calendar: false, youtube: false });
    onToast('Google account disconnected and permissions revoked.');
    onRefreshServer();
  };

  const redirectUri = status?.redirectUri || 'http://127.0.0.1:3001/api/google/callback';
  const copyRedirect = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 1500);
    } catch {
      onToast('Copy failed — copy the URI manually.');
    }
  };

  const needsReconsentCount =
    status?.connected
      ? APP_META.filter((a) => permissions[a.key] && !status.effectivePermissions[a.key]).length
      : 0;

  return (
    <section
      className={`rounded-2xl border ${compact ? 'p-4' : 'p-5'} space-y-4`}
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border font-display text-base font-extrabold"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
            aria-hidden="true"
          >
            G
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                Google Account &amp; App Permissions
              </h3>
              <span
                className="rounded-full border px-2 py-0.5 text-[10.5px] font-semibold"
                style={{
                  borderColor: 'var(--border-subtle)',
                  backgroundColor: status?.connected ? 'var(--accent-soft)' : 'var(--bg-canvas)',
                  color: status?.connected ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {status?.connected
                  ? 'Connected'
                  : status?.oauthConfigured
                  ? 'Ready to sign in'
                  : serverInfo.reachable
                  ? 'OAuth setup needed'
                  : 'Server offline'}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Sign in via the real Google OAuth 2.0 screen to fetch your Google ID. Tick only the apps you allow SHIELD agents to access — unticking immediately blocks permission.
            </p>
          </div>
        </div>
      </div>

      {/* Connected Google Identity */}
      {status?.connected && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="min-w-0 space-y-0.5">
            <div className="truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              {status.name || status.email}
            </div>
            <div className="truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
              {status.email}
            </div>
            <div className="truncate font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Google ID: {status.googleId}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleDisconnect()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            <LogOut className="h-3.5 w-3.5" />
            Disconnect
          </button>
        </div>
      )}

      {/* Per-App Permission Checkboxes (Gmail, Google Calendar, YouTube) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Allowed Google features
          </span>
          <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <ShieldCheck className="h-3 w-3" />
            Read-only · Approval per task
          </span>
        </div>

        <div
          className="divide-y rounded-xl border"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
        >
          {APP_META.map((item) => {
            const Icon = item.icon;
            const checked = Boolean(permissions[item.key]);
            const grantedOnGoogle = Boolean(status?.effectivePermissions?.[item.key]);
            return (
              <label
                key={item.key}
                className="flex min-h-[64px] cursor-pointer items-start gap-3 px-3.5 py-3 transition-colors hover:bg-[var(--bg-hover)]"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => void handleToggleApp(item.key)}
                  className="mt-1 h-4.5 w-4.5 shrink-0 accent-[var(--accent)]"
                  aria-label={`Allow ${item.label} access`}
                />
                <span
                  className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-surface)',
                    color: checked ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {item.label}
                    </span>
                    <span className="font-mono text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                      {item.scope}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs leading-snug" style={{ color: 'var(--text-secondary)' }}>
                    {item.description}
                  </p>
                  <div className="mt-1 text-[11px] font-medium" style={{ color: checked ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                    {!checked
                      ? 'Unticked — permission denied to SHIELD & agents.'
                      : grantedOnGoogle
                      ? 'Granted on Google — agents still ask approval per task.'
                      : 'Ticked — click "Continue with Google" to grant consent.'}
                  </div>
                </div>
              </label>
            );
          })}
        </div>
      </div>

      {errorMsg && (
        <div
          className="rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
          role="alert"
        >
          {errorMsg}
        </div>
      )}

      {/* Primary Action: Redirect to Genuine Google OAuth 2.0 Login */}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          disabled={connecting || loading}
          onClick={() => void handleContinueWithGoogle()}
          className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-full px-5 text-sm font-semibold transition-opacity disabled:opacity-50 sm:flex-none"
          style={{
            backgroundColor: 'var(--btn-primary-bg)',
            color: 'var(--btn-primary-text)',
          }}
        >
          <span className="font-display text-base font-extrabold leading-none" aria-hidden="true">
            G
          </span>
          {connecting
            ? 'Opening Google…'
            : status?.connected && needsReconsentCount > 0
            ? `Grant ${needsReconsentCount} new permission${needsReconsentCount === 1 ? '' : 's'} on Google`
            : status?.connected
            ? 'Re-verify / Manage Google Sign-In'
            : 'Continue with Google'}
          <ExternalLink className="h-3.5 w-3.5 opacity-80" />
        </button>

        {serverInfo.reachable && (
          <button
            type="button"
            onClick={() => setSetupOpen((v) => !v)}
            className="inline-flex min-h-[46px] items-center gap-1.5 rounded-full border px-4 text-xs font-medium hover:bg-[var(--bg-hover)]"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            <KeyRound className="h-3.5 w-3.5" />
            OAuth setup
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${setupOpen ? 'rotate-180' : ''}`} />
          </button>
        )}
      </div>

      {/* Collapsible Honest Google Cloud OAuth Setup (never spoofs Google's password page!) */}
      {setupOpen && (
        <div
          className="space-y-3 rounded-xl border p-4 text-xs"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            For security, SHIELD never asks for your Google password inside this site. Instead, it redirects to the real{' '}
            <strong style={{ color: 'var(--text-primary)' }}>accounts.google.com</strong> OAuth 2.0 consent page. Create a free Web Application OAuth Client in Google Cloud Console, enable only the APIs you want (Gmail, Calendar, YouTube), and add this Authorized Redirect URI:
          </p>

          <div
            className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 font-mono text-[11px]"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            <span className="min-w-0 truncate">{redirectUri}</span>
            <button
              type="button"
              onClick={() => void copyRedirect()}
              className="inline-flex shrink-0 items-center gap-1 rounded px-2 py-1 text-[11px] font-sans hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              {copiedUri ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedUri ? 'Copied' : 'Copy'}
            </button>
          </div>

          <form onSubmit={handleSaveConfig} className="space-y-2.5">
            <input
              type="text"
              required
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              placeholder="Google OAuth Client ID (ends with .apps.googleusercontent.com)"
              className="min-h-[42px] w-full rounded-xl border px-3 text-xs outline-none focus:border-[var(--border-strong)]"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
            <input
              type="password"
              required
              value={clientSecret}
              onChange={(e) => setClientSecret(e.target.value)}
              placeholder="Google OAuth Client Secret (encrypted server-side)"
              className="min-h-[42px] w-full rounded-xl border px-3 text-xs outline-none focus:border-[var(--border-strong)]"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Stored encrypted on localhost (AES-256-GCM) or via GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET env vars.
              </span>
              <button
                type="submit"
                className="min-h-[40px] rounded-full px-4 text-xs font-semibold"
                style={{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }}
              >
                Save OAuth client
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
