import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { decryptSecret, encryptSecret, safeId } from './security.ts';

export type GoogleAppKey = 'gmail' | 'calendar' | 'youtube';

export interface GoogleEnabledApps {
  gmail: boolean;
  calendar: boolean;
  youtube: boolean;
}

export const GOOGLE_APP_SCOPES: Record<GoogleAppKey, string> = {
  gmail: 'https://www.googleapis.com/auth/gmail.readonly',
  calendar: 'https://www.googleapis.com/auth/calendar.readonly',
  youtube: 'https://www.googleapis.com/auth/youtube.readonly',
};

export const GOOGLE_APP_ACTION_SCOPES: Record<GoogleAppKey, string[]> = {
  gmail: [
    'https://www.googleapis.com/auth/gmail.readonly',
    'https://www.googleapis.com/auth/gmail.compose',
    'https://www.googleapis.com/auth/gmail.send',
  ],
  calendar: [
    'https://www.googleapis.com/auth/calendar.readonly',
    'https://www.googleapis.com/auth/calendar.events',
  ],
  youtube: [
    'https://www.googleapis.com/auth/youtube.readonly',
  ],
};

export const GOOGLE_APP_LABELS: Record<GoogleAppKey, string> = {
  gmail: 'Gmail',
  calendar: 'Google Calendar',
  youtube: 'YouTube',
};

const BASE_SCOPES = ['openid', 'email', 'profile'];
const DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const OAUTH_CONFIG_FILE = path.join(DATA_DIR, '.google-oauth.enc.json');
const DEFAULT_REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI || 'http://127.0.0.1:3001/api/google/callback';
const DEFAULT_FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://localhost:5173';

interface StoredOAuthConfig {
  clientId: string;
  encryptedSecret: string;
  iv: string;
  authTag: string;
  redirectUri: string;
  updatedAt: string;
}

export interface GoogleClientConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  source: 'env' | 'vault';
}

const GOOGLE_CLIENT_ID_RE = /^[a-z0-9][a-z0-9._-]*\.apps\.googleusercontent\.com$/i;

export function getGoogleClientConfig(): GoogleClientConfig | null {
  const envId = process.env.GOOGLE_CLIENT_ID?.trim();
  const envSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (envId && envSecret && GOOGLE_CLIENT_ID_RE.test(envId)) {
    return {
      clientId: envId,
      clientSecret: envSecret,
      redirectUri: DEFAULT_REDIRECT_URI,
      source: 'env',
    };
  }
  try {
    if (!fs.existsSync(OAUTH_CONFIG_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(OAUTH_CONFIG_FILE, 'utf8')) as StoredOAuthConfig;
    if (!raw.clientId || !GOOGLE_CLIENT_ID_RE.test(raw.clientId) || !raw.encryptedSecret || !raw.iv || !raw.authTag) {
      return null;
    }
    const secret = decryptSecret(raw.encryptedSecret, raw.iv, raw.authTag);
    return {
      clientId: raw.clientId,
      clientSecret: secret,
      redirectUri: raw.redirectUri || DEFAULT_REDIRECT_URI,
      source: 'vault',
    };
  } catch {
    return null;
  }
}

export function saveGoogleClientConfig(params: {
  clientId: string;
  clientSecret: string;
  redirectUri?: string;
}): { redirectUri: string; clientIdTail: string } {
  const clientId = params.clientId.trim();
  const clientSecret = params.clientSecret.trim();
  const redirectUri = (params.redirectUri || DEFAULT_REDIRECT_URI).trim();
  if (!clientId || !clientSecret) {
    throw new Error('Both Client ID and Client Secret are required.');
  }
  if (!GOOGLE_CLIENT_ID_RE.test(clientId)) {
    throw new Error(
      'Invalid Google OAuth Client ID. It must come from Google Cloud Console and end with ".apps.googleusercontent.com".'
    );
  }
  if (clientSecret.length < 10) {
    throw new Error('Invalid Google OAuth Client Secret. Paste the full secret from Google Cloud Console.');
  }
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const enc = encryptSecret(clientSecret);
  const payload: StoredOAuthConfig = {
    clientId,
    encryptedSecret: enc.encryptedValue,
    iv: enc.iv,
    authTag: enc.authTag,
    redirectUri,
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(OAUTH_CONFIG_FILE, JSON.stringify(payload, null, 2), { mode: 0o600 });
  return { redirectUri, clientIdTail: clientId.slice(-12) };
}

export function clearGoogleClientConfig(): void {
  if (fs.existsSync(OAUTH_CONFIG_FILE)) {
    fs.unlinkSync(OAUTH_CONFIG_FILE);
  }
}

function base64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function normalizeEnabledApps(raw: unknown): GoogleEnabledApps {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    gmail: Boolean(obj.gmail),
    calendar: Boolean(obj.calendar),
    youtube: Boolean(obj.youtube),
  };
}

export function buildGoogleAuthUrl(params: {
  db: DatabaseSync;
  userId?: string | null;
  requestedApps: GoogleEnabledApps;
  returnTo?: string;
}): { authUrl: string; scopes: string[]; state: string } {
  const cfg = getGoogleClientConfig();
  if (!cfg) {
    throw new Error('GOOGLE_OAUTH_NOT_CONFIGURED');
  }

  const appKeys: GoogleAppKey[] = ['gmail', 'calendar', 'youtube'];
  const enabledList = appKeys.filter((k) => params.requestedApps[k]);
  const scopeSet = new Set<string>(BASE_SCOPES);
  for (const k of enabledList) {
    for (const s of GOOGLE_APP_ACTION_SCOPES[k]) scopeSet.add(s);
  }
  const scopes = Array.from(scopeSet);

  const state = base64Url(crypto.randomBytes(24));
  const codeVerifier = base64Url(crypto.randomBytes(32));
  const codeChallenge = base64Url(crypto.createHash('sha256').update(codeVerifier).digest());

  const now = Date.now();
  const configuredOrigin = process.env.FRONTEND_ORIGIN?.trim().replace(/\/+$/, '');
  const isAllowedReturnTo = (candidate?: string): boolean => {
    if (!candidate) return false;
    try {
      const parsed = new URL(candidate);
      if (/^https?:$/.test(parsed.protocol) && /^(localhost|127\.0\.0\.1)$/.test(parsed.hostname)) {
        return true;
      }
      if (configuredOrigin) {
        return parsed.origin === new URL(configuredOrigin).origin;
      }
    } catch {
      return false;
    }
    return false;
  };
  const safeReturnTo =
    params.returnTo && isAllowedReturnTo(params.returnTo)
      ? params.returnTo.replace(/\/+$/, '')
      : DEFAULT_FRONTEND_ORIGIN.replace(/\/+$/, '');

  params.db.prepare('DELETE FROM oauth_states WHERE expires_at <= ?').run(new Date(now).toISOString());
  params.db
    .prepare(
      `INSERT INTO oauth_states (state, user_id, code_verifier, requested_apps_json, return_to, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      state,
      params.userId ?? null,
      codeVerifier,
      JSON.stringify(enabledList),
      safeReturnTo,
      new Date(now + 10 * 60 * 1000).toISOString(),
      new Date(now).toISOString()
    );

  const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  auth.searchParams.set('client_id', cfg.clientId);
  auth.searchParams.set('redirect_uri', cfg.redirectUri);
  auth.searchParams.set('response_type', 'code');
  auth.searchParams.set('scope', scopes.join(' '));
  auth.searchParams.set('state', state);
  auth.searchParams.set('code_challenge', codeChallenge);
  auth.searchParams.set('code_challenge_method', 'S256');
  auth.searchParams.set('access_type', 'offline');
  auth.searchParams.set('prompt', 'consent');
  auth.searchParams.set('include_granted_scopes', 'false');

  return { authUrl: auth.toString(), scopes, state };
}

function storeEncryptedToken(db: DatabaseSync, userId: string, provider: string, value: string): void {
  const enc = encryptSecret(value);
  db.prepare(`
    INSERT INTO api_secrets (user_id, provider, encrypted_value, iv, auth_tag, last_four, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, provider) DO UPDATE SET
      encrypted_value = excluded.encrypted_value,
      iv = excluded.iv,
      auth_tag = excluded.auth_tag,
      last_four = excluded.last_four,
      updated_at = excluded.updated_at
  `).run(userId, provider, enc.encryptedValue, enc.iv, enc.authTag, enc.lastFour, new Date().toISOString());
}

function readEncryptedToken(db: DatabaseSync, userId: string, provider: string): string | null {
  const row = db
    .prepare('SELECT encrypted_value, iv, auth_tag FROM api_secrets WHERE user_id = ? AND provider = ?')
    .get(userId, provider) as { encrypted_value: string; iv: string; auth_tag: string } | undefined;
  if (!row) return null;
  try {
    return decryptSecret(row.encrypted_value, row.iv, row.auth_tag);
  } catch {
    return null;
  }
}

export async function exchangeGoogleCallback(params: {
  db: DatabaseSync;
  code: string;
  state: string;
}): Promise<{
  userId: string;
  email: string;
  name: string;
  googleSub: string;
  grantedScopes: string[];
  enabledApps: GoogleEnabledApps;
  returnTo: string;
}> {
  const cfg = getGoogleClientConfig();
  if (!cfg) throw new Error('GOOGLE_OAUTH_NOT_CONFIGURED');

  const stateRow = params.db
    .prepare('SELECT * FROM oauth_states WHERE state = ?')
    .get(params.state) as
    | {
        state: string;
        user_id: string | null;
        code_verifier: string;
        requested_apps_json: string;
        return_to: string;
        expires_at: string;
      }
    | undefined;

  if (!stateRow) throw new Error('INVALID_OAUTH_STATE');
  params.db.prepare('DELETE FROM oauth_states WHERE state = ?').run(params.state);

  if (new Date(stateRow.expires_at).getTime() <= Date.now()) {
    throw new Error('EXPIRED_OAUTH_STATE');
  }

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: params.code,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: cfg.redirectUri,
      grant_type: 'authorization_code',
      code_verifier: stateRow.code_verifier,
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => '');
    throw new Error(`TOKEN_EXCHANGE_FAILED: ${errText.slice(0, 160)}`);
  }

  const tokens = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    scope?: string;
    expires_in?: number;
  };

  const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  if (!profileRes.ok) {
    throw new Error('USERINFO_FETCH_FAILED');
  }

  const profile = (await profileRes.json()) as {
    sub: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
    picture?: string;
  };

  if (!profile.sub || !profile.email) {
    throw new Error('GOOGLE_PROFILE_INCOMPLETE');
  }

  const nowIso = new Date().toISOString();
  const normalizedEmail = profile.email.trim().toLowerCase();
  let userId = stateRow.user_id || '';

  if (!userId) {
    const linked = params.db
      .prepare('SELECT user_id FROM google_connections WHERE google_sub = ?')
      .get(profile.sub) as { user_id: string } | undefined;
    if (linked) {
      userId = linked.user_id;
    } else {
      const byEmail = params.db
        .prepare('SELECT id FROM users WHERE email = ?')
        .get(normalizedEmail) as { id: string } | undefined;
      if (byEmail) {
        userId = byEmail.id;
      } else {
        userId = safeId('usr');
        const memberSince = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
        params.db
          .prepare(
            `INSERT INTO users (id, email, name, password_hash, member_since, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .run(userId, normalizedEmail, profile.name || normalizedEmail.split('@')[0], 'oauth_google_only', memberSince, nowIso);
        params.db.prepare('INSERT OR IGNORE INTO notification_prefs (user_id) VALUES (?)').run(userId);
      }
    }
  }

  const grantedScopes = String(tokens.scope || '')
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const requestedApps = new Set<string>(JSON.parse(stateRow.requested_apps_json || '[]'));
  const enabledApps: GoogleEnabledApps = {
    gmail: requestedApps.has('gmail') && grantedScopes.includes(GOOGLE_APP_SCOPES.gmail),
    calendar: requestedApps.has('calendar') && grantedScopes.includes(GOOGLE_APP_SCOPES.calendar),
    youtube: requestedApps.has('youtube') && grantedScopes.includes(GOOGLE_APP_SCOPES.youtube),
  };

  storeEncryptedToken(params.db, userId, 'google_access_token', tokens.access_token);
  if (tokens.refresh_token) {
    storeEncryptedToken(params.db, userId, 'google_refresh_token', tokens.refresh_token);
  }
  storeEncryptedToken(
    params.db,
    userId,
    'google_token_expiry',
    String(Date.now() + Math.max(60, tokens.expires_in ?? 3500) * 1000)
  );

  params.db
    .prepare(`
      INSERT INTO google_connections (user_id, google_sub, google_email, google_name, google_picture, granted_scopes_json, enabled_apps_json, connected_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        google_sub = excluded.google_sub,
        google_email = excluded.google_email,
        google_name = excluded.google_name,
        google_picture = excluded.google_picture,
        granted_scopes_json = excluded.granted_scopes_json,
        enabled_apps_json = excluded.enabled_apps_json,
        connected_at = COALESCE(google_connections.connected_at, excluded.connected_at),
        updated_at = excluded.updated_at
    `)
    .run(
      userId,
      profile.sub,
      normalizedEmail,
      profile.name || normalizedEmail.split('@')[0],
      profile.picture ?? null,
      JSON.stringify(grantedScopes),
      JSON.stringify(enabledApps),
      nowIso,
      nowIso
    );

  return {
    userId,
    email: normalizedEmail,
    name: profile.name || normalizedEmail.split('@')[0],
    googleSub: profile.sub,
    grantedScopes,
    enabledApps,
    returnTo: stateRow.return_to,
  };
}

export function getGoogleStatus(db: DatabaseSync, userId?: string | null) {
  const cfg = getGoogleClientConfig();
  const base = {
    oauthConfigured: Boolean(cfg),
    configSource: cfg?.source ?? null,
    clientIdTail: cfg?.clientId ? cfg.clientId.slice(-12) : null,
    redirectUri: cfg?.redirectUri ?? DEFAULT_REDIRECT_URI,
    connected: false,
    googleId: null as string | null,
    email: null as string | null,
    name: null as string | null,
    picture: null as string | null,
    grantedScopes: [] as string[],
    enabledApps: { gmail: false, calendar: false, youtube: false } as GoogleEnabledApps,
    effectivePermissions: { gmail: false, calendar: false, youtube: false } as GoogleEnabledApps,
    needsReconsent: [] as GoogleAppKey[],
  };

  if (!userId) return base;

  const row = db
    .prepare('SELECT * FROM google_connections WHERE user_id = ?')
    .get(userId) as Record<string, unknown> | undefined;
  if (!row) return base;

  const grantedScopes = JSON.parse(String(row.granted_scopes_json || '[]')) as string[];
  const enabledApps = normalizeEnabledApps(JSON.parse(String(row.enabled_apps_json || '{}')));
  const connected = Boolean(row.google_sub);

  const effectivePermissions: GoogleEnabledApps = {
    gmail: connected && enabledApps.gmail && grantedScopes.includes(GOOGLE_APP_SCOPES.gmail),
    calendar: connected && enabledApps.calendar && grantedScopes.includes(GOOGLE_APP_SCOPES.calendar),
    youtube: connected && enabledApps.youtube && grantedScopes.includes(GOOGLE_APP_SCOPES.youtube),
  };

  const needsReconsent: GoogleAppKey[] = (['gmail', 'calendar', 'youtube'] as GoogleAppKey[]).filter(
    (k) => enabledApps[k] && !grantedScopes.includes(GOOGLE_APP_SCOPES[k])
  );

  return {
    ...base,
    connected,
    googleId: row.google_sub ? String(row.google_sub) : null,
    email: row.google_email ? String(row.google_email) : null,
    name: row.google_name ? String(row.google_name) : null,
    picture: row.google_picture ? String(row.google_picture) : null,
    grantedScopes,
    enabledApps,
    effectivePermissions,
    needsReconsent,
  };
}

export function updateGoogleEnabledApps(
  db: DatabaseSync,
  userId: string,
  patch: Partial<GoogleEnabledApps>
) {
  const existing = db
    .prepare('SELECT * FROM google_connections WHERE user_id = ?')
    .get(userId) as Record<string, unknown> | undefined;
  const currentEnabled = existing
    ? normalizeEnabledApps(JSON.parse(String(existing.enabled_apps_json || '{}')))
    : { gmail: false, calendar: false, youtube: false };

  const nextEnabled: GoogleEnabledApps = {
    gmail: patch.gmail !== undefined ? Boolean(patch.gmail) : currentEnabled.gmail,
    calendar: patch.calendar !== undefined ? Boolean(patch.calendar) : currentEnabled.calendar,
    youtube: patch.youtube !== undefined ? Boolean(patch.youtube) : currentEnabled.youtube,
  };

  const nowIso = new Date().toISOString();
  if (existing) {
    // Immediately remove all read & write scope grants from effective access when unticked
    const prevGranted = JSON.parse(String(existing.granted_scopes_json || '[]')) as string[];
    const nextGranted = prevGranted.filter((s) => {
      if (!nextEnabled.gmail && GOOGLE_APP_ACTION_SCOPES.gmail.includes(s)) return false;
      if (!nextEnabled.calendar && GOOGLE_APP_ACTION_SCOPES.calendar.includes(s)) return false;
      if (!nextEnabled.youtube && GOOGLE_APP_ACTION_SCOPES.youtube.includes(s)) return false;
      return true;
    });
    db.prepare(
      'UPDATE google_connections SET enabled_apps_json = ?, granted_scopes_json = ?, updated_at = ? WHERE user_id = ?'
    ).run(JSON.stringify(nextEnabled), JSON.stringify(nextGranted), nowIso, userId);
  } else {
    db.prepare(
      `INSERT INTO google_connections (user_id, granted_scopes_json, enabled_apps_json, updated_at)
       VALUES (?, '[]', ?, ?)`
    ).run(userId, JSON.stringify(nextEnabled), nowIso);
  }

  return getGoogleStatus(db, userId);
}

export function assertGoogleAppAllowed(
  db: DatabaseSync,
  userId: string,
  app: GoogleAppKey
): { ok: true } | { ok: false; code: 'NOT_CONNECTED' | 'DISABLED_IN_SETTINGS' | 'SCOPE_NOT_GRANTED'; message: string } {
  const status = getGoogleStatus(db, userId);
  if (!status.enabledApps[app]) {
    return {
      ok: false,
      code: 'DISABLED_IN_SETTINGS',
      message: `${GOOGLE_APP_LABELS[app]} permission is unticked in Settings. SHIELD will not access ${GOOGLE_APP_LABELS[app]} unless you tick it and grant access on Google.`,
    };
  }
  if (!status.connected) {
    return {
      ok: false,
      code: 'NOT_CONNECTED',
      message: `No Google account is connected yet. Open Settings → Google & Permissions and click "Continue with Google".`,
    };
  }
  if (!status.grantedScopes.includes(GOOGLE_APP_SCOPES[app])) {
    return {
      ok: false,
      code: 'SCOPE_NOT_GRANTED',
      message: `${GOOGLE_APP_LABELS[app]} is ticked locally, but Google consent has not been granted for ${GOOGLE_APP_SCOPES[app]}. Click "Grant selected permissions on Google" in Settings.`,
    };
  }
  return { ok: true };
}

async function getValidAccessToken(db: DatabaseSync, userId: string): Promise<string> {
  const accessToken = readEncryptedToken(db, userId, 'google_access_token');
  const expiryRaw = readEncryptedToken(db, userId, 'google_token_expiry');
  if (accessToken && expiryRaw && Number(expiryRaw) > Date.now() + 30_000) {
    return accessToken;
  }

  const refreshToken = readEncryptedToken(db, userId, 'google_refresh_token');
  const cfg = getGoogleClientConfig();
  if (!refreshToken || !cfg) {
    if (accessToken) return accessToken;
    throw new Error('GOOGLE_TOKEN_MISSING');
  }

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) throw new Error('GOOGLE_TOKEN_REFRESH_FAILED');

  const data = (await res.json()) as { access_token: string; expires_in?: number };
  storeEncryptedToken(db, userId, 'google_access_token', data.access_token);
  storeEncryptedToken(
    db,
    userId,
    'google_token_expiry',
    String(Date.now() + Math.max(60, data.expires_in ?? 3500) * 1000)
  );
  return data.access_token;
}

export function assertGoogleActionAllowed(
  db: DatabaseSync,
  userId: string,
  app: GoogleAppKey,
  requiredScope: string
): { ok: true } | { ok: false; code: 'NOT_CONNECTED' | 'DISABLED_IN_SETTINGS' | 'SCOPE_NOT_GRANTED'; message: string } {
  const base = assertGoogleAppAllowed(db, userId, app);
  if (!base.ok) return base;
  const status = getGoogleStatus(db, userId);
  if (!status.grantedScopes.includes(requiredScope)) {
    return {
      ok: false,
      code: 'SCOPE_NOT_GRANTED',
      message: `${GOOGLE_APP_LABELS[app]} action requires ${requiredScope}. Re-connect Google with ${GOOGLE_APP_LABELS[app]} ticked to grant it.`,
    };
  }
  return { ok: true };
}

export async function executeApprovedGoogleRead(
  db: DatabaseSync,
  userId: string,
  app: GoogleAppKey
): Promise<{ summary: string; items: Array<Record<string, string>>; note?: string }> {
  const check = assertGoogleAppAllowed(db, userId, app);
  if (!check.ok) throw new Error(check.message);

  const token = await getValidAccessToken(db, userId);

  if (app === 'gmail') {
    const listRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=15', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!listRes.ok) throw new Error(`Gmail API error (${listRes.status})`);
    const list = (await listRes.json()) as { messages?: Array<{ id: string }> };
    const ids = (list.messages ?? []).slice(0, 15).map((m) => m.id);
    const items: Array<Record<string, string>> = [];
    for (const id of ids) {
      const msgRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!msgRes.ok) continue;
      const msg = (await msgRes.json()) as {
        snippet?: string;
        payload?: { headers?: Array<{ name: string; value: string }> };
      };
      const hdr = (name: string) =>
        msg.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';
      items.push({
        id,
        subject: hdr('Subject') || '(No subject)',
        from: hdr('From'),
        date: hdr('Date'),
        snippet: msg.snippet ?? '',
      });
    }
    return {
      summary: `Fetched ${items.length} recent Gmail message(s).`,
      items,
    };
  }

  if (app === 'calendar') {
    const now = encodeURIComponent(new Date().toISOString());
    const evRes = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=20&singleEvents=true&orderBy=startTime&timeMin=${now}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!evRes.ok) throw new Error(`Google Calendar API error (${evRes.status})`);
    const data = (await evRes.json()) as {
      items?: Array<{ id: string; summary?: string; location?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string } }>;
    };
    const items = (data.items ?? []).map((ev) => ({
      id: ev.id,
      title: ev.summary || '(Untitled event)',
      start: ev.start?.dateTime || ev.start?.date || '',
      end: ev.end?.dateTime || ev.end?.date || '',
      location: ev.location || '',
    }));
    return {
      summary: `Fetched ${items.length} upcoming Google Calendar event(s).`,
      items,
    };
  }

  const [subsRes, likesRes, listsRes] = await Promise.all([
    fetch('https://www.googleapis.com/youtube/v3/subscriptions?part=snippet&mine=true&maxResults=10', {
      headers: { Authorization: `Bearer ${token}` },
    }),
    fetch('https://www.googleapis.com/youtube/v3/videos?part=snippet&myRating=like&maxResults=10', {
      headers: { Authorization: `Bearer ${token}` },
    }),
    fetch('https://www.googleapis.com/youtube/v3/playlists?part=snippet&mine=true&maxResults=10', {
      headers: { Authorization: `Bearer ${token}` },
    }),
  ]);
  if (!subsRes.ok && !likesRes.ok && !listsRes.ok) {
    throw new Error(`YouTube API error (${subsRes.status})`);
  }

  const items: Array<Record<string, string>> = [];
  if (subsRes.ok) {
    const subs = (await subsRes.json()) as { items?: Array<{ id: string; snippet?: { title?: string; description?: string } }> };
    for (const s of subs.items ?? []) {
      items.push({ id: s.id, kind: 'subscription', title: s.snippet?.title || '(Channel)', description: (s.snippet?.description || '').slice(0, 120) });
    }
  }
  if (likesRes.ok) {
    const likes = (await likesRes.json()) as { items?: Array<{ id: string; snippet?: { title?: string; channelTitle?: string } }> };
    for (const v of likes.items ?? []) {
      items.push({ id: v.id, kind: 'liked_video', title: v.snippet?.title || '(Video)', description: v.snippet?.channelTitle || '' });
    }
  }
  if (listsRes.ok) {
    const lists = (await listsRes.json()) as { items?: Array<{ id: string; snippet?: { title?: string } }> };
    for (const pl of lists.items ?? []) {
      items.push({ id: pl.id, kind: 'playlist', title: pl.snippet?.title || '(Playlist)', description: '' });
    }
  }
  return {
    summary: `Fetched ${items.length} YouTube item(s) (subscriptions, liked videos, and playlists).`,
    items,
    note: 'Google deprecated watch history access in YouTube Data API v3, so only subscriptions, liked videos, and playlists are accessible via API.',
  };
}

function encodeMimeEmail(params: { to: string; subject: string; body: string }): string {
  const safeTo = params.to.replace(/[\r\n]/g, '').trim();
  const safeSubject = params.subject.replace(/[\r\n]/g, '').trim();
  const raw = [
    `To: ${safeTo}`,
    `Subject: ${safeSubject}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'MIME-Version: 1.0',
    '',
    params.body,
  ].join('\r\n');
  return base64Url(Buffer.from(raw, 'utf8'));
}

export async function executeApprovedGmailSend(
  db: DatabaseSync,
  userId: string,
  params: { to: string; subject: string; body: string }
): Promise<{ messageId: string }> {
  const check = assertGoogleActionAllowed(db, userId, 'gmail', 'https://www.googleapis.com/auth/gmail.send');
  if (!check.ok) throw new Error(check.message);
  if (!params.to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(params.to.trim())) {
    throw new Error('A valid recipient email address is required.');
  }
  const token = await getValidAccessToken(db, userId);
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: encodeMimeEmail(params) }),
  });
  if (!res.ok) throw new Error(`Gmail send failed (${res.status})`);
  const data = (await res.json()) as { id?: string };
  return { messageId: data.id || '' };
}

export async function executeApprovedGmailDraft(
  db: DatabaseSync,
  userId: string,
  params: { to: string; subject: string; body: string }
): Promise<{ draftId: string }> {
  const check = assertGoogleActionAllowed(db, userId, 'gmail', 'https://www.googleapis.com/auth/gmail.compose');
  if (!check.ok) throw new Error(check.message);
  const token = await getValidAccessToken(db, userId);
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/drafts', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: { raw: encodeMimeEmail(params) } }),
  });
  if (!res.ok) throw new Error(`Gmail draft creation failed (${res.status})`);
  const data = (await res.json()) as { id?: string };
  return { draftId: data.id || '' };
}

export async function executeApprovedCalendarCreate(
  db: DatabaseSync,
  userId: string,
  params: { title: string; startIso: string; endIso: string; description?: string }
): Promise<{ eventId: string; htmlLink?: string }> {
  const check = assertGoogleActionAllowed(db, userId, 'calendar', 'https://www.googleapis.com/auth/calendar.events');
  if (!check.ok) throw new Error(check.message);
  if (!params.title?.trim() || !params.startIso || !params.endIso) {
    throw new Error('Title, start time, and end time are required to create a calendar event.');
  }
  const token = await getValidAccessToken(db, userId);
  const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      summary: params.title.trim(),
      description: params.description || undefined,
      start: { dateTime: params.startIso },
      end: { dateTime: params.endIso },
    }),
  });
  if (!res.ok) throw new Error(`Calendar event creation failed (${res.status})`);
  const data = (await res.json()) as { id?: string; htmlLink?: string };
  return { eventId: data.id || '', htmlLink: data.htmlLink };
}

export async function disconnectGoogleAccount(db: DatabaseSync, userId: string): Promise<void> {
  const token = readEncryptedToken(db, userId, 'google_access_token') || readEncryptedToken(db, userId, 'google_refresh_token');
  if (token) {
    try {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      });
    } catch {
      // Best-effort revocation; local deletion always completes.
    }
  }
  db.prepare(
    `DELETE FROM api_secrets WHERE user_id = ? AND provider IN ('google_access_token', 'google_refresh_token', 'google_token_expiry')`
  ).run(userId);
  db.prepare('DELETE FROM google_connections WHERE user_id = ?').run(userId);
}
