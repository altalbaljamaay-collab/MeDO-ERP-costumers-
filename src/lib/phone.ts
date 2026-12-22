import { sanitizeNumericString } from './currency';

export interface NormalizedPhoneResult {
  phoneRaw: string;
  phoneNormalized: string; // e.g. "967771234567" or "" when missing/invalid
  isMissing: boolean;
  isValid: boolean;
}

/**
 * Normalizes Yemeni (+967 / 967 / 00967 / local 9-digit starting with 7 or 07 / landline)
 * and general international phone numbers. Strips spaces, dashes, parens, and Arabic digits.
 */
export function normalizeCustomerPhone(raw: unknown): NormalizedPhoneResult {
  const phoneRaw = raw === null || raw === undefined ? '' : String(raw).trim();
  if (!phoneRaw || /^[-—_./0]+$/.test(phoneRaw) || phoneRaw.toLowerCase() === 'null') {
    return { phoneRaw: '', phoneNormalized: '', isMissing: true, isValid: false };
  }

  // Convert Arabic-Indic digits first, keep only digits & leading '+'
  const converted = sanitizeNumericString(phoneRaw).replace(/[^\d+]/g, '');
  let digits = converted.replace(/\D/g, '');

  if (!digits || digits.length < 7) {
    return { phoneRaw, phoneNormalized: '', isMissing: true, isValid: false };
  }

  // Strip international prefix 00
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  // Yemeni mobile normalization:
  // - Already 967 + 9 digits (total 12)
  // - Local 10 digits starting with 07 -> 9677...
  // - Local 9 digits starting with 7 -> 9677...
  // - Local landline 8 digits starting with 0 (e.g. 01xxxxxx) -> 9671xxxxxx
  if (digits.startsWith('967') && digits.length >= 11 && digits.length <= 12) {
    return { phoneRaw, phoneNormalized: digits, isMissing: false, isValid: true };
  }
  if (digits.startsWith('07') && digits.length === 10) {
    return { phoneRaw, phoneNormalized: `967${digits.slice(1)}`, isMissing: false, isValid: true };
  }
  if (digits.startsWith('7') && digits.length === 9) {
    return { phoneRaw, phoneNormalized: `967${digits}`, isMissing: false, isValid: true };
  }
  if (digits.startsWith('0') && digits.length >= 8 && digits.length <= 9) {
    return { phoneRaw, phoneNormalized: `967${digits.slice(1)}`, isMissing: false, isValid: true };
  }
  // Saudi/Gulf mobile (05xxxxxxxx -> 9665xxxxxxxx)
  if (digits.startsWith('05') && digits.length === 10) {
    return { phoneRaw, phoneNormalized: `966${digits.slice(1)}`, isMissing: false, isValid: true };
  }
  if (digits.startsWith('966') && digits.length === 12) {
    return { phoneRaw, phoneNormalized: digits, isMissing: false, isValid: true };
  }

  return {
    phoneRaw,
    phoneNormalized: digits,
    isMissing: false,
    isValid: digits.length >= 8 && digits.length <= 15,
  };
}
