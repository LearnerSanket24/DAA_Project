-- SmartVault Migration 003: Email OTP Password Reset Tokens
-- Safe to run on top of 001_initial_schema.sql and 002_admin_panel.sql

CREATE TABLE IF NOT EXISTS public.password_reset_otps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  email TEXT NOT NULL,
  otp_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_password_reset_otps_email_created
  ON public.password_reset_otps(email, created_at DESC);

ALTER TABLE public.password_reset_otps ENABLE ROW LEVEL SECURITY;

-- Only service_role (backend auth API) reads/writes OTP records; end users have no direct access.
CREATE POLICY password_reset_otps_service_only ON public.password_reset_otps
  FOR ALL USING (FALSE) WITH CHECK (FALSE);
