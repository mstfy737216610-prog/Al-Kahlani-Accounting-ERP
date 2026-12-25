import type {
  Account,
  AccountOrigin,
  AppSettings,
  Branch,
  BranchRoleAssignment,
  Customer,
  CustomerGroup,
  CustomRoleTemplate,
  DocNumberingRule,
  Invoice,
  NumberingDocKey,
  SmartNumberingConfig,
  UserAccount,
  UserPermissions,
  UserRole,
  Voucher,
} from '../types/accounting';
import { getDefaultPermissionsForRole, getEffectivePermissions } from './erpHelpers';
import { roundMoney } from './rules';

// ============================================================================
// 1. ADVANCED PER-BRANCH RBAC & ROLE TEMPLATES
// ============================================================================

export interface PermissionGroupDef {
  id: string;
  label: string;
  keys: Array<keyof UserPermissions>;
}

export const PERMISSION_GROUPS: PermissionGroupDef[] = [
  {
    id: 'operations',
    label: 'الفواتير والسندات والأسعار',
    keys: [
      'canCreate',
      'canEdit',
      'canEditVoucher',
      'canEditPostedVoucher',
      'canDelete',
      'canEditInvoicePrices',
      'canDeleteInvoiceLines',
      'canApproveDiscounts',
      'canViewSales',
      'canCreateSales',
      'canViewVouchers',
      'canCreateVouchers',
      'canViewParties',
      'canEditParties',
      'canViewReports',
      'canViewInventory',
      'canViewAccounts',
      'canDeleteRecords',
    ],
  },
  {
    id: 'inventory_warehouses',
    label: 'المخازن والأصناف والتحويلات',
    keys: [
      'canManageWarehouses',
      'canManageItems',
      'canManageUnitsAndGroups',
      'canApproveTransferShortage',
      'canImportExcel',
    ],
  },
  {
    id: 'finance',
    label: 'المحاسبة والصناديق والأرصدة',
    keys: [
      'canManageAccounts',
      'canManageCashboxes',
      'canManageOpeningBalances',
      'canManageLedgerBooks',
      'canApproveBranchExpenseOverflow',
    ],
  },
  {
    id: 'parties',
    label: 'المناطق والعملاء والموظفون',
    keys: [
      'canAddCustomer',
      'canEditCustomerName',
      'canTransferCustomerBranch',
      'canManageRegions',
      'canManageAttendance',
      'canApproveEmployeeOverdraw',
      'canSendMessages',
    ],
  },
  {
    id: 'governance',
    label: 'الرقابة والتقارير والمزامنة والنسخ',
    keys: [
      'canViewAuditLogs',
      'canViewBranchAuditLog',
      'canViewBranchCollectionRanking',
      'canViewOverdueCustomerAlerts',
      'canExportReports',
      'canViewAllBranches',
      'canManageBackups',
      'canPullFullCloudArchive',
      'canManageSettings',
    ],
  },
];

export const BUILTIN_ROLE_TEMPLATES: CustomRoleTemplate[] = [
  {
    id: 'tpl_admin',
    code: 'ADM',
    name: 'مدير عام (صلاحيات شاملة)',
    description: 'تحكم كامل بجميع الفروع والمستخدمين والإعدادات والنسخ الاحتياطي والترقيم.',
    baseRole: 'admin',
    color: 'emerald',
    permissions: getDefaultPermissionsForRole('admin'),
    maxDiscountPercent: 100,
    maxInvoiceAmount: null,
    canViewCostPrice: true,
    canPrintDocuments: true,
    canTransferStock: true,
    canPostLedgerTransferOpening: true,
    isSystem: true,
  },
  {
    id: 'tpl_branch_manager',
    code: 'BRM',
    name: 'مدير فرع',
    description: 'إدارة كاملة داخل الفرع المحدد: فواتير، صناديق، أرصدة مرحّلة، تقارير، وتدقيق الفرع.',
    baseRole: 'branch_manager',
    color: 'blue',
    permissions: getDefaultPermissionsForRole('branch_manager'),
    maxDiscountPercent: 25,
    maxInvoiceAmount: null,
    canViewCostPrice: true,
    canPrintDocuments: true,
    canTransferStock: true,
    canPostLedgerTransferOpening: true,
    isSystem: true,
  },
  {
    id: 'tpl_branch_accountant',
    code: 'ACC',
    name: 'محاسب فرع',
    description: 'مسك الحسابات والسندات والصناديق والأرصدة الافتتاحية المرحّلة مع تصدير التقارير بدون حذف.',
    baseRole: 'trusted',
    color: 'indigo',
    permissions: {
      ...getDefaultPermissionsForRole('trusted'),
      canManageAccounts: true,
      canManageCashboxes: true,
      canManageOpeningBalances: true,
      canViewAuditLogs: true,
      canViewBranchAuditLog: true,
      canEditVoucher: true,
      canExportReports: true,
      canDelete: false,
    },
    maxDiscountPercent: 10,
    maxInvoiceAmount: null,
    canViewCostPrice: true,
    canPrintDocuments: true,
    canTransferStock: false,
    canPostLedgerTransferOpening: true,
    isSystem: true,
  },
  {
    id: 'tpl_cashier',
    code: 'CSH',
    name: 'كاشير / أمين صندوق',
    description: 'إصدار فواتير المبيعات وسندات القبض وإدارة الصندوق بحد خصم منخفض بدون رؤية التكلفة.',
    baseRole: 'trusted',
    color: 'amber',
    permissions: {
      ...getDefaultPermissionsForRole('junior'),
      canCreate: true,
      canManageCashboxes: true,
      canSendMessages: true,
      canApproveDiscounts: true,
    },
    maxDiscountPercent: 5,
    maxInvoiceAmount: 500000,
    canViewCostPrice: false,
    canPrintDocuments: true,
    canTransferStock: false,
    canPostLedgerTransferOpening: false,
    isSystem: true,
  },
  {
    id: 'tpl_storekeeper',
    code: 'STK',
    name: 'أمين مخزن',
    description: 'إدخال وتوريد المخزون والتحويلات بين الفروع والمشتريات بدون صلاحيات الصناديق أو الحذف.',
    baseRole: 'trusted',
    color: 'teal',
    permissions: {
      ...getDefaultPermissionsForRole('junior'),
      canCreate: true,
      canEdit: true,
      canManageWarehouses: true,
      canManageItems: true,
      canExportReports: true,
    },
    maxDiscountPercent: 0,
    maxInvoiceAmount: null,
    canViewCostPrice: false,
    canPrintDocuments: true,
    canTransferStock: true,
    canPostLedgerTransferOpening: false,
    isSystem: true,
  },
  {
    id: 'tpl_auditor',
    code: 'AUD',
    name: 'مراقب ومدقق مالي (قراءة فقط)',
    description: 'اطلاع وتصدير التقارير وسجل التدقيق والعمليات بدون إنشاء أو تعديل أو حذف.',
    baseRole: 'junior',
    color: 'slate',
    permissions: {
      ...getDefaultPermissionsForRole('junior'),
      canCreate: false,
      canViewAuditLogs: true,
      canViewAllBranches: true,
      canExportReports: true,
    },
    maxDiscountPercent: 0,
    maxInvoiceAmount: 0,
    canViewCostPrice: true,
    canPrintDocuments: true,
    canTransferStock: false,
    canPostLedgerTransferOpening: false,
    isSystem: true,
  },
  {
    id: 'tpl_sales_only',
    code: 'SLS',
    name: 'مبيعات فقط',
    description: 'إنشاء وعرض فواتير المبيعات والعملاء المسموح بهم فقط بدون السندات أو التقارير أو التكلفة.',
    baseRole: 'junior',
    color: 'blue',
    permissions: {
      ...getDefaultPermissionsForRole('junior'),
      canCreate: true,
      canViewSales: true,
      canCreateSales: true,
      canViewVouchers: false,
      canCreateVouchers: false,
      canViewParties: true,
      canEditParties: false,
      canViewReports: false,
      canViewInventory: true,
      canViewAccounts: false,
      canDeleteRecords: false,
    },
    maxDiscountPercent: 5,
    maxInvoiceAmount: null,
    canViewCostPrice: false,
    canPrintDocuments: true,
    canTransferStock: false,
    canPostLedgerTransferOpening: false,
    isSystem: true,
  },
  {
    id: 'tpl_statements_only',
    code: 'STM',
    name: 'كشوفات فقط (قراءة ومراجعة)',
    description: 'الاطلاع على كشوفات العملاء المحددين والتقارير بدون إنشاء أو تعديل أو حذف.',
    baseRole: 'junior',
    color: 'slate',
    permissions: {
      ...getDefaultPermissionsForRole('junior'),
      canCreate: false,
      canEdit: false,
      canDelete: false,
      canViewSales: false,
      canCreateSales: false,
      canViewVouchers: false,
      canCreateVouchers: false,
      canViewParties: true,
      canEditParties: false,
      canViewReports: true,
      canExportReports: true,
      canViewInventory: false,
      canViewAccounts: false,
      canDeleteRecords: false,
    },
    maxDiscountPercent: 0,
    maxInvoiceAmount: 0,
    canViewCostPrice: false,
    canPrintDocuments: true,
    canTransferStock: false,
    canPostLedgerTransferOpening: false,
    isSystem: true,
  },
  {
    id: 'tpl_collection_only',
    code: 'COL',
    name: 'تحصيل فقط (محصّل ميداني)',
    description: 'تسجيل سندات القبض وإرسال إشعارات السداد للعملاء المسموح بهم فقط.',
    baseRole: 'junior',
    color: 'emerald',
    permissions: {
      ...getDefaultPermissionsForRole('junior'),
      canCreate: true,
      canEdit: false,
      canDelete: false,
      canViewSales: false,
      canCreateSales: false,
      canViewVouchers: true,
      canCreateVouchers: true,
      canViewParties: true,
      canEditParties: false,
      canViewReports: false,
      canSendMessages: true,
      canViewInventory: false,
      canViewAccounts: false,
      canDeleteRecords: false,
    },
    maxDiscountPercent: 0,
    maxInvoiceAmount: null,
    canViewCostPrice: false,
    canPrintDocuments: true,
    canTransferStock: false,
    canPostLedgerTransferOpening: false,
    isSystem: true,
  },
  {
    id: 'tpl_warehouses_only',
    code: 'WH',
    name: 'مخازن فقط',
    description: 'إدارة الأصناف والجرد والتحويلات المخزنية فقط بدون الصناديق أو حسابات العملاء.',
    baseRole: 'trusted',
    color: 'teal',
    permissions: {
      ...getDefaultPermissionsForRole('junior'),
      canCreate: true,
      canEdit: true,
      canManageWarehouses: true,
      canManageItems: true,
      canViewSales: false,
      canCreateSales: false,
      canViewVouchers: false,
      canCreateVouchers: false,
      canViewParties: false,
      canEditParties: false,
      canViewReports: true,
      canViewInventory: true,
      canViewAccounts: false,
      canDeleteRecords: false,
    },
    maxDiscountPercent: 0,
    maxInvoiceAmount: null,
    canViewCostPrice: false,
    canPrintDocuments: true,
    canTransferStock: true,
    canPostLedgerTransferOpening: false,
    isSystem: true,
  },
];

export function getAllRoleTemplates(settings?: AppSettings): CustomRoleTemplate[] {
  const custom = settings?.customRoles || [];
  return [...BUILTIN_ROLE_TEMPLATES, ...custom];
}

export function getUserAccessibleBranchIds(
  user: UserAccount | null | undefined,
  branches: Branch[]
): string[] {
  if (!user) return [];
  if (user.role === 'admin' || user.permissions?.canViewAllBranches) {
    return branches.map((b) => b.id);
  }
  const set = new Set<string>();
  if (user.branchId) set.add(user.branchId);
  if (user.branchAssignments) {
    for (const [bid, assignment] of Object.entries(user.branchAssignments)) {
      if (assignment && assignment.isActive) {
        set.add(bid);
      }
    }
  }
  return branches.filter((b) => set.has(b.id)).map((b) => b.id);
}

export function getEffectiveBranchAssignment(
  user: UserAccount | null | undefined,
  branchId: string
): BranchRoleAssignment {
  if (!user) {
    return {
      branchId,
      role: 'junior',
      permissions: getDefaultPermissionsForRole('junior'),
      maxDiscountPercent: 0,
      maxInvoiceAmount: null,
      canViewCostPrice: false,
      canPrintDocuments: true,
      canTransferStock: false,
      canPostLedgerTransferOpening: false,
      isActive: false,
    };
  }
  if (user.role === 'admin') {
    return {
      branchId,
      role: 'admin',
      permissions: getDefaultPermissionsForRole('admin'),
      maxDiscountPercent: 100,
      maxInvoiceAmount: null,
      canViewCostPrice: true,
      canPrintDocuments: true,
      canTransferStock: true,
      canPostLedgerTransferOpening: true,
      isActive: true,
    };
  }
  const explicit = user.branchAssignments?.[branchId];
  if (explicit && explicit.isActive) {
    return {
      ...explicit,
      permissions: {
        ...getDefaultPermissionsForRole(explicit.role),
        ...explicit.permissions,
      },
      maxDiscountPercent: explicit.maxDiscountPercent ?? user.maxDiscountPercent ?? (explicit.permissions.canApproveDiscounts ? 100 : 0),
      maxInvoiceAmount: explicit.maxInvoiceAmount ?? user.maxInvoiceAmount ?? null,
      canViewCostPrice: explicit.canViewCostPrice ?? user.canViewCostPrice ?? explicit.role === 'branch_manager',
      canPrintDocuments: explicit.canPrintDocuments ?? user.canPrintDocuments ?? true,
      canTransferStock: explicit.canTransferStock ?? user.canTransferStock ?? explicit.role !== 'junior',
      canPostLedgerTransferOpening:
        explicit.canPostLedgerTransferOpening ??
        user.canPostLedgerTransferOpening ??
        Boolean(explicit.permissions.canManageOpeningBalances),
    };
  }
  const basePerms = getEffectivePermissions(user);
  const isHome = user.branchId === branchId || basePerms.canViewAllBranches;
  return {
    branchId,
    role: user.role,
    customRoleId: user.customRoleId,
    permissions: basePerms,
    maxDiscountPercent: user.maxDiscountPercent ?? (basePerms.canApproveDiscounts ? 100 : 0),
    maxInvoiceAmount: user.maxInvoiceAmount ?? null,
    canViewCostPrice: user.canViewCostPrice ?? user.role === 'branch_manager',
    canPrintDocuments: user.canPrintDocuments ?? true,
    canTransferStock: user.canTransferStock ?? user.role !== 'junior',
    canPostLedgerTransferOpening:
      user.canPostLedgerTransferOpening ?? basePerms.canManageOpeningBalances,
    isActive: isHome,
  };
}

export function hasBranchPermission(
  user: UserAccount | null | undefined,
  branchId: string,
  perm: keyof UserPermissions
): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const assignment = getEffectiveBranchAssignment(user, branchId);
  if (!assignment.isActive) return false;
  return Boolean(assignment.permissions[perm]);
}

export function checkUserDiscountLimit(params: {
  user: UserAccount | null | undefined;
  branchId: string;
  subtotal: number;
  discountAmount: number;
}): { ok: boolean; maxPercent: number; actualPercent: number; error?: string } {
  const { user, branchId, subtotal, discountAmount } = params;
  if (!user) return { ok: false, maxPercent: 0, actualPercent: 0, error: 'الرجاء تسجيل الدخول.' };
  if (discountAmount <= 0) return { ok: true, maxPercent: 100, actualPercent: 0 };
  if (user.role === 'admin') return { ok: true, maxPercent: 100, actualPercent: subtotal > 0 ? (discountAmount / subtotal) * 100 : 0 };

  const assignment = getEffectiveBranchAssignment(user, branchId);
  if (!assignment.permissions.canApproveDiscounts) {
    return {
      ok: false,
      maxPercent: 0,
      actualPercent: subtotal > 0 ? (discountAmount / subtotal) * 100 : 0,
      error: 'لا تملك صلاحية منح خصم في هذا الفرع.',
    };
  }
  const maxPct = Math.min(100, Math.max(0, assignment.maxDiscountPercent ?? 100));
  const actualPct = subtotal > 0 ? roundMoney((discountAmount / subtotal) * 100) : 0;
  if (actualPct > maxPct + 0.01) {
    return {
      ok: false,
      maxPercent: maxPct,
      actualPercent: actualPct,
      error: `نسبة الخصم (${actualPct}%) تتجاوز الحد المسموح لك في هذا الفرع (${maxPct}%).`,
    };
  }
  return { ok: true, maxPercent: maxPct, actualPercent: actualPct };
}

export function buildAssignmentFromTemplate(
  branchId: string,
  tpl: CustomRoleTemplate
): BranchRoleAssignment {
  return {
    branchId,
    role: tpl.baseRole,
    customRoleId: tpl.id,
    permissions: { ...tpl.permissions },
    maxDiscountPercent: tpl.maxDiscountPercent,
    maxInvoiceAmount: tpl.maxInvoiceAmount,
    canViewCostPrice: tpl.canViewCostPrice,
    canPrintDocuments: tpl.canPrintDocuments,
    canTransferStock: tpl.canTransferStock,
    canPostLedgerTransferOpening: tpl.canPostLedgerTransferOpening,
    isActive: true,
  };
}

// ============================================================================
// 2. OPENING BALANCE POLICY — LEDGER TRANSFER ONLY
// ============================================================================

export interface OpeningBalanceValidationInput {
  accountOrigin?: AccountOrigin;
  openingBalance: number;
  ledgerBookRef?: string;
  requireRefWhenNonZero?: boolean;
}

export interface OpeningBalanceValidationResult {
  ok: boolean;
  effectiveOrigin: AccountOrigin;
  effectiveOpeningBalance: number;
  error?: string;
}

/**
 * Enforces the strict accounting rule:
 * - New customers/suppliers/branch currency accounts (`new_account`) MUST start with 0 opening balance.
 * - An opening balance (!== 0) is ONLY permitted when explicitly marked as `ledger_transfer` (نقل حساب من الدفاتر القديمة).
 */
export function resolveOpeningBalanceByOrigin(
  input: OpeningBalanceValidationInput
): OpeningBalanceValidationResult {
  const amount = roundMoney(Number(input.openingBalance) || 0);
  const origin: AccountOrigin = input.accountOrigin ?? 'new_account';

  if (origin === 'new_account') {
    if (amount !== 0) {
      return {
        ok: false,
        effectiveOrigin: 'new_account',
        effectiveOpeningBalance: 0,
        error:
          'لا يُسمح بتسجيل رصيد افتتاحي لحساب/زبون جديد. فعّل خيار «نقل حساب من الدفاتر القديمة» فقط إذا كان الرصيد مرحّلاً من دفتر سابق.',
      };
    }
    return {
      ok: true,
      effectiveOrigin: 'new_account',
      effectiveOpeningBalance: 0,
    };
  }

  // ledger_transfer
  if (input.requireRefWhenNonZero && amount !== 0 && !(input.ledgerBookRef || '').trim()) {
    return {
      ok: false,
      effectiveOrigin: 'ledger_transfer',
      effectiveOpeningBalance: amount,
      error: 'يرجى إدخال مرجع الدفتر أو رقم الصفحة عند ترحيل رصيد افتتاحي من الدفاتر.',
    };
  }

  return {
    ok: true,
    effectiveOrigin: 'ledger_transfer',
    effectiveOpeningBalance: amount,
  };
}

// ============================================================================
// 3. SMART NUMBERING ENGINE (BRANCHES, GROUPS, CUSTOMERS, SUPPLIERS, DOCS)
// ============================================================================

export const DOC_NUMBERING_LABELS: Record<NumberingDocKey, { label: string; category: string }> = {
  customer: { label: 'العملاء (الزبائن)', category: 'الأطراف والمجموعات' },
  supplier: { label: 'الموردون', category: 'الأطراف والمجموعات' },
  sale: { label: 'فاتورة مبيعات', category: 'الفواتير' },
  sale_return: { label: 'مرتجع مبيعات', category: 'الفواتير' },
  purchase: { label: 'فاتورة مشتريات', category: 'الفواتير' },
  purchase_return: { label: 'مرتجع مشتريات', category: 'الفواتير' },
  receipt_customer: { label: 'سند قبض عميل', category: 'السندات المالية' },
  payment_customer: { label: 'سند صرف/رد لعميل', category: 'السندات المالية' },
  payment_supplier: { label: 'سند صرف مورد', category: 'السندات المالية' },
  salary_payment: { label: 'سند صرف راتب', category: 'السندات المالية' },
  general_expense: { label: 'سند مصروف عام', category: 'السندات المالية' },
  bank_deposit: { label: 'إيداع بنكي', category: 'السندات المالية' },
  bank_withdrawal: { label: 'سحب بنكي', category: 'السندات المالية' },
  stock_transfer: { label: 'تحويل مخزني بين الفروع', category: 'التحويلات' },
  customer_transfer: { label: 'نقل حساب عميل بين الفروع', category: 'التحويلات' },
  journal_entry: { label: 'قيد يومي محاسبي', category: 'المحاسبة والقيود' },
  quote: { label: 'عرض سعر', category: 'الفواتير' },
  item: { label: 'الأصناف والمخزون', category: 'المخازن والأصناف' },
  warehouse_entry: { label: 'حركة/توريد مخزني', category: 'المخازن والأصناف' },
  stocktake: { label: 'محضر جرد مخزني', category: 'المخازن والأصناف' },
  account: { label: 'دليل الحسابات', category: 'المحاسبة والقيود' },
  employee: { label: 'الموظفون', category: 'الموارد البشرية' },
  remittance: { label: 'الحوالات المالية', category: 'السندات المالية' },
  check: { label: 'الشيكات', category: 'السندات المالية' },
};

export function getDefaultSmartNumbering(): SmartNumberingConfig {
  return {
    presetId: 'erp_standard',
    branchCodePrefix: 'BR',
    branchCodePad: 2,
    branchSeparator: '-',
    groupCodePrefix: 'CG',
    groupCodePad: 2,
    includeBranchInGroupCode: true,
    useShortBranchSegment: true,
    customer: {
      prefix: 'C',
      includeBranchCode: true,
      includeGroupCode: true,
      yearFormat: 'none',
      separator: '-',
      padLength: 4,
      startAt: 1,
    },
    supplier: {
      prefix: 'S',
      includeBranchCode: true,
      includeGroupCode: false,
      yearFormat: 'none',
      separator: '-',
      padLength: 4,
      startAt: 1,
    },
    sale: {
      prefix: 'INV',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 5,
      startAt: 1,
      resetYearly: true,
    },
    sale_return: {
      prefix: 'SR',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 4,
      startAt: 1,
      resetYearly: true,
    },
    purchase: {
      prefix: 'PUR',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 5,
      startAt: 1,
      resetYearly: true,
    },
    purchase_return: {
      prefix: 'PR',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 4,
      startAt: 1,
      resetYearly: true,
    },
    receipt_customer: {
      prefix: 'RV',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 5,
      startAt: 1,
      resetYearly: true,
    },
    payment_customer: {
      prefix: 'CR',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 5,
      startAt: 1,
      resetYearly: true,
    },
    payment_supplier: {
      prefix: 'PV',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 5,
      startAt: 1,
      resetYearly: true,
    },
    salary_payment: {
      prefix: 'SAL',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      includeMonth: true,
      separator: '-',
      padLength: 3,
      startAt: 1,
      resetYearly: true,
    },
    general_expense: {
      prefix: 'EXP',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 4,
      startAt: 1,
      resetYearly: true,
    },
    bank_deposit: {
      prefix: 'BD',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 4,
      startAt: 1,
      resetYearly: true,
    },
    bank_withdrawal: {
      prefix: 'BW',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 4,
      startAt: 1,
      resetYearly: true,
    },
    stock_transfer: {
      prefix: 'TR',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 4,
      startAt: 1,
      resetYearly: true,
    },
    customer_transfer: {
      prefix: 'CT',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 4,
      startAt: 1,
      resetYearly: true,
    },
    journal_entry: {
      prefix: 'JE',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 5,
      startAt: 1,
      resetYearly: true,
    },
    quote: {
      prefix: 'QT',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 4,
      startAt: 1,
      resetYearly: true,
    },
    item: {
      prefix: 'IT',
      includeBranchCode: false,
      yearFormat: 'none',
      separator: '-',
      padLength: 5,
      startAt: 1,
    },
    warehouse_entry: {
      prefix: 'WE',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 4,
      startAt: 1,
      resetYearly: true,
    },
    stocktake: {
      prefix: 'ST',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 4,
      startAt: 1,
      resetYearly: true,
    },
    account: {
      prefix: 'AC',
      includeBranchCode: false,
      yearFormat: 'none',
      separator: '-',
      padLength: 4,
      startAt: 1,
    },
    employee: {
      prefix: 'EMP',
      includeBranchCode: true,
      yearFormat: 'none',
      separator: '-',
      padLength: 4,
      startAt: 1,
    },
    remittance: {
      prefix: 'RM',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 4,
      startAt: 1,
      resetYearly: true,
    },
    check: {
      prefix: 'CHQ',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 4,
      startAt: 1,
      resetYearly: true,
    },
  };
}

export interface NumberingPreset {
  id: string;
  name: string;
  description: string;
  sample: string;
  build: () => SmartNumberingConfig;
}

export const NUMBERING_PRESETS: NumberingPreset[] = [
  {
    id: 'erp_standard',
    name: 'قياسي مؤسسي (فرع + سنة + تسلسل)',
    description: 'الأوضح لربط الفروع المتعددة ومزامنتها دون أي تعارض في الأرقام.',
    sample: 'INV-01-2026-00001 · C-01-01-0001',
    build: () => getDefaultSmartNumbering(),
  },
  {
    id: 'numeric_tree',
    name: 'رقمي محاسبي شجري (بدون حروف)',
    description: 'ترقيم رقمي خالص على غرار الأنظمة المحاسبية الكلاسيكية (سهل الإدخال بالكيبورد).',
    sample: '01-26-0001 · 01010001',
    build: () => {
      const base = getDefaultSmartNumbering();
      return {
        ...base,
        presetId: 'numeric_tree',
        branchCodePrefix: '',
        branchCodePad: 2,
        branchSeparator: '',
        groupCodePrefix: '',
        groupCodePad: 2,
        includeBranchInGroupCode: true,
        useShortBranchSegment: true,
        customer: { prefix: '121', includeBranchCode: true, includeGroupCode: true, yearFormat: 'none', separator: '-', padLength: 4, startAt: 1 },
        supplier: { prefix: '211', includeBranchCode: true, includeGroupCode: false, yearFormat: 'none', separator: '-', padLength: 4, startAt: 1 },
        sale: { prefix: '10', includeBranchCode: true, yearFormat: 'YY', separator: '-', padLength: 4, startAt: 1, resetYearly: true },
        sale_return: { prefix: '11', includeBranchCode: true, yearFormat: 'YY', separator: '-', padLength: 4, startAt: 1, resetYearly: true },
        purchase: { prefix: '20', includeBranchCode: true, yearFormat: 'YY', separator: '-', padLength: 4, startAt: 1, resetYearly: true },
        purchase_return: { prefix: '21', includeBranchCode: true, yearFormat: 'YY', separator: '-', padLength: 4, startAt: 1, resetYearly: true },
        receipt_customer: { prefix: '30', includeBranchCode: true, yearFormat: 'YY', separator: '-', padLength: 4, startAt: 1, resetYearly: true },
        payment_supplier: { prefix: '40', includeBranchCode: true, yearFormat: 'YY', separator: '-', padLength: 4, startAt: 1, resetYearly: true },
      };
    },
  },
  {
    id: 'compact_slash',
    name: 'مختصر مائل (فاتورة/فرع/سنة)',
    description: 'مناسب للفواتير الحرارية السريعة والطباعة الدفترية.',
    sample: 'SL/01/26/001 · C/01/01/001',
    build: () => {
      const base = getDefaultSmartNumbering();
      return {
        ...base,
        presetId: 'compact_slash',
        customer: { prefix: 'C', includeBranchCode: true, includeGroupCode: true, yearFormat: 'none', separator: '/', padLength: 3, startAt: 1 },
        supplier: { prefix: 'S', includeBranchCode: true, includeGroupCode: false, yearFormat: 'none', separator: '/', padLength: 3, startAt: 1 },
        sale: { prefix: 'SL', includeBranchCode: true, yearFormat: 'YY', separator: '/', padLength: 4, startAt: 1, resetYearly: true },
        sale_return: { prefix: 'SR', includeBranchCode: true, yearFormat: 'YY', separator: '/', padLength: 3, startAt: 1, resetYearly: true },
        purchase: { prefix: 'PR', includeBranchCode: true, yearFormat: 'YY', separator: '/', padLength: 4, startAt: 1, resetYearly: true },
        purchase_return: { prefix: 'RT', includeBranchCode: true, yearFormat: 'YY', separator: '/', padLength: 3, startAt: 1, resetYearly: true },
        receipt_customer: { prefix: 'RC', includeBranchCode: true, yearFormat: 'YY', separator: '/', padLength: 4, startAt: 1, resetYearly: true },
        payment_supplier: { prefix: 'PM', includeBranchCode: true, yearFormat: 'YY', separator: '/', padLength: 4, startAt: 1, resetYearly: true },
      };
    },
  },
  {
    id: 'monthly_enterprise',
    name: 'شهري دقيق (فرع + سنة + شهر)',
    description: 'يعيد تتبع الفواتير والسندات شهرياً لتسهيل الجرد والإقفال الشهري.',
    sample: 'INV-01-202612-0001',
    build: () => {
      const base = getDefaultSmartNumbering();
      return {
        ...base,
        presetId: 'monthly_enterprise',
        sale: { ...base.sale, includeMonth: true, padLength: 4 },
        purchase: { ...base.purchase, includeMonth: true, padLength: 4 },
        receipt_customer: { ...base.receipt_customer, includeMonth: true, padLength: 4 },
        payment_supplier: { ...base.payment_supplier, includeMonth: true, padLength: 4 },
      };
    },
  },
  {
    id: 'simple_sequential',
    name: 'تسلسلي بسيط مستقل لكل فرع (1، 2، 3...)',
    description: 'أرقام نظيفة وسهلة القراءة تبدأ من 1 في كل فرع دون إظهار رموز الفروع أو السنة.',
    sample: '1 · 2 · 3',
    build: () => {
      const base = getDefaultSmartNumbering();
      const simpleRule = {
        prefix: '',
        includeBranchCode: false,
        includeGroupCode: false,
        yearFormat: 'none' as const,
        separator: '' as const,
        padLength: 1,
        startAt: 1,
        resetYearly: false,
      };
      return {
        ...base,
        presetId: 'simple_sequential',
        branchCodePrefix: '',
        branchCodePad: 1,
        branchSeparator: '',
        groupCodePrefix: '',
        groupCodePad: 1,
        includeBranchInGroupCode: false,
        customer: { ...simpleRule },
        supplier: { ...simpleRule },
        sale: { ...simpleRule },
        sale_return: { ...simpleRule },
        purchase: { ...simpleRule },
        purchase_return: { ...simpleRule },
        receipt_customer: { ...simpleRule },
        payment_supplier: { ...simpleRule },
        salary_payment: { ...simpleRule },
        general_expense: { ...simpleRule },
        bank_deposit: { ...simpleRule },
        bank_withdrawal: { ...simpleRule },
        stock_transfer: { ...simpleRule },
        customer_transfer: { ...simpleRule },
      };
    },
  },
];

export function buildSmartNumberingFromPreset(presetId: NumberingPreset['id']): SmartNumberingConfig {
  const preset = NUMBERING_PRESETS.find((p) => p.id === presetId);
  return preset ? preset.build() : getDefaultSmartNumbering();
}

export function getResolvedNumbering(settings?: AppSettings): SmartNumberingConfig {
  const def = getDefaultSmartNumbering();
  const saved = settings?.numbering;
  if (!saved) return def;
  return {
    ...def,
    ...saved,
    customer: { ...def.customer, ...(saved.customer || {}) },
    supplier: { ...def.supplier, ...(saved.supplier || {}) },
    sale: { ...def.sale, ...(saved.sale || {}) },
    sale_return: { ...def.sale_return, ...(saved.sale_return || {}) },
    purchase: { ...def.purchase, ...(saved.purchase || {}) },
    purchase_return: { ...def.purchase_return, ...(saved.purchase_return || {}) },
    receipt_customer: { ...def.receipt_customer, ...(saved.receipt_customer || {}) },
    payment_customer: { ...def.payment_customer!, ...(saved.payment_customer || {}) },
    payment_supplier: { ...def.payment_supplier, ...(saved.payment_supplier || {}) },
    salary_payment: { ...def.salary_payment, ...(saved.salary_payment || {}) },
    general_expense: { ...def.general_expense, ...(saved.general_expense || {}) },
    bank_deposit: { ...def.bank_deposit, ...(saved.bank_deposit || {}) },
    bank_withdrawal: { ...def.bank_withdrawal, ...(saved.bank_withdrawal || {}) },
    stock_transfer: { ...def.stock_transfer, ...(saved.stock_transfer || {}) },
    customer_transfer: { ...def.customer_transfer, ...(saved.customer_transfer || {}) },
    journal_entry: { ...def.journal_entry!, ...(saved.journal_entry || {}) },
    quote: { ...def.quote!, ...(saved.quote || {}) },
    item: { ...def.item!, ...(saved.item || {}) },
    warehouse_entry: { ...def.warehouse_entry!, ...(saved.warehouse_entry || {}) },
    stocktake: { ...def.stocktake!, ...(saved.stocktake || {}) },
    account: { ...def.account!, ...(saved.account || {}) },
    employee: { ...def.employee!, ...(saved.employee || {}) },
    remittance: { ...def.remittance!, ...(saved.remittance || {}) },
    check: { ...def.check!, ...(saved.check || {}) },
  };
}

// ============================================================================
// 4. DATA SCOPING HELPERS (Customer Groups, Regions, Specific Customers/Accounts)
// ============================================================================

export function isCustomerInUserScope(
  customer: Pick<Customer, 'id' | 'groupId' | 'regionId' | 'branchId'>,
  user: UserAccount | null | undefined
): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (!user.permissions?.canViewAllBranches && customer.branchId && customer.branchId !== user.branchId) {
    return false;
  }
  const hasCustList = Array.isArray(user.allowedCustomerIds) && user.allowedCustomerIds.length > 0;
  const hasGrpList = Array.isArray(user.allowedCustomerGroupIds) && user.allowedCustomerGroupIds.length > 0;
  const hasRegList = Array.isArray(user.allowedRegionIds) && user.allowedRegionIds.length > 0;
  if (!hasCustList && !hasGrpList && !hasRegList) return true;

  if (hasCustList && user.allowedCustomerIds!.includes(customer.id)) return true;
  if (hasGrpList && customer.groupId && user.allowedCustomerGroupIds!.includes(customer.groupId)) return true;
  if (hasRegList && customer.regionId && user.allowedRegionIds!.includes(customer.regionId)) return true;
  return false;
}

export function filterCustomersForUser(
  customers: Customer[],
  user: UserAccount | null | undefined
): Customer[] {
  if (!user) return [];
  if (user.role === 'admin') return customers;
  return customers.filter((c) => isCustomerInUserScope(c, user));
}

export function filterAccountsForUser(
  accounts: Account[],
  user: UserAccount | null | undefined
): Account[] {
  if (!user) return [];
  if (user.role === 'admin') return accounts;
  if (!Array.isArray(user.allowedAccountIds) || user.allowedAccountIds.length === 0) {
    return accounts;
  }
  const allowed = new Set(user.allowedAccountIds);
  return accounts.filter((a) => allowed.has(a.id));
}

export function filterInvoicesForUser(
  invoices: Invoice[],
  customers: Customer[],
  user: UserAccount | null | undefined
): Invoice[] {
  if (!user) return [];
  if (user.role === 'admin') return invoices;
  const hasScope =
    (Array.isArray(user.allowedCustomerIds) && user.allowedCustomerIds.length > 0) ||
    (Array.isArray(user.allowedCustomerGroupIds) && user.allowedCustomerGroupIds.length > 0) ||
    (Array.isArray(user.allowedRegionIds) && user.allowedRegionIds.length > 0);
  if (!hasScope) return invoices;
  const allowedIds = new Set(filterCustomersForUser(customers, user).map((c) => c.id));
  return invoices.filter((inv) => {
    if (inv.type === 'purchase' || inv.type === 'purchase_return') return true;
    return allowedIds.has(inv.partyId);
  });
}

export function filterVouchersForUser(
  vouchers: Voucher[],
  customers: Customer[],
  user: UserAccount | null | undefined
): Voucher[] {
  if (!user) return [];
  if (user.role === 'admin') return vouchers;
  const hasCustomerScope =
    (Array.isArray(user.allowedCustomerIds) && user.allowedCustomerIds.length > 0) ||
    (Array.isArray(user.allowedCustomerGroupIds) && user.allowedCustomerGroupIds.length > 0) ||
    (Array.isArray(user.allowedRegionIds) && user.allowedRegionIds.length > 0);
  const hasAccountScope = Array.isArray(user.allowedAccountIds) && user.allowedAccountIds.length > 0;
  if (!hasCustomerScope && !hasAccountScope) return vouchers;
  const allowedCustIds = hasCustomerScope
    ? new Set(filterCustomersForUser(customers, user).map((c) => c.id))
    : null;
  const allowedAccIds = hasAccountScope ? new Set(user.allowedAccountIds!) : null;
  return vouchers.filter((v) => {
    if (v.type === 'receipt_customer' || v.type === 'payment_customer') {
      if (allowedCustIds && (!v.partyId || !allowedCustIds.has(v.partyId))) return false;
    }
    if (allowedAccIds && v.accountId && !allowedAccIds.has(v.accountId)) return false;
    return true;
  });
}

/** Extracts a clean short numeric/alpha segment from a branch (e.g. 'BR-02' -> '02' or custom numericCode). */
export function getBranchSegment(
  branch: Branch | undefined | null,
  fallbackIndex = 1,
  useShort = true,
  pad = 2
): string {
  if (!branch) return String(fallbackIndex).padStart(pad, '0');
  if (useShort) {
    if (branch.shortPrefix?.trim()) return branch.shortPrefix.trim().toUpperCase();
    if (branch.branchPrefix?.trim()) return branch.branchPrefix.trim().toUpperCase();
    if (branch.numericCode?.trim()) return branch.numericCode.trim().padStart(pad, '0');
    const digits = (branch.code || '').match(/\d+/g);
    if (digits && digits.length > 0) {
      return digits[digits.length - 1].padStart(pad, '0');
    }
  }
  return (branch.code || `BR${String(fallbackIndex).padStart(pad, '0')}`).trim().toUpperCase();
}

/**
 * يخصص تلقائياً بادئة فرع فريدة (B1, B2, ...) ونطاق ترقيم غير متداخل
 * (1000-199999، 200000-299999، 300000-399999...) لكل فرع جديد.
 */
export function generateBranchPrefixAndRange(existingBranches: Branch[]): {
  branchPrefix: string;
  docNumberRangeStart: number;
  docNumberRangeEnd: number;
} {
  const usedPrefixes = new Set(
    existingBranches
      .map((b) => (b.branchPrefix || b.shortPrefix || '').trim().toUpperCase())
      .filter(Boolean)
  );
  let seq = existingBranches.length + 1;
  if (seq < 1) seq = 1;
  while (usedPrefixes.has(`B${seq}`)) {
    seq++;
  }
  const branchPrefix = `B${seq}`;

  if (existingBranches.length === 0) {
    return {
      branchPrefix: 'B1',
      docNumberRangeStart: 1000,
      docNumberRangeEnd: 199999,
    };
  }

  let maxEnd = 0;
  existingBranches.forEach((b, idx) => {
    const end =
      typeof b.docNumberRangeEnd === 'number' && b.docNumberRangeEnd > 0
        ? b.docNumberRangeEnd
        : (idx + 1) * 1000 + 999;
    if (end > maxEnd) maxEnd = end;
  });

  const blockStart = Math.max(200000, Math.ceil((maxEnd + 1) / 100000) * 100000);
  return {
    branchPrefix,
    docNumberRangeStart: blockStart,
    docNumberRangeEnd: blockStart + 99999,
  };
}

/** Extracts a clean short segment from a customer group (e.g. 'CG-01-03' -> '03' or shortPrefix). */
export function getGroupSegment(
  group: CustomerGroup | undefined | null,
  fallbackIndex = 0,
  pad = 2
): string {
  if (!group) return String(fallbackIndex).padStart(pad, '0');
  if (group.shortPrefix?.trim()) return group.shortPrefix.trim().toUpperCase();
  if (group.code?.trim()) {
    const digits = group.code.match(/\d+/g);
    if (digits && digits.length > 0) return digits[digits.length - 1].padStart(pad, '0');
    return group.code.trim().toUpperCase();
  }
  return String(Math.max(1, fallbackIndex)).padStart(pad, '0');
}

/** Generates the next unique branch code (e.g. BR-05). */
export function generateNextBranchCode(
  existingBranches: Branch[],
  config: SmartNumberingConfig
): { code: string; numericCode: string } {
  const existingSet = new Set(existingBranches.map((b) => (b.code || '').trim().toUpperCase()));
  let maxNum = 0;
  for (const b of existingBranches) {
    const m = (b.numericCode || b.code || '').match(/\d+/g);
    if (m && m.length > 0) {
      const n = parseInt(m[m.length - 1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  let seq = Math.max(maxNum + 1, existingBranches.length + 1);
  const pad = Math.max(1, Math.min(4, config.branchCodePad || 2));
  while (true) {
    const numericCode = String(seq).padStart(pad, '0');
    const prefix = (config.branchCodePrefix || '').trim().toUpperCase();
    const code = prefix ? `${prefix}${config.branchSeparator}${numericCode}` : numericCode;
    if (!existingSet.has(code.toUpperCase())) {
      return { code, numericCode };
    }
    seq++;
  }
}

/** Generates the next unique customer group code for a branch (e.g. CG-01-04). */
export function generateNextGroupCode(params: {
  branch?: Branch | null;
  branchIndex?: number;
  existingGroups: CustomerGroup[];
  config: SmartNumberingConfig;
}): string {
  const { branch, branchIndex = 1, existingGroups, config } = params;
  const scoped = branch ? existingGroups.filter((g) => g.branchId === branch.id) : existingGroups;
  const existingSet = new Set(existingGroups.map((g) => (g.code || '').trim().toUpperCase()));
  const pad = Math.max(1, Math.min(4, config.groupCodePad || 2));
  const brSeg = getBranchSegment(branch, branchIndex, true, config.branchCodePad || 2);
  let seq = scoped.length + 1;

  for (const g of scoped) {
    const m = (g.code || '').match(/\d+/g);
    if (m && m.length > 0) {
      const n = parseInt(m[m.length - 1], 10);
      if (Number.isFinite(n) && n >= seq) seq = n + 1;
    }
  }

  if (config.presetId === 'simple_sequential') {
    const simpleSet = new Set(scoped.map((g) => (g.code || '').trim().toUpperCase()));
    let simpleSeq = 1;
    for (const g of scoped) {
      const m = (g.code || '').match(/\d+/g);
      if (m && m.length > 0) {
        const n = parseInt(m[m.length - 1], 10);
        if (Number.isFinite(n) && n >= simpleSeq) simpleSeq = n + 1;
      }
    }
    while (simpleSet.has(String(simpleSeq))) {
      simpleSeq++;
    }
    return String(simpleSeq);
  }

  while (true) {
    const parts: string[] = [];
    if (config.groupCodePrefix.trim()) parts.push(config.groupCodePrefix.trim().toUpperCase());
    if (config.includeBranchInGroupCode) parts.push(brSeg);
    parts.push(String(seq).padStart(pad, '0'));
    const code = parts.join(config.branchSeparator);
    if (!existingSet.has(code.toUpperCase())) return code;
    seq++;
  }
}

/** Formats a single code string from a rule and explicit sequence number. */
export function formatSmartCode(params: {
  rule: DocNumberingRule;
  sequence: number;
  config: SmartNumberingConfig;
  branch?: Branch | null;
  branchIndex?: number;
  group?: CustomerGroup | null;
  groupIndex?: number;
  dateIso?: string;
}): string {
  const {
    rule,
    sequence,
    config,
    branch,
    branchIndex = 1,
    group,
    groupIndex = 1,
    dateIso = new Date().toISOString().slice(0, 10),
  } = params;
  const parts: string[] = [];
  if (rule.prefix.trim()) parts.push(rule.prefix.trim().toUpperCase());
  if (rule.includeBranchCode) {
    parts.push(
      getBranchSegment(branch, branchIndex, config.useShortBranchSegment, config.branchCodePad || 2)
    );
  }
  if (rule.includeGroupCode) {
    parts.push(getGroupSegment(group, groupIndex, config.groupCodePad || 2));
  }
  if (rule.yearFormat !== 'none') {
    const yyyy = dateIso.slice(0, 4);
    const yy = yyyy.slice(2, 4);
    const mm = dateIso.slice(5, 7);
    const baseYear = rule.yearFormat === 'YYYY' ? yyyy : yy;
    parts.push(rule.includeMonth ? `${baseYear}${mm}` : baseYear);
  }
  const padLen = Math.max(1, Math.min(8, rule.padLength || 4));
  parts.push(String(Math.max(1, Math.floor(sequence))).padStart(padLen, '0'));
  return parts.join(rule.separator);
}

/** Generates the next guaranteed-unique document/party number respecting branch start overrides and existing codes. */
export function generateNextSmartCode(params: {
  docKey: NumberingDocKey;
  config: SmartNumberingConfig;
  existingCodes: string[];
  branch?: Branch | null;
  branchIndex?: number;
  group?: CustomerGroup | null;
  groupIndex?: number;
  dateIso?: string;
}): string {
  const { docKey, config, existingCodes, branch, branchIndex = 1, group, groupIndex = 1, dateIso } =
    params;
  const rule: DocNumberingRule = config[docKey] ?? getDefaultSmartNumbering()[docKey]!;
  const existingSet = new Set(existingCodes.map((c) => c.trim().toUpperCase()));

  // Build prefix without the final sequence number so we can find max matching sequence
  const sampleFirst = formatSmartCode({
    rule,
    sequence: 1,
    config,
    branch,
    branchIndex,
    group,
    groupIndex,
    dateIso,
  });
  const padLen = Math.max(1, Math.min(8, rule.padLength || 4));
  const stem = sampleFirst.slice(0, sampleFirst.length - padLen).toUpperCase();

  const branchOverride = branch ? rule.branchStartOverrides?.[branch.id] : undefined;
  const isSimpleSequential =
    config.presetId === 'simple_sequential' ||
    (!rule.includeBranchCode && !rule.prefix.trim() && rule.yearFormat === 'none');
  const isTransactionalDoc =
    docKey === 'sale' ||
    docKey === 'sale_return' ||
    docKey === 'purchase' ||
    docKey === 'purchase_return' ||
    docKey === 'receipt_customer' ||
    docKey === 'payment_customer' ||
    docKey === 'payment_supplier' ||
    docKey === 'salary_payment' ||
    docKey === 'general_expense' ||
    docKey === 'bank_deposit' ||
    docKey === 'bank_withdrawal';
  const branchRangeStart =
    !isSimpleSequential &&
    isTransactionalDoc &&
    branch &&
    typeof branch.docNumberRangeStart === 'number' &&
    branch.docNumberRangeStart > 0
      ? branch.docNumberRangeStart
      : undefined;
  const branchRangeEnd =
    !isSimpleSequential &&
    isTransactionalDoc &&
    branch &&
    typeof branch.docNumberRangeEnd === 'number' &&
    branch.docNumberRangeEnd > 0
      ? branch.docNumberRangeEnd
      : undefined;

  let nextSeq = Math.max(1, branchOverride ?? branchRangeStart ?? rule.startAt ?? 1);

  for (const raw of existingCodes) {
    const upper = raw.trim().toUpperCase();
    if (stem ? upper.startsWith(stem) : /^\d+$/.test(upper)) {
      const tail = stem ? upper.slice(stem.length) : upper;
      if (/^\d+$/.test(tail)) {
        const num = parseInt(tail, 10);
        if (
          Number.isFinite(num) &&
          (!branchRangeStart || num >= branchRangeStart) &&
          (!branchRangeEnd || num <= branchRangeEnd) &&
          num >= nextSeq
        ) {
          nextSeq = num + 1;
        }
      }
    }
  }

  while (true) {
    const candidate = formatSmartCode({
      rule,
      sequence: nextSeq,
      config,
      branch,
      branchIndex,
      group,
      groupIndex,
      dateIso,
    });
    if (!existingSet.has(candidate.toUpperCase())) {
      return candidate;
    }
    nextSeq++;
  }
}

export function getRoleTemplateColorClasses(color: string): string {
  switch (color) {
    case 'emerald':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
    case 'blue':
      return 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800';
    case 'indigo':
      return 'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800';
    case 'amber':
      return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800';
    case 'teal':
      return 'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  }
}

export function roleBadgeArabic(role: UserRole): string {
  switch (role) {
    case 'admin':
      return 'مدير عام';
    case 'branch_manager':
      return 'مدير فرع';
    case 'trusted':
      return 'موظف موثوق';
    default:
      return 'موظف مبتدئ';
  }
}

/**
 * Filters warehouses visible/usable by the given user:
 * - Admin always sees every warehouse.
 * - Non-admin sees warehouses with empty/unset assignedUserIds OR where assignedUserIds includes user.id.
 */
export function filterWarehousesForUser<T extends { assignedUserIds?: string[] }>(
  warehouses: T[],
  user: Pick<UserAccount, 'id' | 'role'> | null | undefined
): T[] {
  if (!user) return [];
  if (user.role === 'admin') return warehouses;
  return warehouses.filter(
    (w) =>
      !w.assignedUserIds ||
      w.assignedUserIds.length === 0 ||
      w.assignedUserIds.includes(user.id)
  );
}

