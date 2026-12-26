-- Naero · Complete Supabase PostgreSQL Schema & Row-Level Security Setup
-- Note: The Naero server creates these tables automatically when DATABASE_URL is set.
-- You can also paste and run this entire script in Supabase Dashboard -> SQL Editor.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  display_username TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  status TEXT NOT NULL DEFAULT 'active',
  last_active_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_idx ON users (LOWER(username));
CREATE INDEX IF NOT EXISTS users_email_lower_idx ON users (LOWER(email));
CREATE INDEX IF NOT EXISTS users_status_idx ON users (status);

CREATE TABLE IF NOT EXISTS admin_roles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'admin',
  permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
  granted_by TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS admin_roles_role_idx ON admin_roles (role);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS otp_codes (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'email_verification',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  used BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS otp_codes_email_purpose_idx ON otp_codes (LOWER(email), purpose, used);

CREATE TABLE IF NOT EXISTS password_resets (
  id SERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  used BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS password_resets_user_used_idx ON password_resets (user_id, used);

CREATE TABLE IF NOT EXISTS license_keys (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  guest_id TEXT,
  key_value TEXT NOT NULL UNIQUE,
  tier TEXT NOT NULL DEFAULT 'Standard',
  status TEXT NOT NULL DEFAULT 'active',
  hwid_bound BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS access_plans (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  duration_hours INTEGER NOT NULL,
  checkpoint_count INTEGER NOT NULL,
  description TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS access_keys (
  id TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL UNIQUE,
  key_preview TEXT NOT NULL,
  key_prefix TEXT NOT NULL DEFAULT 'NAERO',
  plan_id TEXT REFERENCES access_plans(id) ON DELETE SET NULL,
  tier TEXT NOT NULL DEFAULT 'Standard',
  status TEXT NOT NULL DEFAULT 'active',
  max_uses INTEGER NOT NULL DEFAULT 1,
  usage_count INTEGER NOT NULL DEFAULT 0,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  guest_id TEXT,
  bound_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  allowed_loader_version TEXT,
  notes TEXT,
  created_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  redeemed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  redeemed_at TIMESTAMPTZ,
  last_validated_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS access_keys_status_idx ON access_keys (status);
CREATE INDEX IF NOT EXISTS access_keys_user_idx ON access_keys (user_id);
CREATE INDEX IF NOT EXISTS access_keys_expires_idx ON access_keys (expires_at);

CREATE TABLE IF NOT EXISTS verification_sessions (
  id TEXT PRIMARY KEY,
  session_token_hash TEXT NOT NULL UNIQUE,
  claim_token_hash TEXT UNIQUE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  guest_id TEXT,
  plan_id TEXT NOT NULL REFERENCES access_plans(id) ON DELETE RESTRICT,
  plan_name TEXT NOT NULL,
  duration_hours INTEGER NOT NULL,
  required_checkpoints INTEGER NOT NULL,
  completed_checkpoints INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  ip_address TEXT,
  user_agent TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  claimed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS verification_sessions_status_idx ON verification_sessions (status);
CREATE INDEX IF NOT EXISTS verification_sessions_guest_idx ON verification_sessions (guest_id);

CREATE TABLE IF NOT EXISTS verification_checkpoints (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES verification_sessions(id) ON DELETE CASCADE,
  checkpoint_index INTEGER NOT NULL,
  title TEXT NOT NULL,
  target_url TEXT NOT NULL,
  click_token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'locked',
  anti_bypass_nonce_hash TEXT,
  dynamic_api_generated BOOLEAN NOT NULL DEFAULT FALSE,
  anti_bypass_used_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE verification_checkpoints ADD COLUMN IF NOT EXISTS anti_bypass_nonce_hash TEXT;
ALTER TABLE verification_checkpoints ADD COLUMN IF NOT EXISTS dynamic_api_generated BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE verification_checkpoints ADD COLUMN IF NOT EXISTS anti_bypass_used_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS verif_cp_session_index_idx ON verification_checkpoints (session_id, checkpoint_index);

CREATE TABLE IF NOT EXISTS checkpoint_events (
  id SERIAL PRIMARY KEY,
  session_id TEXT REFERENCES verification_sessions(id) ON DELETE CASCADE,
  checkpoint_id TEXT REFERENCES verification_checkpoints(id) ON DELETE CASCADE,
  checkpoint_index INTEGER,
  event_type TEXT NOT NULL,
  provider_unique_id TEXT UNIQUE,
  source_ip TEXT,
  valid BOOLEAN NOT NULL DEFAULT FALSE,
  reason TEXT,
  raw_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS checkpoint_events_session_idx ON checkpoint_events (session_id);

CREATE TABLE IF NOT EXISTS key_claims (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL UNIQUE REFERENCES verification_sessions(id) ON DELETE CASCADE,
  key_id TEXT NOT NULL REFERENCES access_keys(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  guest_id TEXT,
  sealed_key TEXT,
  ip_address TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lootlabs_settings (
  id TEXT PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  api_token_encrypted TEXT,
  postback_secret_hash TEXT,
  postback_secret_preview TEXT,
  anti_bypass_token_encrypted TEXT,
  anti_bypass_token_preview TEXT,
  anti_bypass_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  dynamic_link_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  dynamic_tier_id INTEGER NOT NULL DEFAULT 1,
  dynamic_task_count INTEGER NOT NULL DEFAULT 3,
  dynamic_theme INTEGER NOT NULL DEFAULT 1,
  dynamic_thumbnail TEXT,
  public_verification_url TEXT NOT NULL,
  return_url TEXT NOT NULL,
  postback_url TEXT NOT NULL,
  claim_url TEXT NOT NULL,
  loader_url TEXT NOT NULL,
  session_ttl_minutes INTEGER NOT NULL DEFAULT 45,
  allowed_redirect_domains JSONB NOT NULL DEFAULT '[]'::jsonb,
  checkpoint_links JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS anti_bypass_token_encrypted TEXT;
ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS anti_bypass_token_preview TEXT;
ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS anti_bypass_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS dynamic_link_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS dynamic_tier_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS dynamic_task_count INTEGER NOT NULL DEFAULT 3;
ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS dynamic_theme INTEGER NOT NULL DEFAULT 1;
ALTER TABLE lootlabs_settings ADD COLUMN IF NOT EXISTS dynamic_thumbnail TEXT;

CREATE TABLE IF NOT EXISTS loader_versions (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  code TEXT NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  checksum TEXT NOT NULL,
  author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  author_label TEXT NOT NULL DEFAULT 'System',
  published_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS loader_versions_status_idx ON loader_versions (status);
CREATE INDEX IF NOT EXISTS loader_versions_published_at_idx ON loader_versions (published_at);

CREATE TABLE IF NOT EXISTS loader_settings (
  id TEXT PRIMARY KEY,
  public_endpoint TEXT NOT NULL DEFAULT 'https://naero.cyou/api/loader',
  require_valid_key BOOLEAN NOT NULL DEFAULT FALSE,
  auto_obfuscate BOOLEAN NOT NULL DEFAULT TRUE,
  min_loader_version TEXT NOT NULL DEFAULT '1.0.0',
  content_type TEXT NOT NULL DEFAULT 'text/plain',
  updated_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE loader_settings ADD COLUMN IF NOT EXISTS auto_obfuscate BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS analytics_events (
  id SERIAL PRIMARY KEY,
  event_type TEXT NOT NULL,
  plan_id TEXT,
  checkpoint_index INTEGER,
  user_id TEXT,
  status_code INTEGER,
  duration_ms INTEGER,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS analytics_events_type_created_idx ON analytics_events (event_type, created_at);
CREATE INDEX IF NOT EXISTS analytics_events_created_idx ON analytics_events (created_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  event_type TEXT NOT NULL,
  actor_type TEXT NOT NULL DEFAULT 'system',
  actor_id TEXT,
  actor_label TEXT NOT NULL DEFAULT 'System',
  target_type TEXT,
  target_id TEXT,
  result TEXT NOT NULL DEFAULT 'success',
  ip_address TEXT,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS audit_logs_type_created_idx ON audit_logs (event_type, created_at);
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs (created_at);

CREATE TABLE IF NOT EXISTS bot_host_settings (
  id TEXT PRIMARY KEY,
  env_encrypted TEXT,
  auto_start BOOLEAN NOT NULL DEFAULT TRUE,
  rebuilder_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS discord_requests (
  id TEXT PRIMARY KEY,
  ticket_code TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL DEFAULT 'support',
  status TEXT NOT NULL DEFAULT 'open',
  discord_user_id TEXT NOT NULL,
  discord_username TEXT NOT NULL,
  discord_tag TEXT NOT NULL,
  discord_avatar_url TEXT,
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  channel_name TEXT,
  subject TEXT NOT NULL,
  details TEXT NOT NULL,
  extra_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  messages JSONB NOT NULL DEFAULT '[]'::jsonb,
  reviewed_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS discord_requests_status_idx ON discord_requests (status);
CREATE INDEX IF NOT EXISTS discord_requests_category_idx ON discord_requests (category);
CREATE INDEX IF NOT EXISTS discord_requests_user_idx ON discord_requests (discord_user_id);

CREATE TABLE IF NOT EXISTS telegram_bot_settings (
  id TEXT PRIMARY KEY,
  env_encrypted TEXT,
  auto_start BOOLEAN NOT NULL DEFAULT TRUE,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS telegram_bot_state (
  id TEXT PRIMARY KEY,
  state_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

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
CREATE UNIQUE INDEX IF NOT EXISTS integration_secrets_provider_key_idx ON integration_secrets (integration, key_name);
CREATE INDEX IF NOT EXISTS integration_secrets_integration_idx ON integration_secrets (integration);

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

CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY,
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  category TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  storage_provider TEXT NOT NULL DEFAULT 'local',
  storage_path TEXT,
  uploaded_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  uploaded_by_label TEXT NOT NULL DEFAULT 'Admin',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS media_assets_category_idx ON media_assets (category);
CREATE INDEX IF NOT EXISTS media_assets_created_idx ON media_assets (created_at);

INSERT INTO app_settings (id) VALUES ('default') ON CONFLICT (id) DO NOTHING;

-- Seed default access plans & unified loader bootstrap (idempotent)
INSERT INTO access_plans (id, slug, name, duration_hours, checkpoint_count, description, enabled, sort_order)
VALUES
  ('plan-24h', '24h', '24 Hours Access', 24, 2, 'Standard 24-hour Naero Hub key via 2 quick checkpoints.', TRUE, 1),
  ('plan-48h', '48h', '48 Hours Access', 48, 3, 'Extended 48-hour Naero Hub key via 3 sequential checkpoints.', TRUE, 2),
  ('plan-72h', '72h', '72 Hours Access', 72, 4, 'Weekend 72-hour Naero Hub key via 4 sequential checkpoints.', TRUE, 3)
ON CONFLICT (id) DO NOTHING;

INSERT INTO loader_settings (id, public_endpoint, require_valid_key, auto_obfuscate, min_loader_version, content_type)
VALUES ('default', 'https://naero.cyou/api/loader', FALSE, TRUE, '1.0.0', 'text/plain')
ON CONFLICT (id) DO NOTHING;

INSERT INTO loader_versions (id, version, code, notes, status, checksum, author_label, published_at)
VALUES (
  'loader-v1-0-0',
  '1.0.0',
  '-- Naero Unified Loader Bootstrapper
local HttpService = game:GetService("HttpService")
local Naero = {
    Name = "Naero",
    Version = "1.0.0",
    Endpoint = "https://naero.cyou/api/loader",
    Validator = "https://naero.cyou/api/keys/validate",
}

function Naero:ValidateKey(userKey)
    if type(userKey) ~= "string" or #userKey < 8 then
        return false, "invalid"
    end
    local requestFn = request or http_request or (syn and syn.request)
    if not requestFn then
        return false, "unsupported_executor"
    end
    local response = requestFn({
        Url = self.Validator,
        Method = "POST",
        Headers = { ["Content-Type"] = "application/json" },
        Body = HttpService:JSONEncode({ key = userKey, loaderVersion = self.Version }),
    })
    if not response or response.StatusCode ~= 200 then
        return false, "validation_failed"
    end
    local decoded = HttpService:JSONDecode(response.Body)
    return decoded.status == "valid", decoded.status
end

return Naero',
  'Initial unified Naero loader bootstrapper.',
  'published',
  'naero-seed-v1',
  'System',
  NOW()
)
ON CONFLICT (id) DO NOTHING;

-- Lock all tables against unauthorized Supabase Data API (anon/authenticated) access
-- Node.js Express & Supabase Edge Functions access data strictly server-side.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE otp_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_resets ENABLE ROW LEVEL SECURITY;
ALTER TABLE license_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE verification_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE verification_checkpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE checkpoint_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE key_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE lootlabs_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE loader_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE loader_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE analytics_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE bot_host_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE discord_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE telegram_bot_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE telegram_bot_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration_statuses ENABLE ROW LEVEL SECURITY;
ALTER TABLE media_assets ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS support_emails (
  id TEXT PRIMARY KEY,
  recipient_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  recipient_email TEXT NOT NULL,
  recipient_username TEXT,
  from_email TEXT NOT NULL,
  reply_to_email TEXT,
  category TEXT NOT NULL DEFAULT 'SUPPORT',
  subject TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  message_label TEXT NOT NULL DEFAULT 'MESSAGE',
  message_body TEXT NOT NULL,
  note_label TEXT,
  note_body TEXT,
  provider TEXT NOT NULL DEFAULT 'resend',
  status TEXT NOT NULL DEFAULT 'sent',
  provider_message_id TEXT,
  error_message TEXT,
  sent_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  sent_by_label TEXT NOT NULL DEFAULT 'Admin',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS support_emails_recipient_idx ON support_emails (recipient_email);
CREATE INDEX IF NOT EXISTS support_emails_created_idx ON support_emails (created_at);
CREATE INDEX IF NOT EXISTS support_emails_status_idx ON support_emails (status);

ALTER TABLE support_emails ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS monetization_provider_settings (
  provider TEXT PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  api_key_encrypted TEXT,
  api_key_preview TEXT,
  full_script_api_encrypted TEXT,
  full_script_api_preview TEXT,
  publisher_id TEXT,
  link_url TEXT NOT NULL DEFAULT '',
  anti_bypass_token_encrypted TEXT,
  anti_bypass_token_preview TEXT,
  anti_bypass_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  allowed_redirect_domains JSONB NOT NULL DEFAULT '[]'::jsonb,
  checkpoint_links JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE verification_sessions ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'lootlabs';

CREATE TABLE IF NOT EXISTS bot_key_links (
  owner_key TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  platform_user_id TEXT NOT NULL,
  user_tag TEXT,
  session_id TEXT NOT NULL,
  sealed_session_token TEXT NOT NULL,
  handoff_token_hash TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  plan_name TEXT NOT NULL,
  duration_hours INTEGER NOT NULL,
  active_url TEXT NOT NULL,
  is_dynamic_lootlabs BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS bot_key_links_handoff_hash_idx ON bot_key_links (handoff_token_hash);
CREATE INDEX IF NOT EXISTS bot_key_links_session_idx ON bot_key_links (session_id);
CREATE INDEX IF NOT EXISTS bot_key_links_expires_idx ON bot_key_links (expires_at);

CREATE TABLE IF NOT EXISTS hosted_scripts (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  content TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'text/plain; charset=utf-8',
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  is_protected BOOLEAN NOT NULL DEFAULT FALSE,
  is_obfuscated BOOLEAN NOT NULL DEFAULT FALSE,
  size_bytes INTEGER NOT NULL,
  checksum TEXT NOT NULL,
  hit_count INTEGER NOT NULL DEFAULT 0,
  last_accessed_at TIMESTAMPTZ,
  author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  author_label TEXT NOT NULL DEFAULT 'Admin',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS hosted_scripts_slug_idx ON hosted_scripts (slug);
CREATE INDEX IF NOT EXISTS hosted_scripts_created_idx ON hosted_scripts (created_at);
CREATE INDEX IF NOT EXISTS hosted_scripts_enabled_idx ON hosted_scripts (enabled);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL DEFAULT 'system',
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  target_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  action_url TEXT,
  created_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_by_label TEXT NOT NULL DEFAULT 'System',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS notifications_target_user_idx ON notifications (target_user_id);
CREATE INDEX IF NOT EXISTS notifications_type_idx ON notifications (type);
CREATE INDEX IF NOT EXISTS notifications_created_idx ON notifications (created_at);

CREATE TABLE IF NOT EXISTS notification_reads (
  id TEXT PRIMARY KEY,
  notification_id TEXT NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ,
  dismissed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS notification_reads_unique_idx ON notification_reads (notification_id, user_id);
CREATE INDEX IF NOT EXISTS notification_reads_user_idx ON notification_reads (user_id);

CREATE TABLE IF NOT EXISTS pastes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'luau',
  visibility TEXT NOT NULL DEFAULT 'public',
  raw_slug TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  views INTEGER NOT NULL DEFAULT 0,
  copy_count INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS pastes_raw_slug_idx ON pastes (raw_slug);
CREATE INDEX IF NOT EXISTS pastes_user_id_idx ON pastes (user_id);
CREATE INDEX IF NOT EXISTS pastes_visibility_idx ON pastes (visibility);
CREATE INDEX IF NOT EXISTS pastes_language_idx ON pastes (language);
CREATE INDEX IF NOT EXISTS pastes_created_at_idx ON pastes (created_at);
CREATE INDEX IF NOT EXISTS pastes_expires_at_idx ON pastes (expires_at);

CREATE TABLE IF NOT EXISTS paste_reports (
  id TEXT PRIMARY KEY,
  paste_id TEXT NOT NULL REFERENCES pastes(id) ON DELETE CASCADE,
  reporter_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  details TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS paste_reports_paste_id_idx ON paste_reports (paste_id);
CREATE INDEX IF NOT EXISTS paste_reports_created_at_idx ON paste_reports (created_at);

ALTER TABLE monetization_provider_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE bot_key_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE hosted_scripts ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE pastes ENABLE ROW LEVEL SECURITY;
ALTER TABLE paste_reports ENABLE ROW LEVEL SECURITY;


