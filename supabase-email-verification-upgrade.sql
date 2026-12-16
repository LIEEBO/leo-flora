-- ============================================================
-- Leo Faux 邮箱双通道验证码（6位码 + 一键链接）数据库升级 SQL
-- 已同步预留阶段二 Resend 退信与 Twilio Lookup 检测字段
-- 可在 Supabase SQL Editor 安全重复执行
-- ============================================================

-- 1. 扩展 customer_leads 表
ALTER TABLE public.customer_leads
  ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS email_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS email_bounce_type text,
  ADD COLUMN IF NOT EXISTS email_bounce_reason text,
  ADD COLUMN IF NOT EXISTS phone_lookup_status text,
  ADD COLUMN IF NOT EXISTS phone_lookup_detail jsonb;

-- 历史已有记录保留为已验证；后续新注册默认未验证
UPDATE public.customer_leads
SET email_verified = true,
    email_verified_at = COALESCE(email_verified_at, created_at)
WHERE email_verified = false
  AND status <> 'pending_verification';

CREATE INDEX IF NOT EXISTS idx_customer_leads_email_verified
  ON public.customer_leads(email_verified, created_at DESC);

-- 2. 新建 email_verifications 表（仅服务端 service_role 写入，管理员可读）
CREATE TABLE IF NOT EXISTS public.email_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL REFERENCES public.customer_leads(id) ON DELETE CASCADE,
  email text NOT NULL,
  code_hash text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  ip_address text,
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  invalidated_at timestamptz,
  resend_email_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_email_verifications_lead_created
  ON public.email_verifications(lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_verifications_email_created
  ON public.email_verifications(email, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_verifications_ip_created
  ON public.email_verifications(ip_address, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_verifications_resend_id
  ON public.email_verifications(resend_email_id) WHERE resend_email_id IS NOT NULL;

ALTER TABLE public.email_verifications ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'email_verifications' AND policyname = 'admin_read_email_verifications'
  ) THEN
    CREATE POLICY admin_read_email_verifications
      ON public.email_verifications
      FOR SELECT
      TO authenticated
      USING (true);
  END IF;
END $$;
