import * as XLSX from 'xlsx';
import type { BalanceSide, CurrencyCode, RiskTier } from '../types/erp';
import { parseSanitizedNumber } from './currency';
import { normalizeCustomerPhone } from './phone';

export type ImportFieldKey =
  | 'customer_name_ar'
  | 'customer_name_en'
  | 'phone_raw'
  | 'address_text'
  | 'credit_limit'
  | 'opening_balance'
  | 'customer_code'
  | 'sector'
  | 'currency'
  | 'days_past_due'
  | 'risk_tier';

export interface ImportFieldMeta {
  key: ImportFieldKey;
  labelAr: string;
  required: boolean;
  isMasterPrimary: boolean;
  aliases: string[];
}

export const IMPORT_FIELDS: ImportFieldMeta[] = [
  {
    key: 'customer_name_ar',
    labelAr: 'الاسم بالعربي',
    required: true,
    isMasterPrimary: true,
    aliases: [
      'الاسم بالعربي',
      'الاسم العربي',
      'اسم العميل بالعربي',
      'customer_name_ar',
      'customer_name',
      'name_ar',
      'name',
      'اسم العميل',
      'العميل',
      'الاسم',
    ],
  },
  {
    key: 'customer_name_en',
    labelAr: 'الاسم بالانجليزي (اختياري)',
    required: false,
    isMasterPrimary: true,
    aliases: [
      'الاسم بالانجليزي',
      'الاسم الانجليزي',
      'الاسم بالإنجليزي',
      'customer_name_en',
      'name_en',
      'english_name',
    ],
  },
  {
    key: 'phone_raw',
    labelAr: 'رقم الهاتف',
    required: false,
    isMasterPrimary: true,
    aliases: [
      'رقم الهاتف',
      'الهاتف',
      'رقم الجوال',
      'الجوال',
      'هاتف',
      'واتساب',
      'phone_raw',
      'phone',
      'mobile',
      'whatsapp',
      'tel',
    ],
  },
  {
    key: 'address_text',
    labelAr: 'العنوان (اختياري)',
    required: false,
    isMasterPrimary: true,
    aliases: ['العنوان', 'عنوان', 'الموقع', 'المدينة', 'المنطقة', 'address_text', 'address'],
  },
  {
    key: 'credit_limit',
    labelAr: 'حد الائتمان',
    required: false,
    isMasterPrimary: true,
    aliases: [
      'حد الائتمان',
      'سقف الائتمان',
      'الحد الائتماني',
      'السقف',
      'credit_limit',
      'limit',
    ],
  },
  {
    key: 'opening_balance',
    labelAr: 'الرصيد الافتتاحي / المستحق',
    required: true,
    isMasterPrimary: true,
    aliases: [
      'الرصيد الافتتاحي',
      'رصيد افتتاحي',
      'الرصيد الحالي',
      'الرصيد المستحق',
      'الرصيد',
      'الذمة',
      'المديونية',
      'opening_balance',
      'current_receivable',
      'receivable',
      'balance',
      'overdue',
    ],
  },
  {
    key: 'customer_code',
    labelAr: 'رمز العميل (يُولد تلقائياً عند الغياب)',
    required: false,
    isMasterPrimary: false,
    aliases: ['customer_code', 'code', 'رمز العميل', 'كود العميل', 'الكود', 'الرمز', 'رقم الحساب'],
  },
  {
    key: 'currency',
    labelAr: 'العملة (افتراضي للدفعة)',
    required: false,
    isMasterPrimary: false,
    aliases: ['currency_code', 'currency', 'curr', 'العملة', 'عملة'],
  },
  {
    key: 'sector',
    labelAr: 'القطاع (اختياري)',
    required: false,
    isMasterPrimary: false,
    aliases: ['sector', 'category', 'القطاع', 'النشاط', 'التصنيف'],
  },
  {
    key: 'days_past_due',
    labelAr: 'أيام التأخير (اختياري)',
    required: false,
    isMasterPrimary: false,
    aliases: ['days_past_due', 'dpd', 'أيام التأخير', 'ايام التأخير', 'عمر الدين'],
  },
  {
    key: 'risk_tier',
    labelAr: 'فئة المخاطر (UNCLASSIFIED افتراضياً)',
    required: false,
    isMasterPrimary: false,
    aliases: ['risk_tier', 'tier', 'الفئة', 'فئة المخاطر', 'التقييم'],
  },
];

export interface ParsedSpreadsheet {
  headers: string[];
  rows: Record<string, unknown>[];
  fileName: string;
  detectedSchema: 'MASTER_AR' | 'LEGACY_EN' | 'CUSTOM';
}

export interface NormalizedImportRow {
  rowIndex: number;
  customer_code: string;
  is_derived_code: boolean;
  customer_name_ar: string;
  customer_name_en: string | null;
  sector: string;
  phone_raw: string | null;
  phone_normalized: string | null;
  is_phone_missing: boolean;
  address_text: string | null;
  currency: CurrencyCode;
  is_derived_currency: boolean;
  credit_limit: number;
  opening_balance: number; // SIGNED: preserves positive, zero, and negative!
  balance_side: BalanceSide;
  days_past_due: number | null; // null until aging/invoice dates attached
  risk_tier: RiskTier; // UNCLASSIFIED by default for raw master opening balances
  is_aging_classified: boolean;
  issues: string[]; // blocking errors only
  warnings: string[]; // non-blocking review flags
  isDuplicateCode: boolean;
  isDuplicateName: boolean;
}

export interface ImportQualityReport {
  totalRows: number;
  validRows: number;
  blockedRows: number;
  nonZeroCount: number;
  positiveCount: number;
  negativeCount: number;
  zeroCount: number;
  positiveSum: number;
  negativeSum: number;
  netSum: number;
  missingPhoneCount: number;
  duplicateCodeCount: number;
  duplicateNameCount: number;
  autoCodeCount: number;
  unclassifiedCount: number;
}

function cleanHeaderKey(key: string): string {
  return key.replace(/^\uFEFF/, '').replace(/\s+/g, ' ').trim();
}

export async function parseCustomerSpreadsheet(file: File): Promise<ParsedSpreadsheet> {
  const isCsv = /\.csv$/i.test(file.name);
  let workbook: XLSX.WorkBook;

  if (isCsv) {
    // Decode as UTF-8 explicitly so Arabic headers never suffer mojibake in Excel-saved CSVs
    const rawBuffer = await file.arrayBuffer();
    const decoder = new TextDecoder('utf-8');
    const text = decoder.decode(rawBuffer).replace(/^\uFEFF/, '');
    workbook = XLSX.read(text, { type: 'string', raw: true });
  } else {
    const buffer = await file.arrayBuffer();
    workbook = XLSX.read(buffer, { type: 'array' });
  }

  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error('الملف لا يحتوي على أي ورقة بيانات');
  }

  const sheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: false,
  });

  if (!rawRows.length) {
    throw new Error('الملف فارغ أو لا يحتوي على صفوف بيانات صالحة');
  }

  // Clean BOM/whitespace from header keys across all rows
  const cleanedRows = rawRows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) {
      out[cleanHeaderKey(k)] = v;
    }
    return out;
  });

  const headers = Object.keys(cleanedRows[0]);
  const hasMasterAr = headers.some(
    (h) => h.includes('الاسم بالعربي') || h.includes('الرصيد الافتتاحي'),
  );
  const hasLegacyEn = headers.some(
    (h) => h === 'customer_code' || h === 'current_receivable',
  );

  return {
    headers,
    rows: cleanedRows,
    fileName: file.name,
    detectedSchema: hasMasterAr ? 'MASTER_AR' : hasLegacyEn ? 'LEGACY_EN' : 'CUSTOM',
  };
}

export function autoDetectColumnMapping(
  headers: string[],
): Record<ImportFieldKey, string> {
  const mapping = {} as Record<ImportFieldKey, string>;
  const normalizedHeaders = headers.map((h) => cleanHeaderKey(h).toLowerCase());

  for (const field of IMPORT_FIELDS) {
    let matched = '';
    // First pass: exact match
    for (const alias of field.aliases) {
      const idx = normalizedHeaders.findIndex((h) => h === alias.toLowerCase());
      if (idx !== -1) {
        matched = headers[idx];
        break;
      }
    }
    // Second pass: substring match if no exact hit
    if (!matched) {
      for (const alias of field.aliases) {
        const idx = normalizedHeaders.findIndex((h) => h.includes(alias.toLowerCase()));
        if (idx !== -1) {
          matched = headers[idx];
          break;
        }
      }
    }
    mapping[field.key] = matched;
  }
  return mapping;
}

function normalizeCurrency(raw: unknown, defaultCurrency: CurrencyCode): {
  currency: CurrencyCode;
  isDerived: boolean;
} {
  const v = String(raw ?? '').trim().toUpperCase();
  if (!v) return { currency: defaultCurrency, isDerived: true };
  if (v.includes('SAR') || v.includes('سعود') || v.includes('ر.س')) {
    return { currency: 'SAR', isDerived: false };
  }
  if (v.includes('USD') || v.includes('$') || v.includes('دولار')) {
    return { currency: 'USD', isDerived: false };
  }
  if (v.includes('YER') || v.includes('يمن') || v.includes('ر.ي')) {
    return { currency: 'YER', isDerived: false };
  }
  return { currency: defaultCurrency, isDerived: true };
}

function deriveRiskTier(raw: unknown, daysPastDue: number | null): {
  tier: RiskTier;
  isClassified: boolean;
} {
  const v = String(raw ?? '').trim().toUpperCase();
  if (v === 'A' || v === 'B' || v === 'C' || v === 'D') {
    return { tier: v, isClassified: true };
  }
  if (v === 'UNCLASSIFIED' || v === 'غير مصنف') {
    return { tier: 'UNCLASSIFIED', isClassified: false };
  }
  // Only classify from aging days when explicit invoice/aging days exist
  if (daysPastDue !== null && Number.isFinite(daysPastDue)) {
    if (daysPastDue <= 30) return { tier: 'A', isClassified: true };
    if (daysPastDue <= 75) return { tier: 'B', isClassified: true };
    if (daysPastDue <= 120) return { tier: 'C', isClassified: true };
    return { tier: 'D', isClassified: true };
  }
  // Never force A/B/C/D on raw opening balances!
  return { tier: 'UNCLASSIFIED', isClassified: false };
}

export function normalizeImportRows(
  rows: Record<string, unknown>[],
  mapping: Record<ImportFieldKey, string>,
  defaultCurrency: CurrencyCode = 'YER',
): NormalizedImportRow[] {
  const seenCodes = new Set<string>();
  const seenNames = new Set<string>();
  let autoCodeCounter = 1;

  return rows.map((row, idx) => {
    const getVal = (key: ImportFieldKey) => (mapping[key] ? row[mapping[key]] : '');

    const rawNameAr = String(getVal('customer_name_ar') ?? '').trim();
    const rawNameEn = String(getVal('customer_name_en') ?? '').trim();
    const customerNameEn = rawNameEn ? rawNameEn : null;

    const rawAddress = String(getVal('address_text') ?? '').trim();
    const addressText = rawAddress ? rawAddress : null;

    const rawSector = String(getVal('sector') ?? '').trim();
    const sector = rawSector || 'عملاء ميدو كلاود';

    const phoneRes = normalizeCustomerPhone(getVal('phone_raw'));

    const rawCode = String(getVal('customer_code') ?? '').trim().toUpperCase();
    const isDerivedCode = !rawCode;
    const customerCode = isDerivedCode
      ? `MEDO-AR-${String(autoCodeCounter++).padStart(4, '0')}`
      : rawCode;

    const { currency, isDerived: isDerivedCurrency } = normalizeCurrency(
      getVal('currency'),
      defaultCurrency,
    );

    // Credit limit defaults to 0 when master is 0 or blank
    const creditLimitRaw = getVal('credit_limit');
    const parsedCreditLimit = parseSanitizedNumber(creditLimitRaw, 0);
    const creditLimit = Number.isFinite(parsedCreditLimit) && parsedCreditLimit >= 0 ? parsedCreditLimit : 0;

    // Opening balance preserves exact sign (+ DEBIT_AR, - CREDIT_ADVANCE, 0 ZERO)
    const openingRaw = getVal('opening_balance');
    const openingBalance = Math.round(parseSanitizedNumber(openingRaw, 0) * 100) / 100;
    const balanceSide: BalanceSide =
      openingBalance > 0 ? 'DEBIT_AR' : openingBalance < 0 ? 'CREDIT_ADVANCE' : 'ZERO';

    // Aging / risk_tier remain UNCLASSIFIED when no invoice/aging date column is provided
    const rawDaysStr = String(getVal('days_past_due') ?? '').trim();
    const daysPastDue = rawDaysStr !== '' ? Math.max(0, Math.round(parseSanitizedNumber(rawDaysStr, 0))) : null;
    const { tier: riskTier, isClassified: isAgingClassified } = deriveRiskTier(
      getVal('risk_tier'),
      daysPastDue,
    );

    const issues: string[] = [];
    const warnings: string[] = [];

    if (!rawNameAr) {
      issues.push('الاسم بالعربي مفقود');
    }

    let isDuplicateCode = false;
    if (seenCodes.has(customerCode)) {
      isDuplicateCode = true;
      issues.push('رمز العميل مكرر داخل الملف');
    } else {
      seenCodes.add(customerCode);
    }

    let isDuplicateName = false;
    const normName = rawNameAr.replace(/\s+/g, ' ').toLowerCase();
    if (normName) {
      if (seenNames.has(normName)) {
        isDuplicateName = true;
        warnings.push('اسم عميل مكرر (يُحتفظ به للمراجعة)');
      } else {
        seenNames.add(normName);
      }
    }

    if (balanceSide === 'CREDIT_ADVANCE') {
      warnings.push('رصيد دائن / سلفة — يُعزل في تبويب المراجعة');
    }
    if (phoneRes.isMissing) {
      warnings.push('رقم الهاتف مفقود');
    }
    if (!isAgingClassified) {
      warnings.push('غير مصنف عمرياً');
    }

    return {
      rowIndex: idx + 1,
      customer_code: customerCode,
      is_derived_code: isDerivedCode,
      customer_name_ar: rawNameAr,
      customer_name_en: customerNameEn,
      sector,
      phone_raw: phoneRes.phoneRaw || null,
      phone_normalized: phoneRes.phoneNormalized || null,
      is_phone_missing: phoneRes.isMissing,
      address_text: addressText,
      currency,
      is_derived_currency: isDerivedCurrency,
      credit_limit: creditLimit,
      opening_balance: openingBalance,
      balance_side: balanceSide,
      days_past_due: daysPastDue,
      risk_tier: riskTier,
      is_aging_classified: isAgingClassified,
      issues,
      warnings,
      isDuplicateCode,
      isDuplicateName,
    };
  });
}

export function computeImportQualityReport(rows: NormalizedImportRow[]): ImportQualityReport {
  let validRows = 0;
  let blockedRows = 0;
  let nonZeroCount = 0;
  let positiveCount = 0;
  let negativeCount = 0;
  let zeroCount = 0;
  let positiveSum = 0;
  let negativeSum = 0;
  let missingPhoneCount = 0;
  let duplicateCodeCount = 0;
  let duplicateNameCount = 0;
  let autoCodeCount = 0;
  let unclassifiedCount = 0;

  for (const r of rows) {
    if (r.issues.length === 0) validRows += 1;
    else blockedRows += 1;

    if (r.opening_balance > 0) {
      positiveCount += 1;
      nonZeroCount += 1;
      positiveSum += r.opening_balance;
    } else if (r.opening_balance < 0) {
      negativeCount += 1;
      nonZeroCount += 1;
      negativeSum += r.opening_balance;
    } else {
      zeroCount += 1;
    }

    if (r.is_phone_missing) missingPhoneCount += 1;
    if (r.isDuplicateCode) duplicateCodeCount += 1;
    if (r.isDuplicateName) duplicateNameCount += 1;
    if (r.is_derived_code) autoCodeCount += 1;
    if (!r.is_aging_classified) unclassifiedCount += 1;
  }

  // Round using exact cents arithmetic to avoid floating-point drift on 1,335+ rows
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const posR = round2(positiveSum);
  const negR = round2(negativeSum);

  return {
    totalRows: rows.length,
    validRows,
    blockedRows,
    nonZeroCount,
    positiveCount,
    negativeCount,
    zeroCount,
    positiveSum: posR,
    negativeSum: negR,
    netSum: round2(posR + negR),
    missingPhoneCount,
    duplicateCodeCount,
    duplicateNameCount,
    autoCodeCount,
    unclassifiedCount,
  };
}

/**
 * Generates an Arabic-first Master template matching customers_medo_13_12_2026.csv headers
 * (UTF-8 with BOM on CSV export so Excel/LibreOffice render Arabic headers cleanly).
 */
export function buildMasterTemplateRows(): Record<string, string>[] {
  return [
    {
      'الاسم بالعربي': 'مؤسسة الفجر للتجارة العامة',
      'الاسم بالانجليزي': 'Al-Fajr Trading Est.',
      'رقم الهاتف': '771234567',
      'العنوان': 'صنعاء - شارع الستين',
      'حد الائتمان': '5000000',
      'الرصيد الافتتاحي': '1250450.50',
    },
    {
      'الاسم بالعربي': 'شركة النخيل للمواد الغذائية',
      'الاسم بالانجليزي': '',
      'رقم الهاتف': '+967 77 234 5678',
      'العنوان': 'عدن - المنصورة',
      'حد الائتمان': '0',
      'الرصيد الافتتاحي': '480000.00',
    },
    {
      'الاسم بالعربي': 'عميل دفعة مقدمة تجريبي',
      'الاسم بالانجليزي': '',
      'رقم الهاتف': '',
      'العنوان': '',
      'حد الائتمان': '0',
      'الرصيد الافتتاحي': '-125000.00',
    },
    {
      'الاسم بالعربي': 'محلات السلام (رصيد صفري)',
      'الاسم بالانجليزي': '',
      'رقم الهاتف': '0734567890',
      'العنوان': 'تعز - الحوبان',
      'حد الائتمان': '1000000',
      'الرصيد الافتتاحي': '0',
    },
  ];
}

/**
 * Legacy multi-currency EN template (medo_ar_template_55.csv compatibility).
 */
export function buildSampleBatchRows(count = 55): Record<string, string>[] {
  const sectors = [
    'مواد غذائية وجملة',
    'مقاولات ومواد بناء',
    'زراعة ومحاصيل',
    'طاقة شمسية وإلكترونيات',
    'نقل ولوجستيات',
    'أدوية ومستلزمات طبية',
  ];
  const prefixes = ['مؤسسة', 'شركة', 'مجموعة', 'مخازن', 'مركز', 'أسواق'];
  const names = [
    'الوفاء',
    'المنار',
    'الأمل',
    'الخليج',
    'العروبة',
    'النهضة',
    'البركة',
    'السلام',
    'الحكمة',
    'الريادة',
    'النجاح',
    'المتحدة',
  ];
  const currencies: CurrencyCode[] = ['YER', 'SAR', 'USD'];
  const tiers: RiskTier[] = ['A', 'B', 'C', 'D'];

  return Array.from({ length: count }, (_, i) => {
    const idx = i + 1;
    const curr = currencies[i % currencies.length];
    const base = curr === 'YER' ? 1_200_000 : curr === 'SAR' ? 18_000 : 5_500;
    const receivable = base + (i % 9) * (curr === 'YER' ? 420_000 : curr === 'SAR' ? 4_500 : 1_400);
    const limit = Math.round(receivable * (i % 3 === 0 ? 0.8 : 1.25));
    const dpd = 15 + ((i * 11) % 165);
    return {
      customer_code: `IMP-${String(idx).padStart(4, '0')}`,
      customer_name: `${prefixes[i % prefixes.length]} ${names[i % names.length]} رقم ${idx}`,
      sector: sectors[i % sectors.length],
      phone: `967771${String(100000 + idx).slice(-6)}`,
      currency: curr,
      credit_limit: limit.toLocaleString('en-US'),
      current_receivable: receivable.toLocaleString('en-US'),
      days_past_due: String(dpd),
      risk_tier: tiers[dpd <= 30 ? 0 : dpd <= 75 ? 1 : dpd <= 120 ? 2 : 3],
    };
  });
}

function escapeCsvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Exports rows as UTF-8 CSV **with BOM (\uFEFF)** so Excel and LibreOffice
 * open Arabic headers and content cleanly with zero mojibake.
 */
export function downloadUtf8BomCsv(
  rows: Record<string, unknown>[],
  filename: string,
): void {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => headers.map((h) => escapeCsvCell(r[h])).join(',')),
  ];
  const csvWithBom = `\uFEFF${lines.join('\r\n')}`;
  const blob = new Blob([csvWithBom], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadMasterTemplateCsv(): void {
  downloadUtf8BomCsv(buildMasterTemplateRows(), 'customers_medo_master_template.csv');
}

export function downloadTemplateFile(format: 'xlsx' | 'csv', rowCount = 55): void {
  const rows = buildSampleBatchRows(rowCount);
  if (format === 'csv') {
    downloadUtf8BomCsv(rows, `medo_ar_template_${rowCount}.csv`);
    return;
  }
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'customers_ar');
  XLSX.writeFile(wb, `medo_ar_template_${rowCount}.xlsx`, { bookType: 'xlsx' });
}

export function triggerJsonDownload(jsonContent: string, filename: string): void {
  const blob = new Blob([`\uFEFF${jsonContent}`], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
