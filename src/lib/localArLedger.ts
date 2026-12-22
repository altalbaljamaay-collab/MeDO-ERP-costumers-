import type {
  AiRevenueAllocation,
  AiRevenueEntry,
  ArRecoveryLedgerEntry,
  BalanceSide,
  BarterSettlement,
  CaseStatus,
  CollectionCase,
  CurrencyCode,
  CustomerAr,
  CustomerWithCase,
  RiskTier,
  SettlementRpcPayload,
  SettlementRpcResult,
} from '../types/erp';
import { convertToBaseYer, DEFAULT_FX_RATES_TO_YER } from './currency';
import { normalizeCustomerPhone } from './phone';
import { createTenantSupabaseClient, isSupabaseConfigured } from './supabaseClient';

const LEDGER_DB_NAME = 'medo_ar_ledger_db';
const LEDGER_DB_VERSION = 2;

interface StoreSchema {
  customers_ar: CustomerAr;
  collection_cases: CollectionCase;
  barter_settlements: BarterSettlement;
  ar_recovery_ledger: ArRecoveryLedgerEntry;
  ai_revenue_entries: AiRevenueEntry;
  ai_revenue_allocations: AiRevenueAllocation;
}

type StoreName = keyof StoreSchema;

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function openLedgerDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(LEDGER_DB_NAME, LEDGER_DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      const stores: StoreName[] = [
        'customers_ar',
        'collection_cases',
        'barter_settlements',
        'ar_recovery_ledger',
        'ai_revenue_entries',
        'ai_revenue_allocations',
      ];
      for (const name of stores) {
        if (!db.objectStoreNames.contains(name)) {
          const store = db.createObjectStore(name, { keyPath: 'id' });
          store.createIndex('tenant_slug', 'tenant_slug', { unique: false });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getAllFromStore<K extends StoreName>(storeName: K): Promise<StoreSchema[K][]> {
  const db = await openLedgerDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => {
      db.close();
      resolve((req.result as StoreSchema[K][]) || []);
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

async function putManyToStore<K extends StoreName>(
  storeName: K,
  items: StoreSchema[K][],
): Promise<void> {
  if (!items.length) return;
  const db = await openLedgerDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const item of items) {
      store.put(item);
    }
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

function hydrateCustomer(raw: Partial<CustomerAr> & Pick<CustomerAr, 'id' | 'tenant_slug' | 'customer_code' | 'customer_name' | 'currency' | 'credit_limit' | 'current_receivable' | 'is_credit_blocked' | 'created_at' | 'updated_at'>): CustomerAr {
  const opening = typeof raw.opening_balance === 'number' ? raw.opening_balance : raw.current_receivable;
  const side: BalanceSide =
    raw.balance_side ||
    (opening > 0 ? 'DEBIT_AR' : opening < 0 ? 'CREDIT_ADVANCE' : 'ZERO');
  const phoneRes = normalizeCustomerPhone(raw.phone_raw ?? raw.phone ?? '');
  return {
    ...raw,
    customer_name_ar: raw.customer_name_ar || raw.customer_name,
    customer_name_en: raw.customer_name_en ?? null,
    sector: raw.sector || 'تجارة عامة',
    phone_raw: raw.phone_raw ?? (raw.phone || null),
    phone_normalized: raw.phone_normalized !== undefined ? raw.phone_normalized : phoneRes.phoneNormalized || null,
    phone: phoneRes.phoneNormalized || raw.phone || '',
    address_text: raw.address_text ?? null,
    opening_balance: opening,
    balance_side: side,
    is_derived_code: raw.is_derived_code ?? false,
    is_derived_currency: raw.is_derived_currency ?? false,
  };
}

function daysFromNow(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysAgoIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString();
}

function buildSeedData() {
  const now = new Date().toISOString();

  const makeSeedCustomer = (
    c: Partial<CustomerAr> &
      Pick<
        CustomerAr,
        | 'id'
        | 'tenant_slug'
        | 'customer_code'
        | 'customer_name'
        | 'sector'
        | 'currency'
        | 'credit_limit'
        | 'current_receivable'
        | 'is_credit_blocked'
        | 'created_at'
      >,
  ): CustomerAr => hydrateCustomer({ ...c, updated_at: now });

  const customers: CustomerAr[] = [
    // Tenant 1: badr-main
    makeSeedCustomer({
      id: 'badr-cust-001',
      tenant_slug: 'badr-main',
      customer_code: 'AR-1001',
      customer_name: 'مؤسسة الصقر للتجارة والمواد الغذائية',
      customer_name_en: 'Al-Saqr Trading Est.',
      sector: 'مواد غذائية وجملة',
      phone: '967771234501',
      address_text: 'صنعاء - شارع الزبيري',
      currency: 'YER',
      credit_limit: 4000000,
      opening_balance: 5850000,
      current_receivable: 5850000,
      is_credit_blocked: true,
      notes: 'تجاوز سقف الائتمان — يفضل عرض مقايضة مخزنية أو خصم سداد فوري',
      created_at: daysAgoIso(180),
    }),
    makeSeedCustomer({
      id: 'badr-cust-002',
      tenant_slug: 'badr-main',
      customer_code: 'AR-1002',
      customer_name: 'شركة الرواد لمواد البناء والمقاولات',
      customer_name_en: 'Al-Rowad Building Materials',
      sector: 'مقاولات ومواد بناء',
      phone: '967771234502',
      address_text: 'صنعاء - شارع الستين',
      currency: 'SAR',
      credit_limit: 60000,
      opening_balance: 48500,
      current_receivable: 48500,
      is_credit_blocked: false,
      notes: 'ملاءة جيدة — مستعد للتسوية النقدية مع خصم 3%',
      created_at: daysAgoIso(210),
    }),
    makeSeedCustomer({
      id: 'badr-cust-003',
      tenant_slug: 'badr-main',
      customer_code: 'AR-1003',
      customer_name: 'مزارع الوادي الأخضر للمحاصيل',
      sector: 'زراعة ومحاصيل',
      phone: '967771234503',
      address_text: 'ذمار - الطريق العام',
      currency: 'YER',
      credit_limit: 3000000,
      opening_balance: 3920000,
      current_receivable: 3920000,
      is_credit_blocked: true,
      notes: 'مرشح مثالي للمقايضة العينية (بن / حبوب / منتجات موسمية)',
      created_at: daysAgoIso(140),
    }),
    makeSeedCustomer({
      id: 'badr-cust-004',
      tenant_slug: 'badr-main',
      customer_code: 'AR-1004',
      customer_name: 'سوبرماركت الأفق الحديث',
      sector: 'تجزئة ومستهلكات',
      phone: '967771234504',
      currency: 'USD',
      credit_limit: 15000,
      opening_balance: 18400,
      current_receivable: 18400,
      is_credit_blocked: true,
      notes: 'تأخر دفعتين متتاليتين بالدولار',
      created_at: daysAgoIso(120),
    }),
    makeSeedCustomer({
      id: 'badr-cust-005',
      tenant_slug: 'badr-main',
      customer_code: 'AR-1005',
      customer_name: 'محلات الحميري للطاقة الشمسية والكهرباء',
      sector: 'طاقة شمسية وإلكترونيات',
      phone: '967771234505',
      currency: 'USD',
      credit_limit: 25000,
      opening_balance: 12750,
      current_receivable: 12750,
      is_credit_blocked: false,
      notes: 'أفضلية تحصيل الفئة A — استجابة سريعة عبر واتساب',
      created_at: daysAgoIso(95),
    }),
    makeSeedCustomer({
      id: 'badr-cust-006',
      tenant_slug: 'badr-main',
      customer_code: 'AR-1006',
      customer_name: 'مؤسسة الشرق الأوسط للنقل واللوجستيات',
      sector: 'نقل ولوجستيات',
      phone: '967771234506',
      currency: 'SAR',
      credit_limit: 35000,
      opening_balance: 29800,
      current_receivable: 29800,
      is_credit_blocked: false,
      notes: 'يمكن تسوية جزء من المديونية بخدمات شحن',
      created_at: daysAgoIso(240),
    }),
    makeSeedCustomer({
      id: 'badr-cust-007',
      tenant_slug: 'badr-main',
      customer_code: 'AR-1007',
      customer_name: 'مركز تهامة للأدوات الصحية',
      sector: 'تجارة عامة',
      phone: '',
      phone_raw: null,
      phone_normalized: null,
      currency: 'YER',
      credit_limit: 1800000,
      opening_balance: 2150000,
      current_receivable: 2150000,
      is_credit_blocked: true,
      notes: 'بدون رقم هاتف مسجل — يجب استكمال بيانات التواصل',
      created_at: daysAgoIso(300),
    }),
    makeSeedCustomer({
      id: 'badr-cust-008',
      tenant_slug: 'badr-main',
      customer_code: 'MEDO-AR-0008',
      customer_name: 'مخابز وحلويات السعيدة (دفعة مقدمة)',
      sector: 'مواد غذائية وجملة',
      phone: '967771234508',
      currency: 'YER',
      credit_limit: 0,
      opening_balance: -350000,
      balance_side: 'CREDIT_ADVANCE',
      current_receivable: 0,
      is_credit_blocked: false,
      is_derived_code: true,
      notes: 'رصيد دائن / سلفة عميل — معزول للمراجعة المحاسبية ولا يُحتسب ضمن المتأخرات',
      created_at: daysAgoIso(90),
    }),
    // Tenant 2: al-noor-branch (isolated by tenant_slug RLS)
    makeSeedCustomer({
      id: 'noor-cust-001',
      tenant_slug: 'al-noor-branch',
      customer_code: 'NR-2001',
      customer_name: 'شركة النخبة لتجارة الأجهزة الطبية',
      sector: 'صحة وأجهزة طبية',
      phone: '967773334401',
      currency: 'USD',
      credit_limit: 40000,
      opening_balance: 22600,
      current_receivable: 22600,
      is_credit_blocked: false,
      notes: 'حساب خاص بفرع مجموعة النور',
      created_at: daysAgoIso(110),
    }),
    makeSeedCustomer({
      id: 'noor-cust-002',
      tenant_slug: 'al-noor-branch',
      customer_code: 'NR-2002',
      customer_name: 'مؤسسة الخليج لتوزيع المحروقات',
      sector: 'طاقة ووقود',
      phone: '967773334402',
      currency: 'SAR',
      credit_limit: 50000,
      opening_balance: 64500,
      current_receivable: 64500,
      is_credit_blocked: true,
      notes: 'حساب متجاوز للسقف في فرع النور',
      created_at: daysAgoIso(160),
    }),
  ];

  const cases: CollectionCase[] = [
    {
      id: 'case-badr-001',
      tenant_slug: 'badr-main',
      customer_id: 'badr-cust-001',
      risk_tier: 'B',
      overdue_balance: 5850000,
      days_past_due: 52,
      is_aging_classified: true,
      status: 'NEGOTIATING',
      next_followup_date: daysFromNow(2),
      last_template_id: 'conditional_schedule',
      assigned_collector: 'أحمد العولقي',
      updated_at: now,
    },
    {
      id: 'case-badr-002',
      tenant_slug: 'badr-main',
      customer_id: 'badr-cust-002',
      risk_tier: 'A',
      overdue_balance: 48500,
      days_past_due: 24,
      is_aging_classified: true,
      status: 'OPEN',
      next_followup_date: daysFromNow(1),
      last_template_id: 'cash_discount',
      assigned_collector: 'أحمد العولقي',
      updated_at: now,
    },
    {
      id: 'case-badr-003',
      tenant_slug: 'badr-main',
      customer_id: 'badr-cust-003',
      risk_tier: 'B',
      overdue_balance: 3920000,
      days_past_due: 68,
      is_aging_classified: true,
      status: 'BARTER_PENDING',
      next_followup_date: daysFromNow(3),
      last_template_id: 'barter_offer',
      assigned_collector: 'خالد اليافعي',
      updated_at: now,
    },
    {
      id: 'case-badr-004',
      tenant_slug: 'badr-main',
      customer_id: 'badr-cust-004',
      risk_tier: 'C',
      overdue_balance: 18400,
      days_past_due: 97,
      is_aging_classified: true,
      status: 'SCHEDULED',
      next_followup_date: daysFromNow(4),
      last_template_id: 'firm_reminder',
      assigned_collector: 'خالد اليافعي',
      updated_at: now,
    },
    {
      id: 'case-badr-005',
      tenant_slug: 'badr-main',
      customer_id: 'badr-cust-005',
      risk_tier: 'A',
      overdue_balance: 12750,
      days_past_due: 16,
      is_aging_classified: true,
      status: 'OPEN',
      next_followup_date: daysFromNow(1),
      last_template_id: null,
      assigned_collector: 'أحمد العولقي',
      updated_at: now,
    },
    {
      id: 'case-badr-006',
      tenant_slug: 'badr-main',
      customer_id: 'badr-cust-006',
      risk_tier: 'B',
      overdue_balance: 29800,
      days_past_due: 41,
      is_aging_classified: true,
      status: 'NEGOTIATING',
      next_followup_date: daysFromNow(5),
      last_template_id: 'barter_offer',
      assigned_collector: 'سالم باوزير',
      updated_at: now,
    },
    {
      id: 'case-badr-007',
      tenant_slug: 'badr-main',
      customer_id: 'badr-cust-007',
      risk_tier: 'D',
      overdue_balance: 2150000,
      days_past_due: 164,
      is_aging_classified: true,
      status: 'DOUBTFUL',
      next_followup_date: daysFromNow(7),
      last_template_id: 'final_notice',
      assigned_collector: 'سالم باوزير',
      updated_at: now,
    },
    {
      id: 'case-badr-008',
      tenant_slug: 'badr-main',
      customer_id: 'badr-cust-008',
      risk_tier: 'UNCLASSIFIED',
      overdue_balance: 0,
      days_past_due: null,
      is_aging_classified: false,
      status: 'CREDIT_REVIEW',
      next_followup_date: null,
      last_template_id: null,
      assigned_collector: 'أحمد العولقي',
      updated_at: now,
    },
    // Tenant 2
    {
      id: 'case-noor-001',
      tenant_slug: 'al-noor-branch',
      customer_id: 'noor-cust-001',
      risk_tier: 'A',
      overdue_balance: 22600,
      days_past_due: 21,
      is_aging_classified: true,
      status: 'OPEN',
      next_followup_date: daysFromNow(2),
      last_template_id: null,
      assigned_collector: 'محمود الحسن',
      updated_at: now,
    },
    {
      id: 'case-noor-002',
      tenant_slug: 'al-noor-branch',
      customer_id: 'noor-cust-002',
      risk_tier: 'C',
      overdue_balance: 64500,
      days_past_due: 105,
      is_aging_classified: true,
      status: 'NEGOTIATING',
      next_followup_date: daysFromNow(3),
      last_template_id: 'conditional_schedule',
      assigned_collector: 'محمود الحسن',
      updated_at: now,
    },
  ];

  const barter: BarterSettlement[] = [
    {
      id: 'barter-seed-001',
      tenant_slug: 'badr-main',
      customer_id: 'badr-cust-003',
      customer_name: 'مزارع الوادي الأخضر للمحاصيل',
      asset_category: 'محاصيل زراعية (بن وحبوب)',
      asset_description: '12 شوال بن خولاني درجة أولى — مستلم في مخزن رقم 2',
      quantity: 12,
      unit_label: 'شوال',
      currency: 'YER',
      exchange_rate: 1,
      agreed_fair_value: 1200000,
      base_yer_value: 1200000,
      status: 'POSTED',
      appraised_by: 'لجنة التقييم العيني',
      created_at: daysAgoIso(12),
    },
  ];

  const ledger: ArRecoveryLedgerEntry[] = [
    {
      id: 'ledger-seed-001',
      tenant_slug: 'badr-main',
      customer_id: 'badr-cust-003',
      customer_code: 'AR-1003',
      customer_name: 'مزارع الوادي الأخضر للمحاصيل',
      idempotency_key: 'seed-barter-001',
      settlement_type: 'BARTER',
      currency: 'YER',
      exchange_rate: 1,
      cash_received: 0,
      discount_granted: 0,
      discount_pct: 0,
      barter_value: 1200000,
      total_ar_reduction: 1200000,
      debit_account: '1350-BARTER-INVENTORY-ASSETS',
      credit_account: '1200-ACCOUNTS-RECEIVABLE',
      barter_settlement_id: 'barter-seed-001',
      reference_note: 'قيد مقايضة عينية أولية معتمد',
      posted_by: 'أحمد العولقي',
      posted_at: daysAgoIso(12),
    },
    {
      id: 'ledger-seed-002',
      tenant_slug: 'badr-main',
      customer_id: 'badr-cust-002',
      customer_code: 'AR-1002',
      customer_name: 'شركة الرواد لمواد البناء والمقاولات',
      idempotency_key: 'seed-cash-002',
      settlement_type: 'CASH_DISCOUNT',
      currency: 'SAR',
      exchange_rate: 141.5,
      cash_received: 11520,
      discount_granted: 480,
      discount_pct: 4,
      barter_value: 0,
      total_ar_reduction: 12000,
      debit_account: '1010-CASH / 5140-CASH-DISCOUNT-EXPENSE',
      credit_account: '1200-ACCOUNTS-RECEIVABLE',
      barter_settlement_id: null,
      reference_note: 'سداد معجل بخصم نقدي 4% (ضمن سقف 15%)',
      posted_by: 'أحمد العولقي',
      posted_at: daysAgoIso(6),
    },
  ];

  const aiEntries: AiRevenueEntry[] = [
    {
      id: 'ai-seed-001',
      tenant_slug: 'badr-main',
      source_name: 'باقة أتمتة الحسابات والذكاء الاصطناعي — عملاء السحابة',
      channel: 'اشتراكات شهرية SaaS',
      currency: 'USD',
      exchange_rate: 530,
      gross_amount: 4200,
      base_yer_amount: 2226000,
      debt_repayment_50: 2100,
      infra_energy_20: 840,
      reserve_20: 840,
      marketing_dev_10: 420,
      notes: 'توزيع تلقائي معزول — مركز ربحية جسر الذكاء الاصطناعي',
      posted_at: daysAgoIso(5),
    },
    {
      id: 'ai-seed-002',
      tenant_slug: 'badr-main',
      source_name: 'خدمات استشارية وتكامل واتساب التحصيلي',
      channel: 'مشاريع تنفيذية',
      currency: 'SAR',
      exchange_rate: 141.5,
      gross_amount: 8500,
      base_yer_amount: 1202750,
      debt_repayment_50: 4250,
      infra_energy_20: 1700,
      reserve_20: 1700,
      marketing_dev_10: 850,
      notes: 'تحويل مباشر وفق سياسة 50/20/20/10',
      posted_at: daysAgoIso(2),
    },
  ];

  const aiAllocations: AiRevenueAllocation[] = aiEntries.flatMap((entry) => [
    {
      id: `${entry.id}-debt`,
      tenant_slug: entry.tenant_slug,
      entry_id: entry.id,
      bucket_code: 'DEBT_REPAYMENT',
      allocation_pct: 50,
      currency: entry.currency,
      amount: entry.debt_repayment_50,
      debit_account: '2110-AI-BRIDGE-DEBT-FUND',
      credit_account: '4800-AI-REVENUE-POOL',
      created_at: entry.posted_at,
    },
    {
      id: `${entry.id}-infra`,
      tenant_slug: entry.tenant_slug,
      entry_id: entry.id,
      bucket_code: 'INFRA_POWER_INTERNET',
      allocation_pct: 20,
      currency: entry.currency,
      amount: entry.infra_energy_20,
      debit_account: '5610-AI-INFRA-POWER-NET',
      credit_account: '4800-AI-REVENUE-POOL',
      created_at: entry.posted_at,
    },
    {
      id: `${entry.id}-res`,
      tenant_slug: entry.tenant_slug,
      entry_id: entry.id,
      bucket_code: 'RESERVE',
      allocation_pct: 20,
      currency: entry.currency,
      amount: entry.reserve_20,
      debit_account: '3150-AI-BRIDGE-RESERVE',
      credit_account: '4800-AI-REVENUE-POOL',
      created_at: entry.posted_at,
    },
    {
      id: `${entry.id}-mkt`,
      tenant_slug: entry.tenant_slug,
      entry_id: entry.id,
      bucket_code: 'MARKETING_DEV',
      allocation_pct: 10,
      currency: entry.currency,
      amount: entry.marketing_dev_10,
      debit_account: '5720-AI-MARKETING-AND-DEV',
      credit_account: '4800-AI-REVENUE-POOL',
      created_at: entry.posted_at,
    },
  ]);

  return { customers, cases, barter, ledger, aiEntries, aiAllocations };
}

let seedPromise: Promise<void> | null = null;

export async function ensureLedgerSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = (async () => {
    const existing = await getAllFromStore('customers_ar');
    if (existing.length > 0) return;
    const seed = buildSeedData();
    await putManyToStore('customers_ar', seed.customers);
    await putManyToStore('collection_cases', seed.cases);
    await putManyToStore('barter_settlements', seed.barter);
    await putManyToStore('ar_recovery_ledger', seed.ledger);
    await putManyToStore('ai_revenue_entries', seed.aiEntries);
    await putManyToStore('ai_revenue_allocations', seed.aiAllocations);
  })();
  return seedPromise;
}

export async function fetchTenantCustomers(tenantSlug: string): Promise<CustomerWithCase[]> {
  await ensureLedgerSeeded();

  const supabase = createTenantSupabaseClient(tenantSlug);
  if (supabase && isSupabaseConfigured()) {
    const { data: custRows, error: custErr } = await supabase
      .from('customers_ar')
      .select('*')
      .eq('tenant_slug', tenantSlug)
      .order('updated_at', { ascending: false });

    if (!custErr && custRows) {
      const { data: caseRows } = await supabase
        .from('collection_cases')
        .select('*')
        .eq('tenant_slug', tenantSlug);

      const caseMap = new Map<string, CollectionCase>();
      (caseRows || []).forEach((c) => caseMap.set(c.customer_id, c as CollectionCase));
      return custRows.map((raw) => {
        const c = hydrateCustomer(raw as CustomerAr);
        return {
          ...c,
          caseData:
            caseMap.get(c.id) ||
            ({
              id: `virtual-${c.id}`,
              tenant_slug: tenantSlug,
              customer_id: c.id,
              risk_tier: 'UNCLASSIFIED',
              overdue_balance: Math.max(0, c.current_receivable),
              days_past_due: null,
              is_aging_classified: false,
              status: c.balance_side === 'CREDIT_ADVANCE' ? 'CREDIT_REVIEW' : c.current_receivable === 0 ? 'SETTLED' : 'OPEN',
              next_followup_date: null,
              last_template_id: null,
              assigned_collector: 'غير مسند',
              updated_at: c.updated_at,
            } as CollectionCase),
        };
      });
    }
  }

  const [allCustomers, allCases] = await Promise.all([
    getAllFromStore('customers_ar'),
    getAllFromStore('collection_cases'),
  ]);

  const customers = allCustomers
    .filter((c) => c.tenant_slug === tenantSlug)
    .map((c) => hydrateCustomer(c));

  const caseMap = new Map<string, CollectionCase>();
  allCases
    .filter((c) => c.tenant_slug === tenantSlug)
    .forEach((c) => caseMap.set(c.customer_id, c));

  return customers
    .map((c) => {
      const existingCase = caseMap.get(c.id);
      const caseData: CollectionCase = existingCase
        ? {
            ...existingCase,
            is_aging_classified:
              existingCase.is_aging_classified ?? existingCase.risk_tier !== 'UNCLASSIFIED',
          }
        : {
            id: `case-${c.id}`,
            tenant_slug: tenantSlug,
            customer_id: c.id,
            risk_tier: 'UNCLASSIFIED' as RiskTier,
            overdue_balance: Math.max(0, c.current_receivable),
            days_past_due: null,
            is_aging_classified: false,
            status: (c.balance_side === 'CREDIT_ADVANCE'
              ? 'CREDIT_REVIEW'
              : c.current_receivable === 0
                ? 'SETTLED'
                : 'OPEN') as CaseStatus,
            next_followup_date: null,
            last_template_id: null,
            assigned_collector: 'فريق التحصيل',
            updated_at: c.updated_at,
          };
      return { ...c, caseData };
    })
    .sort((a, b) => (b.current_receivable || 0) - (a.current_receivable || 0));
}

export async function fetchTenantLedger(tenantSlug: string): Promise<{
  ledger: ArRecoveryLedgerEntry[];
  barter: BarterSettlement[];
}> {
  await ensureLedgerSeeded();
  const [allLedger, allBarter] = await Promise.all([
    getAllFromStore('ar_recovery_ledger'),
    getAllFromStore('barter_settlements'),
  ]);
  return {
    ledger: allLedger
      .filter((r) => r.tenant_slug === tenantSlug)
      .sort((a, b) => b.posted_at.localeCompare(a.posted_at)),
    barter: allBarter
      .filter((r) => r.tenant_slug === tenantSlug)
      .sort((a, b) => b.created_at.localeCompare(a.created_at)),
  };
}

export async function fetchTenantAiRevenue(tenantSlug: string): Promise<{
  entries: AiRevenueEntry[];
  allocations: AiRevenueAllocation[];
}> {
  await ensureLedgerSeeded();
  const [allEntries, allAllocations] = await Promise.all([
    getAllFromStore('ai_revenue_entries'),
    getAllFromStore('ai_revenue_allocations'),
  ]);
  return {
    entries: allEntries
      .filter((e) => e.tenant_slug === tenantSlug)
      .sort((a, b) => b.posted_at.localeCompare(a.posted_at)),
    allocations: allAllocations
      .filter((a) => a.tenant_slug === tenantSlug)
      .sort((a, b) => b.created_at.localeCompare(a.created_at)),
  };
}

export async function executePostArRecoverySettlement(
  headerTenantSlug: string,
  payload: SettlementRpcPayload,
): Promise<SettlementRpcResult> {
  await ensureLedgerSeeded();

  if (!headerTenantSlug || headerTenantSlug !== payload.p_tenant_slug) {
    throw new Error(
      `RLS_DENIED (42501): رفض الوصول — عدم تطابق tenant_slug (${payload.p_tenant_slug} مقابل ${headerTenantSlug})`,
    );
  }
  if (!['YER', 'SAR', 'USD'].includes(payload.p_currency)) {
    throw new Error('INVALID_CURRENCY (22023): العملة غير مدعومة، المسموح YER / SAR / USD');
  }
  if (!Number.isFinite(payload.p_exchange_rate) || payload.p_exchange_rate <= 0) {
    throw new Error('INVALID_FX_RATE (22023): سعر الصرف يجب أن يكون قيمة موجبة أكبر من صفر');
  }
  if (
    payload.p_cash_received < 0 ||
    payload.p_barter_value < 0 ||
    payload.p_reclassify_amount < 0
  ) {
    throw new Error('NEGATIVE_AMOUNT_REJECTED (22023): يُمنع إدخال مبالغ سالبة في قيود التسوية');
  }
  if (payload.p_discount_pct < 0 || payload.p_discount_pct > 15) {
    throw new Error(
      'DISCOUNT_OUT_OF_BOUNDS (22023): نسبة الخصم النقدي يجب أن تكون محصورة بين 0% و 15% فقط',
    );
  }

  const supabase = createTenantSupabaseClient(headerTenantSlug);
  if (supabase && isSupabaseConfigured()) {
    const { data, error } = await supabase.rpc('post_ar_recovery_settlement', payload);
    if (error) throw new Error(error.message);
    if (data) return data as SettlementRpcResult;
  }

  const db = await openLedgerDb();
  return new Promise<SettlementRpcResult>((resolve, reject) => {
    const tx = db.transaction(
      ['customers_ar', 'collection_cases', 'barter_settlements', 'ar_recovery_ledger'],
      'readwrite',
    );

    const custStore = tx.objectStore('customers_ar');
    const caseStore = tx.objectStore('collection_cases');
    const barterStore = tx.objectStore('barter_settlements');
    const ledgerStore = tx.objectStore('ar_recovery_ledger');

    let settledResult: SettlementRpcResult | null = null;
    let abortedError: Error | null = null;

    const failTx = (err: Error) => {
      abortedError = err;
      try {
        tx.abort();
      } catch {
        // Already aborted
      }
    };

    const ledgerReq = ledgerStore.getAll();
    ledgerReq.onsuccess = () => {
      const ledgerItems = (ledgerReq.result as ArRecoveryLedgerEntry[]) || [];
      const existing = ledgerItems.find(
        (l) =>
          l.tenant_slug === payload.p_tenant_slug &&
          l.idempotency_key === payload.p_idempotency_key,
      );
      if (existing) {
        settledResult = {
          status: 'ALREADY_POSTED',
          ledger_id: existing.id,
          total_ar_reduction: existing.total_ar_reduction,
        };
        return;
      }

      const custReq = custStore.get(payload.p_customer_id);
      custReq.onsuccess = () => {
        const customer = custReq.result as CustomerAr | undefined;
        if (!customer || customer.tenant_slug !== payload.p_tenant_slug) {
          failTx(
            new Error(
              `RLS_DENIED / CUSTOMER_NOT_FOUND: الحساب غير موجود أو غير مصرح به للمستأجر (${payload.p_tenant_slug})`,
            ),
          );
          return;
        }
        if (customer.balance_side === 'CREDIT_ADVANCE') {
          failTx(
            new Error(
              'CREDIT_BALANCE_QUARANTINED: هذا الحساب رصيد دائن / سلفة سالبة ومُعزل للمراجعة — لا يُسوَّى كذمة مدينة متأخرة.',
            ),
          );
          return;
        }

        let discountGranted = 0;
        let totalReduction = 0;
        let debitAccount = '';
        const creditAccount = '1200-ACCOUNTS-RECEIVABLE';
        let barterId: string | null = null;

        if (payload.p_settlement_type === 'CASH_DISCOUNT') {
          if (payload.p_cash_received <= 0) {
            failTx(new Error('INVALID_CASH (22023): يجب أن يكون المبلغ النقدي أكبر من صفر'));
            return;
          }
          totalReduction = Math.round((payload.p_cash_received / (1 - payload.p_discount_pct / 100)) * 100) / 100;
          discountGranted = Math.round((totalReduction - payload.p_cash_received) * 100) / 100;
          debitAccount =
            payload.p_discount_pct > 0
              ? '1010-CASH / 5140-CASH-DISCOUNT-EXPENSE'
              : '1010-CASH-AND-BANK';
        } else if (payload.p_settlement_type === 'BARTER') {
          if (payload.p_barter_value <= 0) {
            failTx(new Error('INVALID_BARTER (22023): القيمة العادلة للأصل العيني يجب أن تكون أكبر من صفر'));
            return;
          }
          totalReduction = Math.round(payload.p_barter_value * 100) / 100;
          debitAccount = '1350-BARTER-INVENTORY-ASSETS';
          barterId = generateUuid();
          const barterRecord: BarterSettlement = {
            id: barterId,
            tenant_slug: payload.p_tenant_slug,
            customer_id: customer.id,
            customer_name: customer.customer_name_ar || customer.customer_name,
            asset_category: payload.p_barter_asset_category || 'أصول عينية متنوعة',
            asset_description: payload.p_barter_description || 'تسوية مقايضة عينية معتمدة',
            quantity: payload.p_barter_quantity && payload.p_barter_quantity > 0 ? payload.p_barter_quantity : 1,
            unit_label: payload.p_barter_unit || 'وحدة',
            currency: payload.p_currency,
            exchange_rate: payload.p_exchange_rate,
            agreed_fair_value: payload.p_barter_value,
            base_yer_value: convertToBaseYer(
              payload.p_barter_value,
              payload.p_currency,
              payload.p_exchange_rate,
            ),
            status: 'POSTED',
            appraised_by: payload.p_posted_by || 'المحصل الميداني',
            created_at: new Date().toISOString(),
          };
          barterStore.put(barterRecord);
        } else if (payload.p_settlement_type === 'RECLASSIFY_DOUBTFUL') {
          if (payload.p_reclassify_amount <= 0) {
            failTx(new Error('INVALID_RECLASSIFY (22023): مبلغ إعادة التصنيف يجب أن يكون أكبر من صفر'));
            return;
          }
          totalReduction = Math.round(payload.p_reclassify_amount * 100) / 100;
          debitAccount = '1290-DOUBTFUL-ACCOUNTS-PROVISION';
        } else if (payload.p_settlement_type === 'WRITE_OFF') {
          if (payload.p_reclassify_amount <= 0) {
            failTx(new Error('INVALID_WRITE_OFF (22023): مبلغ الإعدام يجب أن يكون أكبر من صفر'));
            return;
          }
          totalReduction = Math.round(payload.p_reclassify_amount * 100) / 100;
          debitAccount = '5290-BAD-DEBT-WRITE-OFF-EXPENSE';
        } else {
          failTx(new Error(`INVALID_SETTLEMENT_TYPE: ${payload.p_settlement_type}`));
          return;
        }

        if (totalReduction > customer.current_receivable + 0.01) {
          failTx(
            new Error(
              `EXCEEDS_RECEIVABLE (22023): إجمالي التخفيض (${totalReduction}) يتجاوز رصيد الذمة الحالي (${customer.current_receivable})`,
            ),
          );
          return;
        }

        const newBalance = Math.max(
          0,
          Math.round((customer.current_receivable - totalReduction) * 100) / 100,
        );
        const now = new Date().toISOString();
        const ledgerId = generateUuid();

        const ledgerEntry: ArRecoveryLedgerEntry = {
          id: ledgerId,
          tenant_slug: payload.p_tenant_slug,
          customer_id: customer.id,
          customer_code: customer.customer_code,
          customer_name: customer.customer_name_ar || customer.customer_name,
          idempotency_key: payload.p_idempotency_key,
          settlement_type: payload.p_settlement_type,
          currency: payload.p_currency,
          exchange_rate: payload.p_exchange_rate,
          cash_received: payload.p_cash_received,
          discount_granted: discountGranted,
          discount_pct: payload.p_discount_pct,
          barter_value: payload.p_barter_value,
          total_ar_reduction: totalReduction,
          debit_account: debitAccount,
          credit_account: creditAccount,
          barter_settlement_id: barterId,
          reference_note: payload.p_reference_note || null,
          posted_by: payload.p_posted_by || 'المحصل الميداني',
          posted_at: now,
        };
        ledgerStore.put(ledgerEntry);

        const updatedCustomer: CustomerAr = {
          ...customer,
          current_receivable: newBalance,
          balance_side: newBalance === 0 ? 'ZERO' : 'DEBIT_AR',
          is_credit_blocked: newBalance === 0 ? false : customer.credit_limit > 0 && newBalance > customer.credit_limit,
          updated_at: now,
        };
        custStore.put(updatedCustomer);

        const caseReq = caseStore.getAll();
        caseReq.onsuccess = () => {
          const allCases = (caseReq.result as CollectionCase[]) || [];
          const existingCase = allCases.find(
            (c) => c.customer_id === customer.id && c.tenant_slug === payload.p_tenant_slug,
          );
          if (existingCase) {
            const nextStatus: CaseStatus =
              payload.p_settlement_type === 'WRITE_OFF'
                ? 'WRITTEN_OFF'
                : payload.p_settlement_type === 'RECLASSIFY_DOUBTFUL'
                  ? 'DOUBTFUL'
                  : newBalance === 0
                    ? 'SETTLED'
                    : 'NEGOTIATING';
            caseStore.put({
              ...existingCase,
              overdue_balance: Math.min(existingCase.overdue_balance, newBalance),
              status: nextStatus,
              updated_at: now,
            });
          }
        };

        settledResult = {
          status: 'POSTED',
          ledger_id: ledgerId,
          barter_settlement_id: barterId,
          total_ar_reduction: totalReduction,
          discount_granted: discountGranted,
          new_receivable_balance: newBalance,
          debit_account: debitAccount,
          credit_account: creditAccount,
        };
      };
    };

    tx.oncomplete = () => {
      db.close();
      if (settledResult) resolve(settledResult);
      else reject(new Error('Transaction completed without result'));
    };
    tx.onabort = () => {
      db.close();
      reject(abortedError || new Error('Transaction aborted'));
    };
    tx.onerror = () => {
      db.close();
      reject(abortedError || tx.error || new Error('IndexedDB transaction failed'));
    };
  });
}

export async function updateCollectionCaseFollowup(
  tenantSlug: string,
  customerId: string,
  templateId: string,
  nextFollowupDate: string,
  status?: CaseStatus,
): Promise<void> {
  await ensureLedgerSeeded();
  const db = await openLedgerDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('collection_cases', 'readwrite');
    const store = tx.objectStore('collection_cases');
    const req = store.getAll();
    req.onsuccess = () => {
      const items = (req.result as CollectionCase[]) || [];
      const target = items.find((c) => c.tenant_slug === tenantSlug && c.customer_id === customerId);
      if (target) {
        store.put({
          ...target,
          last_template_id: templateId,
          next_followup_date: nextFollowupDate,
          status: status ?? (target.status === 'OPEN' ? 'NEGOTIATING' : target.status),
          updated_at: new Date().toISOString(),
        });
      }
    };
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export interface UpsertMasterCustomerInput {
  customer_code: string;
  is_derived_code: boolean;
  customer_name_ar: string;
  customer_name_en: string | null;
  sector: string;
  phone_raw: string | null;
  phone_normalized: string | null;
  address_text: string | null;
  currency: CurrencyCode;
  is_derived_currency: boolean;
  credit_limit: number;
  opening_balance: number; // SIGNED
  balance_side: BalanceSide;
  days_past_due: number | null;
  risk_tier: RiskTier;
  is_aging_classified: boolean;
  notes?: string;
}

export async function upsertImportedCustomers(
  tenantSlug: string,
  rows: UpsertMasterCustomerInput[],
): Promise<{ inserted: number; updated: number; creditQuarantined: number; netSum: number }> {
  await ensureLedgerSeeded();
  const existingCustomers = (await getAllFromStore('customers_ar')).filter(
    (c) => c.tenant_slug === tenantSlug,
  );
  const existingCases = (await getAllFromStore('collection_cases')).filter(
    (c) => c.tenant_slug === tenantSlug,
  );

  const byCode = new Map<string, CustomerAr>();
  existingCustomers.forEach((c) => byCode.set(c.customer_code.toUpperCase(), c));
  const caseByCustomer = new Map<string, CollectionCase>();
  existingCases.forEach((c) => caseByCustomer.set(c.customer_id, c));

  const customersToPut: CustomerAr[] = [];
  const casesToPut: CollectionCase[] = [];
  let inserted = 0;
  let updated = 0;
  let creditQuarantined = 0;
  let netSum = 0;
  const now = new Date().toISOString();

  for (const row of rows) {
    const key = row.customer_code.trim().toUpperCase();
    const existing = byCode.get(key);
    const id = existing ? existing.id : generateUuid();

    // Preserve signed opening_balance faithfully; positive AR balance is strictly >= 0
    const activeAr = row.opening_balance > 0 ? row.opening_balance : 0;
    const isBlocked =
      row.balance_side === 'DEBIT_AR' &&
      row.credit_limit > 0 &&
      activeAr > row.credit_limit;

    if (row.balance_side === 'CREDIT_ADVANCE') creditQuarantined += 1;
    netSum += row.opening_balance;

    const cust: CustomerAr = {
      id,
      tenant_slug: tenantSlug,
      customer_code: key,
      customer_name: row.customer_name_ar.trim(),
      customer_name_ar: row.customer_name_ar.trim(),
      customer_name_en: row.customer_name_en,
      sector: row.sector.trim() || 'عملاء ميدو كلاود',
      phone: row.phone_normalized || '',
      phone_raw: row.phone_raw,
      phone_normalized: row.phone_normalized,
      address_text: row.address_text,
      currency: row.currency,
      credit_limit: Math.max(0, row.credit_limit),
      opening_balance: row.opening_balance,
      balance_side: row.balance_side,
      current_receivable: activeAr,
      is_credit_blocked: isBlocked,
      is_derived_code: row.is_derived_code,
      is_derived_currency: row.is_derived_currency,
      notes:
        row.notes ||
        existing?.notes ||
        (row.balance_side === 'CREDIT_ADVANCE'
          ? 'رصيد دائن / سلفة مستوردة من الماستر — قيد المراجعة'
          : undefined),
      created_at: existing?.created_at || now,
      updated_at: now,
    };
    customersToPut.push(cust);

    const prevCase = caseByCustomer.get(id);
    const colCase: CollectionCase = {
      id: prevCase ? prevCase.id : generateUuid(),
      tenant_slug: tenantSlug,
      customer_id: id,
      risk_tier: row.risk_tier,
      overdue_balance: activeAr,
      days_past_due: row.days_past_due,
      is_aging_classified: row.is_aging_classified,
      status:
        row.balance_side === 'CREDIT_ADVANCE'
          ? 'CREDIT_REVIEW'
          : row.opening_balance === 0
            ? 'SETTLED'
            : prevCase?.status || 'OPEN',
      next_followup_date: prevCase?.next_followup_date || null,
      last_template_id: prevCase?.last_template_id || null,
      assigned_collector: prevCase?.assigned_collector || 'فريق التحصيل',
      updated_at: now,
    };
    casesToPut.push(colCase);

    if (existing) updated += 1;
    else inserted += 1;
  }

  await putManyToStore('customers_ar', customersToPut);
  await putManyToStore('collection_cases', casesToPut);
  return {
    inserted,
    updated,
    creditQuarantined,
    netSum: Math.round(netSum * 100) / 100,
  };
}

export async function postAiRevenueEntryLocal(
  headerTenantSlug: string,
  input: {
    tenant_slug: string;
    source_name: string;
    channel: string;
    currency: CurrencyCode;
    exchange_rate: number;
    gross_amount: number;
    notes?: string;
  },
): Promise<AiRevenueEntry> {
  await ensureLedgerSeeded();
  if (headerTenantSlug !== input.tenant_slug) {
    throw new Error('RLS_DENIED (42501): عدم تطابق المستأجر في مركز ربحية الذكاء الاصطناعي');
  }
  if (!Number.isFinite(input.gross_amount) || input.gross_amount <= 0) {
    throw new Error('INVALID_AMOUNT (22023): قيمة الإيراد يجب أن تكون أكبر من صفر');
  }
  const fx = input.exchange_rate > 0 ? input.exchange_rate : DEFAULT_FX_RATES_TO_YER[input.currency];

  const debt50 = Math.round(input.gross_amount * 0.5 * 100) / 100;
  const infra20 = Math.round(input.gross_amount * 0.2 * 100) / 100;
  const reserve20 = Math.round(input.gross_amount * 0.2 * 100) / 100;
  const mkt10 = Math.round((input.gross_amount - debt50 - infra20 - reserve20) * 100) / 100;
  const now = new Date().toISOString();

  const entry: AiRevenueEntry = {
    id: generateUuid(),
    tenant_slug: input.tenant_slug,
    source_name: input.source_name.trim(),
    channel: input.channel.trim(),
    currency: input.currency,
    exchange_rate: fx,
    gross_amount: input.gross_amount,
    base_yer_amount: convertToBaseYer(input.gross_amount, input.currency, fx),
    debt_repayment_50: debt50,
    infra_energy_20: infra20,
    reserve_20: reserve20,
    marketing_dev_10: mkt10,
    notes: input.notes?.trim() || undefined,
    posted_at: now,
  };

  const allocations: AiRevenueAllocation[] = [
    {
      id: `${entry.id}-debt`,
      tenant_slug: entry.tenant_slug,
      entry_id: entry.id,
      bucket_code: 'DEBT_REPAYMENT',
      allocation_pct: 50,
      currency: entry.currency,
      amount: debt50,
      debit_account: '2110-AI-BRIDGE-DEBT-FUND',
      credit_account: '4800-AI-REVENUE-POOL',
      created_at: now,
    },
    {
      id: `${entry.id}-infra`,
      tenant_slug: entry.tenant_slug,
      entry_id: entry.id,
      bucket_code: 'INFRA_POWER_INTERNET',
      allocation_pct: 20,
      currency: entry.currency,
      amount: infra20,
      debit_account: '5610-AI-INFRA-POWER-NET',
      credit_account: '4800-AI-REVENUE-POOL',
      created_at: now,
    },
    {
      id: `${entry.id}-res`,
      tenant_slug: entry.tenant_slug,
      entry_id: entry.id,
      bucket_code: 'RESERVE',
      allocation_pct: 20,
      currency: entry.currency,
      amount: reserve20,
      debit_account: '3150-AI-BRIDGE-RESERVE',
      credit_account: '4800-AI-REVENUE-POOL',
      created_at: now,
    },
    {
      id: `${entry.id}-mkt`,
      tenant_slug: entry.tenant_slug,
      entry_id: entry.id,
      bucket_code: 'MARKETING_DEV',
      allocation_pct: 10,
      currency: entry.currency,
      amount: mkt10,
      debit_account: '5720-AI-MARKETING-AND-DEV',
      credit_account: '4800-AI-REVENUE-POOL',
      created_at: now,
    },
  ];

  await putManyToStore('ai_revenue_entries', [entry]);
  await putManyToStore('ai_revenue_allocations', allocations);
  return entry;
}

export async function buildTenantJsonBackup(tenantSlug: string): Promise<string> {
  await ensureLedgerSeeded();
  const [customers, { ledger, barter }, { entries, allocations }] = await Promise.all([
    fetchTenantCustomers(tenantSlug),
    fetchTenantLedger(tenantSlug),
    fetchTenantAiRevenue(tenantSlug),
  ]);
  return JSON.stringify(
    {
      exported_at: new Date().toISOString(),
      app: 'MeDo ERP (ميدو ارب)',
      tenant_slug: tenantSlug,
      customers_ar: customers.map(({ caseData: _caseData, ...c }) => c),
      collection_cases: customers.map((c) => c.caseData),
      barter_settlements: barter,
      ar_recovery_ledger: ledger,
      ai_revenue_entries: entries,
      ai_revenue_allocations: allocations,
    },
    null,
    2,
  );
}

export async function buildTenantMasterCsvExportRows(
  tenantSlug: string,
): Promise<Record<string, unknown>[]> {
  const customers = await fetchTenantCustomers(tenantSlug);
  return customers.map((c) => ({
    'رمز العميل': c.customer_code,
    'الاسم بالعربي': c.customer_name_ar || c.customer_name,
    'الاسم بالانجليزي': c.customer_name_en || '',
    'رقم الهاتف': c.phone_normalized || c.phone_raw || '',
    'العنوان': c.address_text || '',
    'العملة': c.currency,
    'حد الائتمان': c.credit_limit,
    'الرصيد الافتتاحي': c.opening_balance,
    'جانب الرصيد': c.balance_side,
    'الرصيد الحالي المدين': c.current_receivable,
    'تصنيف المخاطر': c.caseData.risk_tier,
  }));
}
