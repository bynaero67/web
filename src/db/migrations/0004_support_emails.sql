-- Migration: 0004_support_emails.sql
-- Purpose: Persist Fortress Support Resend emails (monochrome support notifications & replies).
-- Safe to run multiple times (idempotent).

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
