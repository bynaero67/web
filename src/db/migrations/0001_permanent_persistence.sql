-- Migration: 0001_permanent_persistence.sql
-- Purpose: Permanent storage for application settings, encrypted integration secrets,
--          integration connection health, Telegram runtime state, and session/loader indexes.
-- Safe to run multiple times (idempotent).

CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at);
CREATE INDEX IF NOT EXISTS loader_versions_published_at_idx ON loader_versions (published_at);

ALTER TABLE verification_checkpoints ADD COLUMN IF NOT EXISTS anti_bypass_nonce_hash TEXT;
ALTER TABLE verification_checkpoints ADD COLUMN IF NOT EXISTS dynamic_api_generated BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE verification_checkpoints ADD COLUMN IF NOT EXISTS anti_bypass_used_at TIMESTAMPTZ;

ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS anti_bypass_token_encrypted TEXT;
ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS anti_bypass_token_preview TEXT;
ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS anti_bypass_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS dynamic_link_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS dynamic_tier_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS dynamic_task_count INTEGER NOT NULL DEFAULT 3;
ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS dynamic_theme INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS app_settings (
  id TEXT PRIMARY KEY,
  app_name TEXT NOT NULL DEFAULT 'Naero',
  website_url TEXT NOT NULL DEFAULT 'https://naero.cyou',
  maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
  maintenance_message TEXT NOT NULL DEFAULT 'Naero is undergoing scheduled maintenance. Please check back shortly.',
  allow_registrations BOOLEAN NOT NULL DEFAULT TRUE,
  require_email_verification BOOLEAN NOT NULL DEFAULT FALSE,
  session_ttl_hours INTEGER NOT NULL DEFAULT 720,
  api_rate_limit_per_min INTEGER NOT NULL DEFAULT 60,
  loader_default_endpoint TEXT NOT NULL DEFAULT 'https://naero.cyou/api/loader',
  updated_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS integration_secrets (
  id TEXT PRIMARY KEY,
  integration TEXT NOT NULL,
  key_name TEXT NOT NULL,
  label TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'credential',
  encrypted_value TEXT NOT NULL,
  masked_preview TEXT NOT NULL,
  is_secret BOOLEAN NOT NULL DEFAULT TRUE,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS integration_secrets_provider_key_idx
  ON integration_secrets (integration, key_name);
CREATE INDEX IF NOT EXISTS integration_secrets_integration_idx
  ON integration_secrets (integration);

CREATE TABLE IF NOT EXISTS integration_statuses (
  provider TEXT PRIMARY KEY,
  configured BOOLEAN NOT NULL DEFAULT FALSE,
  connected BOOLEAN NOT NULL DEFAULT FALSE,
  status_message TEXT NOT NULL DEFAULT 'Not checked',
  latency_ms INTEGER,
  last_checked_at TIMESTAMPTZ,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS telegram_bot_state (
  id TEXT PRIMARY KEY,
  state_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO app_settings (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

DO $$
DECLARE
  tbl TEXT;
  tables TEXT[] := ARRAY[
    'app_settings',
    'integration_secrets',
    'integration_statuses',
    'telegram_bot_state'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    BEGIN
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXCEPTION WHEN insufficient_privilege THEN
      NULL;
    END;
  END LOOP;
END $$;
