-- Migration: 0002_auth_hardening.sql
-- Purpose: Case-insensitive email & OTP lookup indexes + password reset index without touching existing data.
-- Safe to run multiple times (idempotent).

CREATE INDEX IF NOT EXISTS users_email_lower_idx ON users (LOWER(email));
CREATE INDEX IF NOT EXISTS otp_codes_email_purpose_idx ON otp_codes (LOWER(email), purpose, used);
CREATE INDEX IF NOT EXISTS password_resets_user_used_idx ON password_resets (user_id, used);
