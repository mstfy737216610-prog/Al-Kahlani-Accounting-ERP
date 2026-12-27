import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  ClipboardList,
  FileMinus,
  FilePlus,
  FileSpreadsheet,
  FileText,
  Landmark,
  Layers,
  Link2,
  Package,
  Receipt,
  RotateCcw,
  Scale,
  Search,
  TrendingUp,
  Users,
  Wallet,
  Warehouse,
  X,
  Zap,
} from 'lucide-react';
import type { NavSection } from '../../types/accounting';
import { useStore } from '../../context/StoreContext';

export interface QuickMenuTile {
  id: string;
  label: string;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
  tileBg: string;
  iconColor: string;
  nav: NavSection;
  tab?: string;
  reportId?: string;
}

interface QuickMenuModalProps {
  open: boolean;
  onClose: () => void;
}

export function QuickMenuModal({ open, onClose }: QuickMenuModalProps) {
  const { currentUser, jumpToRecord, setActiveNav } = useStore();
  const [activeTab, setActiveTab] = useState<'activity' | 'ledger'>('activity');
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const activityTiles: QuickMenuTile[] = useMemo(
    () => [
      {
        id: 'sale',
        label: 'فاتورة مبيعات',
        sub: 'بيع نقدي / آجل',
        icon: Receipt,
        tileBg: 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800',
        iconColor: 'text-emerald-700 dark:text-emerald-400',
        nav: 'sales',
      },
      {
        id: 'purchase',
        label: 'فاتورة مشتريات',
        sub: 'توريد من مورد',
        icon: FilePlus,
        tileBg: 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800',
        iconColor: 'text-[#1b59a3] dark:text-sky-400',
        nav: 'purchases',
      },
      {
        id: 'receipt_voucher',
        label: 'سند قبض',
        sub: 'تحصيل عميل',
        icon: Wallet,
        tileBg: 'bg-teal-50 dark:bg-teal-950/50 border-teal-200 dark:border-teal-800',
        iconColor: 'text-teal-700 dark:text-teal-400',
        nav: 'vouchers',
        tab: 'receipt',
      },
      {
        id: 'payment_voucher',
        label: 'سند صرف',
        sub: 'مورد / مصروف',
        icon: Landmark,
        tileBg: 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800',
        iconColor: 'text-rose-700 dark:text-rose-400',
        nav: 'vouchers',
        tab: 'payment',
      },
      {
        id: 'sale_return',
        label: 'مردود مبيعات',
        sub: 'مرتجع عميل',
        icon: RotateCcw,
        tileBg: 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800',
        iconColor: 'text-amber-700 dark:text-amber-400',
        nav: 'sales_return',
      },
      {
        id: 'purchase_return',
        label: 'مردود مشتريات',
        sub: 'مرتجع مورد',
        icon: FileMinus,
        tileBg: 'bg-purple-50 dark:bg-purple-950/50 border-purple-200 dark:border-purple-800',
        iconColor: 'text-purple-700 dark:text-purple-400',
        nav: 'purchases_return',
      },
      {
        id: 'quotes',
        label: 'عروض الأسعار',
        sub: 'حجز وتسعير',
        icon: FileText,
        tileBg: 'bg-cyan-50 dark:bg-cyan-950/50 border-cyan-200 dark:border-cyan-800',
        iconColor: 'text-cyan-700 dark:text-cyan-400',
        nav: 'quotes',
      },
      {
        id: 'transfers',
        label: 'تحويل مخزني',
        sub: 'بين الفروع والمخازن',
        icon: ArrowLeftRight,
        tileBg: 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-800',
        iconColor: 'text-indigo-700 dark:text-indigo-400',
        nav: 'transfers',
      },
      {
        id: 'parties',
        label: 'العملاء والموردون',
        sub: 'دليل الحسابات',
        icon: Users,
        tileBg: 'bg-sky-50 dark:bg-sky-950/50 border-sky-200 dark:border-sky-800',
        iconColor: 'text-sky-700 dark:text-sky-400',
        nav: 'parties',
      },
      {
        id: 'inventory',
        label: 'الأصناف والوحدات',
        sub: 'الأسعار والباركود',
        icon: Package,
        tileBg: 'bg-orange-50 dark:bg-orange-950/50 border-orange-200 dark:border-orange-800',
        iconColor: 'text-orange-700 dark:text-orange-400',
        nav: 'inventory',
      },
      {
        id: 'warehouses',
        label: 'المخازن والجرد',
        sub: 'التوريد والمطابقة',
        icon: Warehouse,
        tileBg: 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700',
        iconColor: 'text-slate-700 dark:text-slate-300',
        nav: 'warehouses',
      },
      {
        id: 'employees',
        label: 'الموظفون والدوام',
        sub: 'الحضور والخرج والرواتب',
        icon: ClipboardList,
        tileBg: 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800',
        iconColor: 'text-emerald-800 dark:text-emerald-300',
        nav: 'operations_hub',
      },
    ],
    []
  );

  const ledgerTiles: QuickMenuTile[] = useMemo(
    () => [
      {
        id: 'journal',
        label: 'قيود اليومية',
        sub: 'القيد المزدوج',
        icon: BookOpen,
        tileBg: 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800',
        iconColor: 'text-[#0f3b6f] dark:text-sky-400',
        nav: 'accounting',
        tab: 'journal',
      },
      {
        id: 'chart',
        label: 'شجرة الحسابات',
        sub: 'الدليل المحاسبي',
        icon: Layers,
        tileBg: 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-800',
        iconColor: 'text-indigo-700 dark:text-indigo-400',
        nav: 'accounting',
        tab: 'coa',
      },
      {
        id: 'definitions',
        label: 'التعريفات والربط',
        sub: 'الصناديق والمخازن والمستخدمون',
        icon: Link2,
        tileBg: 'bg-sky-50 dark:bg-sky-950/50 border-sky-200 dark:border-sky-800',
        iconColor: 'text-sky-700 dark:text-sky-400',
        nav: 'definitions',
      },
      {
        id: 'cashboxes',
        label: 'الصناديق والنقدية',
        sub: 'الأرصدة والإقفال',
        icon: Wallet,
        tileBg: 'bg-teal-50 dark:bg-teal-950/50 border-teal-200 dark:border-teal-800',
        iconColor: 'text-teal-700 dark:text-teal-400',
        nav: 'accounting',
        tab: 'cashboxes',
      },
      {
        id: 'account_stmt',
        label: 'كشف حساب عميل',
        sub: 'إجمالي / تفصيلي / أصناف',
        icon: FileSpreadsheet,
        tileBg: 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800',
        iconColor: 'text-emerald-700 dark:text-emerald-400',
        nav: 'reports',
        tab: 'customer_statement',
      },
      {
        id: 'daily_movement',
        label: 'الحركة اليومية',
        sub: 'كافة قيود وعمليات اليوم',
        icon: BarChart3,
        tileBg: 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800',
        iconColor: 'text-amber-700 dark:text-amber-400',
        nav: 'reports',
        tab: 'daily_journal',
      },
      {
        id: 'trial_balance',
        label: 'ميزان المراجعة',
        sub: 'مدين / دائن متوازن',
        icon: Scale,
        tileBg: 'bg-sky-50 dark:bg-sky-950/50 border-sky-200 dark:border-sky-800',
        iconColor: 'text-sky-700 dark:text-sky-400',
        nav: 'reports',
        tab: 'trial_balance',
      },
      {
        id: 'income_stmt',
        label: 'قائمة الدخل والأرباح',
        sub: 'صافي الربح والخسارة',
        icon: TrendingUp,
        tileBg: 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800',
        iconColor: 'text-emerald-800 dark:text-emerald-300',
        nav: 'reports',
        tab: 'income_statement',
      },
      {
        id: 'balance_sheet',
        label: 'الميزانية العمومية',
        sub: 'الأصول والخصوم وحقوق الملكية',
        icon: Landmark,
        tileBg: 'bg-purple-50 dark:bg-purple-950/50 border-purple-200 dark:border-purple-800',
        iconColor: 'text-purple-700 dark:text-purple-400',
        nav: 'reports',
        tab: 'balance_sheet',
      },
    ],
    []
  );

  if (!open || !currentUser) return null;

  const list = activeTab === 'activity' ? activityTiles : ledgerTiles;
  const q = query.trim().toLowerCase();
  const filtered = q
    ? list.filter(
        (t) =>
          t.label.toLowerCase().includes(q) ||
          t.sub.toLowerCase().includes(q)
      )
    : list;

  const handleOpen = (tile: QuickMenuTile) => {
    onClose();
    if (tile.tab) {
      jumpToRecord({ nav: tile.nav, tab: tile.tab });
    } else {
      setActiveNav(tile.nav);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="القائمة السريعة"
      data-testid="quick-menu-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-slate-950/55 no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 border border-[#7d9ec4] dark:border-slate-700 rounded-xl w-full max-w-md max-h-[86vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Navy Header */}
        <div className="px-3.5 py-2.5 bg-[#0f3b6f] dark:bg-[#0c2747] text-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-lg bg-amber-400/20 border border-amber-300/40 flex items-center justify-center shrink-0">
              <Zap className="w-4 h-4 text-amber-300" />
            </span>
            <div className="leading-tight min-w-0">
              <h2 className="text-sm font-display font-bold truncate">القائمة السريعة</h2>
              <p className="text-[10.5px] text-blue-100/80 truncate">
                وصول فوري للعمليات اليومية والدليل المحاسبي
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="إغلاق القائمة السريعة"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 2 Tabs */}
        <div className="grid grid-cols-2 bg-[#edf3fa] dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 p-1 gap-1 shrink-0">
          <button
            type="button"
            data-testid="quick-menu-tab-activity"
            onClick={() => setActiveTab('activity')}
            className={`py-2 px-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              activeTab === 'activity'
                ? 'bg-[#0f3b6f] text-white shadow-xs'
                : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700/60'
            }`}
          >
            حسابات النشاط ({activityTiles.length})
          </button>
          <button
            type="button"
            data-testid="quick-menu-tab-ledger"
            onClick={() => setActiveTab('ledger')}
            className={`py-2 px-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              activeTab === 'ledger'
                ? 'bg-[#0f3b6f] text-white shadow-xs'
                : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700/60'
            }`}
          >
            الدليل المحاسبي ({ledgerTiles.length})
          </button>
        </div>

        {/* Inline Filter */}
        <div className="p-2.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="بحث سريع داخل القائمة..."
              className="erp-input w-full h-8 pr-8 pl-2.5 text-xs rounded-lg"
            />
          </div>
        </div>

        {/* 2-Column Grid */}
        <div className="p-2.5 overflow-y-auto grid grid-cols-2 gap-2">
          {filtered.length === 0 ? (
            <div className="col-span-2 py-8 text-center text-xs text-slate-500">
              لا توجد عناصر مطابقة للبحث.
            </div>
          ) : (
            filtered.map((tile) => {
              const Icon = tile.icon;
              return (
                <button
                  key={tile.id}
                  type="button"
                  onClick={() => handleOpen(tile)}
                  className={`p-2.5 rounded-lg border text-right flex items-center gap-2.5 transition-all hover:shadow-xs active:scale-[0.98] cursor-pointer ${tile.tileBg}`}
                >
                  <span className="w-8 h-8 rounded-lg bg-white/90 dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-700 flex items-center justify-center shrink-0">
                    <Icon className={`w-4 h-4 ${tile.iconColor}`} />
                  </span>
                  <div className="min-w-0 leading-tight">
                    <div className="text-[11.5px] font-display font-bold text-[#0c2747] dark:text-slate-100 truncate">
                      {tile.label}
                    </div>
                    <div className="text-[10px] text-slate-600 dark:text-slate-400 truncate mt-0.5">
                      {tile.sub}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
