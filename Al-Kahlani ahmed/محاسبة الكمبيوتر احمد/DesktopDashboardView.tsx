import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowUpLeft,
  Link2,
  ReceiptText,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatMoney, getInvoiceTypeLabel, getVoucherTypeLabel, scopeByBranch } from '../utils/rules';
import { filterCashboxesForUser } from '../utils/rbacNumbering';

export function DesktopDashboardView() {
  const { state, currentUser, activeBranchId, todayIso, setActiveNav, alerts } = useStore();
  const symbol = state.settings.currencySymbol;

  const scopedInvoices = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.invoices, activeBranchId, currentUser.role, currentUser.branchId).filter(
            (i) => i.syncFlag !== 2
          )
        : [],
    [state.invoices, activeBranchId, currentUser]
  );

  const scopedVouchers = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.vouchers, activeBranchId, currentUser.role, currentUser.branchId).filter(
            (v) => v.syncFlag !== 2
          )
        : [],
    [state.vouchers, activeBranchId, currentUser]
  );

  const scopedCashboxes = useMemo(() => {
    if (!currentUser) return [];
    return filterCashboxesForUser(
      scopeByBranch(state.cashboxes, activeBranchId, currentUser.role, currentUser.branchId),
      currentUser
    );
  }, [state.cashboxes, activeBranchId, currentUser]);

  const scopedCustomers = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.customers, activeBranchId, currentUser.role, currentUser.branchId)
        : [],
    [state.customers, activeBranchId, currentUser]
  );

  const todaySales = useMemo(
    () =>
      scopedInvoices
        .filter((i) => i.type === 'sale' && i.date === todayIso)
        .reduce((s, i) => s + (i.netTotal || 0), 0),
    [scopedInvoices, todayIso]
  );

  const totalCash = useMemo(
    () => scopedCashboxes.reduce((s, c) => s + (c.balance || 0), 0),
    [scopedCashboxes]
  );

  const totalReceivables = useMemo(
    () => scopedCustomers.reduce((s, c) => s + Math.max(0, c.balance || 0), 0),
    [scopedCustomers]
  );

  const todayReceipts = useMemo(
    () =>
      scopedVouchers
        .filter((v) => v.date === todayIso && (v.type === 'receipt_customer' || v.type === 'bank_deposit'))
        .reduce((s, v) => s + (v.amount || 0), 0),
    [scopedVouchers, todayIso]
  );

  const recentInvoices = useMemo(
    () =>
      [...scopedInvoices]
        .sort((a, b) => (b.createdAt || b.date).localeCompare(a.createdAt || a.date))
        .slice(0, 8),
    [scopedInvoices]
  );

  const recentVouchers = useMemo(
    () =>
      [...scopedVouchers]
        .sort((a, b) => (b.createdAt || b.date).localeCompare(a.createdAt || a.date))
        .slice(0, 6),
    [scopedVouchers]
  );

  const totalAlertCount =
    (alerts?.overdueCustomers?.length || 0) +
    (alerts?.lowStockItems?.length || 0) +
    (alerts?.pendingTransfersCount || 0);

  return (
    <div className="space-y-5">
      {/* Row 1: 4 Calm KPI Cards (Single Elevation, Zero Nested Boxes) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setActiveNav('sales')}
          className="text-right bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 hover:border-blue-300 dark:hover:border-blue-700 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-medium">مبيعات اليوم</span>
            <TrendingUp className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
            {formatMoney(todaySales, symbol)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            تحصيل اليوم: {formatMoney(todayReceipts, symbol)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveNav('definitions')}
          className="text-right bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 hover:border-blue-300 dark:hover:border-blue-700 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-medium">إجمالي الصناديق</span>
            <Wallet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {formatMoney(totalCash, symbol)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {scopedCashboxes.length} صندوق متاح لك
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveNav('parties')}
          className="text-right bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 hover:border-blue-300 dark:hover:border-blue-700 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-medium">ذمم العملاء</span>
            <Users className="w-4 h-4 text-slate-600 dark:text-slate-300" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
            {formatMoney(totalReceivables, symbol)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {scopedCustomers.length} عميل مسجل
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveNav('alerts_center')}
          className="text-right bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 hover:border-amber-300 dark:hover:border-amber-700 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-medium">تنبيهات التشغيل</span>
            <AlertTriangle
              className={`w-4 h-4 ${totalAlertCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400'}`}
            />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
            {totalAlertCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            تأخر سداد ونواقص وصلاحية
          </p>
        </button>
      </div>

      {/* Quick Actions Strip */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveNav('sales')}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
        >
          <TrendingUp className="w-3.5 h-3.5" />
          فاتورة مبيعات جديدة
        </button>
        <button
          type="button"
          onClick={() => setActiveNav('vouchers')}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold cursor-pointer"
        >
          <ReceiptText className="w-3.5 h-3.5" />
          سند قبض أو صرف
        </button>
        <button
          type="button"
          onClick={() => setActiveNav('definitions')}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold cursor-pointer"
        >
          <Link2 className="w-3.5 h-3.5" />
          تعريف الصناديق والمخازن والربط
        </button>
        <button
          type="button"
          onClick={() => setActiveNav('reports')}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold cursor-pointer"
        >
          التقارير والكشوفات
          <ArrowUpLeft className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Main Split: Recent Invoices + Cashboxes & Vouchers */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* Recent Invoices Table */}
        <div className="xl:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">أحدث الفواتير</h2>
            <button
              type="button"
              onClick={() => setActiveNav('sales')}
              className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
            >
              عرض الكل
            </button>
          </div>
          {recentInvoices.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد فواتير مسجلة حتى الآن.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">الرقم</th>
                    <th className="py-2.5 px-4 font-semibold">النوع</th>
                    <th className="py-2.5 px-4 font-semibold">الطرف</th>
                    <th className="py-2.5 px-4 font-semibold">التاريخ</th>
                    <th className="py-2.5 px-4 font-semibold text-left">الإجمالي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {recentInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {getInvoiceTypeLabel(inv.type)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 dark:text-slate-200 truncate max-w-[180px]">
                        {inv.partyName}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {inv.date}
                      </td>
                      <td className="py-2.5 px-4 text-left font-bold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                        {formatMoney(inv.netTotal, symbol)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right Column: Cashboxes + Recent Vouchers */}
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">الصناديق المتاحة</h2>
              <button
                type="button"
                onClick={() => setActiveNav('definitions')}
                className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
              >
                إدارة وربط
              </button>
            </div>
            {scopedCashboxes.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                لا توجد صناديق مرتبطة بك.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {scopedCashboxes.slice(0, 6).map((cb) => (
                  <div key={cb.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                      {cb.name}
                    </span>
                    <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                      {formatMoney(cb.balance, cb.currency || symbol)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">آخر السندات المالية</h2>
              <button
                type="button"
                onClick={() => setActiveNav('vouchers')}
                className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
              >
                الكل
              </button>
            </div>
            {recentVouchers.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                لا توجد سندات مسجلة.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {recentVouchers.map((v) => (
                  <div key={v.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                        {v.partyName || getVoucherTypeLabel(v.type)}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {v.voucherNumber} · {v.date}
                      </p>
                    </div>
                    <span className="text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                      {formatMoney(v.amount, symbol)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
