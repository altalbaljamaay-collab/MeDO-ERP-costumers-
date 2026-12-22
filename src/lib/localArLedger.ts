import type {
  AiRevenueAllocation,
  AiRevenueEntry,
  ArRecoveryLedgerEntry,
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
import { createTenantSupabaseClient, isSupabaseConfigured } from './supabaseClient';

const LEDGER_DB_NAME = 'medo_ar_ledger_db';
const LEDGER_DB_VERSION = 1;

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

  const customers: CustomerAr[] = [
    // Tenant 1: badr-main
    {
      id: 'badr-cust-001',
      tenant_slug: 'badr-main',
      customer_code: 'AR-1001',
      customer_name: 'مؤسسة الصقر للتجارة والمواد الغذائية',
      sector: 'مواد غذائية وجملة',
      phone: '967771234501',
      currency: 'YER',
      credit_limit: 4000000,
      current_receivable: 5850000,
      is_credit_blocked: true,
      notes: 'تجاوز سقف الائتمان منذ 45 يوماً — يفضل عرض مقايضة مخزنية أو خصم سداد فوري',
      created_at: daysAgoIso(180),
      updated_at: now,
    },
    {
      id: 'badr-cust-002',
      tenant_slug: 'badr-main',
      customer_code: 'AR-1002',
      customer_name: 'شركة الرواد لمواد البناء والمقاولات',
      sector: 'مقاولات ومواد بناء',
      phone: '967771234502',
      currency: 'SAR',
      credit_limit: 60000,
      current_receivable: 48500,
      is_credit_blocked: false,
      notes: 'ملاءة جيدة — مستعد للتسوية النقدية مع خصم 3%',
      created_at: daysAgoIso(210),
      updated_at: now,
    },
    {
      id: 'badr-cust-003',
      tenant_slug: 'badr-main',
      customer_code: 'AR-1003',
      customer_name: 'مزارع الوادي الأخضر للمحاصيل',
      sector: 'زراعة ومحاصيل',
      phone: '967771234503',
      currency: 'YER',
      credit_limit: 3000000,
      current_receivable: 3920000,
      is_credit_blocked: true,
      notes: 'مرشح مثالي للمقايضة العينية (بن / حبوب / منتجات موسمية)',
      created_at: daysAgoIso(140),
      updated_at: now,
    },
    {
      id: 'badr-cust-004',
      tenant_slug: 'badr-main',
      customer_code: 'AR-1004',
      customer_name: 'سوبرماركت الأفق الحديث',
      sector: 'تجزئة ومستهلكات',
      phone: '967771234504',
      currency: 'USD',
      credit_limit: 15000,
      current_receivable: 18400,
      is_credit_blocked: true,
      notes: 'تأخر دفعتين متتاليتين بالدولار',
      created_at: daysAgoIso(120),
      updated_at: now,
    },
    {
      id: 'badr-cust-005',
      tenant_slug: 'badr-main',
      customer_code: 'AR-1005',
      customer_name: 'محلات الحميري للطاقة الشمسية والكهرباء',
      sector: 'طاقة شمسية وإلكترونيات',
      phone: '967771234505',
      currency: 'USD',
      credit_limit: 25000,
      current_receivable: 12750,
      is_credit_blocked: false,
      notes: 'أفضلية تحصيل الفئة A — استجابة سريعة عبر واتساب',
      created_at: daysAgoIso(95),
      updated_at: now,
    },
    {
      id: 'badr-cust-006',
      tenant_slug: 'badr-main',
      customer_code: 'AR-1006',
      customer_name: 'مؤسسة الشرق الأوسط للنقل واللوجستيات',
      sector: 'نقل ولوجستيات',
      phone: '967771234506',
      currency: 'SAR',
      credit_limit: 35000,
      current_receivable: 29800,
      is_credit_blocked: false,
      notes: 'يمكن تسوية جزء من المديونية بخدمات شحن',
      created_at: daysAgoIso(240),
      updated_at: now,
    },
    {
      id: 'badr-cust-007',
      tenant_slug: 'badr-main',
      customer_code: 'AR-1007',
      customer_name: 'مركز تهامة للأدوات الصحية',
      sector: 'تجارة عامة',
      phone: '967771234507',
      currency: 'YER',
      credit_limit: 1800000,
      current_receivable: 2150000,
      is_credit_blocked: true,
      notes: 'متأخر أكثر من 150 يوماً — قيد دراسة إعادة التصنيف كديون مشكوك فيها',
      created_at: daysAgoIso(300),
      updated_at: now,
    },
    {
      id: 'badr-cust-008',
      tenant_slug: 'badr-main',
      customer_code: 'AR-1008',
      customer_name: 'مخابز وحلويات السعيدة',
      sector: 'مواد غذائية وجملة',
      phone: '967771234508',
      currency: 'YER',
      credit_limit: 2200000,
      current_receivable: 1480000,
      is_credit_blocked: false,
      notes: 'التزام دوري منتظم مع تأخر طفيف',
      created_at: daysAgoIso(90),
      updated_at: now,
    },
    // Tenant 2: al-noor-branch (isolated by tenant_slug RLS)
    {
      id: 'noor-cust-001',
      tenant_slug: 'al-noor-branch',
      customer_code: 'NR-2001',
      customer_name: 'شركة النخبة لتجارة الأجهزة الطبية',
      sector: 'صحة وأجهزة طبية',
      phone: '967773334401',
      currency: 'USD',
      credit_limit: 40000,
      current_receivable: 22600,
      is_credit_blocked: false,
      notes: 'حساب خاص بفرع مجموعة النور',
      created_at: daysAgoIso(110),
      updated_at: now,
    },
    {
      id: 'noor-cust-002',
      tenant_slug: 'al-noor-branch',
      customer_code: 'NR-2002',
      customer_name: 'مؤسسة الخليج لتوزيع المحروقات',
      sector: 'طاقة ووقود',
      phone: '967773334402',
      currency: 'SAR',
      credit_limit: 50000,
      current_receivable: 64500,
      is_credit_blocked: true,
      notes: 'حساب متجاوز للسقف في فرع النور',
      created_at: daysAgoIso(160),
      updated_at: now,
    },
  ];

  const cases: CollectionCase[] = [
    {
      id: 'case-badr-001',
      tenant_slug: 'badr-main',
      customer_id: 'badr-cust-001',
      risk_tier: 'B',
      overdue_balance: 5850000,
      days_past_due: 52,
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
      risk_tier: 'A',
      overdue_balance: 1480000,
      days_past_due: 19,
      status: 'OPEN',
      next_followup_date: daysFromNow(2),
      last_template_id: 'firm_reminder',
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
      return custRows.map((c) => ({
        ...(c as CustomerAr),
        caseData:
          caseMap.get(c.id) ||
          ({
            id: `virtual-${c.id}`,
            tenant_slug: tenantSlug,
            customer_id: c.id,
            risk_tier: 'B',
            overdue_balance: c.current_receivable,
            days_past_due: 0,
            status: c.current_receivable === 0 ? 'SETTLED' : 'OPEN',
            next_followup_date: null,
            last_template_id: null,
            assigned_collector: 'غير مسند',
            updated_at: c.updated_at,
          } as CollectionCase),
      }));
    }
  }

  const [allCustomers, allCases] = await Promise.all([
    getAllFromStore('customers_ar'),
    getAllFromStore('collection_cases'),
  ]);

  const customers = allCustomers.filter((c) => c.tenant_slug === tenantSlug);
  const caseMap = new Map<string, CollectionCase>();
  allCases
    .filter((c) => c.tenant_slug === tenantSlug)
    .forEach((c) => caseMap.set(c.customer_id, c));

  return customers
    .map((c) => ({
      ...c,
      caseData: caseMap.get(c.id) || {
        id: `case-${c.id}`,
        tenant_slug: tenantSlug,
        customer_id: c.id,
        risk_tier: 'B' as RiskTier,
        overdue_balance: c.current_receivable,
        days_past_due: 0,
        status: (c.current_receivable === 0 ? 'SETTLED' : 'OPEN') as CaseStatus,
        next_followup_date: null,
        last_template_id: null,
        assigned_collector: 'فريق التحصيل',
        updated_at: c.updated_at,
      },
    }))
    .sort((a, b) => b.caseData.days_past_due - a.caseData.days_past_due);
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

/**
 * Mirrors PostgreSQL RPC `post_ar_recovery_settlement()` exactly:
 * - Enforces tenant_slug header vs payload isolation (ERRCODE 42501)
 * - Rejects negative amounts, invalid FX rates, or cash discount > 15%
 * - Atomic IndexedDB readwrite transaction simulating row-level FOR UPDATE lock
 * - Idempotency key guard preventing duplicate replay posting
 * - Posts immutable double-entry ledger lines
 */
export async function executePostArRecoverySettlement(
  headerTenantSlug: string,
  payload: SettlementRpcPayload,
): Promise<SettlementRpcResult> {
  await ensureLedgerSeeded();

  // 1. Strict RLS tenant check
  if (!headerTenantSlug || headerTenantSlug !== payload.p_tenant_slug) {
    throw new Error(
      `RLS_DENIED (42501): رفض الوصول — عدم تطابق tenant_slug (${payload.p_tenant_slug} مقابل ${headerTenantSlug})`,
    );
  }

  // 2. Monetary & rule validation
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

  // Try remote Supabase RPC first when configured
  const supabase = createTenantSupabaseClient(headerTenantSlug);
  if (supabase && isSupabaseConfigured()) {
    const { data, error } = await supabase.rpc('post_ar_recovery_settlement', payload);
    if (error) {
      throw new Error(error.message);
    }
    if (data) return data as SettlementRpcResult;
  }

  // Local atomic IndexedDB transaction (simulating SECURITY DEFINER + FOR UPDATE lock)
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
            customer_name: customer.customer_name,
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
          customer_name: customer.customer_name,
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
          is_credit_blocked: newBalance === 0 ? false : newBalance > customer.credit_limit,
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

export async function upsertImportedCustomers(
  tenantSlug: string,
  rows: Array<{
    customer_code: string;
    customer_name: string;
    sector: string;
    phone: string;
    currency: CurrencyCode;
    credit_limit: number;
    current_receivable: number;
    days_past_due: number;
    risk_tier: RiskTier;
    notes?: string;
  }>,
): Promise<{ inserted: number; updated: number }> {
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
  const now = new Date().toISOString();

  for (const row of rows) {
    const key = row.customer_code.trim().toUpperCase();
    const existing = byCode.get(key);
    const id = existing ? existing.id : generateUuid();
    const isBlocked = row.current_receivable > row.credit_limit && row.current_receivable > 0;

    const cust: CustomerAr = {
      id,
      tenant_slug: tenantSlug,
      customer_code: key,
      customer_name: row.customer_name.trim(),
      sector: row.sector.trim() || 'تجارة عامة',
      phone: row.phone.trim(),
      currency: row.currency,
      credit_limit: Math.max(0, row.credit_limit),
      current_receivable: Math.max(0, row.current_receivable),
      is_credit_blocked: isBlocked,
      notes: row.notes || existing?.notes,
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
      overdue_balance: Math.max(0, row.current_receivable),
      days_past_due: Math.max(0, Math.round(row.days_past_due)),
      status: prevCase?.status || (row.current_receivable === 0 ? 'SETTLED' : 'OPEN'),
      next_followup_date: prevCase?.next_followup_date || daysFromNow(3),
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
  return { inserted, updated };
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
