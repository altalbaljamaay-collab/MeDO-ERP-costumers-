import * as XLSX from 'xlsx';
import type { CurrencyCode, RiskTier } from '../types/erp';
import { parseSanitizedNumber } from './currency';

export type ImportFieldKey =
  | 'customer_code'
  | 'customer_name'
  | 'sector'
  | 'phone'
  | 'currency'
  | 'credit_limit'
  | 'current_receivable'
  | 'days_past_due'
  | 'risk_tier';

export interface ImportFieldMeta {
  key: ImportFieldKey;
  labelAr: string;
  required: boolean;
  aliases: string[];
}

export const IMPORT_FIELDS: ImportFieldMeta[] = [
  {
    key: 'customer_code',
    labelAr: 'رمز العميل',
    required: true,
    aliases: ['customer_code', 'code', 'رمز العميل', 'كود العميل', 'الكود', 'الرمز', 'رقم الحساب'],
  },
  {
    key: 'customer_name',
    labelAr: 'اسم العميل',
    required: true,
    aliases: ['customer_name', 'name', 'اسم العميل', 'العميل', 'الاسم', 'الشركة', 'المؤسسة'],
  },
  {
    key: 'sector',
    labelAr: 'القطاع',
    required: false,
    aliases: ['sector', 'category', 'القطاع', 'النشاط', 'التصنيف'],
  },
  {
    key: 'phone',
    labelAr: 'رقم الهاتف / واتساب',
    required: false,
    aliases: ['phone', 'mobile', 'whatsapp', 'الهاتف', 'الجوال', 'رقم الجوال', 'واتساب', 'التلفون'],
  },
  {
    key: 'currency',
    labelAr: 'العملة',
    required: false,
    aliases: ['currency', 'curr', 'العملة', 'عملة'],
  },
  {
    key: 'credit_limit',
    labelAr: 'سقف الائتمان',
    required: false,
    aliases: ['credit_limit', 'limit', 'سقف الائتمان', 'الحد الائتماني', 'السقف'],
  },
  {
    key: 'current_receivable',
    labelAr: 'الرصيد المستحق',
    required: true,
    aliases: [
      'current_receivable',
      'receivable',
      'balance',
      'overdue',
      'الرصيد',
      'الذمة',
      'الرصيد المستحق',
      'المديونية',
      'المتأخرات',
    ],
  },
  {
    key: 'days_past_due',
    labelAr: 'أيام التأخير',
    required: false,
    aliases: ['days_past_due', 'dpd', 'days', 'أيام التأخير', 'ايام التأخير', 'عمر الدين'],
  },
  {
    key: 'risk_tier',
    labelAr: 'فئة المخاطر (A/B/C/D)',
    required: false,
    aliases: ['risk_tier', 'tier', 'الفئة', 'فئة المخاطر', 'التقييم'],
  },
];

export interface ParsedSpreadsheet {
  headers: string[];
  rows: Record<string, unknown>[];
  fileName: string;
}

export interface NormalizedImportRow {
  rowIndex: number;
  customer_code: string;
  customer_name: string;
  sector: string;
  phone: string;
  currency: CurrencyCode;
  credit_limit: number;
  current_receivable: number;
  days_past_due: number;
  risk_tier: RiskTier;
  issues: string[];
  isDuplicate: boolean;
}

export async function parseCustomerSpreadsheet(file: File): Promise<ParsedSpreadsheet> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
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

  const headers = Object.keys(rawRows[0]);
  return {
    headers,
    rows: rawRows,
    fileName: file.name,
  };
}

export function autoDetectColumnMapping(
  headers: string[],
): Record<ImportFieldKey, string> {
  const mapping = {} as Record<ImportFieldKey, string>;
  const normalizedHeaders = headers.map((h) => h.trim().toLowerCase());

  for (const field of IMPORT_FIELDS) {
    let matched = '';
    for (const alias of field.aliases) {
      const idx = normalizedHeaders.findIndex(
        (h) => h === alias.toLowerCase() || h.includes(alias.toLowerCase()),
      );
      if (idx !== -1) {
        matched = headers[idx];
        break;
      }
    }
    mapping[field.key] = matched;
  }
  return mapping;
}

function normalizeCurrency(raw: unknown): CurrencyCode {
  const v = String(raw || '').trim().toUpperCase();
  if (v.includes('SAR') || v.includes('سعود') || v.includes('ر.س')) return 'SAR';
  if (v.includes('USD') || v.includes('$') || v.includes('دولار')) return 'USD';
  return 'YER';
}

function inferRiskTier(raw: unknown, daysPastDue: number): RiskTier {
  const v = String(raw || '').trim().toUpperCase();
  if (v === 'A' || v === 'B' || v === 'C' || v === 'D') return v;
  if (daysPastDue <= 30) return 'A';
  if (daysPastDue <= 75) return 'B';
  if (daysPastDue <= 120) return 'C';
  return 'D';
}

export function normalizeImportRows(
  rows: Record<string, unknown>[],
  mapping: Record<ImportFieldKey, string>,
): NormalizedImportRow[] {
  const seenCodes = new Set<string>();

  return rows.map((row, idx) => {
    const getVal = (key: ImportFieldKey) => (mapping[key] ? row[mapping[key]] : '');
    const code = String(getVal('customer_code') || '').trim().toUpperCase();
    const name = String(getVal('customer_name') || '').trim();
    const sector = String(getVal('sector') || 'تجارة عامة').trim() || 'تجارة عامة';
    const phone = String(getVal('phone') || '').replace(/[^\d+]/g, '');
    const currency = normalizeCurrency(getVal('currency'));
    const creditLimit = parseSanitizedNumber(getVal('credit_limit'), 0);
    const receivable = parseSanitizedNumber(getVal('current_receivable'), 0);
    const daysPastDue = Math.max(0, Math.round(parseSanitizedNumber(getVal('days_past_due'), 30)));
    const riskTier = inferRiskTier(getVal('risk_tier'), daysPastDue);

    const issues: string[] = [];
    if (!code) issues.push('رمز العميل مفقود');
    if (!name) issues.push('اسم العميل مفقود');
    if (receivable < 0) issues.push('رصيد سالب غير مقبول');
    if (creditLimit < 0) issues.push('سقف ائتمان سالب غير مقبول');

    let isDuplicate = false;
    if (code) {
      if (seenCodes.has(code)) {
        isDuplicate = true;
        issues.push('رمز مكرر داخل الملف (سيتم التخطي)');
      } else {
        seenCodes.add(code);
      }
    }

    return {
      rowIndex: idx + 1,
      customer_code: code,
      customer_name: name,
      sector,
      phone,
      currency,
      credit_limit: creditLimit,
      current_receivable: receivable,
      days_past_due: daysPastDue,
      risk_tier: riskTier,
      issues,
      isDuplicate,
    };
  });
}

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

export function downloadTemplateFile(format: 'xlsx' | 'csv', rowCount = 55): void {
  const rows = buildSampleBatchRows(rowCount);
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'customers_ar');
  if (format === 'csv') {
    XLSX.writeFile(wb, `medo_ar_template_${rowCount}.csv`, { bookType: 'csv' });
  } else {
    XLSX.writeFile(wb, `medo_ar_template_${rowCount}.xlsx`, { bookType: 'xlsx' });
  }
}

export function triggerJsonDownload(jsonContent: string, filename: string): void {
  const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
