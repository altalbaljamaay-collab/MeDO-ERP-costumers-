import type { CurrencyCode } from '../types/erp';

/**
 * Auditable reference exchange rates converting foreign currency to YER base.
 * Every posted ledger line stores the exact exchange_rate used at posting time.
 */
export const DEFAULT_FX_RATES_TO_YER: Record<CurrencyCode, number> = {
  YER: 1,
  SAR: 141.5,
  USD: 530.0,
};

export const CURRENCY_META: Record<
  CurrencyCode,
  { code: CurrencyCode; labelAr: string; symbol: string }
> = {
  YER: { code: 'YER', labelAr: 'ريال يمني', symbol: 'ر.ي' },
  SAR: { code: 'SAR', labelAr: 'ريال سعودي', symbol: 'ر.س' },
  USD: { code: 'USD', labelAr: 'دولار أمريكي', symbol: '$' },
};

const ARABIC_INDIC_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
  '٫': '.',
  '٬': ',',
  '،': ',',
};

/**
 * Converts Arabic-Indic / Eastern digits to Western digits and strips
 * thousands separators, currency symbols, and whitespace before numeric parsing.
 */
export function sanitizeNumericString(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  let str = String(raw).trim();
  // Detect accounting parentheses negative format: (1,234.50)
  const isParenNegative = /^\(.*\)$/.test(str);
  if (isParenNegative) {
    str = str.slice(1, -1).trim();
  }
  // Convert Arabic-Indic digits & separators and Unicode minus signs
  str = str
    .replace(/[٠-٩۰-۹٫٬،]/g, (ch) => ARABIC_INDIC_MAP[ch] ?? ch)
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/[\u200E\u200F\u202A-\u202E\u061C\uFEFF]/g, '');
  // Handle trailing minus sign (common in RTL accounting exports)
  let isNegative = isParenNegative;
  if (str.endsWith('-')) {
    isNegative = true;
    str = str.slice(0, -1);
  } else if (str.startsWith('-')) {
    isNegative = true;
    str = str.slice(1);
  }
  // Remove common currency text markers
  str = str.replace(/ر\.?ي|ر\.?س|ريال|دولار|دائن|مدين|YER|SAR|USD|\$/gi, '');
  str = str.replace(/\s+/g, '');
  // Treat commas as thousands separators when dot also exists or comma followed by 3 digits
  if (str.includes('.') && str.includes(',')) {
    str = str.replace(/,/g, '');
  } else if (/,\d{3}(\D|$)/.test(str)) {
    str = str.replace(/,/g, '');
  } else {
    str = str.replace(/,/g, '.');
  }
  return isNegative && str ? `-${str}` : str;
}

export function parseSanitizedNumber(raw: unknown, fallback = 0): number {
  const cleaned = sanitizeNumericString(raw);
  if (!cleaned) return fallback;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : fallback;
}

export function formatMoney(amount: number, currency: CurrencyCode, compact = false): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const symbol = CURRENCY_META[currency]?.symbol ?? currency;
  const formatted = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: currency === 'YER' ? 0 : 2,
    minimumFractionDigits: currency === 'YER' ? 0 : compact ? 0 : 2,
    notation: compact && Math.abs(safe) >= 1_000_000 ? 'compact' : 'standard',
  }).format(safe);
  return `${formatted} ${symbol}`;
}

export function convertToBaseYer(amount: number, currency: CurrencyCode, rate?: number): number {
  const fx = rate && rate > 0 ? rate : DEFAULT_FX_RATES_TO_YER[currency];
  return Math.round(amount * fx * 100) / 100;
}

export function formatDateAr(iso: string | null | undefined): string {
  if (!iso) return 'غير محدد';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('ar-YE', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(d);
}
