export type CurrencyCode = 'YER' | 'SAR' | 'USD';

export type RiskTier = 'A' | 'B' | 'C' | 'D' | 'UNCLASSIFIED';

export type BalanceSide = 'DEBIT_AR' | 'CREDIT_ADVANCE' | 'ZERO';

export type CaseStatus =
  | 'OPEN'
  | 'NEGOTIATING'
  | 'SCHEDULED'
  | 'BARTER_PENDING'
  | 'DOUBTFUL'
  | 'SETTLED'
  | 'WRITTEN_OFF'
  | 'CREDIT_REVIEW';

export type SettlementType =
  | 'CASH_DISCOUNT'
  | 'BARTER'
  | 'RECLASSIFY_DOUBTFUL'
  | 'WRITE_OFF';

export type BarterStatus = 'DRAFT' | 'APPRAISED' | 'POSTED' | 'REJECTED';

export interface TenantInfo {
  slug: string;
  name: string;
  branchLabel: string;
}

export interface CustomerAr {
  id: string;
  tenant_slug: string;
  customer_code: string;
  customer_name: string; // canonical display name (same as customer_name_ar)
  customer_name_ar: string;
  customer_name_en: string | null;
  sector: string;
  phone: string; // normalized for quick display/link compatibility
  phone_raw: string | null;
  phone_normalized: string | null;
  address_text: string | null;
  currency: CurrencyCode;
  credit_limit: number;
  opening_balance: number; // signed: >0 Debit AR, <0 Credit Advance, 0 Zero
  balance_side: BalanceSide;
  current_receivable: number; // non-negative active AR balance (>= 0)
  is_credit_blocked: boolean;
  is_derived_code?: boolean;
  is_derived_currency?: boolean;
  notes?: string;
  created_at: string;
  updated_at: string;
}

export interface CollectionCase {
  id: string;
  tenant_slug: string;
  customer_id: string;
  risk_tier: RiskTier;
  overdue_balance: number;
  days_past_due: number | null; // null when aging/invoice dates are not attached
  is_aging_classified: boolean;
  status: CaseStatus;
  next_followup_date: string | null;
  last_template_id: string | null;
  assigned_collector: string;
  updated_at: string;
}

export interface CustomerWithCase extends CustomerAr {
  caseData: CollectionCase;
}

export interface BarterSettlement {
  id: string;
  tenant_slug: string;
  customer_id: string;
  customer_name?: string;
  asset_category: string;
  asset_description: string;
  quantity: number;
  unit_label: string;
  currency: CurrencyCode;
  exchange_rate: number;
  agreed_fair_value: number;
  base_yer_value: number;
  status: BarterStatus;
  appraised_by: string;
  created_at: string;
}

export interface ArRecoveryLedgerEntry {
  id: string;
  tenant_slug: string;
  customer_id: string;
  customer_code?: string;
  customer_name?: string;
  idempotency_key: string;
  settlement_type: SettlementType;
  currency: CurrencyCode;
  exchange_rate: number;
  cash_received: number;
  discount_granted: number;
  discount_pct: number;
  barter_value: number;
  total_ar_reduction: number;
  debit_account: string;
  credit_account: string;
  barter_settlement_id: string | null;
  reference_note: string | null;
  posted_by: string;
  posted_at: string;
}

export interface SettlementRpcPayload {
  p_tenant_slug: string;
  p_customer_id: string;
  p_settlement_type: SettlementType;
  p_currency: CurrencyCode;
  p_exchange_rate: number;
  p_cash_received: number;
  p_discount_pct: number;
  p_barter_value: number;
  p_reclassify_amount: number;
  p_barter_asset_category?: string;
  p_barter_description?: string;
  p_barter_quantity?: number;
  p_barter_unit?: string;
  p_idempotency_key: string;
  p_reference_note?: string;
  p_posted_by?: string;
}

export interface SettlementRpcResult {
  status: 'POSTED' | 'ALREADY_POSTED' | 'QUEUED_OFFLINE';
  ledger_id?: string;
  outbox_id?: string;
  barter_settlement_id?: string | null;
  total_ar_reduction?: number;
  discount_granted?: number;
  new_receivable_balance?: number;
  debit_account?: string;
  credit_account?: string;
}

export interface OutboxRecord {
  id: string;
  tenant_slug: string;
  customer_name?: string;
  url?: string;
  headers?: Record<string, string>;
  payload: SettlementRpcPayload;
  status: 'PENDING' | 'FAILED';
  created_at: string;
  reason?: string;
}

export interface AiRevenueEntry {
  id: string;
  tenant_slug: string;
  source_name: string;
  channel: string;
  currency: CurrencyCode;
  exchange_rate: number;
  gross_amount: number;
  base_yer_amount: number;
  debt_repayment_50: number;
  infra_energy_20: number;
  reserve_20: number;
  marketing_dev_10: number;
  notes?: string;
  posted_at: string;
}

export interface AiRevenueAllocation {
  id: string;
  tenant_slug: string;
  entry_id: string;
  bucket_code: 'DEBT_REPAYMENT' | 'INFRA_POWER_INTERNET' | 'RESERVE' | 'MARKETING_DEV';
  allocation_pct: number;
  currency: CurrencyCode;
  amount: number;
  debit_account: string;
  credit_account: string;
  created_at: string;
}

export interface WhatsappTemplate {
  id: string;
  title: string;
  shortLabel: string;
  toneLabel: string;
  description: string;
  defaultDiscountPct?: number;
  buildMessage: (ctx: {
    customerName: string;
    customerCode: string;
    overdueAmount: string;
    currencyLabel: string;
    discountPct: number;
    discountedTotal: string;
    companyName: string;
  }) => string;
}

export interface ToastMessage {
  id: string;
  kind: 'success' | 'warning' | 'error' | 'info';
  title: string;
  detail?: string;
}

export const TENANTS: TenantInfo[] = [
  {
    slug: 'badr-main',
    name: 'ميدو كلاود بدر — المركز الرئيسي',
    branchLabel: 'badr-main',
  },
  {
    slug: 'al-noor-branch',
    name: 'مجموعة النور التجارية — فرع مستقل',
    branchLabel: 'al-noor-branch',
  },
];
