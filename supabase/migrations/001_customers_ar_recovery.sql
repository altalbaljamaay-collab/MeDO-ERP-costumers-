-- ============================================================================
-- MeDo ERP (ميدو ارب / ميدو كلاود بدر)
-- Migration: 001_customers_ar_recovery.sql
-- Scope: Customers AR, Collection Cases, Barter Settlements, Double-Entry
--        Recovery Ledger, Atomic Settlement RPC, and Isolated AI Revenue Bridge
--        (50% Debt Repayment | 20% Infra | 20% Reserve | 10% Marketing/Dev)
-- Security: Multi-tenant isolation via tenant_slug + strict PostgreSQL RLS
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Helper function reading request header x-tenant-slug (set by createTenantSupabaseClient)
CREATE OR REPLACE FUNCTION public.current_tenant_slug()
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(
    trim(
      COALESCE(
        (current_setting('request.headers', true)::jsonb ->> 'x-tenant-slug'),
        current_setting('app.current_tenant_slug', true),
        ''
      )
    ),
    ''
  );
$$;

-- ----------------------------------------------------------------------------
-- 1. CUSTOMERS_AR
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customers_ar (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_slug TEXT NOT NULL,
  customer_code TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  sector TEXT NOT NULL DEFAULT 'تجارة عامة',
  phone TEXT,
  currency TEXT NOT NULL DEFAULT 'YER' CHECK (currency IN ('YER', 'SAR', 'USD')),
  credit_limit NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
  current_receivable NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (current_receivable >= 0),
  is_credit_blocked BOOLEAN NOT NULL DEFAULT false,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_customers_ar_tenant_code UNIQUE (tenant_slug, customer_code)
);

CREATE INDEX IF NOT EXISTS idx_customers_ar_tenant ON public.customers_ar (tenant_slug);
CREATE INDEX IF NOT EXISTS idx_customers_ar_blocked ON public.customers_ar (tenant_slug, is_credit_blocked);

-- ----------------------------------------------------------------------------
-- 2. COLLECTION_CASES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.collection_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_slug TEXT NOT NULL,
  customer_id UUID NOT NULL REFERENCES public.customers_ar(id) ON DELETE CASCADE,
  risk_tier TEXT NOT NULL DEFAULT 'B' CHECK (risk_tier IN ('A', 'B', 'C', 'D')),
  overdue_balance NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (overdue_balance >= 0),
  days_past_due INTEGER NOT NULL DEFAULT 0 CHECK (days_past_due >= 0),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'NEGOTIATING', 'SCHEDULED', 'BARTER_PENDING', 'DOUBTFUL', 'SETTLED', 'WRITTEN_OFF')),
  next_followup_date DATE,
  last_template_id TEXT,
  assigned_collector TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_collection_case_tenant_customer UNIQUE (tenant_slug, customer_id)
);

CREATE INDEX IF NOT EXISTS idx_collection_cases_tenant_tier ON public.collection_cases (tenant_slug, risk_tier);

-- ----------------------------------------------------------------------------
-- 3. BARTER_SETTLEMENTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.barter_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_slug TEXT NOT NULL,
  customer_id UUID NOT NULL REFERENCES public.customers_ar(id) ON DELETE RESTRICT,
  asset_category TEXT NOT NULL,
  asset_description TEXT NOT NULL,
  quantity NUMERIC(18, 4) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_label TEXT NOT NULL DEFAULT 'وحدة',
  currency TEXT NOT NULL CHECK (currency IN ('YER', 'SAR', 'USD')),
  exchange_rate NUMERIC(18, 6) NOT NULL CHECK (exchange_rate > 0),
  agreed_fair_value NUMERIC(18, 2) NOT NULL CHECK (agreed_fair_value > 0),
  base_yer_value NUMERIC(18, 2) NOT NULL CHECK (base_yer_value > 0),
  status TEXT NOT NULL DEFAULT 'POSTED' CHECK (status IN ('DRAFT', 'APPRAISED', 'POSTED', 'REJECTED')),
  appraised_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_barter_settlements_tenant ON public.barter_settlements (tenant_slug, created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. AR_RECOVERY_LEDGER (Immutable Double-Entry Journal)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ar_recovery_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_slug TEXT NOT NULL,
  customer_id UUID NOT NULL REFERENCES public.customers_ar(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL,
  settlement_type TEXT NOT NULL CHECK (settlement_type IN ('CASH_DISCOUNT', 'BARTER', 'RECLASSIFY_DOUBTFUL', 'WRITE_OFF')),
  currency TEXT NOT NULL CHECK (currency IN ('YER', 'SAR', 'USD')),
  exchange_rate NUMERIC(18, 6) NOT NULL CHECK (exchange_rate > 0),
  cash_received NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (cash_received >= 0),
  discount_granted NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (discount_granted >= 0),
  discount_pct NUMERIC(6, 3) NOT NULL DEFAULT 0 CHECK (discount_pct >= 0 AND discount_pct <= 15),
  barter_value NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (barter_value >= 0),
  total_ar_reduction NUMERIC(18, 2) NOT NULL CHECK (total_ar_reduction > 0),
  debit_account TEXT NOT NULL,
  credit_account TEXT NOT NULL,
  barter_settlement_id UUID REFERENCES public.barter_settlements(id),
  reference_note TEXT,
  posted_by TEXT,
  posted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_ledger_tenant_idempotency UNIQUE (tenant_slug, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_ar_recovery_ledger_tenant ON public.ar_recovery_ledger (tenant_slug, posted_at DESC);

-- ----------------------------------------------------------------------------
-- 5. STRICT ROW LEVEL SECURITY (ALL 4 CORE TABLES)
-- ----------------------------------------------------------------------------
ALTER TABLE public.customers_ar ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collection_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barter_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ar_recovery_ledger ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.customers_ar FORCE ROW LEVEL SECURITY;
ALTER TABLE public.collection_cases FORCE ROW LEVEL SECURITY;
ALTER TABLE public.barter_settlements FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ar_recovery_ledger FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS customers_ar_tenant_isolation ON public.customers_ar;
CREATE POLICY customers_ar_tenant_isolation ON public.customers_ar
  USING (tenant_slug = public.current_tenant_slug())
  WITH CHECK (tenant_slug = public.current_tenant_slug());

DROP POLICY IF EXISTS collection_cases_tenant_isolation ON public.collection_cases;
CREATE POLICY collection_cases_tenant_isolation ON public.collection_cases
  USING (tenant_slug = public.current_tenant_slug())
  WITH CHECK (tenant_slug = public.current_tenant_slug());

DROP POLICY IF EXISTS barter_settlements_tenant_isolation ON public.barter_settlements;
CREATE POLICY barter_settlements_tenant_isolation ON public.barter_settlements
  USING (tenant_slug = public.current_tenant_slug())
  WITH CHECK (tenant_slug = public.current_tenant_slug());

DROP POLICY IF EXISTS ar_recovery_ledger_tenant_isolation ON public.ar_recovery_ledger;
CREATE POLICY ar_recovery_ledger_tenant_isolation ON public.ar_recovery_ledger
  USING (tenant_slug = public.current_tenant_slug())
  WITH CHECK (tenant_slug = public.current_tenant_slug());

-- ----------------------------------------------------------------------------
-- 6. ATOMIC ACCOUNTING RPC: post_ar_recovery_settlement()
--    SECURITY DEFINER + Row-Level Lock (FOR UPDATE) + Idempotency + Validation
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.post_ar_recovery_settlement(
  p_tenant_slug TEXT,
  p_customer_id UUID,
  p_settlement_type TEXT,
  p_currency TEXT,
  p_exchange_rate NUMERIC,
  p_cash_received NUMERIC DEFAULT 0,
  p_discount_pct NUMERIC DEFAULT 0,
  p_barter_value NUMERIC DEFAULT 0,
  p_reclassify_amount NUMERIC DEFAULT 0,
  p_barter_asset_category TEXT DEFAULT NULL,
  p_barter_description TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT gen_random_uuid()::TEXT,
  p_reference_note TEXT DEFAULT NULL,
  p_posted_by TEXT DEFAULT 'collector'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_header_tenant TEXT;
  v_customer public.customers_ar%ROWTYPE;
  v_existing public.ar_recovery_ledger%ROWTYPE;
  v_discount_granted NUMERIC(18, 2) := 0;
  v_total_reduction NUMERIC(18, 2) := 0;
  v_debit_account TEXT;
  v_credit_account TEXT;
  v_barter_id UUID := NULL;
  v_new_balance NUMERIC(18, 2);
  v_ledger_id UUID;
BEGIN
  -- 1. Enforce strict tenant isolation inside SECURITY DEFINER
  v_header_tenant := public.current_tenant_slug();
  IF v_header_tenant IS NULL OR v_header_tenant <> p_tenant_slug THEN
    RAISE EXCEPTION 'RLS_DENIED: tenant_slug mismatch (% vs header %)', p_tenant_slug, v_header_tenant
      USING ERRCODE = '42501';
  END IF;

  -- 2. Input validation (reject negative values, invalid FX, discount > 15%)
  IF p_currency NOT IN ('YER', 'SAR', 'USD') THEN
    RAISE EXCEPTION 'INVALID_CURRENCY: must be YER, SAR, or USD' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(p_exchange_rate, 0) <= 0 THEN
    RAISE EXCEPTION 'INVALID_FX_RATE: exchange_rate must be positive' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(p_cash_received, 0) < 0 OR COALESCE(p_barter_value, 0) < 0 OR COALESCE(p_reclassify_amount, 0) < 0 THEN
    RAISE EXCEPTION 'NEGATIVE_AMOUNT_REJECTED: monetary inputs cannot be negative' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(p_discount_pct, 0) < 0 OR COALESCE(p_discount_pct, 0) > 15 THEN
    RAISE EXCEPTION 'DISCOUNT_OUT_OF_BOUNDS: cash discount must be between 0%% and 15%%' USING ERRCODE = '22023';
  END IF;

  -- 3. Idempotency check (safe replay for offline outbox sync)
  SELECT * INTO v_existing
  FROM public.ar_recovery_ledger
  WHERE tenant_slug = p_tenant_slug AND idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'status', 'ALREADY_POSTED',
      'ledger_id', v_existing.id,
      'total_ar_reduction', v_existing.total_ar_reduction
    );
  END IF;

  -- 4. Lock customer row FOR UPDATE to prevent race conditions / double spend
  SELECT * INTO v_customer
  FROM public.customers_ar
  WHERE id = p_customer_id AND tenant_slug = p_tenant_slug
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CUSTOMER_NOT_FOUND: customer % not accessible in tenant %', p_customer_id, p_tenant_slug
      USING ERRCODE = 'P0002';
  END IF;

  -- 5. Compute double-entry lines per settlement_type
  IF p_settlement_type = 'CASH_DISCOUNT' THEN
    IF p_cash_received <= 0 THEN
      RAISE EXCEPTION 'INVALID_CASH: cash_received must be > 0 for CASH_DISCOUNT' USING ERRCODE = '22023';
    END IF;
    -- Cash = Gross * (1 - d) => Gross = Cash / (1 - d), Discount = Gross - Cash
    v_total_reduction := ROUND(p_cash_received / (1 - (p_discount_pct / 100.0)), 2);
    v_discount_granted := v_total_reduction - p_cash_received;
    v_debit_account := CASE WHEN p_discount_pct > 0
      THEN '1010-CASH / 5140-CASH-DISCOUNT-EXPENSE'
      ELSE '1010-CASH-AND-BANK'
    END;
    v_credit_account := '1200-ACCOUNTS-RECEIVABLE';

  ELSIF p_settlement_type = 'BARTER' THEN
    IF p_barter_value <= 0 THEN
      RAISE EXCEPTION 'INVALID_BARTER: agreed fair value must be > 0' USING ERRCODE = '22023';
    END IF;
    v_total_reduction := ROUND(p_barter_value, 2);
    v_debit_account := '1350-BARTER-INVENTORY-ASSETS';
    v_credit_account := '1200-ACCOUNTS-RECEIVABLE';

    INSERT INTO public.barter_settlements (
      tenant_slug, customer_id, asset_category, asset_description,
      currency, exchange_rate, agreed_fair_value, base_yer_value, status, appraised_by
    ) VALUES (
      p_tenant_slug, p_customer_id,
      COALESCE(NULLIF(p_barter_asset_category, ''), 'أصول عينية متنوعة'),
      COALESCE(NULLIF(p_barter_description, ''), 'تسوية مقايضة عينية'),
      p_currency, p_exchange_rate, p_barter_value, ROUND(p_barter_value * p_exchange_rate, 2),
      'POSTED', p_posted_by
    )
    RETURNING id INTO v_barter_id;

  ELSIF p_settlement_type = 'RECLASSIFY_DOUBTFUL' THEN
    IF p_reclassify_amount <= 0 THEN
      RAISE EXCEPTION 'INVALID_RECLASSIFY: amount must be > 0' USING ERRCODE = '22023';
    END IF;
    v_total_reduction := ROUND(p_reclassify_amount, 2);
    v_debit_account := '1290-DOUBTFUL-ACCOUNTS-PROVISION';
    v_credit_account := '1200-ACCOUNTS-RECEIVABLE';

  ELSIF p_settlement_type = 'WRITE_OFF' THEN
    IF p_reclassify_amount <= 0 THEN
      RAISE EXCEPTION 'INVALID_WRITE_OFF: amount must be > 0' USING ERRCODE = '22023';
    END IF;
    v_total_reduction := ROUND(p_reclassify_amount, 2);
    v_debit_account := '5290-BAD-DEBT-WRITE-OFF-EXPENSE';
    v_credit_account := '1200-ACCOUNTS-RECEIVABLE';

  ELSE
    RAISE EXCEPTION 'INVALID_SETTLEMENT_TYPE: %', p_settlement_type USING ERRCODE = '22023';
  END IF;

  IF v_total_reduction > v_customer.current_receivable THEN
    RAISE EXCEPTION 'EXCEEDS_RECEIVABLE: reduction (%) exceeds current receivable (%)',
      v_total_reduction, v_customer.current_receivable USING ERRCODE = '22023';
  END IF;

  v_new_balance := GREATEST(0, v_customer.current_receivable - v_total_reduction);

  -- 6. Insert immutable ledger record
  INSERT INTO public.ar_recovery_ledger (
    tenant_slug, customer_id, idempotency_key, settlement_type,
    currency, exchange_rate, cash_received, discount_granted, discount_pct,
    barter_value, total_ar_reduction, debit_account, credit_account,
    barter_settlement_id, reference_note, posted_by
  ) VALUES (
    p_tenant_slug, p_customer_id, p_idempotency_key, p_settlement_type,
    p_currency, p_exchange_rate, COALESCE(p_cash_received, 0), v_discount_granted, COALESCE(p_discount_pct, 0),
    COALESCE(p_barter_value, 0), v_total_reduction, v_debit_account, v_credit_account,
    v_barter_id, p_reference_note, p_posted_by
  )
  RETURNING id INTO v_ledger_id;

  -- 7. Atomically update customer AR balance & collection case
  UPDATE public.customers_ar
  SET current_receivable = v_new_balance,
      is_credit_blocked = CASE WHEN v_new_balance = 0 THEN false ELSE (v_new_balance > credit_limit) END,
      updated_at = now()
  WHERE id = p_customer_id AND tenant_slug = p_tenant_slug;

  UPDATE public.collection_cases
  SET overdue_balance = LEAST(overdue_balance, v_new_balance),
      status = CASE
        WHEN p_settlement_type = 'WRITE_OFF' THEN 'WRITTEN_OFF'
        WHEN p_settlement_type = 'RECLASSIFY_DOUBTFUL' THEN 'DOUBTFUL'
        WHEN v_new_balance = 0 THEN 'SETTLED'
        ELSE 'NEGOTIATING'
      END,
      updated_at = now()
  WHERE customer_id = p_customer_id AND tenant_slug = p_tenant_slug;

  RETURN jsonb_build_object(
    'status', 'POSTED',
    'ledger_id', v_ledger_id,
    'barter_settlement_id', v_barter_id,
    'total_ar_reduction', v_total_reduction,
    'discount_granted', v_discount_granted,
    'new_receivable_balance', v_new_balance,
    'debit_account', v_debit_account,
    'credit_account', v_credit_account
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. ISOLATED PROFIT CENTER: AI REVENUE BRIDGE (50 / 20 / 20 / 10 ALLOCATION)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_revenue_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_slug TEXT NOT NULL,
  source_name TEXT NOT NULL,
  channel TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency IN ('YER', 'SAR', 'USD')),
  exchange_rate NUMERIC(18, 6) NOT NULL CHECK (exchange_rate > 0),
  gross_amount NUMERIC(18, 2) NOT NULL CHECK (gross_amount > 0),
  base_yer_amount NUMERIC(18, 2) NOT NULL CHECK (base_yer_amount > 0),
  debt_repayment_50 NUMERIC(18, 2) NOT NULL,
  infra_energy_20 NUMERIC(18, 2) NOT NULL,
  reserve_20 NUMERIC(18, 2) NOT NULL,
  marketing_dev_10 NUMERIC(18, 2) NOT NULL,
  notes TEXT,
  posted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ai_revenue_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_slug TEXT NOT NULL,
  entry_id UUID NOT NULL REFERENCES public.ai_revenue_entries(id) ON DELETE CASCADE,
  bucket_code TEXT NOT NULL CHECK (bucket_code IN ('DEBT_REPAYMENT', 'INFRA_POWER_INTERNET', 'RESERVE', 'MARKETING_DEV')),
  allocation_pct NUMERIC(5, 2) NOT NULL,
  currency TEXT NOT NULL,
  amount NUMERIC(18, 2) NOT NULL CHECK (amount >= 0),
  debit_account TEXT NOT NULL,
  credit_account TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.ai_revenue_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_revenue_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_revenue_entries FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ai_revenue_allocations FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_revenue_entries_tenant_isolation ON public.ai_revenue_entries;
CREATE POLICY ai_revenue_entries_tenant_isolation ON public.ai_revenue_entries
  USING (tenant_slug = public.current_tenant_slug())
  WITH CHECK (tenant_slug = public.current_tenant_slug());

DROP POLICY IF EXISTS ai_revenue_allocations_tenant_isolation ON public.ai_revenue_allocations;
CREATE POLICY ai_revenue_allocations_tenant_isolation ON public.ai_revenue_allocations
  USING (tenant_slug = public.current_tenant_slug())
  WITH CHECK (tenant_slug = public.current_tenant_slug());

CREATE OR REPLACE FUNCTION public.post_ai_revenue_entry(
  p_tenant_slug TEXT,
  p_source_name TEXT,
  p_channel TEXT,
  p_currency TEXT,
  p_exchange_rate NUMERIC,
  p_gross_amount NUMERIC,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_header_tenant TEXT;
  v_entry_id UUID;
  v_debt NUMERIC(18, 2);
  v_infra NUMERIC(18, 2);
  v_reserve NUMERIC(18, 2);
  v_mkt NUMERIC(18, 2);
BEGIN
  v_header_tenant := public.current_tenant_slug();
  IF v_header_tenant IS NULL OR v_header_tenant <> p_tenant_slug THEN
    RAISE EXCEPTION 'RLS_DENIED: tenant_slug mismatch' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(p_gross_amount, 0) <= 0 OR COALESCE(p_exchange_rate, 0) <= 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT: gross_amount and exchange_rate must be positive' USING ERRCODE = '22023';
  END IF;

  v_debt := ROUND(p_gross_amount * 0.50, 2);
  v_infra := ROUND(p_gross_amount * 0.20, 2);
  v_reserve := ROUND(p_gross_amount * 0.20, 2);
  -- Remainder guarantees exact sum = p_gross_amount (zero rounding drift)
  v_mkt := ROUND(p_gross_amount - v_debt - v_infra - v_reserve, 2);

  INSERT INTO public.ai_revenue_entries (
    tenant_slug, source_name, channel, currency, exchange_rate,
    gross_amount, base_yer_amount, debt_repayment_50, infra_energy_20, reserve_20, marketing_dev_10, notes
  ) VALUES (
    p_tenant_slug, p_source_name, p_channel, p_currency, p_exchange_rate,
    p_gross_amount, ROUND(p_gross_amount * p_exchange_rate, 2),
    v_debt, v_infra, v_reserve, v_mkt, p_notes
  )
  RETURNING id INTO v_entry_id;

  INSERT INTO public.ai_revenue_allocations (tenant_slug, entry_id, bucket_code, allocation_pct, currency, amount, debit_account, credit_account)
  VALUES
    (p_tenant_slug, v_entry_id, 'DEBT_REPAYMENT', 50.00, p_currency, v_debt, '2110-AI-BRIDGE-DEBT-FUND', '4800-AI-REVENUE-POOL'),
    (p_tenant_slug, v_entry_id, 'INFRA_POWER_INTERNET', 20.00, p_currency, v_infra, '5610-AI-INFRA-POWER-NET', '4800-AI-REVENUE-POOL'),
    (p_tenant_slug, v_entry_id, 'RESERVE', 20.00, p_currency, v_reserve, '3150-AI-BRIDGE-RESERVE', '4800-AI-REVENUE-POOL'),
    (p_tenant_slug, v_entry_id, 'MARKETING_DEV', 10.00, p_currency, v_mkt, '5720-AI-MARKETING-AND-DEV', '4800-AI-REVENUE-POOL');

  RETURN jsonb_build_object(
    'entry_id', v_entry_id,
    'debt_repayment_50', v_debt,
    'infra_energy_20', v_infra,
    'reserve_20', v_reserve,
    'marketing_dev_10', v_mkt
  );
END;
$$;
