-- ============================================================
-- Leo Faux 客户账号封禁 & Cloudflare IP 黑名单联动 — 数据库升级 SQL
-- 请在 Supabase 控制台 -> SQL Editor 中粘贴并点击 Run 执行（可安全重复执行）
-- ============================================================

-- 1. 扩展 customer_leads 表：记录真实 IP、历史 IP 与封禁状态
ALTER TABLE public.customer_leads
  ADD COLUMN IF NOT EXISTS ip_address text,
  ADD COLUMN IF NOT EXISTS last_ip text,
  ADD COLUMN IF NOT EXISTS ip_history text[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS is_banned boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS banned_at timestamptz,
  ADD COLUMN IF NOT EXISTS ban_reason text;

CREATE INDEX IF NOT EXISTS idx_customer_leads_ip ON public.customer_leads(ip_address);
CREATE INDEX IF NOT EXISTS idx_customer_leads_last_ip ON public.customer_leads(last_ip);
CREATE INDEX IF NOT EXISTS idx_customer_leads_banned ON public.customer_leads(is_banned) WHERE is_banned = true;

-- 2. 新建 IP 黑名单表 blocked_ips（与 Cloudflare WAF IP Access Rules 联动）
CREATE TABLE IF NOT EXISTS public.blocked_ips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ip text NOT NULL UNIQUE,
  reason text,
  lead_id uuid REFERENCES public.customer_leads(id) ON DELETE SET NULL,
  lead_name text,
  lead_email text,
  cf_rule_id text,
  cf_sync_status text NOT NULL DEFAULT 'pending', -- 'synced' | 'not_configured' | 'failed' | 'pending'
  cf_sync_error text,
  is_active boolean NOT NULL DEFAULT true,
  created_by text DEFAULT 'admin',
  created_at timestamptz NOT NULL DEFAULT now(),
  unblocked_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_blocked_ips_active_ip ON public.blocked_ips(ip) WHERE is_active = true;
CREATE INDEX IF NOT EXISTS idx_blocked_ips_lead_id ON public.blocked_ips(lead_id);

-- 3. 开启 RLS，仅授权管理员（authenticated）读写 blocked_ips
ALTER TABLE public.blocked_ips ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'blocked_ips' AND policyname = 'admin_all_blocked_ips'
  ) THEN
    CREATE POLICY admin_all_blocked_ips
      ON public.blocked_ips
      FOR ALL
      TO authenticated
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;
