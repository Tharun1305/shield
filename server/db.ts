import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { safeId } from './security.ts';

const DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
export const DB_PATH = path.join(DATA_DIR, 'wakeel.db');

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  runMigrations(db);
  dbInstance = db;
  return db;
}

function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set<number>(
    (db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>).map(
      (r) => r.version
    )
  );

  const migrations: Array<{ version: number; name: string; sql: string }> = [
    {
      version: 1,
      name: 'initial_wakeel_schema',
      sql: `
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          email TEXT UNIQUE NOT NULL,
          name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          role TEXT DEFAULT '',
          location TEXT DEFAULT '',
          timezone TEXT DEFAULT 'Asia/Kolkata (IST)',
          bio TEXT DEFAULT '',
          work_start TEXT DEFAULT '09:00',
          work_end TEXT DEFAULT '17:30',
          member_since TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sessions (
          token_hash TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS conversations (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          mode TEXT DEFAULT 'normal',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS messages (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
          role TEXT NOT NULL,
          content TEXT NOT NULL,
          language TEXT DEFAULT 'en',
          via_voice INTEGER DEFAULT 0,
          metadata_json TEXT DEFAULT '{}',
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS tasks (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          notes TEXT,
          due_date TEXT,
          due_time TEXT,
          duration_minutes INTEGER,
          priority TEXT DEFAULT 'medium',
          category TEXT DEFAULT 'General',
          completed INTEGER DEFAULT 0,
          completed_at TEXT,
          review_status TEXT DEFAULT 'confirmed',
          blocker_reason TEXT,
          conversation_id TEXT,
          message_id TEXT,
          source_label TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS task_dependencies (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
          depends_on_task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
          kind TEXT DEFAULT 'explicit',
          source_url TEXT,
          verified_at TEXT,
          jurisdiction TEXT,
          created_at TEXT NOT NULL,
          UNIQUE(user_id, task_id, depends_on_task_id)
        );

        CREATE TABLE IF NOT EXISTS plans (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          summary TEXT DEFAULT '',
          scope TEXT DEFAULT 'daily',
          date_label TEXT DEFAULT '',
          blocks_json TEXT NOT NULL,
          review_status TEXT DEFAULT 'confirmed',
          conversation_id TEXT,
          message_id TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS reminders (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          notes TEXT,
          date TEXT NOT NULL,
          time TEXT NOT NULL,
          repeat TEXT DEFAULT 'none',
          done INTEGER DEFAULT 0,
          review_status TEXT DEFAULT 'confirmed',
          conversation_id TEXT,
          message_id TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS memories (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          category TEXT NOT NULL,
          label TEXT NOT NULL,
          content TEXT NOT NULL,
          consent_given INTEGER DEFAULT 1,
          source TEXT DEFAULT 'user',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS documents (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          filename TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          size INTEGER NOT NULL,
          doc_type TEXT NOT NULL,
          ocr_status TEXT NOT NULL,
          ocr_note TEXT NOT NULL,
          extracted_dates_json TEXT DEFAULT '[]',
          expiry_date TEXT,
          action_items_json TEXT DEFAULT '[]',
          missing_checklist_json TEXT DEFAULT '[]',
          linked_task_id TEXT,
          content_retained INTEGER DEFAULT 0,
          text_snippet TEXT,
          summary TEXT NOT NULL,
          verified INTEGER DEFAULT 0,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS agent_runs (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          idempotency_key TEXT UNIQUE,
          conversation_id TEXT,
          objective TEXT NOT NULL,
          mode TEXT NOT NULL,
          status TEXT NOT NULL,
          current_step TEXT,
          agents_used_json TEXT DEFAULT '[]',
          steps_json TEXT DEFAULT '[]',
          reasoning_summary_json TEXT DEFAULT '[]',
          clarifications_json TEXT DEFAULT '[]',
          sources_json TEXT DEFAULT '[]',
          errors_json TEXT DEFAULT '[]',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS approvals (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          run_id TEXT,
          action_type TEXT NOT NULL,
          target_summary TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          status TEXT DEFAULT 'pending',
          decision_note TEXT,
          created_at TEXT NOT NULL,
          decided_at TEXT
        );

        CREATE TABLE IF NOT EXISTS drafts (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          channel TEXT NOT NULL,
          language TEXT NOT NULL,
          tone TEXT NOT NULL,
          length_mode TEXT NOT NULL,
          recipient TEXT DEFAULT '',
          subject TEXT,
          body TEXT NOT NULL,
          status TEXT DEFAULT 'draft',
          source_task_id TEXT,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS notifications (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          dedupe_key TEXT,
          kind TEXT NOT NULL,
          title TEXT NOT NULL,
          body TEXT NOT NULL,
          severity TEXT DEFAULT 'info',
          read INTEGER DEFAULT 0,
          action_page TEXT,
          created_at TEXT NOT NULL,
          UNIQUE(user_id, dedupe_key)
        );

        CREATE TABLE IF NOT EXISTS notification_prefs (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          frequency TEXT DEFAULT 'normal',
          quiet_start TEXT DEFAULT '22:00',
          quiet_end TEXT DEFAULT '07:00',
          daily_briefing INTEGER DEFAULT 1,
          deadline_warnings INTEGER DEFAULT 1,
          overdue_alerts INTEGER DEFAULT 1,
          blocker_alerts INTEGER DEFAULT 1,
          weekly_summary INTEGER DEFAULT 1,
          last_briefing_date TEXT,
          last_weekly_date TEXT
        );

        CREATE TABLE IF NOT EXISTS calendar_events (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          external_id TEXT,
          provider TEXT DEFAULT 'local',
          title TEXT NOT NULL,
          start_iso TEXT NOT NULL,
          end_iso TEXT NOT NULL,
          status TEXT DEFAULT 'confirmed',
          task_id TEXT,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS verified_rules (
          id TEXT PRIMARY KEY,
          rule_key TEXT UNIQUE NOT NULL,
          jurisdiction TEXT NOT NULL,
          title TEXT NOT NULL,
          chain_json TEXT NOT NULL,
          source_url TEXT NOT NULL,
          verified_at TEXT NOT NULL,
          notes TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS api_secrets (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          provider TEXT NOT NULL,
          encrypted_value TEXT NOT NULL,
          iv TEXT NOT NULL,
          auth_tag TEXT NOT NULL,
          last_four TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (user_id, provider)
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
          id TEXT PRIMARY KEY,
          user_id TEXT,
          event_type TEXT NOT NULL,
          actor TEXT NOT NULL,
          target_type TEXT,
          target_id TEXT,
          details_json TEXT DEFAULT '{}',
          ip TEXT,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS settings (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          json_value TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `,
    },
    {
      version: 2,
      name: 'google_oauth_connections_and_scopes',
      sql: `
        CREATE TABLE IF NOT EXISTS google_connections (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          google_sub TEXT,
          google_email TEXT,
          google_name TEXT,
          google_picture TEXT,
          granted_scopes_json TEXT NOT NULL DEFAULT '[]',
          enabled_apps_json TEXT NOT NULL DEFAULT '{"gmail":false,"calendar":false,"youtube":false}',
          connected_at TEXT,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS oauth_states (
          state TEXT PRIMARY KEY,
          user_id TEXT,
          code_verifier TEXT NOT NULL,
          requested_apps_json TEXT NOT NULL DEFAULT '[]',
          return_to TEXT NOT NULL DEFAULT 'http://localhost:5173',
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
      `,
    },
  ];

  for (const m of migrations) {
    if (!applied.has(m.version)) {
      db.exec('BEGIN');
      try {
        db.exec(m.sql);
        db.prepare(
          'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
        ).run(m.version, m.name, new Date().toISOString());
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }
  }

  seedVerifiedOfficialRules(db);
}

function seedVerifiedOfficialRules(db: DatabaseSync): void {
  const existing = db.prepare('SELECT COUNT(*) as c FROM verified_rules').get() as { c: number };
  if (existing.c > 0) return;

  const insert = db.prepare(`
    INSERT OR IGNORE INTO verified_rules (id, rule_key, jurisdiction, title, chain_json, source_url, verified_at, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insert.run(
    'vrule_dubai_ejari',
    'dubai_ejari_registration',
    'Dubai, UAE',
    'Ejari Tenancy Registration (Dubai)',
    JSON.stringify(['Unified tenancy contract signed', 'Ejari registration via DLD / Dubai REST']),
    'https://dubailand.gov.ae/',
    '2026-12-28',
    'Ejari applies specifically to Dubai tenancies (managed by Dubai Land Department). Attested tenancy proof is commonly required for residence visa applications in Dubai. Always confirm exact fees and documents on dubailand.gov.ae.'
  );

  insert.run(
    'vrule_uae_residency',
    'uae_residence_visa_emirates_id',
    'UAE (Federal / Dubai)',
    'UAE Residence Visa & Emirates ID Renewal',
    JSON.stringify(['Valid passport & attested tenancy proof', 'Residence Visa renewal (ICP / GDRFA)', 'Emirates ID renewal (ICP)']),
    'https://u.ae/en/information-and-services/visa-and-emirates-id',
    '2026-12-28',
    'Emirates ID validity for non-UAE nationals is tied to residency status. Official guidance is published on u.ae and icp.gov.ae (Dubai visas via GDRFA Dubai). Verify current timelines and biometric requirements before submitting.'
  );

  insert.run(
    'vrule_uae_icp_eid',
    'uae_emirates_id_icp',
    'UAE (Federal)',
    'Emirates ID Services (ICP)',
    JSON.stringify(['Active residency status', 'Emirates ID renewal application & biometrics if requested']),
    'https://icp.gov.ae/',
    '2026-12-28',
    'Managed by the Federal Authority for Identity, Citizenship, Customs and Port Security (ICP). Apply through official ICP Smart Services or authorized centers.'
  );
}

export function logAudit(params: {
  userId?: string | null;
  eventType: string;
  actor?: string;
  targetType?: string;
  targetId?: string;
  details?: Record<string, unknown>;
  ip?: string;
}): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO audit_logs (id, user_id, event_type, actor, target_type, target_id, details_json, ip, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    safeId('aud'),
    params.userId ?? null,
    params.eventType,
    params.actor ?? 'user',
    params.targetType ?? null,
    params.targetId ?? null,
    JSON.stringify(params.details ?? {}),
    params.ip ?? null,
    new Date().toISOString()
  );
}
