-- ============================================================
-- Leo Faux 访客时区/语言静默采集与疑似代理风险打标 — 数据库升级 SQL
-- 可在 Supabase SQL Editor 安全重复执行
-- ============================================================

ALTER TABLE public.customer_leads
  ADD COLUMN IF NOT EXISTS client_meta jsonb,
  ADD COLUMN IF NOT EXISTS risk_flags text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS risk_level text NOT NULL DEFAULT 'normal'; -- 'normal' | 'medium' | 'high'

CREATE INDEX IF NOT EXISTS idx_customer_leads_risk_level
  ON public.customer_leads(risk_level) WHERE risk_level <> 'normal';
