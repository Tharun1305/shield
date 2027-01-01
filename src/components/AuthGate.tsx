import { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Eye, EyeOff, Lock, Moon, Sun, User } from 'lucide-react';
import { wakeelApi } from '../lib/api';
import { ShieldLogo } from './ShieldLogo';

export interface AuthenticatedSession {
  name: string;
  email: string;
  serverAuthenticated: boolean;
}

interface AuthGateProps {
  serverReachable: boolean;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onAuthenticated: (session: AuthenticatedSession) => void;
}

interface LocalAccountRecord {
  name: string;
  email: string;
  salt: string;
  hash: string;
}

const LOCAL_ACCOUNTS_KEY = 'shield_local_accounts_v1';

function slugEmail(name: string): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'user';
  return `${slug}@local.shield`;
}

async function hashLocalPassword(salt: string, password: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function loadLocalAccounts(): LocalAccountRecord[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_ACCOUNTS_KEY);
    const parsed = raw ? (JSON.parse(raw) as LocalAccountRecord[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalAccounts(records: LocalAccountRecord[]): void {
  try {
    window.localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota errors
  }
}

export function AuthGate({
  serverReachable,
  theme,
  onToggleTheme,
  onAuthenticated,
}: AuthGateProps) {
  const [mode, setMode] = useState<'register' | 'login'>(() =>
    loadLocalAccounts().length > 0 ? 'login' : 'register'
  );
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setError('Please enter your name (at least 2 characters).');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    setSubmitting(true);
    try {
      if (serverReachable) {
        const res =
          mode === 'register'
            ? await wakeelApi.register({ name: trimmedName, password })
            : await wakeelApi.login({ name: trimmedName, password });

        if (!res.ok) {
          setError(res.error);
          return;
        }
        onAuthenticated({
          name: res.data.user.name,
          email: res.data.user.email,
          serverAuthenticated: true,
        });
        return;
      }

      // Offline / static browser fallback using salted SHA-256 via Web Crypto
      const accounts = loadLocalAccounts();
      const match = accounts.find(
        (acc) => acc.name.trim().toLowerCase() === trimmedName.toLowerCase()
      );

      if (mode === 'register') {
        if (match) {
          setError('An account with this name already exists. Please sign in instead.');
          setMode('login');
          return;
        }
        const saltBytes = new Uint8Array(16);
        crypto.getRandomValues(saltBytes);
        const salt = Array.from(saltBytes)
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        const hash = await hashLocalPassword(salt, password);
        const email = slugEmail(trimmedName);
        saveLocalAccounts([...accounts, { name: trimmedName, email, salt, hash }]);
        onAuthenticated({ name: trimmedName, email, serverAuthenticated: false });
        return;
      }

      if (!match) {
        setError('No account found with that name. Create one first.');
        return;
      }
      const computed = await hashLocalPassword(match.salt, password);
      if (computed !== match.hash) {
        setError('Invalid name or password.');
        return;
      }
      onAuthenticated({ name: match.name, email: match.email, serverAuthenticated: false });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative z-10 flex min-h-full w-full flex-col items-center justify-center px-4 py-8">
      {/* Theme switch */}
      <button
        type="button"
        onClick={onToggleTheme}
        aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        className="fixed right-4 top-[calc(14px+env(safe-area-inset-top,0px))] flex h-10 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-primary)',
        }}
      >
        {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
      </button>

      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.24, ease: [0.32, 0.72, 0, 1] }}
        className="liquid-glass-overlay w-full max-w-sm rounded-[28px] border p-6 sm:p-7"
        style={{ borderColor: 'var(--border-strong)' }}
      >
        <div className="flex flex-col items-center text-center">
          <ShieldLogo size={44} animated />
          <h1
            className="mt-3 font-display text-xl font-extrabold tracking-tight sm:text-2xl"
            style={{ color: 'var(--text-primary)' }}
          >
            Welcome to SHIELD
          </h1>
          <p className="mt-1 text-xs sm:text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            Enter your name and password to continue.
          </p>
        </div>

        {/* Mode toggle */}
        <div
          className="mt-5 grid grid-cols-2 gap-1 rounded-full border p-1"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
        >
          {(['register', 'login'] as const).map((item) => {
            const active = mode === item;
            return (
              <button
                key={item}
                type="button"
                onClick={() => {
                  setMode(item);
                  setError(null);
                }}
                className="min-h-[36px] rounded-full text-xs font-semibold transition-all"
                style={{
                  backgroundColor: active ? 'var(--btn-primary-bg)' : 'transparent',
                  color: active ? 'var(--btn-primary-text)' : 'var(--text-secondary)',
                }}
              >
                {item === 'register' ? 'Create account' : 'Sign in'}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          <div>
            <label
              htmlFor="shield-auth-name"
              className="mb-1.5 block text-xs font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              Your name
            </label>
            <div className="relative">
              <User
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                id="shield-auth-name"
                type="text"
                autoComplete={mode === 'register' ? 'name' : 'username'}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter your name"
                className="min-h-[44px] w-full rounded-2xl border pl-10 pr-3.5 text-sm outline-none focus:border-[var(--border-strong)]"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
                autoFocus
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="shield-auth-password"
              className="mb-1.5 block text-xs font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              Password
            </label>
            <div className="relative">
              <Lock
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                id="shield-auth-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min. 8 characters"
                className="min-h-[44px] w-full rounded-2xl border pl-10 pr-11 text-sm outline-none focus:border-[var(--border-strong)]"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-muted)' }}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-xl border px-3 py-2 text-xs font-medium"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="mt-1 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
            style={{
              backgroundColor: 'var(--btn-primary-bg)',
              color: 'var(--btn-primary-text)',
            }}
          >
            {submitting
              ? 'Please wait…'
              : mode === 'register'
              ? 'Enter SHIELD'
              : 'Sign in'}
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </motion.div>
    </div>
  );
}
