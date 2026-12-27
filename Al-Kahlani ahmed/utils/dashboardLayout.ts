import type {
  AppSettings,
  CustomDashboardButton,
  NavSection,
  UserAccount,
  UserDashboardLayout,
  UserRole,
} from '../types/accounting';
import { getDefaultPermissionsForRole, hasPermission } from './erpHelpers';

export interface DashboardSubTabOption {
  id: string;
  label: string;
}

export interface DashboardSectionMeta {
  id: NavSection;
  label: string;
  shortLabel: string;
  sub: string;
  group: string;
  adminOnly?: boolean;
  tabs?: DashboardSubTabOption[];
}

export const ALL_DASHBOARD_SECTIONS: DashboardSectionMeta[] = [
  {
    id: 'sales',
    label: 'فاتورة مبيعات',
    shortLabel: 'المبيعات',
    sub: 'إصدار فاتورة بيع جديدة',
    group: 'المبيعات والمشتريات',
  },
  {
    id: 'purchases',
    label: 'فاتورة مشتريات',
    shortLabel: 'المشتريات',
    sub: 'توريد وشراء بضاعة',
    group: 'المبيعات والمشتريات',
  },
  {
    id: 'quotes',
    label: 'عروض الأسعار',
    shortLabel: 'عروض أسعار',
    sub: 'إصدار عروض الأسعار وإنزالها لفواتير',
    group: 'المبيعات والمشتريات',
  },
  {
    id: 'sales_return',
    label: 'مردود المبيعات',
    shortLabel: 'مردود بيع',
    sub: 'إرجاع أصناف من عميل',
    group: 'المبيعات والمشتريات',
  },
  {
    id: 'purchases_return',
    label: 'مردود المشتريات',
    shortLabel: 'مردود شراء',
    sub: 'إرجاع بضاعة لمورد',
    group: 'المبيعات والمشتريات',
  },
  {
    id: 'vouchers',
    label: 'سندات القبض والصرف',
    shortLabel: 'السندات',
    sub: 'تحصيل عملاء ومصروفات',
    group: 'المالية والصناديق',
  },
  {
    id: 'accounting',
    label: 'المالية وشجرة الحسابات',
    shortLabel: 'الحسابات',
    sub: 'الدليل المحاسبي والصناديق والقيود',
    group: 'المالية والصناديق',
    tabs: [
      { id: 'coa', label: 'شجرة الحسابات' },
      { id: 'journal', label: 'القيود اليومية' },
      { id: 'cashboxes', label: 'الصناديق' },
      { id: 'opening', label: 'الأرصدة الافتتاحية' },
      { id: 'closing', label: 'الإقفالات' },
    ],
  },
  {
    id: 'finance_hub',
    label: 'العملات والحوالات والشيكات',
    shortLabel: 'المالية',
    sub: 'أسعار الصرف والحوالات والشيكات والضريبة',
    group: 'المالية والصناديق',
    tabs: [
      { id: 'currencies', label: 'العملات وأسعار الصرف' },
      { id: 'remittances', label: 'الحوالات المالية' },
      { id: 'checks', label: 'الشيكات' },
      { id: 'tax', label: 'الضريبة' },
    ],
  },
  {
    id: 'warehouses',
    label: 'المخازن والجرد',
    shortLabel: 'المخازن',
    sub: 'المخازن والتوريد والجرد والتحويل',
    group: 'المخازن والأصناف',
  },
  {
    id: 'warehouse_entries',
    label: 'السندات المخزنية',
    shortLabel: 'سندات مخزن',
    sub: 'إدخال وتوريد وصرف المخازن',
    group: 'المخازن والأصناف',
  },
  {
    id: 'inventory',
    label: 'الأصناف والباركود',
    shortLabel: 'الأصناف',
    sub: 'الأسعار والوحدات والباركود',
    group: 'المخازن والأصناف',
  },
  {
    id: 'transfers',
    label: 'التحويل بين الفروع',
    shortLabel: 'التحويلات',
    sub: 'تحويل بضاعة بين المخازن والفروع',
    group: 'المخازن والأصناف',
  },
  {
    id: 'parties',
    label: 'العملاء والموردون',
    shortLabel: 'العملاء',
    sub: 'الحسابات والأرصدة الافتتاحية',
    group: 'العملاء والمناطق',
  },
  {
    id: 'regions',
    label: 'المناطق والكشوفات',
    shortLabel: 'المناطق',
    sub: 'توزيع العملاء حسب المنطقة',
    group: 'العملاء والمناطق',
  },
  {
    id: 'customer_map',
    label: 'خريطة العملاء',
    shortLabel: 'الخريطة',
    sub: 'عرض القمر الصناعي ومواقع العملاء',
    group: 'العملاء والمناطق',
  },
  {
    id: 'operations_hub',
    label: 'الموظفون والدوام والرواتب',
    shortLabel: 'الموظفون',
    sub: 'الحضور والإجازات والموظفون والرواتب',
    group: 'الإدارة والتقارير',
  },
  {
    id: 'reports',
    label: 'التقارير والكشوفات',
    shortLabel: 'التقارير',
    sub: 'تقارير إجمالية وتفصيلية وPDF',
    group: 'الإدارة والتقارير',
    tabs: [
      { id: 'daily_movement', label: 'حركة اليوم' },
      { id: 'customer_statement', label: 'كشف حساب عميل' },
      { id: 'profit_loss', label: 'الأرباح والخسائر' },
      { id: 'trial_balance', label: 'ميزان المراجعة' },
      { id: 'stock', label: 'جرد المخزون' },
    ],
  },
  {
    id: 'alerts_center',
    label: 'التنبيهات والتحصيل',
    shortLabel: 'التنبيهات',
    sub: 'الديون المتأخرة والنواقص والرقابة',
    group: 'الإدارة والتقارير',
  },
  {
    id: 'workspace_hub',
    label: 'المتابعة والمراسلة',
    shortLabel: 'المراسلة',
    sub: 'التذكيرات والمراسلات والشبكة',
    group: 'الإدارة والتقارير',
  },
  {
    id: 'definitions',
    label: 'التعريفات والربط',
    shortLabel: 'التعريفات',
    sub: 'الصناديق والمخازن والعملات والربط',
    group: 'الإعدادات والنظام',
    tabs: [
      { id: 'cashboxes', label: 'تعريف الصناديق' },
      { id: 'warehouses', label: 'تعريف المخازن' },
      { id: 'currencies', label: 'تعريف العملات' },
      { id: 'linking', label: 'الربط والصلاحيات' },
    ],
  },
  {
    id: 'sync_merge',
    label: 'المزامنة السحابية والنسخ',
    shortLabel: 'المزامنة',
    sub: 'مزامنة سحابية تلقائية و Google Drive',
    group: 'الإعدادات والنظام',
  },
  {
    id: 'audit_log',
    label: 'سجل الرقابة والتعديلات',
    shortLabel: 'الرقابة',
    sub: 'تتبع كل تعديل وحذف في النظام',
    group: 'الإعدادات والنظام',
    adminOnly: true,
  },
  {
    id: 'subscriptions',
    label: 'الاشتراك والترخيص',
    shortLabel: 'الاشتراك',
    sub: 'خطة الاشتراك وحالة الترخيص',
    group: 'الإعدادات والنظام',
    adminOnly: true,
  },
  {
    id: 'admin',
    label: 'الفروع والمستخدمون',
    shortLabel: 'الفروع',
    sub: 'الصلاحيات وكلمات المرور',
    group: 'الإعدادات والنظام',
    adminOnly: true,
  },
  {
    id: 'settings',
    label: 'الإعدادات والنسخ',
    shortLabel: 'الإعدادات',
    sub: 'الشعار والترقيم وتخصيص الرئيسية',
    group: 'الإعدادات والنظام',
    tabs: [
      { id: 'invoices', label: 'الشعار والفواتير' },
      { id: 'numbering', label: 'الترقيم الذكي' },
      { id: 'messaging', label: 'الرسائل النصية' },
      { id: 'alerts_schedule', label: 'جدولة التنبيهات' },
      { id: 'items', label: 'الأصناف والتحويلات' },
      { id: 'dashboard_layout', label: 'تثبيت وترتيب الرئيسية' },
      { id: 'display', label: 'الخطوط والواجهة' },
    ],
  },
];

export const DEFAULT_DESKTOP_PINNED_SECTIONS: NavSection[] = ALL_DASHBOARD_SECTIONS.map((s) => s.id);
export const DEFAULT_MOBILE_PINNED_SECTIONS: NavSection[] = ['sales', 'vouchers', 'definitions', 'reports'];

export function getDashboardSectionMeta(id: NavSection): DashboardSectionMeta | undefined {
  return ALL_DASHBOARD_SECTIONS.find((s) => s.id === id);
}

/**
 * Checks whether a user (or role template) is permitted to see and pin a navigation section.
 */
export function canUserAccessNavSection(
  user: Pick<UserAccount, 'role' | 'permissions'> | null | undefined,
  section: NavSection
): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;

  const isTrue = (perm: keyof ReturnType<typeof getDefaultPermissionsForRole>) =>
    hasPermission(user as UserAccount, perm);

  switch (section) {
    case 'dashboard':
    case 'workspace_hub':
    case 'alerts_center':
    case 'settings':
      return true;
    case 'sales':
    case 'quotes':
    case 'sales_return':
    case 'purchases':
    case 'purchases_return':
      return isTrue('canViewSales') || isTrue('canCreateSales') || isTrue('canCreate');
    case 'vouchers':
      return isTrue('canViewVouchers') || isTrue('canCreateVouchers');
    case 'parties':
    case 'regions':
    case 'customer_map':
      return isTrue('canViewParties') || isTrue('canEditParties') || isTrue('canManageRegions');
    case 'inventory':
      return isTrue('canViewInventory') || isTrue('canManageItems');
    case 'warehouses':
    case 'warehouse_entries':
    case 'transfers':
      return isTrue('canManageWarehouses') || isTrue('canViewInventory');
    case 'accounting':
    case 'finance_hub':
      return isTrue('canViewAccounts') || isTrue('canManageAccounts') || isTrue('canManageCashboxes');
    case 'reports':
      return isTrue('canViewReports') || isTrue('canExportReports');
    case 'definitions':
      return (
        isTrue('canManageAccounts') ||
        isTrue('canManageCashboxes') ||
        isTrue('canManageWarehouses') ||
        isTrue('canManageSettings') ||
        isTrue('canManageUnitsAndGroups')
      );
    case 'operations_hub':
      return isTrue('canManageAttendance') || user.role === 'branch_manager' || user.role === 'trusted';
    case 'audit_log':
      return isTrue('canViewAuditLogs') || isTrue('canViewBranchAuditLog');
    case 'admin':
      return isTrue('canManageSettings');
    case 'sync_merge':
      return isTrue('canManageBackups') || isTrue('canManageSettings');
    case 'subscriptions':
      return false;
    default:
      return false;
  }
}

export function makeVirtualRoleUser(role: UserRole): Pick<UserAccount, 'role' | 'permissions'> {
  return {
    role,
    permissions: getDefaultPermissionsForRole(role),
  };
}

export interface ResolvedDashboardLayout {
  pinnedSections: NavSection[];
  customButtons: CustomDashboardButton[];
  source: 'user' | 'role' | 'legacy' | 'default';
}

/**
 * Resolves the exact ordered list of pinned sections and custom buttons for a given user,
 * respecting user overrides -> role template -> legacy global shortcut IDs -> platform default,
 * and strictly filtering every item by the user's effective permissions.
 */
export function resolveUserDashboardLayout(
  settings: Pick<
    AppSettings,
    'userDashboardLayouts' | 'defaultRoleDashboardLayouts' | 'dashboardShortcutIds' | 'customDashboardButtons'
  >,
  user: Pick<UserAccount, 'id' | 'role' | 'permissions'> | null | undefined,
  mode: 'desktop' | 'mobile' = 'desktop'
): ResolvedDashboardLayout {
  const validSet = new Set<NavSection>(ALL_DASHBOARD_SECTIONS.map((s) => s.id));
  const sanitizeOrder = (ids: NavSection[]): NavSection[] => {
    const seen = new Set<NavSection>();
    const out: NavSection[] = [];
    for (const id of ids) {
      if (!validSet.has(id) || seen.has(id)) continue;
      if (!canUserAccessNavSection(user, id)) continue;
      seen.add(id);
      out.push(id);
    }
    return out;
  };
  const sanitizeButtons = (btns: CustomDashboardButton[] | undefined): CustomDashboardButton[] => {
    if (!btns || btns.length === 0) return [];
    return btns.filter((b) => validSet.has(b.nav) && canUserAccessNavSection(user, b.nav));
  };

  if (!user) {
    return { pinnedSections: [], customButtons: [], source: 'default' };
  }

  const userLayout: UserDashboardLayout | undefined = user.id
    ? settings.userDashboardLayouts?.[user.id]
    : undefined;
  if (userLayout && Array.isArray(userLayout.pinnedSections) && userLayout.pinnedSections.length > 0) {
    return {
      pinnedSections: sanitizeOrder(userLayout.pinnedSections),
      customButtons: sanitizeButtons(userLayout.customButtons ?? settings.customDashboardButtons),
      source: 'user',
    };
  }

  const roleLayout: UserDashboardLayout | undefined = settings.defaultRoleDashboardLayouts?.[user.role];
  if (roleLayout && Array.isArray(roleLayout.pinnedSections) && roleLayout.pinnedSections.length > 0) {
    return {
      pinnedSections: sanitizeOrder(roleLayout.pinnedSections),
      customButtons: sanitizeButtons(roleLayout.customButtons ?? settings.customDashboardButtons),
      source: 'role',
    };
  }

  if (Array.isArray(settings.dashboardShortcutIds) && settings.dashboardShortcutIds.length > 0) {
    return {
      pinnedSections: sanitizeOrder(settings.dashboardShortcutIds),
      customButtons: sanitizeButtons(settings.customDashboardButtons),
      source: 'legacy',
    };
  }

  const defaults = mode === 'mobile' ? DEFAULT_MOBILE_PINNED_SECTIONS : DEFAULT_DESKTOP_PINNED_SECTIONS;
  return {
    pinnedSections: sanitizeOrder(defaults),
    customButtons: sanitizeButtons(settings.customDashboardButtons),
    source: 'default',
  };
}

export function moveItemInOrder<T>(
  list: T[],
  index: number,
  direction: 'up' | 'down' | 'top' | 'bottom'
): T[] {
  if (index < 0 || index >= list.length) return list.slice();
  const next = list.slice();
  if (direction === 'up') {
    if (index === 0) return next;
    [next[index - 1], next[index]] = [next[index], next[index - 1]];
    return next;
  }
  if (direction === 'down') {
    if (index === next.length - 1) return next;
    [next[index], next[index + 1]] = [next[index + 1], next[index]];
    return next;
  }
  const [item] = next.splice(index, 1);
  if (direction === 'top') {
    next.unshift(item);
  } else {
    next.push(item);
  }
  return next;
}

export function toggleSectionInOrder(list: NavSection[], id: NavSection): NavSection[] {
  if (list.includes(id)) {
    return list.filter((x) => x !== id);
  }
  return [...list, id];
}
