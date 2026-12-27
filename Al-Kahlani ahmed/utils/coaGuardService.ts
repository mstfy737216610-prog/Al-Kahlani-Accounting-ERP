import type {
  Account,
  AccountCategory,
  AppState,
  Cashbox,
  Customer,
  InventoryItem,
  Supplier,
} from '../types/accounting';
import { normalizeArabicText } from './erpHelpers';
import { roundMoney } from './rules';

export const EMPLOYEE_ELIGIBLE_PARENT_IDS = new Set<string>(['acc-501', 'acc-105']);
export const BLOCKED_EMPLOYEE_PARENT_IDS = new Set<string>([
  'acc-101',
  'acc-102',
  'acc-103',
  'acc-104',
  'acc-120',
  'acc-201',
]);

export function isEmployeeLinkingAllowedForParent(
  parentId: string | null | undefined,
  category: AccountCategory,
  accounts: Account[]
): boolean {
  if (!parentId) return false;
  if (BLOCKED_EMPLOYEE_PARENT_IDS.has(parentId)) return false;
  if (EMPLOYEE_ELIGIBLE_PARENT_IDS.has(parentId)) return true;

  // Walk up parent chain to see if it belongs to employee salaries (acc-501) or employee custody/advances (acc-105)
  let currentId: string | null | undefined = parentId;
  const visited = new Set<string>();
  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    if (BLOCKED_EMPLOYEE_PARENT_IDS.has(currentId)) return false;
    if (EMPLOYEE_ELIGIBLE_PARENT_IDS.has(currentId)) return true;
    const node = accounts.find((a) => a.id === currentId);
    currentId = node?.parentId;
  }
  return category === 'expense' && parentId === 'acc-501';
}

export function validateAccountSaveGuard(params: {
  id?: string;
  code: string;
  name: string;
  category: AccountCategory;
  parentId: string | null;
  branchId: string | null;
  linkAsEmployee?: boolean;
  accounts: Account[];
}): { ok: boolean; error?: string; resolvedCategory: AccountCategory } {
  const cleanCode = (params.code || '').trim();
  const cleanName = (params.name || '').trim();
  if (!cleanCode || !cleanName) {
    return {
      ok: false,
      error: 'يرجى إدخال رمز الحساب واسم الحساب.',
      resolvedCategory: params.category,
    };
  }

  let resolvedCategory: AccountCategory = params.category;
  if (params.parentId) {
    const parentAcc = params.accounts.find((a) => a.id === params.parentId);
    if (!parentAcc) {
      return {
        ok: false,
        error: 'الحساب الأب المحدد غير موجود في شجرة الحسابات.',
        resolvedCategory,
      };
    }
    if (params.id && parentAcc.id === params.id) {
      return {
        ok: false,
        error: 'لا يمكن جعل الحساب أباً لنفسه.',
        resolvedCategory,
      };
    }
    // Walk full ancestor chain to block indirect circular references (A -> B -> C -> A)
    if (params.id) {
      let cursor: string | null | undefined = parentAcc.parentId;
      const visited = new Set<string>([parentAcc.id]);
      while (cursor && !visited.has(cursor)) {
        if (cursor === params.id) {
          return {
            ok: false,
            error: 'علاقة دائرية غير مسموح بها: الحساب الأب المحدد يتبع لهذا الحساب بالفعل.',
            resolvedCategory,
          };
        }
        visited.add(cursor);
        const ancestor = params.accounts.find((a) => a.id === cursor);
        cursor = ancestor?.parentId;
      }
    }
    resolvedCategory = parentAcc.category;
  }

  if (params.linkAsEmployee) {
    const allowed = isEmployeeLinkingAllowedForParent(
      params.parentId,
      resolvedCategory,
      params.accounts
    );
    if (!allowed) {
      return {
        ok: false,
        error:
          'لا يُسمح بربط حساب موظف تحت حسابات الصناديق أو البنوك أو العملاء أو المخزون أو الأصول. يجب أن يكون الأب «رواتب وأجور الموظفين (5101)» أو «عُهد وسُلف الموظفين (1105)».',
        resolvedCategory,
      };
    }
  }

  // Company-wide unique account code check (prevents cross-branch code collisions)
  const dupCode = params.accounts.find(
    (a) =>
      a.id !== params.id &&
      a.code.trim().toLowerCase() === cleanCode.toLowerCase()
  );
  if (dupCode) {
    return {
      ok: false,
      error: `رمز الحساب (${cleanCode}) مستخدم بالفعل على مستوى الشركة للحساب «${dupCode.name}».`,
      resolvedCategory,
    };
  }

  const normName = normalizeArabicText(cleanName);
  const dupName = params.accounts.find(
    (a) =>
      a.id !== params.id &&
      normalizeArabicText(a.name) === normName &&
      (a.branchId || null) === (params.branchId || null)
  );
  if (dupName) {
    return {
      ok: false,
      error: `اسم الحساب (${cleanName}) مسجل بالفعل بنفس الاسم في نفس النطاق.`,
      resolvedCategory,
    };
  }

  return { ok: true, resolvedCategory };
}

export function generateNextChildAccountCode(
  parentId: string,
  accounts: Account[],
  fallbackPrefix = '1101'
): string {
  const parent = accounts.find((a) => a.id === parentId);
  const parentCode = (parent?.code || fallbackPrefix).trim();
  const siblings = accounts.filter((a) => a.parentId === parentId);
  const used = new Set(accounts.map((a) => a.code.trim()));
  let seq = siblings.length + 1;
  while (true) {
    const candidate = `${parentCode}${String(seq).padStart(2, '0')}`;
    if (!used.has(candidate)) return candidate;
    seq++;
  }
}

export function buildChildAccountForCashbox(params: {
  cashbox: Cashbox;
  accounts: Account[];
}): Account {
  const { cashbox, accounts } = params;
  const code = generateNextChildAccountCode('acc-101', accounts, '1101');
  return {
    id: cashbox.accountId || `acc-cb-${cashbox.id}`,
    code,
    name: cashbox.name.trim(),
    category: 'asset',
    parentId: 'acc-101',
    branchId: cashbox.branchId,
    balance: roundMoney(cashbox.balance),
    isSystem: false,
    isActive: true,
    linkedCashboxId: cashbox.id,
  };
}

export function buildChildAccountForItem(params: {
  item: InventoryItem;
  accounts: Account[];
}): Account {
  const { item, accounts } = params;
  const code = generateNextChildAccountCode('acc-104', accounts, '1104');
  const totalQty = Object.values(item.stockByWarehouse || {}).reduce(
    (s, q) => s + (Number(q) || 0),
    0
  );
  return {
    id: `acc-item-${item.id}`,
    code,
    name: `مخزون: ${item.name.trim()}`,
    category: 'asset',
    parentId: 'acc-104',
    branchId: item.branchId,
    balance: roundMoney(totalQty * (item.costPrice || 0)),
    isSystem: false,
    isActive: true,
    linkedItemId: item.id,
  };
}

export function validateItemSaveGuard(params: {
  id?: string;
  code: string;
  barcode?: string;
  name: string;
  branchId: string;
  items: InventoryItem[];
}): { ok: boolean; error?: string } {
  const cleanCode = (params.code || '').trim().toLowerCase();
  const cleanBarcode = (params.barcode || '').trim().toLowerCase();
  const cleanName = normalizeArabicText(params.name || '');

  if (!cleanCode || !cleanName) {
    return { ok: false, error: 'يرجى إدخال رمز الصنف واسم الصنف.' };
  }

  const scoped = params.items.filter(
    (it) => it.id !== params.id && it.branchId === params.branchId
  );

  const dupCode = scoped.find((it) => it.code.trim().toLowerCase() === cleanCode);
  if (dupCode) {
    return {
      ok: false,
      error: `رمز الصنف (${params.code}) مستخدم بالفعل للصنف «${dupCode.name}» في هذا الفرع.`,
    };
  }

  if (cleanBarcode) {
    const dupBarcode = scoped.find(
      (it) => (it.barcode || '').trim().toLowerCase() === cleanBarcode
    );
    if (dupBarcode) {
      return {
        ok: false,
        error: `الباركود (${params.barcode}) مستخدم بالفعل للصنف «${dupBarcode.name}».`,
      };
    }
  }

  const dupName = scoped.find((it) => normalizeArabicText(it.name) === cleanName);
  if (dupName) {
    return {
      ok: false,
      error: `اسم الصنف «${params.name.trim()}» مسجل مسبقاً في هذا الفرع.`,
    };
  }

  return { ok: true };
}

export function validateCustomerSaveGuard(params: {
  id?: string;
  name: string;
  phone?: string;
  branchId: string;
  customers: Customer[];
}): { ok: boolean; error?: string; warning?: string } {
  const cleanName = normalizeArabicText(params.name || '');
  const cleanPhone = (params.phone || '').replace(/[^\d]/g, '');
  if (!cleanName) {
    return { ok: false, error: 'يرجى إدخال اسم العميل.' };
  }

  const scoped = params.customers.filter(
    (c) => c.id !== params.id && c.branchId === params.branchId
  );

  const dupName = scoped.find((c) => normalizeArabicText(c.name) === cleanName);
  if (dupName) {
    return {
      ok: false,
      error: `العميل «${params.name.trim()}» مسجل بالفعل في هذا الفرع برمز (${dupName.code}).`,
    };
  }

  if (cleanPhone.length >= 6) {
    const dupPhone = scoped.find(
      (c) => (c.phone || '').replace(/[^\d]/g, '') === cleanPhone
    );
    if (dupPhone) {
      return {
        ok: true,
        warning: `تنبيه: رقم الهاتف (${params.phone}) مشترك مع العميل «${dupPhone.name}» في هذا الفرع (شريك/قريب/ضامن).`,
      };
    }
  }

  return { ok: true };
}

export function validateSupplierSaveGuard(params: {
  id?: string;
  name: string;
  phone?: string;
  branchId: string;
  suppliers: Supplier[];
}): { ok: boolean; error?: string } {
  const cleanName = normalizeArabicText(params.name || '');
  if (!cleanName) {
    return { ok: false, error: 'يرجى إدخال اسم المورد.' };
  }

  const scoped = params.suppliers.filter(
    (s) => s.id !== params.id && s.branchId === params.branchId
  );

  const dupName = scoped.find((s) => normalizeArabicText(s.name) === cleanName);
  if (dupName) {
    return {
      ok: false,
      error: `المورد «${params.name.trim()}» مسجل بالفعل في هذا الفرع برمز (${dupName.code}).`,
    };
  }

  return { ok: true };
}

export function checkAccountCanDelete(
  accountId: string,
  state: Pick<
    AppState,
    'accounts' | 'vouchers' | 'journalEntries' | 'cashboxes' | 'employees' | 'budgets'
  >
): { ok: boolean; canArchiveOnly: boolean; reason?: string } {
  const acc = state.accounts.find((a) => a.id === accountId);
  if (!acc) return { ok: false, canArchiveOnly: false, reason: 'الحساب غير موجود.' };
  if (acc.isSystem) {
    return {
      ok: false,
      canArchiveOnly: false,
      reason: 'حساب نظام أساسي — لا يمكن حذفه أو تعطيله.',
    };
  }
  const hasChildren = state.accounts.some((a) => a.parentId === accountId);
  if (hasChildren) {
    return {
      ok: false,
      canArchiveOnly: true,
      reason: 'الحساب يحتوي على حسابات فرعية — احذف/عطّل الحسابات الفرعية أولاً أو أرشف الحساب.',
    };
  }
  if (Math.abs(roundMoney(acc.balance)) > 0.001) {
    return {
      ok: false,
      canArchiveOnly: true,
      reason: `لا يمكن حذف حساب رصيده غير صفري (${acc.balance.toLocaleString('en-US')}) — يمكنك أرشفته (تعطيله) بدلاً من الحذف.`,
    };
  }
  const usedInVouchers = (state.vouchers || []).some((v) => v.accountId === accountId);
  const usedInJournal = (state.journalEntries || []).some((j) =>
    j.lines.some((l) => l.accountId === accountId)
  );
  const usedInCashboxes = (state.cashboxes || []).some(
    (cb) => cb.accountId === accountId || acc.linkedCashboxId === cb.id
  );
  const usedInEmployees = Boolean(acc.linkedEmployeeId) && (state.employees || []).some((e) => e.id === acc.linkedEmployeeId);
  const usedInBudgets = (state.budgets || []).some((b) => b.accountId === accountId);

  if (usedInVouchers || usedInJournal || usedInCashboxes || usedInEmployees || usedInBudgets) {
    return {
      ok: false,
      canArchiveOnly: true,
      reason:
        'الحساب مرتبط بعمليات مالية أو سندات أو صندوق أو موظف — يُمنع حذفه للحفاظ على التوازن المحاسبي ويمكن أرشفته بدلاً من ذلك.',
    };
  }
  return { ok: true, canArchiveOnly: false };
}

export function checkRegionCanDelete(
  regionId: string,
  state: Pick<AppState, 'customers' | 'invoices'>
): { ok: boolean; reason?: string } {
  const linkedCustomers = (state.customers || []).filter((c) => c.regionId === regionId).length;
  const linkedInvoices = (state.invoices || []).filter((i) => i.regionId === regionId).length;
  if (linkedCustomers > 0 || linkedInvoices > 0) {
    return {
      ok: false,
      reason: `لا يمكن حذف المنطقة لارتباطها بـ (${linkedCustomers}) عميل و(${linkedInvoices}) فاتورة.`,
    };
  }
  return { ok: true };
}

export function checkCustomerGroupCanDelete(
  groupId: string,
  state: Pick<AppState, 'customers'>
): { ok: boolean; reason?: string } {
  const linkedCustomers = (state.customers || []).filter((c) => c.groupId === groupId).length;
  if (linkedCustomers > 0) {
    return {
      ok: false,
      reason: `لا يمكن حذف المجموعة لارتباطها بـ (${linkedCustomers}) عميل.`,
    };
  }
  return { ok: true };
}
