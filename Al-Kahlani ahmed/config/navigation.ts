import {
  ArrowLeftRight,
  BarChart3,
  Bell,
  BookOpen,
  Boxes,
  Building2,
  ClipboardList,
  CreditCard,
  DatabaseBackup,
  FileBarChart2,
  FileCheck2,
  FileText,
  History,
  LayoutDashboard,
  Link2,
  MapPin,
  Package,
  ReceiptText,
  RotateCcw,
  Settings,
  Shield,
  ShoppingCart,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
  Warehouse,
  type LucideIcon,
} from 'lucide-react';
import type { NavSection } from '../types/accounting';

export interface ErpNavItem {
  id: NavSection;
  label: string;
  shortLabel?: string;
  icon: LucideIcon;
  adminOnly?: boolean;
  permission?: string;
}

export interface ErpNavGroup {
  id: string;
  title: string;
  items: ErpNavItem[];
}

export const ERP_NAV_GROUPS: ErpNavGroup[] = [
  {
    id: 'home',
    title: 'الرئيسية',
    items: [
      { id: 'dashboard', label: 'لوحة التحكم', shortLabel: 'الرئيسية', icon: LayoutDashboard },
    ],
  },
  {
    id: 'definitions',
    title: 'التعريفات والربط',
    items: [
      { id: 'definitions', label: 'الصناديق والمخازن والربط', shortLabel: 'التعريفات', icon: Link2 },
      { id: 'regions', label: 'المناطق والقطاعات', shortLabel: 'المناطق', icon: MapPin },
    ],
  },
  {
    id: 'sales',
    title: 'المبيعات',
    items: [
      { id: 'sales', label: 'فواتير المبيعات', shortLabel: 'المبيعات', icon: TrendingUp },
      { id: 'quotes', label: 'عروض الأسعار', shortLabel: 'العروض', icon: FileCheck2 },
      { id: 'sales_return', label: 'مرتجعات المبيعات', shortLabel: 'مرتجع بيع', icon: RotateCcw },
    ],
  },
  {
    id: 'purchases',
    title: 'المشتريات',
    items: [
      { id: 'purchases', label: 'فواتير المشتريات', shortLabel: 'المشتريات', icon: ShoppingCart },
      { id: 'purchases_return', label: 'مرتجعات المشتريات', shortLabel: 'مرتجع شراء', icon: RotateCcw },
    ],
  },
  {
    id: 'parties',
    title: 'العملاء والموردون',
    items: [
      { id: 'parties', label: 'العملاء والموردون', shortLabel: 'العملاء', icon: Users },
      { id: 'customer_map', label: 'خريطة العملاء', shortLabel: 'الخريطة', icon: MapPin },
    ],
  },
  {
    id: 'inventory',
    title: 'المخزون والتحويلات',
    items: [
      { id: 'inventory', label: 'الأصناف والمخزون', shortLabel: 'الأصناف', icon: Package },
      { id: 'warehouse_entries', label: 'السندات المخزنية', shortLabel: 'السندات', icon: ClipboardList },
      { id: 'warehouses', label: 'إدارة المخازن والجرد', shortLabel: 'المخازن', icon: Warehouse },
      { id: 'transfers', label: 'التحويلات بين الفروع', shortLabel: 'التحويلات', icon: ArrowLeftRight },
    ],
  },
  {
    id: 'finance',
    title: 'الصندوق والمالية',
    items: [
      { id: 'vouchers', label: 'السندات المالية', shortLabel: 'السندات', icon: ReceiptText },
      { id: 'accounting', label: 'المحاسبة والقيود', shortLabel: 'المحاسبة', icon: BookOpen },
      { id: 'finance_hub', label: 'الحوالات والشيكات', shortLabel: 'المالية', icon: Wallet },
    ],
  },
  {
    id: 'hr',
    title: 'الموظفون والحضور',
    items: [
      { id: 'operations_hub', label: 'الموظفون والحضور والرواتب', shortLabel: 'الموظفون', icon: UserCheck },
    ],
  },
  {
    id: 'reports',
    title: 'التقارير والرقابة',
    items: [
      { id: 'reports', label: 'التقارير والكشوفات', shortLabel: 'التقارير', icon: FileBarChart2 },
      { id: 'alerts_center', label: 'مركز التنبيهات الذكية', shortLabel: 'التنبيهات', icon: Bell },
      { id: 'audit_log', label: 'سجل التدقيق والرقابة', shortLabel: 'التدقيق', icon: History },
    ],
  },
  {
    id: 'admin',
    title: 'الإدارة والإعدادات',
    items: [
      { id: 'admin', label: 'المستخدمون والفروع', shortLabel: 'الإدارة', icon: Shield, adminOnly: true },
      { id: 'settings', label: 'الإعدادات والطباعة', shortLabel: 'الإعدادات', icon: Settings, adminOnly: true },
      { id: 'sync_merge', label: 'المزامنة والنسخ الاحتياطي', shortLabel: 'المزامنة', icon: DatabaseBackup },
      { id: 'subscriptions', label: 'الاشتراكات والتراخيص', shortLabel: 'الاشتراك', icon: CreditCard },
      { id: 'workspace_hub', label: 'مساحة العمل والرسائل', shortLabel: 'مساحة العمل', icon: Building2 },
    ],
  },
];

export const ERP_NAV_TITLES: Record<NavSection, string> = {
  dashboard: 'لوحة التحكم الرئيسية',
  definitions: 'التعريفات والربط',
  regions: 'المناطق والقطاعات',
  sales: 'فواتير المبيعات',
  quotes: 'عروض الأسعار',
  sales_return: 'مرتجعات المبيعات',
  purchases: 'فواتير المشتريات',
  purchases_return: 'مرتجعات المشتريات',
  parties: 'العملاء والموردون',
  customer_map: 'خريطة العملاء',
  inventory: 'الأصناف والمخزون',
  warehouse_entries: 'السندات المخزنية',
  warehouses: 'إدارة المخازن والجرد',
  transfers: 'التحويلات بين الفروع',
  vouchers: 'السندات المالية',
  accounting: 'المحاسبة والقيود',
  finance_hub: 'الحوالات والشيكات',
  operations_hub: 'الموظفون والحضور والرواتب',
  reports: 'التقارير والكشوفات',
  alerts_center: 'مركز التنبيهات الذكية',
  audit_log: 'سجل التدقيق والرقابة',
  admin: 'المستخدمون والفروع والصلاحيات',
  settings: 'الإعدادات والطباعة والترقيم',
  sync_merge: 'المزامنة والنسخ الاحتياطي',
  subscriptions: 'الاشتراكات والتراخيص',
  workspace_hub: 'مساحة العمل والرسائل',
};

export const ERP_SECTION_ICON_FALLBACK: Record<string, LucideIcon> = {
  BarChart3,
  Boxes,
  FileText,
};
