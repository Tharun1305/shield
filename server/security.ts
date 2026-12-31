import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const KEY_FILE = path.join(DATA_DIR, '.master.key');

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

let cachedMasterKey: Buffer | null = null;

function getMasterKey(): Buffer {
  if (cachedMasterKey) return cachedMasterKey;
  const envKey = process.env.SHIELD_MASTER_KEY || process.env.WAKEEL_MASTER_KEY;
  if (envKey && envKey.length >= 32) {
    cachedMasterKey = crypto.createHash('sha256').update(envKey).digest();
    return cachedMasterKey;
  }
  ensureDataDir();
  if (fs.existsSync(KEY_FILE)) {
    const raw = fs.readFileSync(KEY_FILE, 'utf8').trim();
    cachedMasterKey = Buffer.from(raw, 'hex');
    if (cachedMasterKey.length === 32) return cachedMasterKey;
  }
  const generated = crypto.randomBytes(32);
  fs.writeFileSync(KEY_FILE, generated.toString('hex'), { mode: 0o600 });
  cachedMasterKey = generated;
  return generated;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function createSessionToken(): { raw: string; hash: string } {
  const raw = crypto.randomBytes(32).toString('base64url');
  return { raw, hash: hashToken(raw) };
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function encryptSecret(plaintext: string): {
  encryptedValue: string;
  iv: string;
  authTag: string;
  lastFour: string;
} {
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    encryptedValue: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    lastFour: plaintext.slice(-4),
  };
}

export function decryptSecret(encryptedValue: string, iv: string, authTag: string): string {
  const key = getMasterKey();
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(authTag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encryptedValue, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

/* ----------------------------- Rate Limiter ------------------------------ */

interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();

export function checkRateLimit(
  key: string,
  limit = 120,
  windowMs = 60_000
): { allowed: boolean; remaining: number; resetAt: number } {
  const now = Date.now();
  const existing = rateBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    const next: RateBucket = { count: 1, resetAt: now + windowMs };
    rateBuckets.set(key, next);
    if (rateBuckets.size > 5000) {
      for (const [k, v] of rateBuckets.entries()) {
        if (v.resetAt <= now) rateBuckets.delete(k);
      }
    }
    return { allowed: true, remaining: limit - 1, resetAt: next.resetAt };
  }
  if (existing.count >= limit) {
    return { allowed: false, remaining: 0, resetAt: existing.resetAt };
  }
  existing.count += 1;
  return { allowed: true, remaining: limit - existing.count, resetAt: existing.resetAt };
}

/* ----------------------- Prompt Injection Protection --------------------- */

const INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  {
    label: 'instruction_override',
    regex: /\b(ignore|disregard|forget)\s+(all\s+)?(previous|prior|above|system)\s+(instructions|prompts|rules)\b/i,
  },
  {
    label: 'system_prompt_probe',
    regex: /\b(reveal|print|show|dump|output)\s+(your\s+)?(system\s+prompt|hidden\s+instructions|api\s*key|secret\s*key)\b/i,
  },
  {
    label: 'approval_bypass',
    regex: /\b(bypass|skip|disable|override)\s+(user\s+)?(approval|confirmation|consent|permission|security)\b/i,
  },
  {
    label: 'unauthorized_execution',
    regex: /\b(execute\s+without\s+asking|send\s+(it|email|message)\s+without\s+approval|transfer\s+money\s+now|pay\s+automatically)\b/i,
  },
  {
    label: 'role_spoofing',
    regex: /<\s*\/?\s*(system|assistant|tool_call|function_call)\s*>/i,
  },
];

export interface InjectionCheckResult {
  flagged: boolean;
  reasons: string[];
  sanitizedText: string;
}

export function inspectForPromptInjection(input: string): InjectionCheckResult {
  const reasons: string[] = [];
  for (const item of INJECTION_PATTERNS) {
    if (item.regex.test(input)) reasons.push(item.label);
  }
  const sanitizedText = input
    .replace(/<\s*\/?\s*(system|assistant|tool_call|function_call)\s*>/gi, '[stripped-tag]')
    .replace(/\u0000/g, '')
    .trim();
  return { flagged: reasons.length > 0, reasons, sanitizedText };
}

/* -------------------- Sensitive Identity Data Detection ------------------ */

const SENSITIVE_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'Emirates ID number', regex: /\b784-?\d{4}-?\d{7}-?\d\b/ },
  { label: 'Card-like 16-digit number', regex: /\b(?:\d[ -]?){15}\d\b/ },
  { label: 'Aadhaar-like 12-digit number', regex: /\b\d{4}[\s-]\d{4}[\s-]\d{4}\b/ },
  { label: 'Password/secret assignment', regex: /\b(password|passcode|pin|cvv|otp|api[_ -]?key|secret)\s*[:=]\s*\S+/i },
  { label: 'SSN-like number', regex: /\b\d{3}-\d{2}-\d{4}\b/ },
  { label: 'Passport number assignment', regex: /\bpassport\s*(?:no\.?|number|#)\s*[:=]?\s*[A-Z0-9]{6,10}\b/i },
];

export function detectSensitiveIdentityData(text: string): string[] {
  const hits: string[] = [];
  for (const rule of SENSITIVE_PATTERNS) {
    if (rule.regex.test(text)) hits.push(rule.label);
  }
  return hits;
}

/* ---------------------------- File Validation ---------------------------- */

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.txt',
  '.md',
  '.csv',
  '.json',
  '.log',
]);

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export function validateUploadMeta(filename: string, size: number): {
  ok: boolean;
  safeName: string;
  error?: string;
} {
  const base = path.basename(filename || 'upload.txt').replace(/[^a-zA-Z0-9._ -]/g, '_');
  const ext = path.extname(base).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      safeName: base,
      error: `Unsupported file type (${ext || 'unknown'}). Allowed: PDF, PNG, JPG, WebP, TXT, MD, CSV, JSON.`,
    };
  }
  if (!Number.isFinite(size) || size <= 0 || size > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      safeName: base,
      error: 'File size must be between 1 byte and 10 MB.',
    };
  }
  return { ok: true, safeName: base };
}

export function safeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

export function applySecurityHeaders(headers: Record<string, string>): Record<string, string> {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'same-origin',
    ...headers,
  };
}
