import type {
  Account,
  Branch,
  Customer,
  CustomerGroup,
  InventoryItem,
  ItemExtraUnit,
  JournalEntry,
  OpeningBalanceRecord,
  ProductLedgerEntry,
  Region,
  SmartNumberingConfig,
  Supplier,
} from '../types/accounting';
import { cleanDisplayArabicText, normalizeArabicText } from './erpHelpers';
import { buildJournalEntryFromOpeningBalance, type JournalActor } from './journalEngine';
import { generateNextGroupCode, generateNextSmartCode } from './rbacNumbering';
import { stampSyncMetadata } from './cloudSyncService';

export interface RawCustomerImportRow {
  explicitCode?: string;
  name: string;
  phone: string;
  regionName: string;
  groupName: string;
  openingBalance: number;
  notes: string;
}

export interface RawSupplierImportRow {
  explicitCode?: string;
  name: string;
  phone: string;
  city: string;
  openingBalance: number;
  notes: string;
}

export interface RawItemImportRow {
  explicitCode?: string;
  barcode: string;
  name: string;
  itemType: string;
  unit: string;
  activeIngredient?: string;
  costPrice: number;
  sellPrice: number;
  minSellPrice?: number;
  maxSellPrice?: number;
  openingQty: number;
  reorderLevel: number;
  expiryDate: string;
  secondaryUnitName?: string;
  secondaryPackFactor?: number;
  secondarySellPrice?: number;
  secondaryBarcode?: string;
}

export type ImportDuplicateStatus = 'unique' | 'duplicate_in_system' | 'duplicate_in_file';

export interface AnnotatedCustomerImportRow extends RawCustomerImportRow {
  rowNumber: number;
  duplicateStatus: ImportDuplicateStatus;
  duplicateReason?: string;
  matchedLabel?: string;
  warningMessage?: string;
  phoneWarning?: boolean;
  codeWarning?: boolean;
  willCreateGroup: boolean;
  willCreateRegion: boolean;
}

export interface AnnotatedSupplierImportRow extends RawSupplierImportRow {
  rowNumber: number;
  duplicateStatus: ImportDuplicateStatus;
  duplicateReason?: string;
  matchedLabel?: string;
  warningMessage?: string;
  phoneWarning?: boolean;
  codeWarning?: boolean;
}

export interface AnnotatedItemImportRow extends RawItemImportRow {
  rowNumber: number;
  duplicateStatus: ImportDuplicateStatus;
  duplicateReason?: string;
  matchedLabel?: string;
  willCreateGroup: boolean;
  willCreateUnit: boolean;
}

export function normalizeDigits(value: string): string {
  return (value || '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

export function normalizePhoneForDedupe(phone: string): string {
  let digits = normalizeDigits(phone).replace(/[^\d]/g, '');
  if (!digits || digits.length < 6) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  for (const cc of ['967', '966', '971', '968', '965', '962']) {
    if (digits.startsWith(cc) && digits.length >= cc.length + 7) {
      digits = digits.slice(cc.length);
      break;
    }
  }
  if (digits.startsWith('0') && digits.length >= 9) {
    digits = digits.slice(1);
  }
  return digits.length >= 6 ? digits : '';
}

export function normalizeCodeForDedupe(code: string | undefined): string {
  const cleaned = normalizeDigits(code || '').trim().toUpperCase();
  if (!cleaned || cleaned === '-' || cleaned === '—') return '';
  return cleaned;
}

export function parseExcelNumber(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : 0;
  }
  let s = String(raw ?? '').trim();
  if (!s) return 0;

  // Convert Arabic-Indic digits, Arabic thousands (٬), Arabic decimal (٫)
  s = normalizeDigits(s)
    .replace(/٬/g, '')
    .replace(/٫/g, '.')
    .replace(/[\u200e\u200f\u202a-\u202e\s]/g, '');

  // Detect accounting parentheses negative: (1,500.00)
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  // Detect trailing or leading minus
  if (s.endsWith('-') || s.endsWith('−')) {
    negative = true;
    s = s.slice(0, -1);
  }
  if (s.startsWith('-') || s.startsWith('−')) {
    negative = true;
    s = s.slice(1);
  }

  // Strip currency words/symbols (e.g. ر.ي., ر.س., USD, SAR, YER, $) BEFORE filtering digits/dots
  s = s
    .replace(/(ر\.?\s*ي\.?|ر\.?\s*س\.?|د\.?\s*أ\.?|ج\.?\s*م\.?|ريال|دولار|usd|sar|yer|aed|eur|\$)/gi, '')
    .replace(/[,،]/g, '');

  // Keep only digits and decimal dots
  s = s.replace(/[^\d.]/g, '');
  if (!s) return 0;

  // If multiple dots remain (e.g. European thousands '1.500.00' or stray punctuation), keep only the last dot as decimal
  const parts = s.split('.');
  if (parts.length > 2) {
    const dec = parts.pop()!;
    s = `${parts.join('')}.${dec}`;
  }

  const n = Number(s);
  if (!Number.isFinite(n)) return 0;
  return negative && n !== 0 ? -n : n;
}

export function parseExcelDateToIso(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '';

  // JS Date object
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getUTCFullYear();
    const m = String(raw.getUTCMonth() + 1).padStart(2, '0');
    const d = String(raw.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  // Excel serial number (e.g. 46934 -> 2028-06-30)
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 90000) {
    const utcMs = Math.round((raw - 25569) * 86400 * 1000);
    const dt = new Date(utcMs);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toISOString().slice(0, 10);
    }
  }

  const s = normalizeDigits(String(raw)).trim();
  if (!s || s === '-' || s === '—') return '';

  // Numeric string Excel serial
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const num = Number(s);
    if (num > 20000 && num < 90000) {
      const dt = new Date(Math.round((num - 25569) * 86400 * 1000));
      if (!Number.isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
    }
  }

  // YYYY-MM-DD or YYYY/MM/DD
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const da = Number(m[3]);
    if (y >= 1990 && y <= 2100 && mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
      return `${y}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) {
    const da = Number(m[1]);
    const mo = Number(m[2]);
    const y = Number(m[3]);
    if (y >= 1990 && y <= 2100 && mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
      return `${y}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
    }
  }

  // MM/YYYY (common expiry date on pesticide bottles -> last day of month)
  m = s.match(/^(\d{1,2})[-/.](\d{4})$/);
  if (m) {
    const mo = Number(m[1]);
    const y = Number(m[2]);
    if (y >= 1990 && y <= 2100 && mo >= 1 && mo <= 12) {
      const lastDay = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      return `${y}-${String(mo).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    }
  }

  return s;
}

export function normalizeExcelCellString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '';
    // Avoid scientific notation for barcodes/phone numbers (e.g. 6.281E+11 -> 628100001001)
    if (Number.isInteger(val)) return String(val);
    return String(val);
  }
  return cleanDisplayArabicText(String(val));
}

export function normalizeHeaderKey(key: string): string {
  return normalizeArabicText(normalizeDigits(key || '').replace(/[_\-–—()[\]:*#/]+/g, ' '))
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.startsWith('ال') ? w.slice(2) : w))
    .join(' ')
    .trim();
}

export function pickExcelCol(row: Record<string, unknown>, candidates: string[]): string {
  const keys = Object.keys(row);
  // First pass: exact normalized header matches across all candidates
  for (const cand of candidates) {
    const cNorm = normalizeHeaderKey(cand);
    if (!cNorm) continue;
    const exact = keys.find((k) => normalizeHeaderKey(k) === cNorm);
    if (exact !== undefined) {
      const val = normalizeExcelCellString(row[exact]);
      if (val !== '') return val;
    }
  }
  // Second pass: substring normalized header matches (skip very short ambiguous tokens <= 3 chars)
  for (const cand of candidates) {
    const cNorm = normalizeHeaderKey(cand);
    if (!cNorm || cNorm.length <= 3) continue;
    const matched = keys.find((k) => normalizeHeaderKey(k).includes(cNorm));
    if (matched !== undefined) {
      const val = normalizeExcelCellString(row[matched]);
      if (val !== '') return val;
    }
  }
  return '';
}

export function pickExcelColRaw(row: Record<string, unknown>, candidates: string[]): unknown {
  const keys = Object.keys(row);
  for (const cand of candidates) {
    const cNorm = normalizeHeaderKey(cand);
    if (!cNorm) continue;
    const exact = keys.find((k) => normalizeHeaderKey(k) === cNorm);
    if (exact !== undefined && row[exact] !== undefined && row[exact] !== null && String(row[exact]).trim() !== '') {
      return row[exact];
    }
  }
  for (const cand of candidates) {
    const cNorm = normalizeHeaderKey(cand);
    if (!cNorm || cNorm.length <= 3) continue;
    const matched = keys.find((k) => normalizeHeaderKey(k).includes(cNorm));
    if (matched !== undefined && row[matched] !== undefined && row[matched] !== null && String(row[matched]).trim() !== '') {
      return row[matched];
    }
  }
  return '';
}

export function detectExcelHeaderRowIndex(matrix: unknown[][], knownHeaders: string[]): number {
  const normHeaders = knownHeaders.map(normalizeHeaderKey).filter(Boolean);
  let bestIdx = 0;
  let bestScore = -1;
  const scanLimit = Math.min(12, matrix.length);
  for (let r = 0; r < scanLimit; r++) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;
    let score = 0;
    for (const cell of row) {
      const h = normalizeHeaderKey(String(cell ?? ''));
      if (!h) continue;
      if (normHeaders.some((nh) => h === nh)) score += 3;
      else if (normHeaders.some((nh) => nh.length > 3 && h.includes(nh))) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = r;
    }
  }
  return bestScore >= 2 ? bestIdx : 0;
}

export function decodeCsvBytes(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  // Strip UTF-8 BOM if present
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  // Try strict UTF-8 first; fall back to Arabic Windows-1256 (common Excel ANSI CSV export)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder('windows-1256').decode(bytes);
    } catch {
      return new TextDecoder('utf-8').decode(bytes);
    }
  }
}

function cleanImportCellForCheck(value: string | undefined): string {
  return normalizeDigits(String(value ?? ''))
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\u0640]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SUMMARY_KEYWORDS_RE =
  /(^|[\s\-–—_/\\:,(])(الاجمالي|الإجمالي|الأجمالي|اجمالي|إجمالي|أجمالي|المجموع|مجموع|ملخص|عدد\s*العملاء|عدد\s*الموردين|عدد\s*الاصناف|عدد\s*الأصناف|total|sub-?\s*total|grand\s*total|summary|balance\s*total)([\s\-–—_/\\:,)\d]|$)/i;

const COUNT_SUMMARY_NAME_RE =
  /^\d+\s*(عميل|عملاء|مورد|موردين|صنف|اصناف|أصناف|حساب|حسابات|سجل|سجلات|صف|صفوف|بند|بنود|customer|customers|supplier|suppliers|item|items)$/i;

const COUNT_SUMMARY_PHONE_RE =
  /^\d+\s*(رقم|ارقام|أرقام|هاتف|جوال|number|numbers|phone|phones)$/i;

const REPEATED_HEADER_RE =
  /^(اسم العميل|اسم المورد|اسم الصنف|customer name|supplier name|item name)$/i;

/**
 * يمنع استيراد صفوف المجاميع/الملخصات من ملفات Excel (مثل: "الإجمالي - مدين" أو كود "الإجمالي" مع "31 عميل" و"29 رقم")
 * أو صفوف العناوين المكررة أو الصفوف الفارغة بدون اسم صالح.
 */
export function isSummaryOrTotalImportRow(params: {
  name: string;
  explicitCode?: string;
  phone?: string;
  requireIdentity?: boolean;
}): boolean {
  const rawName = cleanImportCellForCheck(params.name);
  if (!rawName) return true;
  const rawCode = cleanImportCellForCheck(params.explicitCode);
  const rawPhone = cleanImportCellForCheck(params.phone);

  const normName = normalizeArabicText(rawName);
  const normCode = normalizeArabicText(rawCode);
  const normPhone = normalizeArabicText(rawPhone);

  if (
    SUMMARY_KEYWORDS_RE.test(rawName) ||
    SUMMARY_KEYWORDS_RE.test(normName) ||
    (rawCode && (SUMMARY_KEYWORDS_RE.test(rawCode) || SUMMARY_KEYWORDS_RE.test(normCode))) ||
    (rawPhone && (SUMMARY_KEYWORDS_RE.test(rawPhone) || SUMMARY_KEYWORDS_RE.test(normPhone)))
  ) {
    return true;
  }
  if (
    COUNT_SUMMARY_NAME_RE.test(rawName) ||
    COUNT_SUMMARY_NAME_RE.test(normName)
  ) {
    return true;
  }
  if (rawPhone && (COUNT_SUMMARY_PHONE_RE.test(rawPhone) || COUNT_SUMMARY_PHONE_RE.test(normPhone))) {
    return true;
  }
  if (REPEATED_HEADER_RE.test(rawName) || REPEATED_HEADER_RE.test(normName)) {
    return true;
  }
  const hasLetters = /[\u0600-\u06FFa-zA-Z]{2,}/.test(rawName);
  const hasAlphaNumCode = /[a-zA-Z][\u0600-\u06FFa-zA-Z0-9-]*\d/.test(rawName);
  if (!hasLetters && !hasAlphaNumCode) return true;
  if (params.requireIdentity) {
    const cleanCode = normalizeCodeForDedupe(rawCode);
    const cleanPhone = normalizePhoneForDedupe(rawPhone);
    if (!cleanCode && !cleanPhone) {
      // Allow legitimate customer names without phone/code, unless clearly a header/note/footer line
      if (/^(عميل|ملاحظة|تاريخ|تقرير|كشف|صفحة|فرع|المستخدم|الرصيد|مدين|دائن)\s*[:—\-–]/i.test(rawName)) {
        return true;
      }
    }
  }
  return false;
}

function makeBatchId(prefix: string, idx: number, nowToken: string): string {
  return `${prefix}-${nowToken}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
}

export function annotateCustomerImportRows(params: {
  rows: RawCustomerImportRow[];
  existingCustomers: Customer[];
  existingGroups: CustomerGroup[];
  existingRegions: Region[];
  branchId: string;
}): {
  rows: AnnotatedCustomerImportRow[];
  uniqueCount: number;
  duplicateSystemCount: number;
  duplicateFileCount: number;
  newGroupsToCreate: string[];
  newRegionsToCreate: string[];
} {
  const { rows, existingCustomers, existingGroups, existingRegions, branchId } = params;
  const branchCustomers = existingCustomers.filter((c) => c.branchId === branchId);
  const branchGroups = existingGroups.filter((g) => g.branchId === branchId);
  const branchRegions = existingRegions.filter((r) => r.branchId === branchId);

  const sysByName = new Map<string, Customer>();
  const sysByPhone = new Map<string, Customer>();
  const sysByCode = new Map<string, Customer>();
  for (const c of branchCustomers) {
    const nKey = normalizeArabicText(c.name);
    if (nKey && !sysByName.has(nKey)) sysByName.set(nKey, c);
    const pKey = normalizePhoneForDedupe(c.phone);
    if (pKey && !sysByPhone.has(pKey)) sysByPhone.set(pKey, c);
    const cKey = normalizeCodeForDedupe(c.code);
    if (cKey && !sysByCode.has(cKey)) sysByCode.set(cKey, c);
  }

  const existingGroupKeys = new Set(branchGroups.map((g) => normalizeArabicText(g.name)));
  const existingRegionKeys = new Set(branchRegions.map((r) => normalizeArabicText(r.name)));
  const queuedGroupKeys = new Set<string>();
  const queuedRegionKeys = new Set<string>();
  const newGroupsToCreate: string[] = [];
  const newRegionsToCreate: string[] = [];

  const seenNames = new Map<string, RawCustomerImportRow>();
  const seenPhones = new Map<string, RawCustomerImportRow>();
  const seenCodes = new Map<string, RawCustomerImportRow>();

  let uniqueCount = 0;
  let duplicateSystemCount = 0;
  let duplicateFileCount = 0;

  const annotated: AnnotatedCustomerImportRow[] = rows.map((r, idx) => {
    const nKey = normalizeArabicText(r.name);
    const pKey = normalizePhoneForDedupe(r.phone);
    const cKey = normalizeCodeForDedupe(r.explicitCode);

    let duplicateStatus: ImportDuplicateStatus = 'unique';
    let duplicateReason: string | undefined;
    let matchedLabel: string | undefined;
    const warnings: string[] = [];
    let phoneWarning = false;
    let codeWarning = false;

    const sysMatchName = nKey ? sysByName.get(nKey) : undefined;
    const sysMatchPhone = pKey ? sysByPhone.get(pKey) : undefined;
    const sysMatchCode = cKey ? sysByCode.get(cKey) : undefined;

    if (sysMatchName) {
      duplicateStatus = 'duplicate_in_system';
      matchedLabel = `${sysMatchName.name}${sysMatchName.code ? ` (${sysMatchName.code})` : ''}`;
      duplicateReason = 'مسجل مسبقاً في النظام (نفس الاسم)';
      duplicateSystemCount++;
    } else {
      const fileMatchName = nKey ? seenNames.get(nKey) : undefined;
      if (fileMatchName) {
        duplicateStatus = 'duplicate_in_file';
        matchedLabel = fileMatchName.name;
        duplicateReason = 'مكرر داخل ملف Excel (نفس الاسم)';
        duplicateFileCount++;
      } else {
        uniqueCount++;
        const fileMatchPhone = pKey ? seenPhones.get(pKey) : undefined;
        const fileMatchCode = cKey ? seenCodes.get(cKey) : undefined;
        if (sysMatchPhone) {
          phoneWarning = true;
          warnings.push(`الهاتف مشترك مع العميل «${sysMatchPhone.name}»`);
        } else if (fileMatchPhone) {
          phoneWarning = true;
          warnings.push(`الهاتف مشترك داخل الملف مع «${fileMatchPhone.name}»`);
        }
        if (sysMatchCode) {
          codeWarning = true;
          warnings.push(`الكود (${r.explicitCode}) مستخدم لـ «${sysMatchCode.name}» — سيُولَّد كود جديد تلقائياً`);
        } else if (fileMatchCode) {
          codeWarning = true;
          warnings.push(`الكود (${r.explicitCode}) مكرر بالملف — سيُولَّد كود جديد تلقائياً`);
        }
        if (nKey) seenNames.set(nKey, r);
        if (pKey && !seenPhones.has(pKey)) seenPhones.set(pKey, r);
        if (cKey && !seenCodes.has(cKey)) seenCodes.set(cKey, r);
      }
    }

    const gName = cleanDisplayArabicText(r.groupName);
    const gKey = normalizeArabicText(gName);
    const willCreateGroup = Boolean(gKey && !existingGroupKeys.has(gKey));
    if (willCreateGroup && !queuedGroupKeys.has(gKey)) {
      queuedGroupKeys.add(gKey);
      newGroupsToCreate.push(gName);
    }

    const regName = cleanDisplayArabicText(r.regionName);
    const regKey = normalizeArabicText(regName);
    const willCreateRegion = Boolean(regKey && !existingRegionKeys.has(regKey));
    if (willCreateRegion && !queuedRegionKeys.has(regKey)) {
      queuedRegionKeys.add(regKey);
      newRegionsToCreate.push(regName);
    }

    return {
      ...r,
      name: cleanDisplayArabicText(r.name),
      regionName: regName,
      groupName: gName,
      rowNumber: idx + 1,
      duplicateStatus,
      duplicateReason,
      matchedLabel,
      warningMessage: warnings.length > 0 ? warnings.join(' · ') : undefined,
      phoneWarning,
      codeWarning,
      willCreateGroup,
      willCreateRegion,
    };
  });

  return {
    rows: annotated,
    uniqueCount,
    duplicateSystemCount,
    duplicateFileCount,
    newGroupsToCreate,
    newRegionsToCreate,
  };
}

export function annotateSupplierImportRows(params: {
  rows: RawSupplierImportRow[];
  existingSuppliers: Supplier[];
  branchId: string;
}): {
  rows: AnnotatedSupplierImportRow[];
  uniqueCount: number;
  duplicateSystemCount: number;
  duplicateFileCount: number;
} {
  const { rows, existingSuppliers, branchId } = params;
  const branchSuppliers = existingSuppliers.filter((s) => s.branchId === branchId);

  const sysByName = new Map<string, Supplier>();
  const sysByPhone = new Map<string, Supplier>();
  const sysByCode = new Map<string, Supplier>();
  for (const s of branchSuppliers) {
    const nKey = normalizeArabicText(s.name);
    if (nKey && !sysByName.has(nKey)) sysByName.set(nKey, s);
    const pKey = normalizePhoneForDedupe(s.phone);
    if (pKey && !sysByPhone.has(pKey)) sysByPhone.set(pKey, s);
    const cKey = normalizeCodeForDedupe(s.code);
    if (cKey && !sysByCode.has(cKey)) sysByCode.set(cKey, s);
  }

  const seenNames = new Map<string, RawSupplierImportRow>();
  const seenPhones = new Map<string, RawSupplierImportRow>();
  const seenCodes = new Map<string, RawSupplierImportRow>();

  let uniqueCount = 0;
  let duplicateSystemCount = 0;
  let duplicateFileCount = 0;

  const annotated: AnnotatedSupplierImportRow[] = rows.map((r, idx) => {
    const nKey = normalizeArabicText(r.name);
    const pKey = normalizePhoneForDedupe(r.phone);
    const cKey = normalizeCodeForDedupe(r.explicitCode);

    let duplicateStatus: ImportDuplicateStatus = 'unique';
    let duplicateReason: string | undefined;
    let matchedLabel: string | undefined;
    const warnings: string[] = [];
    let phoneWarning = false;
    let codeWarning = false;

    const sysMatchName = nKey ? sysByName.get(nKey) : undefined;
    const sysMatchPhone = pKey ? sysByPhone.get(pKey) : undefined;
    const sysMatchCode = cKey ? sysByCode.get(cKey) : undefined;

    if (sysMatchName) {
      duplicateStatus = 'duplicate_in_system';
      matchedLabel = `${sysMatchName.name}${sysMatchName.code ? ` (${sysMatchName.code})` : ''}`;
      duplicateReason = 'مورد مسجل مسبقاً في النظام (نفس الاسم)';
      duplicateSystemCount++;
    } else {
      const fileMatchName = nKey ? seenNames.get(nKey) : undefined;
      if (fileMatchName) {
        duplicateStatus = 'duplicate_in_file';
        matchedLabel = fileMatchName.name;
        duplicateReason = 'مكرر داخل ملف Excel (نفس الاسم)';
        duplicateFileCount++;
      } else {
        uniqueCount++;
        const fileMatchPhone = pKey ? seenPhones.get(pKey) : undefined;
        const fileMatchCode = cKey ? seenCodes.get(cKey) : undefined;
        if (sysMatchPhone) {
          phoneWarning = true;
          warnings.push(`الهاتف مشترك مع المورد «${sysMatchPhone.name}»`);
        } else if (fileMatchPhone) {
          phoneWarning = true;
          warnings.push(`الهاتف مشترك بالملف مع «${fileMatchPhone.name}»`);
        }
        if (sysMatchCode) {
          codeWarning = true;
          warnings.push(`الكود (${r.explicitCode}) مستخدم لـ «${sysMatchCode.name}» — سيُولَّد كود جديد تلقائياً`);
        } else if (fileMatchCode) {
          codeWarning = true;
          warnings.push(`الكود (${r.explicitCode}) مكرر بالملف — سيُولَّد كود جديد تلقائياً`);
        }
        if (nKey) seenNames.set(nKey, r);
        if (pKey && !seenPhones.has(pKey)) seenPhones.set(pKey, r);
        if (cKey && !seenCodes.has(cKey)) seenCodes.set(cKey, r);
      }
    }

    return {
      ...r,
      name: cleanDisplayArabicText(r.name),
      rowNumber: idx + 1,
      duplicateStatus,
      duplicateReason,
      matchedLabel,
      warningMessage: warnings.length > 0 ? warnings.join(' · ') : undefined,
      phoneWarning,
      codeWarning,
    };
  });

  return { rows: annotated, uniqueCount, duplicateSystemCount, duplicateFileCount };
}

export function annotateItemImportRows(params: {
  rows: RawItemImportRow[];
  existingItems: InventoryItem[];
  existingItemGroups: string[];
  existingUnits: string[];
  branchId: string;
}): {
  rows: AnnotatedItemImportRow[];
  uniqueCount: number;
  duplicateSystemCount: number;
  duplicateFileCount: number;
  newGroupsToCreate: string[];
  newUnitsToCreate: string[];
} {
  const { rows, existingItems, existingItemGroups, existingUnits, branchId } = params;
  const branchItems = existingItems.filter((i) => i.branchId === branchId);

  const sysByName = new Map<string, InventoryItem>();
  const sysByBarcode = new Map<string, InventoryItem>();
  const sysByCode = new Map<string, InventoryItem>();
  for (const it of branchItems) {
    const nKey = normalizeArabicText(it.name);
    if (nKey && !sysByName.has(nKey)) sysByName.set(nKey, it);
    const bKey = normalizeCodeForDedupe(it.barcode);
    if (bKey && !sysByBarcode.has(bKey)) sysByBarcode.set(bKey, it);
    const cKey = normalizeCodeForDedupe(it.code);
    if (cKey && !sysByCode.has(cKey)) sysByCode.set(cKey, it);
  }

  const existingGrpSet = new Set(existingItemGroups.map((g) => normalizeArabicText(g)));
  const existingUnitSet = new Set(existingUnits.map((u) => normalizeArabicText(u)));
  const queuedGrpSet = new Set<string>();
  const queuedUnitSet = new Set<string>();
  const newGroupsToCreate: string[] = [];
  const newUnitsToCreate: string[] = [];

  const seenNames = new Map<string, RawItemImportRow>();
  const seenBarcodes = new Map<string, RawItemImportRow>();
  const seenCodes = new Map<string, RawItemImportRow>();

  let uniqueCount = 0;
  let duplicateSystemCount = 0;
  let duplicateFileCount = 0;

  const annotated: AnnotatedItemImportRow[] = rows.map((r, idx) => {
    const nKey = normalizeArabicText(r.name);
    const bKey = normalizeCodeForDedupe(r.barcode);
    const cKey = normalizeCodeForDedupe(r.explicitCode);

    let duplicateStatus: ImportDuplicateStatus = 'unique';
    let duplicateReason: string | undefined;
    let matchedLabel: string | undefined;

    const sysMatchName = nKey ? sysByName.get(nKey) : undefined;
    const sysMatchBar = bKey ? sysByBarcode.get(bKey) : undefined;
    const sysMatchCode = cKey ? sysByCode.get(cKey) : undefined;

    if (sysMatchName || sysMatchBar || sysMatchCode) {
      duplicateStatus = 'duplicate_in_system';
      const match = sysMatchName || sysMatchBar || sysMatchCode!;
      matchedLabel = `${match.name}${match.code ? ` (${match.code})` : ''}`;
      duplicateReason = sysMatchName
        ? 'صنف مسجل مسبقاً في النظام (نفس الاسم)'
        : sysMatchBar
          ? 'صنف مسجل مسبقاً (نفس الباركود)'
          : 'صنف مسجل مسبقاً (نفس الكود)';
      duplicateSystemCount++;
    } else {
      const fileMatchName = nKey ? seenNames.get(nKey) : undefined;
      const fileMatchBar = bKey ? seenBarcodes.get(bKey) : undefined;
      const fileMatchCode = cKey ? seenCodes.get(cKey) : undefined;
      if (fileMatchName || fileMatchBar || fileMatchCode) {
        duplicateStatus = 'duplicate_in_file';
        const match = fileMatchName || fileMatchBar || fileMatchCode!;
        matchedLabel = match.name;
        duplicateReason = 'مكرر داخل ملف Excel';
        duplicateFileCount++;
      } else {
        uniqueCount++;
        if (nKey) seenNames.set(nKey, r);
        if (bKey) seenBarcodes.set(bKey, r);
        if (cKey) seenCodes.set(cKey, r);
      }
    }

    const gName = r.itemType.trim();
    const gKey = normalizeArabicText(gName);
    const willCreateGroup = Boolean(gKey && !existingGrpSet.has(gKey));
    if (willCreateGroup && !queuedGrpSet.has(gKey)) {
      queuedGrpSet.add(gKey);
      newGroupsToCreate.push(gName);
    }

    const uName = r.unit.trim();
    const uKey = normalizeArabicText(uName);
    const willCreateUnit = Boolean(uKey && !existingUnitSet.has(uKey));
    if (willCreateUnit && !queuedUnitSet.has(uKey)) {
      queuedUnitSet.add(uKey);
      newUnitsToCreate.push(uName);
    }

    return {
      ...r,
      rowNumber: idx + 1,
      duplicateStatus,
      duplicateReason,
      matchedLabel,
      willCreateGroup,
      willCreateUnit,
    };
  });

  return {
    rows: annotated,
    uniqueCount,
    duplicateSystemCount,
    duplicateFileCount,
    newGroupsToCreate,
    newUnitsToCreate,
  };
}

export function executeCustomerExcelImportBatch(params: {
  rows: RawCustomerImportRow[];
  branch: Branch | null;
  branchId: string;
  branchIndex: number;
  existingCustomers: Customer[];
  existingGroups: CustomerGroup[];
  existingRegions: Region[];
  accounts: Parameters<typeof buildJournalEntryFromOpeningBalance>[0]['accounts'];
  existingJournalEntries: JournalEntry[];
  numberingConfig: SmartNumberingConfig;
  currencySymbol: string;
  todayIso: string;
  nowIso: string;
  ownerUserId: string;
  actor: JournalActor;
  sourceFileName?: string;
  preventDuplicates?: boolean;
}): {
  createdRegions: Region[];
  createdGroups: CustomerGroup[];
  createdCustomers: Customer[];
  openingBalances: OpeningBalanceRecord[];
  journalEntries: JournalEntry[];
  skippedDuplicates: number;
  skippedInvalid: number;
} {
  const {
    rows,
    branch,
    branchId,
    branchIndex,
    existingCustomers,
    existingGroups,
    existingRegions,
    accounts,
    existingJournalEntries,
    numberingConfig,
    currencySymbol,
    todayIso,
    nowIso,
    ownerUserId,
    actor,
    sourceFileName = 'Excel',
    preventDuplicates = true,
  } = params;

  const idToken = nowIso.replace(/[^0-9]/g, '').slice(-8);

  const accumulatedRegions = [...existingRegions.filter((r) => r.branchId === branchId)];
  const regionMap = new Map<string, Region>();
  for (const r of accumulatedRegions) {
    const k = normalizeArabicText(r.name);
    if (k && !regionMap.has(k)) regionMap.set(k, r);
  }

  const accumulatedGroups = [...existingGroups.filter((g) => g.branchId === branchId)];
  const groupMap = new Map<string, CustomerGroup>();
  for (const g of accumulatedGroups) {
    const k = normalizeArabicText(g.name);
    if (k && !groupMap.has(k)) groupMap.set(k, g);
  }

  const scopedCustomers = existingCustomers.filter((c) => c.branchId === branchId);
  const existingNameKeys = new Set(scopedCustomers.map((c) => normalizeArabicText(c.name)).filter(Boolean));
  const existingPhoneKeys = new Set(scopedCustomers.map((c) => normalizePhoneForDedupe(c.phone)).filter(Boolean));
  const existingCodeKeys = new Set(scopedCustomers.map((c) => normalizeCodeForDedupe(c.code)).filter(Boolean));

  const usedSmartCodes = existingCustomers
    .filter((c) => (numberingConfig.customer.includeBranchCode ? true : c.branchId === branchId))
    .map((c) => c.code);

  const createdRegions: Region[] = [];
  const createdGroups: CustomerGroup[] = [];
  const createdCustomers: Customer[] = [];
  const openingBalances: OpeningBalanceRecord[] = [];
  const journalEntries: JournalEntry[] = [];
  let accumulatedJournalEntries = [...existingJournalEntries];

  let skippedDuplicates = 0;
  let skippedInvalid = 0;

  rows.forEach((raw, idx) => {
    const trimmedName = cleanDisplayArabicText(raw.name || '');
    if (!trimmedName) {
      skippedInvalid++;
      return;
    }

    const nameKey = normalizeArabicText(trimmedName);
    const phoneKey = normalizePhoneForDedupe(raw.phone);

    // Strict auto-skip ONLY on exact normalized name match (phone/code collisions are handled gracefully)
    if (preventDuplicates && nameKey && existingNameKeys.has(nameKey)) {
      skippedDuplicates++;
      return;
    }

    // 1) Resolve or auto-create Region
    let regionId = accumulatedRegions[0]?.id ?? '';
    const rawReg = (raw.regionName || '').trim();
    if (rawReg) {
      const rk = normalizeArabicText(rawReg);
      const foundReg = regionMap.get(rk);
      if (foundReg) {
        regionId = foundReg.id;
      } else {
        const newReg: Region = {
          id: makeBatchId('reg', idx, idToken),
          branchId,
          name: rawReg,
          description: 'أُنشئت تلقائياً عند استيراد Excel',
        };
        regionMap.set(rk, newReg);
        accumulatedRegions.push(newReg);
        createdRegions.push(newReg);
        regionId = newReg.id;
      }
    }

    // 2) Resolve or auto-create Customer Group directly into system
    let resolvedGroup: CustomerGroup | null = accumulatedGroups[0] ?? null;
    const rawGrp = (raw.groupName || '').trim();
    if (rawGrp) {
      const gk = normalizeArabicText(rawGrp);
      const foundGrp = groupMap.get(gk);
      if (foundGrp) {
        resolvedGroup = foundGrp;
      } else {
        const autoGroupCode = generateNextGroupCode({
          branch,
          branchIndex,
          existingGroups: accumulatedGroups,
          config: numberingConfig,
        });
        const newGrp: CustomerGroup = {
          id: makeBatchId('cg', idx, idToken),
          branchId,
          code: autoGroupCode,
          name: rawGrp,
          description: `أُنشئت تلقائياً عند استيراد Excel (${sourceFileName})`,
        };
        groupMap.set(gk, newGrp);
        accumulatedGroups.push(newGrp);
        createdGroups.push(newGrp);
        resolvedGroup = newGrp;
      }
    } else if (!resolvedGroup) {
      // Ensure system always has a valid customer group if none existed yet
      const defaultKey = normalizeArabicText('العملاء العامون');
      const autoGroupCode = generateNextGroupCode({
        branch,
        branchIndex,
        existingGroups: accumulatedGroups,
        config: numberingConfig,
      });
      const defaultGrp: CustomerGroup = {
        id: makeBatchId('cg', idx, idToken),
        branchId,
        code: autoGroupCode,
        name: 'العملاء العامون',
        description: 'مجموعة افتراضية أُنشئت تلقائياً عند الاستيراد',
      };
      groupMap.set(defaultKey, defaultGrp);
      accumulatedGroups.push(defaultGrp);
      createdGroups.push(defaultGrp);
      resolvedGroup = defaultGrp;
    }

    // 3) Resolve clean per-branch customer code starting from 1
    const groupIndex = resolvedGroup
      ? Math.max(1, accumulatedGroups.findIndex((g) => g.id === resolvedGroup!.id) + 1)
      : 1;
    const explicitTrimmed = (raw.explicitCode || '').trim();
    const resolvedCode =
      explicitTrimmed && !existingCodeKeys.has(normalizeCodeForDedupe(explicitTrimmed))
        ? explicitTrimmed
        : generateNextSmartCode({
            docKey: 'customer',
            config: numberingConfig,
            existingCodes: usedSmartCodes,
            branch,
            branchIndex,
            group: resolvedGroup,
            groupIndex,
            dateIso: todayIso,
          });
    usedSmartCodes.push(resolvedCode);

    const obVal = Number.isFinite(raw.openingBalance) ? raw.openingBalance : 0;
    const hasOpening = obVal !== 0;

    const customer: Customer = stampSyncMetadata(
      {
        id: makeBatchId('cus', idx, idToken),
        branchId,
        code: resolvedCode,
        name: trimmedName,
        phone: (raw.phone || '').trim() || '—',
        regionId,
        groupId: resolvedGroup.id,
        accountOrigin: hasOpening ? 'ledger_transfer' : 'new_account',
        ledgerBookRef: hasOpening ? `استيراد دفاتر Excel: ${sourceFileName}` : undefined,
        ledgerTransferDate: hasOpening ? todayIso : undefined,
        currencyCode: currencySymbol,
        openingBalance: hasOpening ? obVal : 0,
        balance: hasOpening ? obVal : 0,
        lastPaymentDate: null,
        notes: raw.notes || `مستورد من ${sourceFileName}`,
        createdAt: nowIso,
      },
      { userId: ownerUserId, branchId, nowIso }
    );

    createdCustomers.push(customer);
    if (nameKey) existingNameKeys.add(nameKey);
    if (phoneKey) existingPhoneKeys.add(phoneKey);
    const createdCodeKey = normalizeCodeForDedupe(resolvedCode);
    if (createdCodeKey) existingCodeKeys.add(createdCodeKey);

    if (hasOpening) {
      const openingRec: OpeningBalanceRecord = {
        id: makeBatchId('ob', idx, idToken),
        kind: 'customer',
        branchId,
        date: todayIso,
        entityId: customer.id,
        entityName: `${customer.code} · ${customer.name}`,
        amount: customer.openingBalance,
        sourceKind: 'ledger_transfer',
        ledgerBookRef: customer.ledgerBookRef,
        currencyCode: customer.currencyCode,
        notes: `نقل حساب من الدفاتر (${sourceFileName})`,
        createdByName: actor.fullName,
        createdAt: nowIso,
      };
      openingBalances.push(openingRec);
      const je = buildJournalEntryFromOpeningBalance({
        opening: openingRec,
        accounts,
        existingEntries: accumulatedJournalEntries,
        actor,
        ownerUserId,
      });
      if (je) {
        journalEntries.push(je);
        accumulatedJournalEntries = [je, ...accumulatedJournalEntries];
      }
    }
  });

  return {
    createdRegions,
    createdGroups,
    createdCustomers,
    openingBalances,
    journalEntries,
    skippedDuplicates,
    skippedInvalid,
  };
}

export function executeSupplierExcelImportBatch(params: {
  rows: RawSupplierImportRow[];
  branch: Branch | null;
  branchId: string;
  branchIndex: number;
  existingSuppliers: Supplier[];
  accounts?: Parameters<typeof buildJournalEntryFromOpeningBalance>[0]['accounts'];
  existingJournalEntries?: JournalEntry[];
  numberingConfig: SmartNumberingConfig;
  currencySymbol: string;
  todayIso: string;
  nowIso: string;
  ownerUserId: string;
  actorName: string;
  actor?: JournalActor;
  sourceFileName?: string;
  preventDuplicates?: boolean;
}): {
  createdSuppliers: Supplier[];
  openingBalances: OpeningBalanceRecord[];
  journalEntries: JournalEntry[];
  skippedDuplicates: number;
  skippedInvalid: number;
} {
  const {
    rows,
    branch,
    branchId,
    branchIndex,
    existingSuppliers,
    accounts,
    existingJournalEntries = [],
    numberingConfig,
    currencySymbol,
    todayIso,
    nowIso,
    ownerUserId,
    actorName,
    actor,
    sourceFileName = 'Excel',
    preventDuplicates = true,
  } = params;

  const idToken = nowIso.replace(/[^0-9]/g, '').slice(-8);
  const scopedSuppliers = existingSuppliers.filter((s) => s.branchId === branchId);
  const existingNameKeys = new Set(scopedSuppliers.map((s) => normalizeArabicText(s.name)).filter(Boolean));
  const existingPhoneKeys = new Set(scopedSuppliers.map((s) => normalizePhoneForDedupe(s.phone)).filter(Boolean));
  const existingCodeKeys = new Set(scopedSuppliers.map((s) => normalizeCodeForDedupe(s.code)).filter(Boolean));

  const usedSmartCodes = existingSuppliers
    .filter((s) => (numberingConfig.supplier.includeBranchCode ? true : s.branchId === branchId))
    .map((s) => s.code);

  const createdSuppliers: Supplier[] = [];
  const openingBalances: OpeningBalanceRecord[] = [];
  const journalEntries: JournalEntry[] = [];
  let accumulatedJournalEntries = [...existingJournalEntries];
  let skippedDuplicates = 0;
  let skippedInvalid = 0;

  rows.forEach((raw, idx) => {
    const trimmedName = cleanDisplayArabicText(raw.name || '');
    if (!trimmedName) {
      skippedInvalid++;
      return;
    }

    const nameKey = normalizeArabicText(trimmedName);
    const phoneKey = normalizePhoneForDedupe(raw.phone);

    // Strict auto-skip ONLY on exact normalized name match (phone/code collisions handled gracefully)
    if (preventDuplicates && nameKey && existingNameKeys.has(nameKey)) {
      skippedDuplicates++;
      return;
    }

    const explicitTrimmed = (raw.explicitCode || '').trim();
    const resolvedCode =
      explicitTrimmed && !existingCodeKeys.has(normalizeCodeForDedupe(explicitTrimmed))
        ? explicitTrimmed
        : generateNextSmartCode({
            docKey: 'supplier',
            config: numberingConfig,
            existingCodes: usedSmartCodes,
            branch,
            branchIndex,
            dateIso: todayIso,
          });
    usedSmartCodes.push(resolvedCode);

    const obVal = Number.isFinite(raw.openingBalance) ? raw.openingBalance : 0;
    const hasOpening = obVal !== 0;

    const supplier: Supplier = stampSyncMetadata(
      {
        id: makeBatchId('sup', idx, idToken),
        branchId,
        code: resolvedCode,
        name: trimmedName,
        phone: (raw.phone || '').trim() || '—',
        city: (raw.city || '').trim() || 'صنعاء',
        accountOrigin: hasOpening ? 'ledger_transfer' : 'new_account',
        ledgerBookRef: hasOpening ? `استيراد دفاتر Excel: ${sourceFileName}` : undefined,
        ledgerTransferDate: hasOpening ? todayIso : undefined,
        currencyCode: currencySymbol,
        openingBalance: hasOpening ? obVal : 0,
        balance: hasOpening ? obVal : 0,
        notes: raw.notes || `مستورد من ${sourceFileName}`,
        createdAt: nowIso,
      },
      { userId: ownerUserId, branchId, nowIso }
    );

    createdSuppliers.push(supplier);
    if (nameKey) existingNameKeys.add(nameKey);
    if (phoneKey) existingPhoneKeys.add(phoneKey);
    const createdCodeKey = normalizeCodeForDedupe(resolvedCode);
    if (createdCodeKey) existingCodeKeys.add(createdCodeKey);

    if (hasOpening) {
      const openingRec: OpeningBalanceRecord = {
        id: makeBatchId('ob', idx, idToken),
        kind: 'supplier',
        branchId,
        date: todayIso,
        entityId: supplier.id,
        entityName: `${supplier.code} · ${supplier.name}`,
        amount: supplier.openingBalance,
        sourceKind: 'ledger_transfer',
        ledgerBookRef: supplier.ledgerBookRef,
        currencyCode: supplier.currencyCode,
        notes: `نقل حساب مورد من الدفاتر (${sourceFileName})`,
        createdByName: actorName,
        createdAt: nowIso,
      };
      openingBalances.push(openingRec);
      if (accounts && accounts.length > 0) {
        const je = buildJournalEntryFromOpeningBalance({
          opening: openingRec,
          accounts,
          existingEntries: accumulatedJournalEntries,
          actor: actor ?? { id: ownerUserId, fullName: actorName },
          ownerUserId,
        });
        if (je) {
          journalEntries.push(je);
          accumulatedJournalEntries = [je, ...accumulatedJournalEntries];
        }
      }
    }
  });

  return { createdSuppliers, openingBalances, journalEntries, skippedDuplicates, skippedInvalid };
}

export function executeItemExcelImportBatch(params: {
  rows: RawItemImportRow[];
  branchId: string;
  targetWarehouseId: string;
  targetWarehouseName?: string;
  existingItems: InventoryItem[];
  existingGroups: string[];
  existingUnits: string[];
  accounts?: Account[];
  existingJournalEntries?: JournalEntry[];
  actor?: JournalActor;
  actorName?: string;
  todayIso?: string;
  sourceFileName?: string;
  nowIso: string;
  ownerUserId: string;
  preventDuplicates?: boolean;
}): {
  createdItems: InventoryItem[];
  addedGroups: string[];
  addedUnits: string[];
  productLedgerEntries: ProductLedgerEntry[];
  openingBalances: OpeningBalanceRecord[];
  journalEntries: JournalEntry[];
  skippedDuplicates: number;
  skippedInvalid: number;
} {
  const {
    rows,
    branchId,
    targetWarehouseId,
    targetWarehouseName,
    existingItems,
    existingGroups,
    existingUnits,
    accounts,
    existingJournalEntries = [],
    actor,
    actorName = 'مدير النظام',
    todayIso,
    sourceFileName = 'Excel',
    nowIso,
    ownerUserId,
    preventDuplicates = true,
  } = params;

  const effectiveDate = todayIso || nowIso.slice(0, 10);
  const idToken = nowIso.replace(/[^0-9]/g, '').slice(-8);
  const scopedItems = existingItems.filter((i) => i.branchId === branchId);
  const existingNameKeys = new Set(scopedItems.map((i) => normalizeArabicText(i.name)).filter(Boolean));
  const existingBarcodeKeys = new Set(scopedItems.map((i) => normalizeCodeForDedupe(i.barcode)).filter(Boolean));
  const existingCodeKeys = new Set(scopedItems.map((i) => normalizeCodeForDedupe(i.code)).filter(Boolean));

  let seq = scopedItems.reduce((mx, i) => {
    const num = parseInt(String(i.code || '').replace(/[^\d]/g, ''), 10);
    return Number.isFinite(num) && num > mx ? num : mx;
  }, 0);

  const grpKeySet = new Set(existingGroups.map((g) => normalizeArabicText(g)));
  const unitKeySet = new Set(existingUnits.map((u) => normalizeArabicText(u)));
  const addedGroups: string[] = [];
  const addedUnits: string[] = [];
  const createdItems: InventoryItem[] = [];
  const productLedgerEntries: ProductLedgerEntry[] = [];
  const openingBalances: OpeningBalanceRecord[] = [];
  const journalEntries: JournalEntry[] = [];
  let accumulatedJournalEntries = [...existingJournalEntries];
  let skippedDuplicates = 0;
  let skippedInvalid = 0;

  rows.forEach((raw, idx) => {
    const trimmedName = (raw.name || '').trim();
    if (!trimmedName) {
      skippedInvalid++;
      return;
    }

    const nameKey = normalizeArabicText(trimmedName);
    const barKey = normalizeCodeForDedupe(raw.barcode);
    const codeKey = normalizeCodeForDedupe(raw.explicitCode);

    if (preventDuplicates) {
      const isDup =
        (nameKey && existingNameKeys.has(nameKey)) ||
        (barKey && existingBarcodeKeys.has(barKey)) ||
        (codeKey && existingCodeKeys.has(codeKey));
      if (isDup) {
        skippedDuplicates++;
        return;
      }
    }

    let resolvedCode = (raw.explicitCode || '').trim();
    if (!resolvedCode || existingCodeKeys.has(normalizeCodeForDedupe(resolvedCode))) {
      do {
        seq++;
        resolvedCode = String(seq);
      } while (existingCodeKeys.has(normalizeCodeForDedupe(resolvedCode)));
    }

    const itemType = (raw.itemType || '').trim() || existingGroups[0] || 'عام';
    const unit = (raw.unit || '').trim() || existingUnits[0] || 'وحدة';
    if (!grpKeySet.has(normalizeArabicText(itemType))) {
      grpKeySet.add(normalizeArabicText(itemType));
      addedGroups.push(itemType);
    }
    if (!unitKeySet.has(normalizeArabicText(unit))) {
      unitKeySet.add(normalizeArabicText(unit));
      addedUnits.push(unit);
    }

    const costPrice = Math.max(0, Number.isFinite(Number(raw.costPrice)) ? Number(raw.costPrice) : 0);
    const sellPrice = Math.max(0, Number.isFinite(Number(raw.sellPrice)) ? Number(raw.sellPrice) : 0) || costPrice;
    let minSellPrice = raw.minSellPrice !== undefined && Number.isFinite(raw.minSellPrice) ? Math.max(0, raw.minSellPrice) : undefined;
    let maxSellPrice = raw.maxSellPrice !== undefined && Number.isFinite(raw.maxSellPrice) ? Math.max(0, raw.maxSellPrice) : undefined;
    if (minSellPrice !== undefined && maxSellPrice !== undefined && minSellPrice > maxSellPrice) {
      const tmp = minSellPrice;
      minSellPrice = maxSellPrice;
      maxSellPrice = tmp;
    }
    const rawReorder = Number(raw.reorderLevel);
    const reorderLevel = Number.isFinite(rawReorder) && rawReorder >= 0 ? rawReorder : 5;
    const openingQty = Math.max(0, Number.isFinite(Number(raw.openingQty)) ? Number(raw.openingQty) : 0);

    // Optional secondary/pack unit support (e.g., كرتون = 12 حبة)
    let extraUnits: ItemExtraUnit[] | undefined;
    const secUnitName = (raw.secondaryUnitName || '').trim();
    const secFactor = Number(raw.secondaryPackFactor);
    if (secUnitName && Number.isFinite(secFactor) && secFactor > 1 && normalizeArabicText(secUnitName) !== normalizeArabicText(unit)) {
      if (!unitKeySet.has(normalizeArabicText(secUnitName))) {
        unitKeySet.add(normalizeArabicText(secUnitName));
        addedUnits.push(secUnitName);
      }
      const secSell =
        raw.secondarySellPrice !== undefined && Number.isFinite(raw.secondarySellPrice) && raw.secondarySellPrice > 0
          ? raw.secondarySellPrice
          : sellPrice * secFactor;
      extraUnits = [
        {
          id: makeBatchId('eu', idx, idToken),
          unitName: secUnitName,
          barcode: raw.secondaryBarcode?.trim() || undefined,
          packFactor: secFactor,
          sellPrice: secSell,
        },
      ];
    }

    const item: InventoryItem = stampSyncMetadata(
      {
        id: makeBatchId('itm', idx, idToken),
        branchId,
        code: resolvedCode,
        barcode: raw.barcode?.trim() || undefined,
        name: trimmedName,
        unit,
        itemType,
        activeIngredient: raw.activeIngredient?.trim() || undefined,
        costPrice,
        sellPrice,
        minSellPrice,
        maxSellPrice,
        reorderLevel,
        expiryDate: parseExcelDateToIso(raw.expiryDate) || undefined,
        specialGroupId: null,
        extraUnits,
        stockByWarehouse: targetWarehouseId ? { [targetWarehouseId]: openingQty } : {},
        createdAt: nowIso,
      },
      { userId: ownerUserId, branchId, nowIso }
    );

    createdItems.push(item);
    if (targetWarehouseId && openingQty > 0) {
      const ledgerRec: ProductLedgerEntry = stampSyncMetadata(
        {
          id: makeBatchId('led', idx, idToken),
          branchId,
          warehouseId: targetWarehouseId,
          itemId: item.id,
          itemName: item.name,
          date: effectiveDate,
          movementType: 'adjustment',
          referenceNumber: `OB-ITM-${item.code}`,
          qtyIn: openingQty,
          qtyOut: 0,
          balanceAfter: openingQty,
          unitCost: costPrice,
          notes: `رصيد افتتاحي من استيراد Excel (${sourceFileName})`,
          createdAt: nowIso,
        },
        { userId: ownerUserId, branchId, nowIso }
      );
      productLedgerEntries.push(ledgerRec);

      const openingValue = Number((openingQty * costPrice).toFixed(2));
      if (openingValue > 0) {
        const openingRec: OpeningBalanceRecord = {
          id: makeBatchId('obi', idx, idToken),
          kind: 'item',
          branchId,
          date: effectiveDate,
          entityId: item.id,
          entityName: `${item.code} · ${item.name}`,
          warehouseId: targetWarehouseId,
          warehouseName: targetWarehouseName,
          quantity: openingQty,
          unitCost: costPrice,
          amount: openingValue,
          sourceKind: 'ledger_transfer',
          ledgerBookRef: `OB-ITM-${item.code}`,
          notes: `رصيد مخزون افتتاحي (${sourceFileName})`,
          createdByName: actorName,
          createdAt: nowIso,
        };
        openingBalances.push(openingRec);
        if (accounts && accounts.length > 0) {
          const je = buildJournalEntryFromOpeningBalance({
            opening: openingRec,
            accounts,
            existingEntries: accumulatedJournalEntries,
            actor: actor ?? { id: ownerUserId, fullName: actorName },
            ownerUserId,
          });
          if (je) {
            journalEntries.push(je);
            accumulatedJournalEntries = [je, ...accumulatedJournalEntries];
          }
        }
      }
    }
    if (nameKey) existingNameKeys.add(nameKey);
    if (barKey) existingBarcodeKeys.add(barKey);
    existingCodeKeys.add(normalizeCodeForDedupe(resolvedCode));
  });

  return {
    createdItems,
    addedGroups,
    addedUnits,
    productLedgerEntries,
    openingBalances,
    journalEntries,
    skippedDuplicates,
    skippedInvalid,
  };
}
