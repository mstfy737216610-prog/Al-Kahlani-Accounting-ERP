import type {
  Account,
  AccountCategory,
  AppState,
  Cashbox,
  CashTransfer,
  Customer,
  Invoice,
  ItemGroupAccountMapping,
  JournalEntry,
  JournalLine,
  JournalReferenceType,
  OpeningBalanceRecord,
  StocktakeReport,
  Supplier,
  Voucher,
  WarehouseEntry,
} from '../types/accounting';
import { roundMoney } from './rules';
import { generateUuid } from './syncEngine';
import { getTrustedIsoTimestamp } from './monotonicClock';
import {
  computeCustomerAgingAndOverdue,
  isPostedInvoiceDoc,
  isPostedVoucherDoc,
  type RiskTier,
} from './customerAgingEngine';

export interface JournalActor {
  id: string;
  fullName: string;
}

function makeJournalId(prefix = 'je'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Returns true when an account is explicitly marked as a group/parent or currently has child accounts. */
export function isGroupAccount(accountId: string, accounts: Account[]): boolean {
  const acc = accounts.find((a) => a.id === accountId);
  if (!acc) return false;
  if (acc.isGroup) return true;
  return accounts.some((a) => a.parentId === accountId);
}

/** Ensures essential 1-5 leaf & control accounts exist without overwriting existing balances. */
export function ensureEssentialChartOfAccounts(accounts: Account[]): Account[] {
  const existingById = new Map(accounts.map((a) => [a.id, a]));
  const GROUP_IDS = new Set([
    'acc-100',
    'acc-110',
    'acc-101',
    'acc-120',
    'acc-200',
    'acc-210',
    'acc-300',
    'acc-400',
    'acc-500',
  ]);

  const result = accounts.map((a) => {
    const hasChild = accounts.some((c) => c.parentId === a.id);
    if (GROUP_IDS.has(a.id) || hasChild) {
      return a.isGroup === true ? a : { ...a, isGroup: true };
    }
    return a;
  });

  const essentials: Account[] = [
    { id: 'acc-106', code: '1106', name: 'بضاعة بالطريق (تحويلات بين المخازن)', category: 'asset', parentId: 'acc-110', branchId: null, balance: 0, isSystem: true, isGroup: false, isActive: true },
    { id: 'acc-109', code: '1109', name: 'مخصص الديون المشكوك فيها', category: 'asset', parentId: 'acc-110', branchId: null, balance: 0, isSystem: true, isGroup: false, isActive: true },
    { id: 'acc-119-interbranch', code: '1119', name: 'جاري الفروع وتحويلات نقدية بينية', category: 'asset', parentId: 'acc-110', branchId: null, balance: 0, isSystem: true, isGroup: false, isActive: true },
    { id: 'acc-121', code: '1201', name: 'أثاث وتجهيزات ومعدات', category: 'asset', parentId: 'acc-120', branchId: null, balance: 0, isSystem: true, isGroup: false, isActive: true },
    { id: 'acc-122', code: '1202', name: 'أجهزة كمبيوتر وأنظمة', category: 'asset', parentId: 'acc-120', branchId: null, balance: 0, isSystem: true, isGroup: false, isActive: true },
    { id: 'acc-129', code: '1209', name: 'مجمع الإهلاك', category: 'asset', parentId: 'acc-120', branchId: null, balance: 0, isSystem: true, isGroup: false, isActive: true },
    { id: 'acc-302', code: '3102', name: 'الأرباح المبقاة / المحتجزة', category: 'equity', parentId: 'acc-300', branchId: null, balance: 0, isSystem: true, isGroup: false, isActive: true },
    { id: 'acc-402', code: '4102', name: 'مردودات ومسموحات المبيعات', category: 'revenue', parentId: 'acc-400', branchId: null, balance: 0, isSystem: true, isGroup: false, isActive: true },
    { id: 'acc-403', code: '4103', name: 'الخصم المسموح به', category: 'revenue', parentId: 'acc-400', branchId: null, balance: 0, isSystem: true, isGroup: false, isActive: true },
    { id: 'acc-404', code: '4104', name: 'إيرادات أخرى وفوارق جرد زائدة', category: 'revenue', parentId: 'acc-400', branchId: null, balance: 0, isSystem: true, isGroup: false, isActive: true },
    { id: 'acc-502', code: '5101', name: 'تكلفة البضاعة المباعة (COGS)', category: 'expense', parentId: 'acc-500', branchId: null, balance: 0, isSystem: true, isGroup: false, isActive: true },
    { id: 'acc-504', code: '5201', name: 'إيجارات وفروع', category: 'expense', parentId: 'acc-500', branchId: null, balance: 0, isSystem: true, isGroup: false, isActive: true },
    { id: 'acc-505', code: '5202', name: 'كهرباء ومياه واتصالات', category: 'expense', parentId: 'acc-500', branchId: null, balance: 0, isSystem: true, isGroup: false, isActive: true },
    { id: 'acc-506', code: '5203', name: 'نقل ومواصلات وتوصيل', category: 'expense', parentId: 'acc-500', branchId: null, balance: 0, isSystem: true, isGroup: false, isActive: true },
    { id: 'acc-507', code: '5204', name: 'دعاية وتسويق وضيافة', category: 'expense', parentId: 'acc-500', branchId: null, balance: 0, isSystem: true, isGroup: false, isActive: true },
    { id: 'acc-508', code: '5205', name: 'عجز وتوالف المخزون', category: 'expense', parentId: 'acc-500', branchId: null, balance: 0, isSystem: true, isGroup: false, isActive: true },
    { id: 'acc-509', code: '5206', name: 'خرجيات عمال', category: 'expense', parentId: 'acc-500', branchId: null, balance: 0, isSystem: true, isGroup: false, isActive: true },
  ];

  for (const ess of essentials) {
    if (!existingById.has(ess.id)) {
      result.push(ess);
    }
  }
  return result;
}

/** Resolves the dedicated 'خرجيات عمال' expense account for a branch (falling back to global tenant account acc-509). */
export function resolveWorkerExpensesAccount(accounts: Account[], branchId?: string | null): Account | undefined {
  if (branchId) {
    const branchMatch = accounts.find(
      (a) =>
        a.category === 'expense' &&
        !a.isGroup &&
        a.branchId === branchId &&
        a.name.trim().includes('خرجيات عمال')
    );
    if (branchMatch) return branchMatch;
  }
  return (
    accounts.find((a) => a.id === 'acc-509') ||
    accounts.find(
      (a) => a.category === 'expense' && !a.isGroup && a.name.trim().includes('خرجيات عمال')
    )
  );
}

/** Incrementally applies a single posted journal entry's lines to the accounts list. */
export function applyJournalEntryToAccounts(accounts: Account[], entry: JournalEntry): Account[] {
  if (entry.isReversed) return accounts;
  const deltaById = new Map<string, number>();
  for (const line of entry.lines) {
    const acc = accounts.find((a) => a.id === line.accountId);
    if (!acc) continue;
    const debitNormal = acc.category === 'asset' || acc.category === 'expense';
    const d = debitNormal ? (line.debit - line.credit) : (line.credit - line.debit);
    deltaById.set(acc.id, roundMoney((deltaById.get(acc.id) || 0) + d));
  }
  if (deltaById.size === 0) return accounts;
  return accounts.map((a) => {
    const delta = deltaById.get(a.id);
    if (!delta) return a;
    return { ...a, balance: roundMoney((Number(a.balance) || 0) + delta) };
  });
}

/** Recomputes leaf account balances from all non-reversed journal entries (single source of truth). */
export function recomputeAccountBalancesFromJournal(
  accounts: Account[],
  entries: JournalEntry[]
): Account[] {
  const totals = new Map<string, number>();
  const accMap = new Map(accounts.map((a) => [a.id, a]));
  for (const entry of entries) {
    if (entry.isReversed) continue;
    for (const line of entry.lines) {
      const acc = accMap.get(line.accountId);
      if (!acc) continue;
      const debitNormal = acc.category === 'asset' || acc.category === 'expense';
      const delta = debitNormal ? (line.debit - line.credit) : (line.credit - line.debit);
      totals.set(acc.id, roundMoney((totals.get(acc.id) || 0) + delta));
    }
  }
  return accounts.map((a) => {
    if (isGroupAccount(a.id, accounts)) {
      return { ...a, balance: 0 };
    }
    return { ...a, balance: roundMoney(totals.get(a.id) || 0) };
  });
}

export function resolveAccount(
  accounts: Account[],
  preferredIds: string[],
  fallbackCategory: AccountCategory,
  fallbackCode: string,
  fallbackName: string
): { accountId: string; accountCode: string; accountName: string } {
  // 1. Prefer an active leaf account from preferredIds
  for (const id of preferredIds) {
    if (!id) continue;
    const found = accounts.find((a) => a.id === id);
    if (found && found.isActive !== false && !isGroupAccount(found.id, accounts)) {
      return { accountId: found.id, accountCode: found.code, accountName: found.name };
    }
  }
  // 2. Fallback to any active leaf account matching category
  const leafByCategory = accounts.find(
    (a) =>
      a.category === fallbackCategory &&
      a.isActive !== false &&
      !isGroupAccount(a.id, accounts)
  );
  if (leafByCategory) {
    return { accountId: leafByCategory.id, accountCode: leafByCategory.code, accountName: leafByCategory.name };
  }
  // 3. Fallback descriptor (do NOT silently post to group/parent accounts)
  return { accountId: preferredIds.find(Boolean) || fallbackCode, accountCode: fallbackCode, accountName: fallbackName };
}

function resolveCashboxAccount(
  accounts: Account[],
  cashboxId?: string,
  cashboxes?: Cashbox[],
  branchId?: string
): { accountId: string; accountCode: string; accountName: string } {
  const cb =
    (cashboxId ? cashboxes?.find((c) => c.id === cashboxId) : undefined) ||
    (branchId ? cashboxes?.find((c) => c.branchId === branchId && c.accountId) : undefined) ||
    cashboxes?.find((c) => c.accountId);
  const linkedByCashbox = cashboxId
    ? accounts.find((a) => a.linkedCashboxId === cashboxId && a.isActive !== false && !isGroupAccount(a.id, accounts))
    : undefined;
  const preferred = [
    cb?.accountId || '',
    linkedByCashbox?.id || '',
    'acc-101-main',
  ].filter(Boolean);
  return resolveAccount(accounts, preferred, 'asset', '110101', cb?.name || 'الصندوق الرئيسي');
}

export function buildJournalEntryNumber(
  existingEntries: JournalEntry[],
  dateIso: string,
  branchPrefix?: string
): string {
  const year = (dateIso || new Date().toISOString().slice(0, 10)).slice(0, 4) || '2026';
  const cleanBranch = (branchPrefix || '').trim().toUpperCase().replace(/[^A-Z0-9\u0600-\u06FF]/g, '');
  const prefix = cleanBranch ? `JE-${cleanBranch}-${year}-` : `JE-${year}-`;
  // Unified enterprise sequence across all branches for the same fiscal year
  const unifiedRe = new RegExp(`^JE-(?:[A-Z0-9\\u0600-\\u06FF]+-)?${year}-(\\d+)$`);
  let maxSeq = 0;
  for (const e of existingEntries) {
    const upper = String(e.entryNumber || '').trim().toUpperCase();
    const m = upper.match(unifiedRe);
    if (m && m[1]) {
      const seq = Number(m[1]);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    } else if (upper.startsWith(prefix)) {
      const seq = Number(upper.slice(prefix.length));
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(5, '0')}`;
}

/** Re-sequences unsynced, unlocked, non-reversed journal entries across the enterprise while keeping each entry's branch code. */
export function renumberJournalEntriesAfterDelete(params: {
  entries: JournalEntry[];
  targetYear: string;
  lockedUntilDate?: string;
  branchPrefixById?: Record<string, string>;
}): { entries: JournalEntry[]; renumberedCount: number } {
  const { entries, targetYear, lockedUntilDate, branchPrefixById } = params;
  const year = (targetYear || new Date().toISOString().slice(0, 10)).slice(0, 4) || '2026';
  const isLocked = (dateStr: string) => Boolean(lockedUntilDate && dateStr <= lockedUntilDate);
  const unifiedRe = new RegExp(`^JE-(?:([A-Z0-9\\u0600-\\u06FF]+)-)?${year}-(\\d+)$`);

  const protectedSeqs = new Set<number>();
  const eligible: JournalEntry[] = [];
  for (const e of entries) {
    if ((e.date || '').slice(0, 4) !== year) continue;
    const upper = String(e.entryNumber || '').trim().toUpperCase();
    const m = upper.match(unifiedRe);
    if (e.syncFlag === 1 || e.isReversed || isLocked(e.date)) {
      if (m && m[2]) {
        const s = Number(m[2]);
        if (Number.isFinite(s) && s > 0) protectedSeqs.add(s);
      }
    } else if (m) {
      eligible.push(e);
    }
  }

  eligible.sort((a, b) => {
    const dc = (a.date || '').localeCompare(b.date || '');
    if (dc !== 0) return dc;
    return (a.createdAt || a.id).localeCompare(b.createdAt || b.id);
  });

  let seq = 1;
  const newNoById = new Map<string, string>();
  let renumberedCount = 0;

  for (const e of eligible) {
    while (protectedSeqs.has(seq)) seq++;
    const upper = String(e.entryNumber || '').trim().toUpperCase();
    const m = upper.match(unifiedRe);
    const extractedBranch = m?.[1] || '';
    const mappedBranch = (branchPrefixById?.[e.branchId] || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9\u0600-\u06FF]/g, '');
    const brSeg = extractedBranch || mappedBranch;
    const nextNo = brSeg ? `JE-${brSeg}-${year}-${String(seq).padStart(5, '0')}` : `JE-${year}-${String(seq).padStart(5, '0')}`;
    protectedSeqs.add(seq);
    seq++;
    newNoById.set(e.id, nextNo);
    if (nextNo !== e.entryNumber) renumberedCount++;
  }

  if (renumberedCount === 0) return { entries, renumberedCount: 0 };
  return {
    entries: entries.map((e) => {
      const nextNo = newNoById.get(e.id);
      return nextNo && nextNo !== e.entryNumber ? { ...e, entryNumber: nextNo } : e;
    }),
    renumberedCount,
  };
}

export function createBalancedJournalEntry(params: {
  branchId: string;
  branchPrefix?: string;
  date: string;
  entryNumber?: string;
  existingEntries?: JournalEntry[];
  accounts?: Account[];
  referenceType: JournalReferenceType;
  referenceId?: string;
  referenceNumber?: string;
  description: string;
  lines: Array<Omit<JournalLine, 'id'> & { id?: string }>;
  actor: JournalActor;
  ownerUserId?: string;
  nowIso?: string;
}): { ok: true; entry: JournalEntry } | { ok: false; error: string } {
  const nowIso = params.nowIso || getTrustedIsoTimestamp();
  const normalizedLines: JournalLine[] = [];
  let totalDebit = 0;
  let totalCredit = 0;

  for (let i = 0; i < params.lines.length; i++) {
    const l = params.lines[i];
    const debit = roundMoney(Math.max(0, Number(l.debit) || 0));
    const credit = roundMoney(Math.max(0, Number(l.credit) || 0));
    if (debit === 0 && credit === 0) continue;
    if (debit > 0 && credit > 0) {
      return { ok: false, error: `السطر رقم ${i + 1} يحتوي على مدين ودائن في نفس الوقت.` };
    }
    if (params.accounts && params.accounts.length > 0) {
      const acc = params.accounts.find((a) => a.id === l.accountId);
      if (!acc) {
        return {
          ok: false,
          error: `السطر رقم ${i + 1}: الحساب (${l.accountName || l.accountId}) غير موجود في شجرة الحسابات.`,
        };
      }
      if (acc.isActive === false) {
        return {
          ok: false,
          error: `السطر رقم ${i + 1}: الحساب «${acc.name}» معطّل/مؤرشف ولا يمكن الترحيل عليه.`,
        };
      }
      if (isGroupAccount(acc.id, params.accounts)) {
        return {
          ok: false,
          error: `السطر رقم ${i + 1}: الحساب «${acc.name}» حساب رئيسي/تجميعي — يُمنع الترحيل إلا على الحسابات الفرعية التحليلية.`,
        };
      }
    }
    totalDebit = roundMoney(totalDebit + debit);
    totalCredit = roundMoney(totalCredit + credit);
    normalizedLines.push({
      id: l.id || makeJournalId('jl'),
      accountId: l.accountId,
      accountCode: l.accountCode,
      accountName: l.accountName,
      partyId: l.partyId,
      partyName: l.partyName,
      debit,
      credit,
      memo: l.memo,
    });
  }

  if (normalizedLines.length < 2) {
    return { ok: false, error: 'القيد المحاسبي يجب أن يحتوي على طرفين على الأقل (مدين ودائن).' };
  }
  if (Math.abs(totalDebit - totalCredit) > 0.01) {
    return {
      ok: false,
      error: `القيد غير متوازن: إجمالي المدين (${totalDebit}) لا يساوي إجمالي الدائن (${totalCredit}).`,
    };
  }

  const entryNumber =
    params.entryNumber ||
    buildJournalEntryNumber(params.existingEntries || [], params.date, params.branchPrefix);
  const gid = generateUuid();

  return {
    ok: true,
    entry: {
      id: makeJournalId('je'),
      globalId: gid,
      userId: params.ownerUserId,
      branchId: params.branchId,
      entryNumber,
      date: params.date,
      referenceType: params.referenceType,
      referenceId: params.referenceId,
      referenceNumber: params.referenceNumber,
      description: params.description.trim(),
      lines: normalizedLines,
      totalDebit,
      totalCredit,
      isBalanced: true,
      isReversed: false,
      createdByUserId: params.actor.id,
      createdByName: params.actor.fullName,
      syncFlag: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
      lastSyncTime: 0,
    },
  };
}

export function buildJournalEntryFromInvoice(params: {
  invoice: Invoice;
  accounts: Account[];
  existingEntries: JournalEntry[];
  actor: JournalActor;
  ownerUserId?: string;
  cashboxes?: Cashbox[];
  customers?: Customer[];
  branchPrefix?: string;
  itemGroupMappings?: ItemGroupAccountMapping[];
}): JournalEntry | null {
  const { invoice: inv, accounts } = params;
  if (!isPostedInvoiceDoc(inv)) return null;
  const amount = roundMoney(inv.netTotal);
  if (amount <= 0) return null;

  const cashAcc = resolveCashboxAccount(accounts, inv.cashboxId, params.cashboxes, inv.branchId);
  const customer = params.customers?.find((c) => c.id === inv.partyId);
  const arAcc = resolveAccount(
    accounts,
    [customer?.accountId || '', 'acc-102'].filter(Boolean),
    'asset',
    '1103',
    'ذمم العملاء (المدينون)'
  );
  const invAcc = resolveAccount(accounts, ['acc-104'], 'asset', '1104', 'المخزون السلعي');
  const apAcc = resolveAccount(accounts, ['acc-201'], 'liability', '2101', 'ذمم الموردين (الدائنون)');
  const salesAcc = resolveAccount(accounts, ['acc-401'], 'revenue', '4101', 'إيرادات المبيعات');
  const salesReturnAcc = resolveAccount(accounts, ['acc-402', 'acc-401'], 'revenue', '4102', 'مردودات ومسموحات المبيعات');
  const cogsAcc = resolveAccount(accounts, ['acc-502'], 'expense', '5101', 'تكلفة البضاعة المباعة');

  const lines: Array<Omit<JournalLine, 'id'>> = [];
  const costAmount = roundMoney(Math.max(0, Number(inv.totalCost) || 0));

  if (inv.type === 'sale') {
    const debitAcc = inv.paymentMethod === 'cash' ? cashAcc : arAcc;
    lines.push({
      ...debitAcc,
      partyId: inv.partyId !== 'cash_customer' ? inv.partyId : undefined,
      partyName: inv.partyName,
      debit: amount,
      credit: 0,
      memo: inv.paymentMethod === 'cash' ? `تحصيل مبيعات نقدية ${inv.invoiceNumber}` : `ذمة مبيعات آجلة ${inv.invoiceNumber}`,
    });
    lines.push({
      ...salesAcc,
      partyId: inv.partyId !== 'cash_customer' ? inv.partyId : undefined,
      partyName: inv.partyName,
      debit: 0,
      credit: amount,
      memo: `إيراد فاتورة مبيعات ${inv.invoiceNumber}`,
    });
    if (costAmount > 0) {
      lines.push({
        ...cogsAcc,
        debit: costAmount,
        credit: 0,
        memo: `تكلفة البضاعة المباعة — ${inv.invoiceNumber}`,
      });
      lines.push({
        ...invAcc,
        debit: 0,
        credit: costAmount,
        memo: `صرف مخزون مبيعات — ${inv.invoiceNumber}`,
      });
    }
  } else if (inv.type === 'sale_return') {
    const creditAcc = inv.paymentMethod === 'cash' ? cashAcc : arAcc;
    lines.push({
      ...salesReturnAcc,
      partyId: inv.partyId !== 'cash_customer' ? inv.partyId : undefined,
      partyName: inv.partyName,
      debit: amount,
      credit: 0,
      memo: `عكس إيراد مردود مبيعات ${inv.invoiceNumber}`,
    });
    lines.push({
      ...creditAcc,
      partyId: inv.partyId !== 'cash_customer' ? inv.partyId : undefined,
      partyName: inv.partyName,
      debit: 0,
      credit: amount,
      memo: inv.paymentMethod === 'cash' ? `رد نقدي لمردود ${inv.invoiceNumber}` : `تخفيض ذمة عميل ${inv.invoiceNumber}`,
    });
    if (costAmount > 0) {
      lines.push({
        ...invAcc,
        debit: costAmount,
        credit: 0,
        memo: `إعادة بضاعة للمخزون — ${inv.invoiceNumber}`,
      });
      lines.push({
        ...cogsAcc,
        debit: 0,
        credit: costAmount,
        memo: `عكس تكلفة البضاعة المرتجعة — ${inv.invoiceNumber}`,
      });
    }
  } else if (inv.type === 'purchase') {
    const creditAcc = inv.paymentMethod === 'cash' ? cashAcc : apAcc;
    lines.push({
      ...invAcc,
      partyId: inv.partyId,
      partyName: inv.partyName,
      debit: amount,
      credit: 0,
      memo: `توريد مخزون فاتورة مشتريات ${inv.invoiceNumber}`,
    });
    lines.push({
      ...creditAcc,
      partyId: inv.partyId,
      partyName: inv.partyName,
      debit: 0,
      credit: amount,
      memo: inv.paymentMethod === 'cash' ? `سداد مشتريات نقدية ${inv.invoiceNumber}` : `ذمة مورد مشتريات آجلة ${inv.invoiceNumber}`,
    });
  } else if (inv.type === 'purchase_return') {
    const debitAcc = inv.paymentMethod === 'cash' ? cashAcc : apAcc;
    lines.push({
      ...debitAcc,
      partyId: inv.partyId,
      partyName: inv.partyName,
      debit: amount,
      credit: 0,
      memo: `مردود مشتريات ${inv.invoiceNumber}`,
    });
    lines.push({
      ...invAcc,
      partyId: inv.partyId,
      partyName: inv.partyName,
      debit: 0,
      credit: amount,
      memo: `إخراج بضاعة مردود مشتريات ${inv.invoiceNumber}`,
    });
  }

  const labelMap: Record<Invoice['type'], string> = {
    sale: 'فاتورة مبيعات',
    purchase: 'فاتورة مشتريات',
    sale_return: 'مردود مبيعات',
    purchase_return: 'مردود مشتريات',
  };

  const res = createBalancedJournalEntry({
    branchId: inv.branchId,
    branchPrefix: params.branchPrefix,
    date: inv.date,
    existingEntries: params.existingEntries,
    accounts: accounts.length > 0 ? accounts : undefined,
    referenceType: 'invoice',
    referenceId: inv.id,
    referenceNumber: inv.invoiceNumber,
    description: `${labelMap[inv.type]} ${inv.invoiceNumber} — ${inv.partyName}`,
    lines,
    actor: params.actor,
    ownerUserId: params.ownerUserId,
    nowIso: inv.updatedAt || inv.createdAt,
  });
  return res.ok ? res.entry : null;
}

export function buildJournalEntryFromVoucher(params: {
  voucher: Voucher;
  accounts: Account[];
  existingEntries: JournalEntry[];
  actor: JournalActor;
  ownerUserId?: string;
  cashboxes?: Cashbox[];
  customers?: Customer[];
  suppliers?: Supplier[];
  branchPrefix?: string;
}): JournalEntry | null {
  const { voucher: v, accounts } = params;
  if (!isPostedVoucherDoc(v)) return null;
  const amount = roundMoney(v.amount);
  if (amount <= 0) return null;

  const matchedCustomer =
    (v.type === 'receipt_customer' || v.type === 'payment_customer') && v.partyId
      ? params.customers?.find((c) => c.id === v.partyId)
      : undefined;
  const matchedSupplier =
    v.type === 'payment_supplier' && v.partyId
      ? params.suppliers?.find((s) => s.id === v.partyId)
      : undefined;

  const cashAcc = resolveCashboxAccount(accounts, v.cashboxId, params.cashboxes, v.branchId);
  const arAcc = resolveAccount(
    accounts,
    [matchedCustomer?.accountId, v.accountId, 'acc-102'].filter((x): x is string => Boolean(x)),
    'asset',
    '1103',
    'ذمم العملاء (المدينون)'
  );
  const matchedSupplierAccId = matchedSupplier
    ? accounts.find((a) => (a as { linkedSupplierId?: string }).linkedSupplierId === matchedSupplier.id)?.id
    : undefined;
  const apAcc = resolveAccount(
    accounts,
    [matchedSupplierAccId, v.accountId, 'acc-201'].filter((x): x is string => Boolean(x)),
    'liability',
    '2101',
    'ذمم الموردين (الدائنون)'
  );
  const bankAcc = resolveAccount(accounts, [v.accountId, 'acc-103'].filter(Boolean), 'asset', '1102', 'البنوك والمصارف');
  const salaryAcc = resolveAccount(accounts, [v.accountId, 'acc-501'].filter(Boolean), 'expense', '5101', 'رواتب وأجور الموظفين');
  const expAcc = resolveAccount(accounts, [v.accountId, 'acc-503'].filter(Boolean), 'expense', '5102', 'مصروفات تشغيلية وعامة');

  const lines: Array<Omit<JournalLine, 'id'>> = [];
  if (v.type === 'receipt_customer') {
    lines.push({
      ...cashAcc,
      partyId: v.partyId,
      partyName: v.partyName,
      debit: amount,
      credit: 0,
      memo: `قبض نقدي سند ${v.voucherNumber}`,
    });
    lines.push({
      ...arAcc,
      partyId: v.partyId,
      partyName: v.partyName,
      debit: 0,
      credit: amount,
      memo: `سداد ذمة عميل — ${v.partyName || v.voucherNumber}`,
    });
  } else if (v.type === 'payment_customer') {
    // Refund / cash disbursement back to customer: increases customer AR balance (Dr AR / Cr Cash)
    lines.push({
      ...arAcc,
      partyId: v.partyId,
      partyName: v.partyName,
      debit: amount,
      credit: 0,
      memo: `صرف/رد مبلغ للعميل — ${v.partyName || v.voucherNumber}`,
    });
    lines.push({
      ...cashAcc,
      partyId: v.partyId,
      partyName: v.partyName,
      debit: 0,
      credit: amount,
      memo: `صرف نقدي للعميل سند ${v.voucherNumber}`,
    });
  } else if (v.type === 'payment_supplier') {
    lines.push({
      ...apAcc,
      partyId: v.partyId,
      partyName: v.partyName,
      debit: amount,
      credit: 0,
      memo: `سداد ذمة مورد — ${v.partyName || v.voucherNumber}`,
    });
    lines.push({
      ...cashAcc,
      partyId: v.partyId,
      partyName: v.partyName,
      debit: 0,
      credit: amount,
      memo: `صرف نقدي لمورد سند ${v.voucherNumber}`,
    });
  } else if (v.type === 'salary_payment') {
    lines.push({
      ...salaryAcc,
      partyName: v.partyName || v.recipientName,
      debit: amount,
      credit: 0,
      memo: `صرف راتب/سلفة — ${v.partyName || v.recipientName || v.voucherNumber}`,
    });
    lines.push({
      ...cashAcc,
      debit: 0,
      credit: amount,
      memo: `صرف نقدي سند رواتب ${v.voucherNumber}`,
    });
  } else if (v.type === 'bank_deposit') {
    lines.push({ ...bankAcc, debit: amount, credit: 0, memo: `إيداع بنكي ${v.voucherNumber}` });
    lines.push({ ...cashAcc, debit: 0, credit: amount, memo: `خروج نقدية للإيداع ${v.voucherNumber}` });
  } else if (v.type === 'bank_withdrawal') {
    lines.push({ ...cashAcc, debit: amount, credit: 0, memo: `سحب بنكي للصندوق ${v.voucherNumber}` });
    lines.push({ ...bankAcc, debit: 0, credit: amount, memo: `مسحوب من البنك ${v.voucherNumber}` });
  } else {
    lines.push({
      ...expAcc,
      partyName: v.recipientName || v.partyName,
      debit: amount,
      credit: 0,
      memo: `${v.expenseCategoryName || 'مصروف'} — ${v.notes || v.voucherNumber}`,
    });
    lines.push({
      ...cashAcc,
      debit: 0,
      credit: amount,
      memo: `صرف نقدي سند ${v.voucherNumber}`,
    });
  }

  const res = createBalancedJournalEntry({
    branchId: v.branchId,
    branchPrefix: params.branchPrefix,
    date: v.date,
    existingEntries: params.existingEntries,
    accounts: accounts.length > 0 ? accounts : undefined,
    referenceType: v.type === 'salary_payment' ? 'payroll' : 'voucher',
    referenceId: v.id,
    referenceNumber: v.voucherNumber,
    description: `قيد سند ${v.voucherNumber} — ${v.partyName || v.expenseCategoryName || v.notes}`,
    lines,
    actor: params.actor,
    ownerUserId: params.ownerUserId,
    nowIso: v.updatedAt || v.createdAt,
  });
  return res.ok ? res.entry : null;
}

/** Creates accounting journal entry for warehouse damage disposal, adjustment out, or inter-branch transit dispatch. */
export function buildJournalEntryFromWarehouseEntry(params: {
  entry: WarehouseEntry;
  accounts: Account[];
  existingEntries: JournalEntry[];
  actor: JournalActor;
  ownerUserId?: string;
  branchPrefix?: string;
}): JournalEntry | null {
  const { entry: we, accounts } = params;
  const amount = roundMoney(we.totalValue || we.lines.reduce((s, l) => s + (Number(l.lineTotal) || 0), 0));
  if (amount <= 0) return null;

  const invAcc = resolveAccount(accounts, ['acc-104'], 'asset', '1104', 'المخزون السلعي');
  const transitAcc = resolveAccount(accounts, ['acc-106'], 'asset', '1106', 'بضاعة بالطريق (تحويلات بين المخازن)');
  const damageAcc = resolveAccount(accounts, ['acc-508', 'acc-503'], 'expense', '5205', 'عجز وتوالف المخزون');

  let lines: Array<Omit<JournalLine, 'id'>> = [];
  if (we.kind === 'damage_disposal' || we.kind === 'adjustment_out') {
    lines = [
      { ...damageAcc, debit: amount, credit: 0, memo: `${we.kind === 'damage_disposal' ? 'إتلاف مخزون' : 'تسوية عجز مخزني'} ${we.entryNumber}` },
      { ...invAcc, debit: 0, credit: amount, memo: `صرف مخزون ${we.entryNumber}` },
    ];
  } else if (we.kind === 'branch_dispatch') {
    lines = [
      { ...transitAcc, debit: amount, credit: 0, memo: `بضاعة بالطريق للفرع المستلم ${we.entryNumber}` },
      { ...invAcc, debit: 0, credit: amount, memo: `خروج بضاعة تحويل فرعي ${we.entryNumber}` },
    ];
  } else if ((we.kind as string) === 'branch_receive') {
    lines = [
      { ...invAcc, debit: amount, credit: 0, memo: `استلام بضاعة تحويل فرعي ${we.entryNumber}` },
      { ...transitAcc, debit: 0, credit: amount, memo: `إقفال بضاعة بالطريق ${we.entryNumber}` },
    ];
  } else {
    return null;
  }

  const res = createBalancedJournalEntry({
    branchId: we.targetBranchId || we.sourceBranchId || 'br-main',
    branchPrefix: params.branchPrefix,
    date: we.date,
    existingEntries: params.existingEntries,
    accounts: accounts.length > 0 ? accounts : undefined,
    referenceType: 'stocktake',
    referenceId: we.id,
    referenceNumber: we.entryNumber,
    description: `قيد حركة مخزنية (${we.entryNumber}) — ${we.sourceName || 'المخزن'}`,
    lines,
    actor: params.actor,
    ownerUserId: params.ownerUserId,
    nowIso: we.createdAt,
  });
  return res.ok ? res.entry : null;
}

export function buildJournalEntryFromCashTransfer(params: {
  transfer: CashTransfer;
  accounts: Account[];
  existingEntries: JournalEntry[];
  actor: JournalActor;
  ownerUserId?: string;
}): JournalEntry | null {
  const { transfer: tr, accounts } = params;
  const amount = roundMoney(tr.amount);
  if (amount <= 0 || tr.status === 'cancelled') return null;

  const cashAcc = resolveAccount(accounts, ['acc-101-main'], 'asset', '1101', 'الصناديق والنقدية');
  const foundInterBranch = accounts.find(
    (a) =>
      (a.id === 'acc-119-interbranch' || a.code === '1119') &&
      a.isActive !== false &&
      !isGroupAccount(a.id, accounts)
  );
  const interBranchAcc = foundInterBranch
    ? {
        accountId: foundInterBranch.id,
        accountCode: foundInterBranch.code,
        accountName: foundInterBranch.name,
      }
    : {
        accountId: 'acc-119-interbranch',
        accountCode: '1119',
        accountName: 'جاري الفروع وتحويلات نقدية بينية',
      };

  const res = createBalancedJournalEntry({
    branchId: tr.fromBranchId,
    date: tr.date,
    existingEntries: params.existingEntries,
    referenceType: 'cash_transfer',
    referenceId: tr.id,
    referenceNumber: tr.transferNumber,
    description: `تحويل نقدي بين الفروع ${tr.transferNumber}`,
    lines: [
      {
        ...interBranchAcc,
        debit: amount,
        credit: 0,
        memo: `جاري الفروع — تحويل نقدي وارد للفرع المستلم (${tr.transferNumber})`,
      },
      {
        ...cashAcc,
        debit: 0,
        credit: amount,
        memo: `تحويل نقدي صادر من الصندوق (${tr.transferNumber})`,
      },
    ],
    actor: params.actor,
    ownerUserId: params.ownerUserId,
    nowIso: tr.updatedAt || tr.createdAt,
  });
  return res.ok ? res.entry : null;
}

export function buildJournalEntryFromOpeningBalance(params: {
  opening: OpeningBalanceRecord;
  accounts: Account[];
  existingEntries: JournalEntry[];
  actor: JournalActor;
  ownerUserId?: string;
}): JournalEntry | null {
  const { opening: ob, accounts } = params;
  const absAmt = roundMoney(Math.abs(ob.amount));
  if (absAmt <= 0) return null;

  const obOffset = resolveAccount(accounts, ['acc-303', 'acc-301'], 'equity', '3103', 'مقابل الأرصدة الافتتاحية');
  const arAcc = resolveAccount(accounts, ['acc-102'], 'asset', '1103', 'ذمم العملاء (المدينون)');
  const apAcc = resolveAccount(accounts, ['acc-201'], 'liability', '2101', 'ذمم الموردين (الدائنون)');
  const invAcc = resolveAccount(accounts, ['acc-104'], 'asset', '1104', 'المخزون السلعي');
  const bankAcc = resolveAccount(accounts, ['acc-103'], 'asset', '1102', 'البنوك والمصارف');

  let targetAcc = arAcc;
  let naturalDebitPositive = true;
  if (ob.kind === 'supplier') {
    targetAcc = apAcc;
    naturalDebitPositive = false;
  } else if (ob.kind === 'item') {
    targetAcc = invAcc;
    naturalDebitPositive = true;
  } else if (ob.kind === 'currency_account') {
    targetAcc = bankAcc;
    naturalDebitPositive = true;
  }

  const isPositive = ob.amount >= 0;
  const debitTarget = naturalDebitPositive ? isPositive : !isPositive;

  const res = createBalancedJournalEntry({
    branchId: ob.branchId,
    date: ob.date,
    existingEntries: params.existingEntries,
    referenceType: 'opening_balance',
    referenceId: ob.id,
    referenceNumber: ob.ledgerBookRef || ob.id,
    description: `قيد رصيد افتتاحي (${ob.entityName})`,
    lines: [
      {
        ...targetAcc,
        partyId: ob.entityId,
        partyName: ob.entityName,
        debit: debitTarget ? absAmt : 0,
        credit: debitTarget ? 0 : absAmt,
        memo: ob.notes || 'قيد افتتاحي مرحّل',
      },
      {
        ...obOffset,
        debit: debitTarget ? 0 : absAmt,
        credit: debitTarget ? absAmt : 0,
        memo: `مقابل الرصيد الافتتاحي — ${ob.entityName}`,
      },
    ],
    actor: params.actor,
    ownerUserId: params.ownerUserId,
    nowIso: ob.createdAt,
  });
  return res.ok ? res.entry : null;
}

export function buildJournalEntryFromStocktake(params: {
  report: StocktakeReport;
  accounts: Account[];
  existingEntries: JournalEntry[];
  actor: JournalActor;
  ownerUserId?: string;
}): JournalEntry | null {
  const { report, accounts } = params;
  if (report.status !== 'settled') return null;

  const invAcc = resolveAccount(accounts, ['acc-104'], 'asset', '1104', 'المخزون السلعي');
  const expAcc = resolveAccount(accounts, ['acc-508', 'acc-503'], 'expense', '5205', 'عجز وتوالف المخزون');
  const revAcc = resolveAccount(accounts, ['acc-404', 'acc-401'], 'revenue', '4104', 'إيرادات أخرى وفوارق جرد زائدة');

  let shortageValue = 0;
  let surplusValue = 0;
  for (const l of report.lines) {
    if (l.shortageQty > 0) shortageValue = roundMoney(shortageValue + l.shortageQty * (l.costPrice || 0));
    if (l.surplusQty > 0) surplusValue = roundMoney(surplusValue + l.surplusQty * (l.costPrice || 0));
  }
  const lines: Array<Omit<JournalLine, 'id'>> = [];
  if (shortageValue > 0) {
    lines.push({ ...expAcc, debit: shortageValue, credit: 0, memo: `تسوية عجز جرد ${report.reportNumber}` });
    lines.push({ ...invAcc, debit: 0, credit: shortageValue, memo: `تخفيض المخزون بعجز الجرد ${report.reportNumber}` });
  }
  if (surplusValue > 0) {
    lines.push({ ...invAcc, debit: surplusValue, credit: 0, memo: `إضافة فائض جرد ${report.reportNumber}` });
    lines.push({ ...revAcc, debit: 0, credit: surplusValue, memo: `تسوية زوائد جرد ${report.reportNumber}` });
  }
  if (lines.length < 2) return null;

  const res = createBalancedJournalEntry({
    branchId: report.branchId,
    date: report.date,
    existingEntries: params.existingEntries,
    referenceType: 'stocktake',
    referenceId: report.id,
    referenceNumber: report.reportNumber,
    description: `تسوية جرد المخزن (${report.warehouseName}) — ${report.reportNumber}`,
    lines,
    actor: params.actor,
    ownerUserId: params.ownerUserId,
    nowIso: report.settledAt || report.createdAt,
  });
  return res.ok ? res.entry : null;
}

export function buildJournalEntriesForCustomerOpening(params: {
  customer: Customer;
  accounts: Account[];
  existingEntries: JournalEntry[];
  actor: JournalActor;
  ownerUserId?: string;
}): JournalEntry | null {
  const ob: OpeningBalanceRecord = {
    id: `cust-ob-${params.customer.id}`,
    kind: 'customer',
    branchId: params.customer.branchId,
    date: params.customer.ledgerTransferDate || params.customer.createdAt.slice(0, 10),
    entityId: params.customer.id,
    entityName: params.customer.name,
    amount: params.customer.openingBalance,
    sourceKind: params.customer.accountOrigin,
    ledgerBookRef: params.customer.ledgerBookRef,
    currencyCode: params.customer.currencyCode,
    notes: params.customer.ledgerBookName
      ? `رصيد افتتاحي — دفتر: ${params.customer.ledgerBookName}`
      : 'رصيد افتتاحي عميل',
    createdByName: params.actor.fullName,
    createdAt: params.customer.createdAt,
  };
  return buildJournalEntryFromOpeningBalance({
    opening: ob,
    accounts: params.accounts,
    existingEntries: params.existingEntries,
    actor: params.actor,
    ownerUserId: params.ownerUserId,
  });
}

export function backfillJournalEntriesFromState(
  state: AppState,
  actor: JournalActor
): { entries: JournalEntry[]; addedCount: number } {
  const currentEntries = [...(state.journalEntries || [])];
  const existingKeys = new Set(
    currentEntries
      .filter((e) => !e.isReversed && e.referenceId)
      .map((e) => `${e.referenceType}:${e.referenceId}`)
  );

  const newlyAdded: JournalEntry[] = [];
  const ownerUid = state.settings.syncConfig?.cloudUserId || actor.id;
  const allList = (): JournalEntry[] => [...newlyAdded, ...currentEntries];

  for (const ob of state.openingBalances) {
    if (existingKeys.has(`opening_balance:${ob.id}`)) continue;
    const entry = buildJournalEntryFromOpeningBalance({
      opening: ob,
      accounts: state.accounts,
      existingEntries: allList(),
      actor,
      ownerUserId: ownerUid,
    });
    if (entry) {
      newlyAdded.push(entry);
      existingKeys.add(`opening_balance:${ob.id}`);
    }
  }

  for (const inv of [...state.invoices].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!isPostedInvoiceDoc(inv) || existingKeys.has(`invoice:${inv.id}`)) continue;
    const entry = buildJournalEntryFromInvoice({
      invoice: inv,
      accounts: state.accounts,
      existingEntries: allList(),
      actor,
      ownerUserId: ownerUid,
      cashboxes: state.cashboxes,
      customers: state.customers,
    });
    if (entry) {
      newlyAdded.push(entry);
      existingKeys.add(`invoice:${inv.id}`);
    }
  }

  for (const v of [...state.vouchers].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!isPostedVoucherDoc(v)) continue;
    const keyType: JournalReferenceType = v.type === 'salary_payment' ? 'payroll' : 'voucher';
    if (existingKeys.has(`${keyType}:${v.id}`) || existingKeys.has(`voucher:${v.id}`)) continue;
    const entry = buildJournalEntryFromVoucher({
      voucher: v,
      accounts: state.accounts,
      existingEntries: allList(),
      actor,
      ownerUserId: ownerUid,
      cashboxes: state.cashboxes,
      customers: state.customers,
      suppliers: state.suppliers,
    });
    if (entry) {
      newlyAdded.push(entry);
      existingKeys.add(`${keyType}:${v.id}`);
    }
  }

  for (const ct of state.cashTransfers || []) {
    if (ct.status === 'cancelled' || existingKeys.has(`cash_transfer:${ct.id}`)) continue;
    const entry = buildJournalEntryFromCashTransfer({
      transfer: ct,
      accounts: state.accounts,
      existingEntries: allList(),
      actor,
      ownerUserId: ownerUid,
    });
    if (entry) {
      newlyAdded.push(entry);
      existingKeys.add(`cash_transfer:${ct.id}`);
    }
  }

  for (const st of state.stocktakeReports || []) {
    if (st.status !== 'settled' || existingKeys.has(`stocktake:${st.id}`)) continue;
    const entry = buildJournalEntryFromStocktake({
      report: st,
      accounts: state.accounts,
      existingEntries: allList(),
      actor,
      ownerUserId: ownerUid,
    });
    if (entry) {
      newlyAdded.push(entry);
      existingKeys.add(`stocktake:${st.id}`);
    }
  }

  const combined = [...newlyAdded, ...currentEntries].sort((a, b) =>
    b.date === a.date ? b.createdAt.localeCompare(a.createdAt) : b.date.localeCompare(a.date)
  );
  return { entries: combined, addedCount: newlyAdded.length };
}

export interface GeneralLedgerRow {
  entryId: string;
  entryNumber: string;
  date: string;
  description: string;
  referenceNumber?: string;
  partyName?: string;
  memo?: string;
  debit: number;
  credit: number;
  runningBalance: number;
}

export function computeGeneralLedger(params: {
  entries: JournalEntry[];
  account: Account;
  branchId: string | 'all';
  fromDate?: string;
  toDate?: string;
}): {
  openingBalance: number;
  rows: GeneralLedgerRow[];
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
} {
  const debitNormal = params.account.category === 'asset' || params.account.category === 'expense';
  const relevant = params.entries
    .filter((e) => !e.isReversed && (params.branchId === 'all' || e.branchId === params.branchId))
    .sort((a, b) => (a.date === b.date ? a.createdAt.localeCompare(b.createdAt) : a.date.localeCompare(b.date)));

  let openingBalance = 0;
  let running = 0;
  let totalDebit = 0;
  let totalCredit = 0;
  const rows: GeneralLedgerRow[] = [];

  for (const entry of relevant) {
    for (const line of entry.lines) {
      if (line.accountId !== params.account.id && line.accountCode !== params.account.code) continue;
      const netDelta = debitNormal ? line.debit - line.credit : line.credit - line.debit;
      if (params.fromDate && entry.date < params.fromDate) {
        openingBalance = roundMoney(openingBalance + netDelta);
        running = openingBalance;
        continue;
      }
      if (params.toDate && entry.date > params.toDate) continue;
      running = roundMoney(running + netDelta);
      totalDebit = roundMoney(totalDebit + line.debit);
      totalCredit = roundMoney(totalCredit + line.credit);
      rows.push({
        entryId: entry.id,
        entryNumber: entry.entryNumber,
        date: entry.date,
        description: entry.description,
        referenceNumber: entry.referenceNumber,
        partyName: line.partyName,
        memo: line.memo,
        debit: line.debit,
        credit: line.credit,
        runningBalance: running,
      });
    }
  }

  return {
    openingBalance,
    rows,
    totalDebit,
    totalCredit,
    closingBalance: running,
  };
}

export interface TrialBalanceRow {
  accountId: string;
  code: string;
  name: string;
  category: AccountCategory;
  periodDebit: number;
  periodCredit: number;
  closingDebit: number;
  closingCredit: number;
}

export function computeTrialBalance(params: {
  accounts: Account[];
  entries: JournalEntry[];
  branchId: string | 'all';
  fromDate?: string;
  toDate?: string;
}): {
  rows: TrialBalanceRow[];
  totalPeriodDebit: number;
  totalPeriodCredit: number;
  totalClosingDebit: number;
  totalClosingCredit: number;
  isBalanced: boolean;
} {
  const byAcc = new Map<string, { pDr: number; pCr: number; cumDr: number; cumCr: number }>();

  const validEntries = params.entries.filter(
    (e) => !e.isReversed && (params.branchId === 'all' || e.branchId === params.branchId)
  );

  for (const e of validEntries) {
    if (params.toDate && e.date > params.toDate) continue;
    const inPeriod = !params.fromDate || e.date >= params.fromDate;
    for (const l of e.lines) {
      const cur = byAcc.get(l.accountId) || { pDr: 0, pCr: 0, cumDr: 0, cumCr: 0 };
      cur.cumDr = roundMoney(cur.cumDr + l.debit);
      cur.cumCr = roundMoney(cur.cumCr + l.credit);
      if (inPeriod) {
        cur.pDr = roundMoney(cur.pDr + l.debit);
        cur.pCr = roundMoney(cur.pCr + l.credit);
      }
      byAcc.set(l.accountId, cur);
    }
  }

  const rows: TrialBalanceRow[] = [];
  let totalPeriodDebit = 0;
  let totalPeriodCredit = 0;
  let totalClosingDebit = 0;
  let totalClosingCredit = 0;

  const sortedAccounts = [...params.accounts].sort((a, b) =>
    a.code.localeCompare(b.code, undefined, { numeric: true })
  );

  for (const acc of sortedAccounts) {
    const agg = byAcc.get(acc.id);
    if (!agg || (agg.cumDr === 0 && agg.cumCr === 0)) continue;
    const net = roundMoney(agg.cumDr - agg.cumCr);
    const closingDebit = net > 0 ? net : 0;
    const closingCredit = net < 0 ? Math.abs(net) : 0;
    totalPeriodDebit = roundMoney(totalPeriodDebit + agg.pDr);
    totalPeriodCredit = roundMoney(totalPeriodCredit + agg.pCr);
    totalClosingDebit = roundMoney(totalClosingDebit + closingDebit);
    totalClosingCredit = roundMoney(totalClosingCredit + closingCredit);
    rows.push({
      accountId: acc.id,
      code: acc.code,
      name: acc.name,
      category: acc.category,
      periodDebit: agg.pDr,
      periodCredit: agg.pCr,
      closingDebit,
      closingCredit,
    });
  }

  return {
    rows,
    totalPeriodDebit,
    totalPeriodCredit,
    totalClosingDebit,
    totalClosingCredit,
    isBalanced:
      Math.abs(totalPeriodDebit - totalPeriodCredit) <= 0.01 &&
      Math.abs(totalClosingDebit - totalClosingCredit) <= 0.01,
  };
}

export interface IncomeStatementSummary {
  grossSalesRevenue: number;
  salesReturns: number;
  netSalesRevenue: number;
  costOfGoodsSold: number;
  grossProfit: number;
  operatingExpenses: number;
  payrollExpenses: number;
  otherRevenues: number;
  netIncome: number;
  expenseBreakdown: Array<{ label: string; amount: number }>;
}

export function computeIncomeStatement(params: {
  entries: JournalEntry[];
  accounts: Account[];
  invoices: Invoice[];
  vouchers: Voucher[];
  branchId: string | 'all';
  fromDate?: string;
  toDate?: string;
}): IncomeStatementSummary {
  const invs = params.invoices.filter(
    (i) =>
      isPostedInvoiceDoc(i) &&
      (params.branchId === 'all' || i.branchId === params.branchId) &&
      (!params.fromDate || i.date >= params.fromDate) &&
      (!params.toDate || i.date <= params.toDate)
  );
  const grossSalesRevenue = roundMoney(invs.filter((i) => i.type === 'sale').reduce((s, i) => s + i.netTotal, 0));
  const salesReturns = roundMoney(invs.filter((i) => i.type === 'sale_return').reduce((s, i) => s + i.netTotal, 0));
  const netSalesRevenue = roundMoney(grossSalesRevenue - salesReturns);
  const costOfGoodsSold = roundMoney(
    invs.filter((i) => i.type === 'sale').reduce((s, i) => s + (i.totalCost || 0), 0) -
      invs.filter((i) => i.type === 'sale_return').reduce((s, i) => s + (i.totalCost || 0), 0)
  );
  const grossProfit = roundMoney(netSalesRevenue - costOfGoodsSold);

  const vchs = params.vouchers.filter(
    (v) =>
      isPostedVoucherDoc(v) &&
      (params.branchId === 'all' || v.branchId === params.branchId) &&
      (!params.fromDate || v.date >= params.fromDate) &&
      (!params.toDate || v.date <= params.toDate)
  );

  let payrollExpenses = 0;
  let operatingExpenses = 0;
  const byCategory = new Map<string, number>();

  for (const v of vchs) {
    if (v.type === 'salary_payment') {
      payrollExpenses = roundMoney(payrollExpenses + v.amount);
      byCategory.set('رواتب وأجور الموظفين', roundMoney((byCategory.get('رواتب وأجور الموظفين') || 0) + v.amount));
    } else if (v.type === 'general_expense') {
      operatingExpenses = roundMoney(operatingExpenses + v.amount);
      const label = v.expenseCategoryName || 'مصروفات تشغيلية وعامة';
      byCategory.set(label, roundMoney((byCategory.get(label) || 0) + v.amount));
    }
  }

  // Include manual journal entries hitting revenue/expense accounts (not auto-generated from invoices/vouchers)
  let manualRev = 0;
  let manualExp = 0;
  const accCategoryMap = new Map(params.accounts.map((a) => [a.id, a]));
  for (const e of params.entries) {
    if (e.isReversed || e.referenceType !== 'manual') continue;
    if (params.branchId !== 'all' && e.branchId !== params.branchId) continue;
    if (params.fromDate && e.date < params.fromDate) continue;
    if (params.toDate && e.date > params.toDate) continue;
    for (const l of e.lines) {
      const acc = accCategoryMap.get(l.accountId);
      if (!acc) continue;
      if (acc.category === 'revenue') manualRev = roundMoney(manualRev + l.credit - l.debit);
      if (acc.category === 'expense') manualExp = roundMoney(manualExp + l.debit - l.credit);
    }
  }
  if (manualExp > 0) {
    operatingExpenses = roundMoney(operatingExpenses + manualExp);
    byCategory.set('مصروفات بقيود يومية يدوية', roundMoney((byCategory.get('مصروفات بقيود يومية يدوية') || 0) + manualExp));
  }

  const netIncome = roundMoney(grossProfit + manualRev - operatingExpenses - payrollExpenses);
  const expenseBreakdown = Array.from(byCategory.entries())
    .map(([label, amount]) => ({ label, amount }))
    .sort((a, b) => b.amount - a.amount);

  return {
    grossSalesRevenue,
    salesReturns,
    netSalesRevenue,
    costOfGoodsSold,
    grossProfit,
    operatingExpenses,
    payrollExpenses,
    otherRevenues: manualRev,
    netIncome,
    expenseBreakdown,
  };
}

export interface BalanceSheetDiagnostic {
  id: string;
  label: string;
  amount: number;
  detail: string;
  severity: 'error' | 'warning';
  targetNav: 'accounting' | 'parties' | 'inventory' | 'sales' | 'vouchers' | 'admin';
  targetTab?: string;
}

export interface BalanceSheetSummary {
  assets: {
    cashAndCashboxes: number;
    accountsReceivable: number;
    inventoryValuation: number;
    otherAssets: number;
    totalAssets: number;
  };
  liabilities: {
    accountsPayable: number;
    otherLiabilities: number;
    totalLiabilities: number;
  };
  equity: {
    capitalAndOpening: number;
    retainedEarnings: number;
    currentNetIncome: number;
    totalEquity: number;
  };
  totalLiabilitiesAndEquity: number;
  balanceDifference: number;
  isBalanced: boolean;
  unpostedDocsCount: number;
  unbalancedEntriesCount: number;
  diagnostics: BalanceSheetDiagnostic[];
}

export function computeBalanceSheet(params: {
  state: AppState;
  branchId: string | 'all';
  asOfDate?: string;
}): BalanceSheetSummary {
  const { state, branchId, asOfDate } = params;
  const inBranch = (bId?: string | null) => branchId === 'all' || bId === branchId;
  const accounts = state.accounts || [];
  const leafAccounts = accounts.filter((a) => !isGroupAccount(a.id, accounts) && inBranch(a.branchId));
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const entries = state.journalEntries || [];

  // Identify subledger-linked GL accounts so we never double-count
  const cashboxAccountIds = new Set(
    state.cashboxes.map((c) => c.accountId).filter(Boolean) as string[]
  );
  const isCashGlAccount = (a: Account) =>
    Boolean(a.linkedCashboxId) ||
    cashboxAccountIds.has(a.id) ||
    a.id === 'acc-101' ||
    a.id === 'acc-101-main';
  const isArGlAccount = (a: Account) => Boolean(a.linkedCustomerId) || a.id === 'acc-102';
  const isInvGlAccount = (a: Account) => Boolean(a.linkedItemId) || a.id === 'acc-104';
  const isApGlAccount = (a: Account) => Boolean(a.linkedSupplierId) || a.id === 'acc-201';

  // Rollback delta from posted (non-reversed) journal entries strictly AFTER asOfDate
  // so that Balance Sheet balances match income.netIncome for the selected historical date.
  const accountDeltaAfter = new Map<string, number>();
  let cashAfterDelta = 0;
  let arAfterDelta = 0;
  let invAfterDelta = 0;
  let apAfterDelta = 0;

  if (asOfDate) {
    for (const entry of entries) {
      if (entry.isReversed || !inBranch(entry.branchId) || !entry.date || entry.date <= asOfDate) {
        continue;
      }
      for (const line of entry.lines || []) {
        const acc = accountById.get(line.accountId);
        if (!acc || isGroupAccount(acc.id, accounts) || !inBranch(acc.branchId)) continue;
        const dr = Number(line.debit) || 0;
        const cr = Number(line.credit) || 0;
        const isDebitNormal = acc.category === 'asset' || acc.category === 'expense';
        const lineDelta = isDebitNormal ? dr - cr : cr - dr;
        accountDeltaAfter.set(acc.id, roundMoney((accountDeltaAfter.get(acc.id) || 0) + lineDelta));

        if (isCashGlAccount(acc)) cashAfterDelta += dr - cr;
        else if (isArGlAccount(acc)) arAfterDelta += dr - cr;
        else if (isInvGlAccount(acc)) invAfterDelta += dr - cr;
        else if (isApGlAccount(acc)) apAfterDelta += cr - dr;
      }
    }
  }
  const glAsOf = (a: Account) => roundMoney((Number(a.balance) || 0) - (accountDeltaAfter.get(a.id) || 0));

  // Subledger balances (single source of truth for cash, AR, inventory, AP), rolled back to asOfDate when set
  const scopedCashboxes = state.cashboxes.filter((c) => inBranch(c.branchId));
  const cashAndCashboxes = roundMoney(
    scopedCashboxes.reduce((s, c) => s + c.balance, 0) - cashAfterDelta
  );

  const scopedCustomers = state.customers.filter((c) => inBranch(c.branchId));
  const rawAr = roundMoney(
    scopedCustomers.filter((c) => c.balance > 0).reduce((s, c) => s + c.balance, 0)
  );
  const rawCustomerPrepayments = roundMoney(
    scopedCustomers.filter((c) => c.balance < 0).reduce((s, c) => s + Math.abs(c.balance), 0)
  );
  const netCustomerSubledger = roundMoney(rawAr - rawCustomerPrepayments - arAfterDelta);
  const accountsReceivable = netCustomerSubledger >= 0 ? netCustomerSubledger : 0;
  const customerPrepayments = netCustomerSubledger < 0 ? Math.abs(netCustomerSubledger) : 0;

  const whIds = new Set(state.warehouses.filter((w) => inBranch(w.branchId)).map((w) => w.id));
  const rawInventoryValuation = roundMoney(
    state.items
      .filter((i) => inBranch(i.branchId))
      .reduce((sum, i) => {
        const qty = Object.entries(i.stockByWarehouse)
          .filter(([wId]) => whIds.has(wId))
          .reduce((q, [, v]) => q + (Number(v) || 0), 0);
        return sum + qty * (i.costPrice || 0);
      }, 0)
  );
  const inventoryValuation = roundMoney(rawInventoryValuation - invAfterDelta);

  const otherAssets = roundMoney(
    leafAccounts
      .filter(
        (a) =>
          a.category === 'asset' &&
          !isCashGlAccount(a) &&
          !isArGlAccount(a) &&
          !isInvGlAccount(a)
      )
      .reduce((s, a) => s + glAsOf(a), 0)
  );

  const totalAssets = roundMoney(cashAndCashboxes + accountsReceivable + inventoryValuation + otherAssets);

  const scopedSuppliers = state.suppliers.filter((s) => inBranch(s.branchId));
  const rawAp = roundMoney(
    scopedSuppliers.filter((s) => s.balance > 0).reduce((s, x) => s + x.balance, 0)
  );
  const rawSupplierPrepayments = roundMoney(
    scopedSuppliers.filter((s) => s.balance < 0).reduce((s, x) => s + Math.abs(x.balance), 0)
  );
  const netSupplierSubledger = roundMoney(rawAp - rawSupplierPrepayments - apAfterDelta);
  const accountsPayable = netSupplierSubledger >= 0 ? netSupplierSubledger : 0;

  const otherLiabilities = roundMoney(
    customerPrepayments +
      leafAccounts
        .filter((a) => a.category === 'liability' && !isApGlAccount(a))
        .reduce((s, a) => s + glAsOf(a), 0)
  );
  const totalLiabilities = roundMoney(accountsPayable + otherLiabilities);

  const income = computeIncomeStatement({
    entries,
    accounts,
    invoices: state.invoices,
    vouchers: state.vouchers,
    branchId,
    toDate: asOfDate,
  });

  // Honest equity calculation from actual leaf equity accounts (NO fake plug!)
  const retainedEarnings = roundMoney(
    leafAccounts
      .filter((a) => a.category === 'equity' && a.id === 'acc-302')
      .reduce((s, a) => s + glAsOf(a), 0)
  );
  const capitalAndOpening = roundMoney(
    leafAccounts
      .filter((a) => a.category === 'equity' && a.id !== 'acc-302')
      .reduce((s, a) => s + glAsOf(a), 0)
  );
  const totalEquity = roundMoney(capitalAndOpening + retainedEarnings + income.netIncome);
  const totalLiabilitiesAndEquity = roundMoney(totalLiabilities + totalEquity);
  const balanceDifference = roundMoney(totalAssets - totalLiabilitiesAndEquity);

  // Pinpoint diagnostics — names the EXACT documents, entries, and accounts behind any imbalance
  const postedKeys = new Set(
    entries
      .filter((e) => !e.isReversed && e.referenceType && e.referenceId)
      .map((e) => `${e.referenceType}:${e.referenceId}`)
  );
  const unpostedInvoices = state.invoices.filter(
    (inv) =>
      inBranch(inv.branchId) &&
      isPostedInvoiceDoc(inv) &&
      (!asOfDate || inv.date <= asOfDate) &&
      !postedKeys.has(`invoice:${inv.id}`)
  );
  const unpostedVouchers = state.vouchers.filter(
    (v) =>
      inBranch(v.branchId) &&
      isPostedVoucherDoc(v) &&
      (!asOfDate || v.date <= asOfDate) &&
      !postedKeys.has(`voucher:${v.id}`) &&
      !postedKeys.has(`payroll:${v.id}`)
  );
  const unpostedDocsCount = unpostedInvoices.length + unpostedVouchers.length;

  const unbalancedEntries = entries.filter(
    (e) =>
      !e.isReversed &&
      inBranch(e.branchId) &&
      (!asOfDate || e.date <= asOfDate) &&
      Math.abs(roundMoney((e.totalDebit || 0) - (e.totalCredit || 0))) > 0.01
  );
  const unbalancedAmount = roundMoney(
    unbalancedEntries.reduce((s, e) => s + ((e.totalDebit || 0) - (e.totalCredit || 0)), 0)
  );

  const diagnostics: BalanceSheetDiagnostic[] = [];

  if (unpostedDocsCount > 0) {
    const unpostedTotal = roundMoney(
      unpostedInvoices.reduce((s, i) => s + (i.netTotal || 0), 0) +
        unpostedVouchers.reduce((s, v) => s + (v.amount || 0), 0)
    );
    const sampleInv = unpostedInvoices.slice(0, 4).map((i) => i.invoiceNumber).filter(Boolean);
    const sampleVch = unpostedVouchers.slice(0, 4).map((v) => v.voucherNumber).filter(Boolean);
    const refs = [...sampleInv, ...sampleVch].slice(0, 5);
    diagnostics.push({
      id: 'unposted_docs',
      label: 'مستندات لم تُرحّل تلقائياً لدفتر اليومية',
      amount: unpostedTotal,
      detail: `${unpostedInvoices.length} فاتورة و ${unpostedVouchers.length} سند غير مرحّل${
        refs.length > 0 ? ` — أمثلة: ${refs.join('، ')}` : ''
      }.`,
      severity: 'error',
      targetNav: 'accounting',
      targetTab: 'journal',
    });
  }

  if (unbalancedEntries.length > 0) {
    diagnostics.push({
      id: 'unbalanced_entries',
      label: 'قيود يومية غير متوازنة',
      amount: unbalancedAmount,
      detail: `يوجد ${unbalancedEntries.length} قيد غير متوازن (المدين لا يساوي الدائن): ${unbalancedEntries
        .slice(0, 5)
        .map((e) => `${e.entryNumber} (${roundMoney((e.totalDebit || 0) - (e.totalCredit || 0))})`)
        .join('، ')}`,
      severity: 'error',
      targetNav: 'accounting',
      targetTab: 'journal',
    });
  }

  if (Math.abs(balanceDifference) > 0.05) {
    const cashGlTotal = roundMoney(
      leafAccounts.filter(isCashGlAccount).reduce((s, a) => s + glAsOf(a), 0)
    );
    const cashDiff = roundMoney(cashAndCashboxes - cashGlTotal);
    if (Math.abs(cashDiff) > 0.05) {
      const cashNames = scopedCashboxes.slice(0, 3).map((c) => c.name).join('، ');
      diagnostics.push({
        id: 'cashbox_gl_diff',
        label: 'فرق بين الصناديق وحساباتها في شجرة الحسابات',
        amount: cashDiff,
        detail: `رصيد الصناديق (${cashAndCashboxes.toLocaleString('en-US')}) ≠ حسابات النقدية بالأستاذ (${cashGlTotal.toLocaleString('en-US')})${
          cashNames ? ` — تحقق من: ${cashNames}` : ''
        }.`,
        severity: 'error',
        targetNav: 'accounting',
        targetTab: 'cashboxes',
      });
    }

    const arGlTotal = roundMoney(
      leafAccounts.filter(isArGlAccount).reduce((s, a) => s + glAsOf(a), 0)
    );
    const arDiff = roundMoney(netCustomerSubledger - arGlTotal);
    if (Math.abs(arDiff) > 0.05) {
      const mismatchedCusts = scopedCustomers
        .filter((cust) => {
          const linked = leafAccounts.find((a) => a.linkedCustomerId === cust.id);
          return linked ? Math.abs(roundMoney((cust.balance || 0) - glAsOf(linked))) > 0.05 : false;
        })
        .slice(0, 4)
        .map((cust) => cust.name);
      diagnostics.push({
        id: 'ar_gl_diff',
        label: 'فرق بين ذمم العملاء وحساب العملاء في الأستاذ',
        amount: arDiff,
        detail: `صافي ذمم العملاء (${netCustomerSubledger.toLocaleString('en-US')}) ≠ حساب العملاء بالأستاذ (${arGlTotal.toLocaleString('en-US')})${
          mismatchedCusts.length > 0 ? ` — العملاء المختلفون: ${mismatchedCusts.join('، ')}` : ''
        }.`,
        severity: 'error',
        targetNav: 'parties',
      });
    }

    const apGlTotal = roundMoney(
      leafAccounts.filter(isApGlAccount).reduce((s, a) => s + glAsOf(a), 0)
    );
    const apDiff = roundMoney(netSupplierSubledger - apGlTotal);
    if (Math.abs(apDiff) > 0.05) {
      const mismatchedSups = scopedSuppliers
        .filter((sup) => {
          const linked = leafAccounts.find((a) => a.linkedSupplierId === sup.id);
          return linked ? Math.abs(roundMoney((sup.balance || 0) - glAsOf(linked))) > 0.05 : false;
        })
        .slice(0, 4)
        .map((sup) => sup.name);
      diagnostics.push({
        id: 'ap_gl_diff',
        label: 'فرق بين ذمم الموردين وحساب الموردين في الأستاذ',
        amount: apDiff,
        detail: `صافي ذمم الموردين (${netSupplierSubledger.toLocaleString('en-US')}) ≠ حساب الموردين بالأستاذ (${apGlTotal.toLocaleString('en-US')})${
          mismatchedSups.length > 0 ? ` — الموردون المختلفون: ${mismatchedSups.join('، ')}` : ''
        }.`,
        severity: 'error',
        targetNav: 'parties',
      });
    }

    const invGlTotal = roundMoney(
      leafAccounts.filter(isInvGlAccount).reduce((s, a) => s + glAsOf(a), 0)
    );
    const invDiff = roundMoney(inventoryValuation - invGlTotal);
    if (Math.abs(invDiff) > 0.05) {
      diagnostics.push({
        id: 'inv_gl_diff',
        label: 'فرق بين قيمة المخزون الفعلي وحساب المخزون في الأستاذ',
        amount: invDiff,
        detail: `قيمة المخزون (${inventoryValuation.toLocaleString('en-US')}) ≠ حساب المخزون بالأستاذ (${invGlTotal.toLocaleString('en-US')}). تحقق من الأصناف أو الجرد المعدّل دون قيد تسوية.`,
        severity: 'error',
        targetNav: 'inventory',
      });
    }

    const explainedBySubledgers = roundMoney(cashDiff + arDiff - apDiff + invDiff);
    const residualGap = roundMoney(balanceDifference - explainedBySubledgers);
    if (Math.abs(residualGap) > 0.05 || diagnostics.length === 0) {
      const gapValue = Math.abs(residualGap) > 0.05 ? residualGap : balanceDifference;
      const missingBranchIds = Array.from(
        new Set(
          [
            ...scopedCustomers.filter((c) => Math.abs(c.balance) > 0.01).map((c) => c.branchId),
            ...scopedSuppliers.filter((s) => Math.abs(s.balance) > 0.01).map((s) => s.branchId),
          ].filter(Boolean)
        )
      );
      const branchLabel =
        missingBranchIds.length > 0
          ? state.branches
              .filter((b) => missingBranchIds.includes(b.id))
              .slice(0, 3)
              .map((b) => b.name)
              .join('، ')
          : '';
      diagnostics.push({
        id: 'equity_opening_gap',
        label:
          gapValue > 0
            ? 'زيادة في الأصول غير مقابَلة برأس المال أو الأرصدة الافتتاحية'
            : 'زيادة في الخصوم/حقوق الملكية غير مقابَلة بأصول',
        amount: gapValue,
        detail: `غالباً ناتج عن رصيد افتتاحي (عميل/مورد/بضاعة/صندوق) أُدخل دون قيد مقابل في حساب رأس المال والأرصدة الافتتاحية (301)${
          branchLabel ? ` — الفروع النشطة: ${branchLabel}` : ''
        }.`,
        severity: 'warning',
        targetNav: 'accounting',
        targetTab: 'coa',
      });
    }
  }

  return {
    assets: {
      cashAndCashboxes,
      accountsReceivable,
      inventoryValuation,
      otherAssets,
      totalAssets,
    },
    liabilities: {
      accountsPayable,
      otherLiabilities,
      totalLiabilities,
    },
    equity: {
      capitalAndOpening,
      retainedEarnings,
      currentNetIncome: income.netIncome,
      totalEquity,
    },
    totalLiabilitiesAndEquity,
    balanceDifference,
    isBalanced: Math.abs(balanceDifference) <= 0.05,
    unpostedDocsCount,
    unbalancedEntriesCount: unbalancedEntries.length,
    diagnostics,
  };
}

export interface InvoiceArAgingRow {
  customerId: string;
  customerName: string;
  phone: string;
  branchId: string;
  totalBalance: number;
  ledgerBalance: number;
  balanceDiff: number;
  hasDiscrepancy: boolean;
  currentNotYetDue: number;
  bucket1to30: number;
  bucket0to30: number;
  bucket31to60: number;
  bucket61to90: number;
  bucket90Plus: number;
  overdueAmount: number;
  oldestDueInvoiceDate: string;
  oldestOpenInvoiceNumber: string;
  dueDate: string;
  maxAgeDays: number;
  creditLimitUtilizationPct: number;
  lastPaymentAmount: number;
  lastPaymentDate?: string;
  riskTier: RiskTier;
}

export function computeInvoiceLevelArAging(params: {
  customers: Customer[];
  invoices: Invoice[];
  vouchers?: Voucher[];
  journalEntries?: JournalEntry[];
  asOfDate: string;
  defaultGraceDays?: number;
}): InvoiceArAgingRow[] {
  const result = computeCustomerAgingAndOverdue({
    customers: params.customers,
    invoices: params.invoices,
    vouchers: params.vouchers || [],
    journalEntries: params.journalEntries || [],
    asOfDate: params.asOfDate,
    defaultGraceDays: params.defaultGraceDays ?? 30,
  });

  return result.rows
    .filter((r) => r.ledgerBalance > 0.009)
    .map((r) => ({
      customerId: r.customerId,
      customerName: r.customerName,
      phone: r.phone,
      branchId: r.branchId,
      totalBalance: r.ledgerBalance,
      ledgerBalance: r.ledgerBalance,
      balanceDiff: r.balanceDiff,
      hasDiscrepancy: r.hasBalanceDiscrepancy,
      currentNotYetDue: r.currentNotYetDue,
      bucket1to30: r.bucket1to30,
      bucket0to30: roundMoney(r.currentNotYetDue + r.bucket1to30),
      bucket31to60: r.bucket31to60,
      bucket61to90: r.bucket61to90,
      bucket90Plus: r.bucket90Plus,
      overdueAmount: r.overdueAmount,
      oldestDueInvoiceDate: r.oldestOpenInvoiceDate || params.asOfDate,
      oldestOpenInvoiceNumber: r.oldestOpenInvoiceNumber || '—',
      dueDate: r.oldestOpenInvoiceDueDate || params.asOfDate,
      maxAgeDays: r.maxAgeDays,
      creditLimitUtilizationPct: r.creditUtilizationPct ?? 0,
      lastPaymentAmount: r.lastPaymentAmount,
      lastPaymentDate: r.lastPaymentDate || undefined,
      riskTier: r.riskTier,
    }))
    .sort((a, b) => b.totalBalance - a.totalBalance);
}

// ============================================================================
// SAFE YEAR-END CLOSING ENGINE (REVENUE & EXPENSE -> RETAINED EARNINGS ONLY)
// ============================================================================

export interface YearEndClosingAccountRow {
  accountId: string;
  accountCode: string;
  accountName: string;
  category: 'revenue' | 'expense';
  balance: number;
}

export interface YearEndClosingPreview {
  closingDate: string;
  branchId: string | 'all';
  revenueRows: YearEndClosingAccountRow[];
  expenseRows: YearEndClosingAccountRow[];
  totalRevenue: number;
  totalExpense: number;
  netIncome: number;
  retainedEarningsAccountId: string;
  retainedEarningsAccountName: string;
  untouchedGuarantee: {
    customersCount: number;
    suppliersCount: number;
    cashboxesCount: number;
    assetsKept: boolean;
    liabilitiesKept: boolean;
    capitalKept: boolean;
  };
}

/**
 * معاينة إقفال السنة المالية:
 * تقفل حصرياً حسابات الإيرادات (4xx) والمصروفات والتكاليف (5xx) في حساب الأرباح المبقاة والمدوّرة (acc-302).
 * ولا تمسّ إطلاقاً حسابات العملاء، الموردين، الصناديق، البنوك، المخزون، الأصول، الالتزامات، أو رأس المال.
 */
export function computeYearEndClosingPreview(params: {
  state: AppState;
  closingDate: string;
  branchId: string | 'all';
}): YearEndClosingPreview {
  const { state, closingDate, branchId } = params;
  const entries = (state.journalEntries || []).filter(
    (e) =>
      !e.isReversed &&
      e.date <= closingDate &&
      (branchId === 'all' || e.branchId === branchId)
  );
  const netByAccount = new Map<string, { debit: number; credit: number }>();
  for (const e of entries) {
    for (const l of e.lines || []) {
      const prev = netByAccount.get(l.accountId) || { debit: 0, credit: 0 };
      prev.debit = roundMoney(prev.debit + (Number(l.debit) || 0));
      prev.credit = roundMoney(prev.credit + (Number(l.credit) || 0));
      netByAccount.set(l.accountId, prev);
    }
  }

  const revenueRows: YearEndClosingAccountRow[] = [];
  const expenseRows: YearEndClosingAccountRow[] = [];
  for (const acc of state.accounts) {
    if (acc.category !== 'revenue' && acc.category !== 'expense') continue;
    if (isGroupAccount(acc.id, state.accounts)) continue;
    const agg = netByAccount.get(acc.id);
    if (!agg) continue;
    const balance =
      acc.category === 'revenue'
        ? roundMoney(agg.credit - agg.debit)
        : roundMoney(agg.debit - agg.credit);
    if (Math.abs(balance) < 0.01) continue;
    const row: YearEndClosingAccountRow = {
      accountId: acc.id,
      accountCode: acc.code,
      accountName: acc.name,
      category: acc.category,
      balance,
    };
    if (acc.category === 'revenue') revenueRows.push(row);
    else expenseRows.push(row);
  }

  const totalRevenue = roundMoney(revenueRows.reduce((s, r) => s + r.balance, 0));
  const totalExpense = roundMoney(expenseRows.reduce((s, r) => s + r.balance, 0));
  const netIncome = roundMoney(totalRevenue - totalExpense);
  const retainedAcc = resolveAccount(
    state.accounts,
    ['acc-302'],
    'equity',
    '3102',
    'الأرباح المبقاة والمدوّرة'
  );

  const inBranch = (bid: string) => branchId === 'all' || bid === branchId;
  return {
    closingDate,
    branchId,
    revenueRows,
    expenseRows,
    totalRevenue,
    totalExpense,
    netIncome,
    retainedEarningsAccountId: retainedAcc.accountId,
    retainedEarningsAccountName: retainedAcc.accountName,
    untouchedGuarantee: {
      customersCount: state.customers.filter((c) => inBranch(c.branchId)).length,
      suppliersCount: state.suppliers.filter((s) => inBranch(s.branchId)).length,
      cashboxesCount: state.cashboxes.filter((cb) => inBranch(cb.branchId)).length,
      assetsKept: true,
      liabilitiesKept: true,
      capitalKept: true,
    },
  };
}

/**
 * إنشاء قيد إقفال السنة المالية المتوازن:
 * يقفل الإيرادات والمصروفات فقط ويُرحّل صافي الربح/الخسارة إلى الأرباح المبقاة (acc-302).
 * يضمن محاسبياً عدم تصفير أو المساس بأي حساب ميزانية (عملاء/موردين/صناديق/مخزون/أصول/التزامات/رأس مال).
 */
export function buildYearEndClosingJournalEntry(params: {
  state: AppState;
  closingDate: string;
  branchId: string;
  actor: JournalActor;
  ownerUserId?: string;
  notes?: string;
}): { ok: true; entry: JournalEntry; preview: YearEndClosingPreview } | { ok: false; error: string } {
  const { state, closingDate, branchId, actor, ownerUserId, notes } = params;
  const preview = computeYearEndClosingPreview({ state, closingDate, branchId });
  if (preview.revenueRows.length === 0 && preview.expenseRows.length === 0) {
    return {
      ok: false,
      error: 'لا توجد أرصدة إيرادات أو مصروفات مفتوحة لإقفالها في هذه الفترة.',
    };
  }

  const lines: Array<Omit<JournalLine, 'id'>> = [];
  for (const r of preview.revenueRows) {
    // Close positive revenue by debiting; close negative revenue (returns/contra) by crediting
    lines.push({
      accountId: r.accountId,
      accountCode: r.accountCode,
      accountName: r.accountName,
      debit: r.balance > 0 ? r.balance : 0,
      credit: r.balance < 0 ? Math.abs(r.balance) : 0,
      memo: `إقفال إيرادات حتى ${closingDate}`,
    });
  }
  for (const e of preview.expenseRows) {
    // Close positive expense by crediting; close negative expense by debiting
    lines.push({
      accountId: e.accountId,
      accountCode: e.accountCode,
      accountName: e.accountName,
      debit: e.balance < 0 ? Math.abs(e.balance) : 0,
      credit: e.balance > 0 ? e.balance : 0,
      memo: `إقفال مصروفات حتى ${closingDate}`,
    });
  }

  const retainedAcc = resolveAccount(
    state.accounts,
    ['acc-302'],
    'equity',
    '3102',
    'الأرباح المبقاة والمدوّرة'
  );
  if (Math.abs(preview.netIncome) >= 0.01) {
    lines.push({
      ...retainedAcc,
      debit: preview.netIncome < 0 ? Math.abs(preview.netIncome) : 0,
      credit: preview.netIncome > 0 ? preview.netIncome : 0,
      memo:
        preview.netIncome >= 0
          ? `ترحيل صافي الربح إلى الأرباح المبقاة (${closingDate})`
          : `ترحيل صافي الخسارة إلى الأرباح المبقاة (${closingDate})`,
    });
  }

  const yearLabel = closingDate.slice(0, 4);
  const res = createBalancedJournalEntry({
    branchId,
    date: closingDate,
    existingEntries: state.journalEntries || [],
    accounts: state.accounts,
    referenceType: 'manual',
    referenceId: `year-end-close-${branchId}-${yearLabel}`,
    referenceNumber: `CLS-${yearLabel}`,
    description:
      notes?.trim() ||
      `قيد إقفال السنة المالية ${yearLabel} — ترحيل الإيرادات والمصروفات للأرباح المبقاة (مع الإبقاء الكامل على أرصدة العملاء والموردين والصناديق والأصول)`,
    lines,
    actor,
    ownerUserId,
  });

  if (!res.ok) {
    return { ok: false, error: res.error };
  }
  return { ok: true, entry: res.entry, preview };
}

