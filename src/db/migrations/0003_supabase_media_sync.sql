-- Migration: 0003_supabase_media_sync.sql
-- Purpose: Persist Naero Media Host metadata in Supabase PostgreSQL & sync Supabase Storage objects.
-- Safe to run multiple times (idempotent).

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

ALTER TABLE media_assets ENABLE ROW LEVEL SECURITY;
