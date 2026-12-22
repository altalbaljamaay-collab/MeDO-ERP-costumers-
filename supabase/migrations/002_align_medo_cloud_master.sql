-- ============================================================================
-- MeDo ERP (ميدو ارب / ميدو كلاود بدر)
-- Migration: 002_align_medo_cloud_master.sql
-- Purpose: Align customers_ar & collection_cases with MeDo Cloud Master
--          (customers_medo_13_12_2026.csv: AR headers, signed opening_balance,
--           DEBIT_AR / CREDIT_ADVANCE / ZERO, phone normalization, nullable EN/address,
--           UNCLASSIFIED aging tier until invoice dates are attached).
-- Security: Preserves tenant_slug + FORCE ROW LEVEL SECURITY on all tables.
-- ============================================================================

-- 1. Extend customers_ar with master Arabic-first schema & signed opening_balance
ALTER TABLE public.customers_ar
  ADD COLUMN IF NOT EXISTS customer_name_ar TEXT,
  ADD COLUMN IF NOT EXISTS customer_name_en TEXT,
  ADD COLUMN IF NOT EXISTS phone_raw TEXT,
  ADD COLUMN IF NOT EXISTS phone_normalized TEXT,
  ADD COLUMN IF NOT EXISTS address_text TEXT,
  ADD COLUMN IF NOT EXISTS opening_balance NUMERIC(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS balance_side TEXT NOT NULL DEFAULT 'ZERO',
  ADD COLUMN IF NOT EXISTS is_derived_code BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_derived_currency BOOLEAN NOT NULL DEFAULT false;

-- Backfill existing rows safely
UPDATE public.customers_ar
SET
  customer_name_ar = COALESCE(customer_name_ar, customer_name),
  phone_raw = COALESCE(phone_raw, phone),
  opening_balance = CASE WHEN opening_balance = 0 AND current_receivable > 0 THEN current_receivable ELSE opening_balance END,
  balance_side = CASE
    WHEN opening_balance > 0 OR current_receivable > 0 THEN 'DEBIT_AR'
    WHEN opening_balance < 0 THEN 'CREDIT_ADVANCE'
    ELSE 'ZERO'
  END
WHERE customer_name_ar IS NULL;

-- Ensure balance_side constraint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_customers_ar_balance_side'
  ) THEN
    ALTER TABLE public.customers_ar
      ADD CONSTRAINT chk_customers_ar_balance_side
      CHECK (balance_side IN ('DEBIT_AR', 'CREDIT_ADVANCE', 'ZERO'));
  END IF;
END $$;

-- Index for fast quarantine/review queries of negative (CREDIT_ADVANCE) rows
CREATE INDEX IF NOT EXISTS idx_customers_ar_balance_side
  ON public.customers_ar (tenant_slug, balance_side);

-- Index for missing phone quality reports
CREATE INDEX IF NOT EXISTS idx_customers_ar_phone_norm
  ON public.customers_ar (tenant_slug, phone_normalized);

-- 2. Extend collection_cases to permit UNCLASSIFIED aging tier & nullable days_past_due
ALTER TABLE public.collection_cases
  DROP CONSTRAINT IF EXISTS collection_cases_risk_tier_check;

ALTER TABLE public.collection_cases
  ADD CONSTRAINT collection_cases_risk_tier_check
  CHECK (risk_tier IN ('A', 'B', 'C', 'D', 'UNCLASSIFIED'));

ALTER TABLE public.collection_cases
  ALTER COLUMN days_past_due DROP NOT NULL,
  ALTER COLUMN days_past_due DROP DEFAULT;

ALTER TABLE public.collection_cases
  ADD COLUMN IF NOT EXISTS is_aging_classified BOOLEAN NOT NULL DEFAULT true;

-- 3. Quarantine view for Credit/Negative opening balances (never counted as overdue AR)
CREATE OR REPLACE VIEW public.v_customers_credit_quarantine
WITH (security_invoker = true) AS
SELECT
  id,
  tenant_slug,
  customer_code,
  COALESCE(customer_name_ar, customer_name) AS customer_name_ar,
  customer_name_en,
  phone_raw,
  phone_normalized,
  address_text,
  currency,
  credit_limit,
  opening_balance,
  balance_side,
  updated_at
FROM public.customers_ar
WHERE balance_side = 'CREDIT_ADVANCE'
  AND tenant_slug = public.current_tenant_slug();

-- Re-verify strict RLS remains forced
ALTER TABLE public.customers_ar ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers_ar FORCE ROW LEVEL SECURITY;
ALTER TABLE public.collection_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collection_cases FORCE ROW LEVEL SECURITY;
