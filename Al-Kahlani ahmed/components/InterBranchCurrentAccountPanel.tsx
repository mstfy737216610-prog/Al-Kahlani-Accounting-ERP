import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Printer, Scale } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatMoney } from '../utils/rules';
import {
  buildInterBranchEntries,
  computeBilateralBranchStatement,
  computeBranchDebtMatrix,
  listInterBranchCurrencies,
  type InterBranchKind,
} from '../utils/interBranchLedger';

const KIND_LABELS: Record<InterBranchKind, string> = {
  stock: 'نقل بضاعة',
  cash: 'تحويل نقدي',
  customer: 'نقل عميل',
};

const KIND_TONES: Record<InterBranchKind, string> = {
  stock: 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800',
  cash: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  customer: 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
};

export function InterBranchCurrentAccountPanel({
  fromDate,
  toDate,
}: {
  fromDate: string;
  toDate: string;
}) {
  const { state, currentUser } = useStore();
  const baseCurrency = (state.settings.currencySymbol || 'ر.ي').trim() || 'ر.ي';
  const isAdmin = currentUser?.role === 'admin';
  const myBranchId = currentUser?.branchId || state.branches[0]?.id || '';

  const allEntries = useMemo(
    () =>
      buildInterBranchEntries({
        stockTransfers: state.stockTransfers || [],
        cashTransfers: state.cashTransfers || [],
        customerTransfers: state.customerTransfers || [],
        defaultCurrency: baseCurrency,
      }),
    [state.stockTransfers, state.cashTransfers, state.customerTransfers, baseCurrency]
  );

  const currencies = useMemo(
    () => listInterBranchCurrencies(allEntries, baseCurrency),
    [allEntries, baseCurrency]
  );

  const [selectedCurrency, setSelectedCurrency] = useState(baseCurrency);
  const [kindFilter, setKindFilter] = useState<'all' | InterBranchKind>('all');
  const [includePendingCancelled, setIncludePendingCancelled] = useState(true);

  const [branchAId, setBranchAId] = useState(() => (isAdmin ? state.branches[0]?.id || '' : myBranchId));
  const [branchBId, setBranchBId] = useState(() => {
    const first = isAdmin ? state.branches[0]?.id : myBranchId;
    return state.branches.find((b) => b.id !== first)?.id || '';
  });

  useEffect(() => {
    if (!currencies.includes(selectedCurrency)) {
      setSelectedCurrency(currencies[0] || baseCurrency);
    }
  }, [currencies, selectedCurrency, baseCurrency]);

  useEffect(() => {
    if (!isAdmin && myBranchId) {
      setBranchAId(myBranchId);
      if (branchBId === myBranchId) {
        setBranchBId(state.branches.find((b) => b.id !== myBranchId)?.id || '');
      }
    }
  }, [isAdmin, myBranchId, branchBId, state.branches]);

  const branchName = (id: string) => state.branches.find((b) => b.id === id)?.name || id;

  const matrix = useMemo(
    () =>
      computeBranchDebtMatrix({
        entries: allEntries,
        branches: state.branches,
        currency: selectedCurrency,
        kindFilter,
        fromDate,
        toDate,
        viewerRole: currentUser?.role || 'junior',
        viewerBranchId: myBranchId,
      }),
    [allEntries, state.branches, selectedCurrency, kindFilter, fromDate, toDate, currentUser?.role, myBranchId]
  );

  const statement = useMemo(() => {
    if (!branchAId || !branchBId || branchAId === branchBId) return null;
    return computeBilateralBranchStatement({
      entries: allEntries,
      branchAId,
      branchBId,
      currency: selectedCurrency,
      kindFilter,
      fromDate,
      toDate,
      includePendingCancelled,
    });
  }, [allEntries, branchAId, branchBId, selectedCurrency, kindFilter, fromDate, toDate, includePendingCancelled]);

  if (!currentUser) return null;

  return (
    <div className="space-y-4">
      {/* Strict Isolation Notice */}
      <div className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 text-xs text-slate-700 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Scale className="w-4 h-4 text-sky-700 dark:text-sky-400 shrink-0" />
          <span>
            <strong>حسابات جارية بين الفروع (مدين / دائن):</strong> تُحتسب حصرياً داخل قسم النقليات ولا تدخل ضمن المبيعات الخارجية أو المصاريف أو الأرباح أو الميزانية العامة الموحدة.
          </span>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="no-print inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-700"
        >
          <Printer className="w-3.5 h-3.5" />
          <span>طباعة الكشف</span>
        </button>
      </div>

      {/* Filters Bar */}
      <div className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
            العملة (فصل تام لكل عملة)
          </label>
          <select
            data-testid="ib-currency-filter"
            value={selectedCurrency}
            onChange={(e) => setSelectedCurrency(e.target.value)}
            className="w-full h-9 px-2.5 text-xs font-semibold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
          >
            {currencies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
            نوع النقل
          </label>
          <select
            data-testid="ib-kind-filter"
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value as 'all' | InterBranchKind)}
            className="w-full h-9 px-2.5 text-xs font-semibold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
          >
            <option value="all">الكل (بضاعة + نقد + عملاء)</option>
            <option value="stock">بضاعة فقط</option>
            <option value="cash">نقد فقط</option>
            <option value="customer">عملاء فقط</option>
          </select>
        </div>

        <label className="flex items-center gap-2 h-9 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer sm:col-span-2">
          <input
            type="checkbox"
            checked={includePendingCancelled}
            onChange={(e) => setIncludePendingCancelled(e.target.checked)}
            className="accent-sky-600"
          />
          <span>إظهار العمليات المعلّقة والملغاة في الكشف (بدون احتسابها في الرصيد المعتمد)</span>
        </label>
      </div>

      {/* Pairwise Debt Matrix */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
            مصفوفة أرصدة الفروع ({selectedCurrency}) — {matrix.length} زوج نشط
          </h3>
          <span className="text-[11px] text-slate-500">
            اضغط على أي سطر لفتح الكشف الثنائي التفصيلي بين الفرعين
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="text-right py-2.5 px-4 font-medium">الفرع الأول</th>
                <th className="text-right py-2.5 px-4 font-medium">الفرع الثاني</th>
                <th className="text-left py-2.5 px-4 font-medium">صافي المديونية</th>
                <th className="text-right py-2.5 px-4 font-medium">الجهة المدينة / الدائنة</th>
                <th className="text-center py-2.5 px-4 font-medium">عمليات / معلّق</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {matrix.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-400">
                    لا توجد تحويلات مسجلة بهذه العملة والفترة.
                  </td>
                </tr>
              ) : (
                matrix.map((pair) => {
                  const isSelected =
                    (branchAId === pair.branchAId && branchBId === pair.branchBId) ||
                    (branchAId === pair.branchBId && branchBId === pair.branchAId);
                  return (
                    <tr
                      key={pair.pairKey}
                      onClick={() => {
                        setBranchAId(pair.branchAId);
                        setBranchBId(pair.branchBId);
                      }}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-sky-50/80 dark:bg-sky-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-2.5 px-4 font-semibold">{branchName(pair.branchAId)}</td>
                      <td className="py-2.5 px-4 font-semibold">{branchName(pair.branchBId)}</td>
                      <td className="py-2.5 px-4 text-left num font-bold text-slate-900 dark:text-slate-100">
                        {formatMoney(pair.absNetBalance, selectedCurrency)}
                      </td>
                      <td className="py-2.5 px-4">
                        {pair.netBalance === 0 ? (
                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                            متعادل / مُصفّى
                          </span>
                        ) : (
                          <span>
                            <strong className="text-rose-700 dark:text-rose-400">
                              {branchName(pair.debtorBranchId!)}
                            </strong>
                            <span className="text-slate-500 mx-1">مدين لـ</span>
                            <strong className="text-emerald-700 dark:text-emerald-400">
                              {branchName(pair.creditorBranchId!)}
                            </strong>
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-center num text-slate-600 dark:text-slate-300">
                        {pair.transactionCount}
                        {pair.pendingCount > 0 && (
                          <span className="text-amber-700 dark:text-amber-400 mr-1">
                            ({pair.pendingCount} معلّق)
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bilateral Statement */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                الفرع الأول (أ)
              </label>
              <select
                data-testid="ib-branch-a"
                disabled={!isAdmin}
                value={branchAId}
                onChange={(e) => setBranchAId(e.target.value)}
                className="h-9 min-w-[160px] px-2.5 text-xs font-semibold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg disabled:opacity-70"
              >
                {state.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => {
                if (!isAdmin || !branchBId) return;
                setBranchAId(branchBId);
                setBranchBId(branchAId);
              }}
              disabled={!isAdmin || !branchBId}
              title="تبديل الفرعين"
              className="no-print h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <ArrowLeftRight className="w-4 h-4" />
            </button>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                الفرع المقابل (ب)
              </label>
              <select
                data-testid="ib-branch-b"
                disabled={state.branches.filter((b) => b.id !== branchAId).length === 0}
                value={branchBId}
                onChange={(e) => setBranchBId(e.target.value)}
                className="h-9 min-w-[160px] px-2.5 text-xs font-semibold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg disabled:opacity-70"
              >
                {state.branches.filter((b) => b.id !== branchAId).length === 0 ? (
                  <option value="">لا يوجد فرع آخر</option>
                ) : (
                  state.branches
                    .filter((b) => b.id !== branchAId)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))
                )}
              </select>
            </div>
          </div>

          {statement && (
            <div className="text-xs text-slate-600 dark:text-slate-300">
              <span>معتمد: <strong className="num">{statement.receivedCount}</strong></span>
              <span className="mx-2">|</span>
              <span>معلّق: <strong className="num text-amber-700 dark:text-amber-400">{statement.pendingCount}</strong></span>
              <span className="mx-2">|</span>
              <span>ملغى: <strong className="num text-slate-500">{statement.cancelledCount}</strong></span>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="text-right py-2.5 px-3 font-medium">التاريخ</th>
                <th className="text-right py-2.5 px-3 font-medium">رقم السند/العملية</th>
                <th className="text-right py-2.5 px-3 font-medium">نوع النقل</th>
                <th className="text-right py-2.5 px-3 font-medium">التفاصيل / العملة</th>
                <th className="text-right py-2.5 px-3 font-medium">الحالة</th>
                <th className="text-left py-2.5 px-3 font-medium">مدين (عليه)</th>
                <th className="text-left py-2.5 px-3 font-medium">دائن (له)</th>
                <th className="text-left py-2.5 px-3 font-medium">الرصيد التراكمي</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {!statement || statement.rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    لا توجد حركات بين الفرعين المحددين بهذه العملة والفترة.
                  </td>
                </tr>
              ) : (
                statement.rows.map((row) => (
                  <tr
                    key={row.id}
                    className={
                      row.status === 'cancelled'
                        ? 'opacity-50 line-through bg-slate-50/40 dark:bg-slate-900/40'
                        : row.status === 'pending'
                        ? 'bg-amber-50/40 dark:bg-amber-950/10'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }
                  >
                    <td className="py-2.5 px-3 num whitespace-nowrap">{row.date}</td>
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">{row.referenceNumber}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded border text-[10.5px] font-semibold ${KIND_TONES[row.kind]}`}>
                        {KIND_LABELS[row.kind]}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{row.details}</div>
                      <div className="text-[10.5px] text-slate-500">
                        من: {branchName(row.fromBranchId)} ← إلى: {branchName(row.toBranchId)} · {row.currency}
                        {row.notes ? ` · ${row.notes}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {row.status === 'received' && (
                        <span className="text-emerald-700 dark:text-emerald-400 font-semibold">معتمد</span>
                      )}
                      {row.status === 'pending' && (
                        <span className="text-amber-700 dark:text-amber-400 font-semibold">قيد الانتظار</span>
                      )}
                      {row.status === 'cancelled' && (
                        <span className="text-slate-500">ملغى</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-left num font-semibold text-rose-700 dark:text-rose-400">
                      {row.debit > 0 ? formatMoney(row.debit, selectedCurrency) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-left num font-semibold text-emerald-700 dark:text-emerald-400">
                      {row.credit > 0 ? formatMoney(row.credit, selectedCurrency) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-left num font-bold text-slate-900 dark:text-slate-100">
                      {formatMoney(row.runningBalance, selectedCurrency)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {statement && (
              <tfoot className="bg-slate-100/90 dark:bg-slate-800/80 border-t border-slate-300 dark:border-slate-700 text-xs font-bold">
                <tr>
                  <td colSpan={5} className="py-3 px-3 text-right">
                    صافي الحساب بين ({branchName(branchAId)}) و ({branchName(branchBId)}):{' '}
                    {statement.netBalance === 0 ? (
                      <span className="text-emerald-700 dark:text-emerald-400">متعادل / مُصفّى بالكامل</span>
                    ) : (
                      <span>
                        <span className="text-rose-700 dark:text-rose-400">
                          {branchName(statement.debtorBranchId!)}
                        </span>{' '}
                        مدين بمبلغ{' '}
                        <span className="num text-rose-700 dark:text-rose-400">
                          {formatMoney(statement.absNetBalance, selectedCurrency)}
                        </span>{' '}
                        لصالح{' '}
                        <span className="text-emerald-700 dark:text-emerald-400">
                          {branchName(statement.creditorBranchId!)}
                        </span>
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-left num text-rose-700 dark:text-rose-400">
                    {formatMoney(statement.totalDebit, selectedCurrency)}
                  </td>
                  <td className="py-3 px-3 text-left num text-emerald-700 dark:text-emerald-400">
                    {formatMoney(statement.totalCredit, selectedCurrency)}
                  </td>
                  <td className="py-3 px-3 text-left num text-slate-900 dark:text-slate-100">
                    {formatMoney(statement.netBalance, selectedCurrency)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
