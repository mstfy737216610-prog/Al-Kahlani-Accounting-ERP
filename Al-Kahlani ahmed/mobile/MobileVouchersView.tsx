import React, { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { VoucherType } from '../types/accounting';
import { formatMoney, getVoucherTypeLabel } from '../utils/rules';
import { filterCashboxesForUser, resolveDefaultCashboxId } from '../utils/rbacNumbering';
import { isGroupAccount } from '../utils/journalEngine';
import {
  isDateInRange,
  resolveDateRangePreset,
  type DateRangePreset,
} from '../utils/dateFilterHelpers';
import { matchesSmartQuery } from '../utils/searchUtils';
import { AutocompleteSelect, type AutocompleteOption } from '../components/ui/AutocompleteSelect';
import { SmartDateRangeBar } from '../components/ui/SmartDateRangeBar';

const MOBILE_VOUCHER_TYPES: Array<{ id: VoucherType; label: string }> = [
  { id: 'receipt_customer', label: 'قبض من عميل' },
  { id: 'payment_supplier', label: 'صرف لمورد' },
  { id: 'general_expense', label: 'مصروف عام' },
  { id: 'bank_deposit', label: 'إيداع بنكي / نقدي' },
];

export function MobileVouchersView() {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    todayIso,
    createVoucher,
    pushToast,
  } = useStore();

  const [mode, setMode] = useState<'new' | 'list'>('new');
  const [type, setType] = useState<VoucherType>('receipt_customer');
  const [date, setDate] = useState(todayIso);
  const [cashboxId, setCashboxId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [partyId, setPartyId] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [expenseCategoryName, setExpenseCategoryName] = useState('');
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [listQuery, setListQuery] = useState('');
  const [datePreset, setDatePreset] = useState<DateRangePreset>('today');
  const [fromDate, setFromDate] = useState(() => resolveDateRangePreset('today', todayIso).fromDate);
  const [toDate, setToDate] = useState(() => resolveDateRangePreset('today', todayIso).toDate);

  const symbol = state.settings.currencySymbol;
  const workingBranch = state.branches.find((b) => b.id === workingBranchId) || null;

  const allowedCashboxes = useMemo(
    () =>
      filterCashboxesForUser(
        state.cashboxes.filter((c) => c.branchId === workingBranchId),
        currentUser
      ),
    [state.cashboxes, workingBranchId, currentUser]
  );

  const leafAccounts = useMemo(
    () =>
      state.accounts.filter(
        (a) =>
          a.parentId !== null &&
          a.isActive !== false &&
          !a.isGroup &&
          !isGroupAccount(a.id, state.accounts) &&
          (a.branchId === null || a.branchId === workingBranchId)
      ),
    [state.accounts, workingBranchId]
  );

  useEffect(() => {
    setCashboxId(resolveDefaultCashboxId(state.cashboxes, workingBranch, currentUser));
  }, [workingBranchId, currentUser?.id]);

  useEffect(() => {
    if (!accountId && leafAccounts.length > 0) {
      setAccountId(leafAccounts[0].id);
    }
  }, [leafAccounts, accountId]);

  const parties = useMemo(
    () =>
      type === 'payment_supplier'
        ? state.suppliers.filter((s) => s.branchId === workingBranchId)
        : state.customers.filter((c) => c.branchId === workingBranchId),
    [type, state.suppliers, state.customers, workingBranchId]
  );

  const partyOptions: AutocompleteOption[] = useMemo(
    () =>
      parties.map((p) => ({
        id: p.id,
        label: p.name,
        sublabel: [p.code, p.phone].filter(Boolean).join(' · ') || undefined,
        rightText: formatMoney(p.balance, symbol),
        rightTone: p.balance > 0 ? 'warning' : 'neutral',
        keywords: `${p.code || ''} ${p.phone || ''}`,
      })),
    [parties, symbol]
  );

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const matchedParty = parties.find((p) => p.id === partyId);
    const res = createVoucher({
      type,
      date,
      cashboxId,
      accountId,
      partyId: matchedParty?.id,
      partyName: matchedParty?.name || recipientName.trim() || getVoucherTypeLabel(type),
      recipientName: recipientName.trim() || undefined,
      expenseCategoryName: type === 'general_expense' ? expenseCategoryName.trim() || 'مصروف عام' : undefined,
      amount: Number(amount) || 0,
      notes: notes.trim() || getVoucherTypeLabel(type),
    });
    if (!res.ok) {
      pushToast('error', res.error || 'تعذر حفظ السند.');
      return;
    }
    setAmount('');
    setNotes('');
    setRecipientName('');
    setMode('list');
  };

  const historyList = useMemo(() => {
    const q = listQuery.trim();
    return state.vouchers
      .filter((v) => {
        if (v.syncFlag === 2) return false;
        if (activeBranchId !== 'all' && v.branchId !== activeBranchId) return false;
        if (!isDateInRange(v.date, fromDate, toDate)) return false;
        if (!q) return true;
        return matchesSmartQuery([v.voucherNumber, v.partyName, v.notes, v.recipientName], q);
      })
      .sort((a, b) => (b.createdAt || b.date).localeCompare(a.createdAt || a.date))
      .slice(0, 60);
  }, [state.vouchers, activeBranchId, listQuery, fromDate, toDate]);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-1">
        <button
          type="button"
          onClick={() => setMode('new')}
          className={`h-10 rounded-lg text-xs font-bold cursor-pointer ${
            mode === 'new' ? 'bg-blue-700 text-white' : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          سند جديد
        </button>
        <button
          type="button"
          onClick={() => setMode('list')}
          className={`h-10 rounded-lg text-xs font-bold cursor-pointer ${
            mode === 'list' ? 'bg-blue-700 text-white' : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          السجل ({historyList.length})
        </button>
      </div>

      {mode === 'new' ? (
        <form
          onSubmit={handleSave}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-3"
        >
          <div className="grid grid-cols-2 gap-2">
            {MOBILE_VOUCHER_TYPES.map((vt) => (
              <button
                key={vt.id}
                type="button"
                onClick={() => {
                  setType(vt.id);
                  setPartyId('');
                }}
                className={`h-10 rounded-lg border text-xs font-semibold cursor-pointer ${
                  type === vt.id
                    ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-300 dark:border-blue-700 text-blue-800 dark:text-blue-200'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {vt.label}
              </button>
            ))}
          </div>

          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">التاريخ</span>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full h-11 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg tabular-nums"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">الصندوق</span>
            <select
              value={cashboxId}
              onChange={(e) => setCashboxId(e.target.value)}
              className="w-full h-11 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              <option value="">اختر الصندوق</option>
              {allowedCashboxes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          {(type === 'receipt_customer' || type === 'payment_supplier') && (
            <AutocompleteSelect
              id="mobile-voucher-party"
              label={type === 'payment_supplier' ? 'المورد' : 'العميل'}
              placeholder={type === 'payment_supplier' ? 'ابحث باسم أو هاتف المورد...' : 'ابحث باسم أو هاتف العميل...'}
              options={partyOptions}
              value={partyId}
              onChange={(id) => setPartyId(id)}
            />
          )}

          {type === 'general_expense' && (
            <>
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">بند المصروف</span>
                <input
                  type="text"
                  value={expenseCategoryName}
                  onChange={(e) => setExpenseCategoryName(e.target.value)}
                  placeholder="مثال: كهرباء / مواصلات"
                  className="w-full h-11 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">المستلم</span>
                <input
                  type="text"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="اسم المستلم الفعلي"
                  className="w-full h-11 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </label>
            </>
          )}

          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">الحساب المالي</span>
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="w-full h-11 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              {leafAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">المبلغ ({symbol})</span>
            <input
              required
              type="number"
              step="any"
              min="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              className="w-full h-12 px-3 text-base font-bold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg tabular-nums"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">البيان</span>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="ملاحظة أو شرح..."
              className="w-full h-11 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </label>

          <button
            type="submit"
            className="w-full h-12 rounded-xl bg-blue-700 text-white text-sm font-bold cursor-pointer"
          >
            حفظ السند المالي
          </button>
        </form>
      ) : (
        <div className="space-y-2.5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5">
            <SmartDateRangeBar
              preset={datePreset}
              fromDate={fromDate}
              toDate={toDate}
              todayIso={todayIso}
              onChange={(next) => {
                setDatePreset(next.preset);
                setFromDate(next.fromDate);
                setToDate(next.toDate);
              }}
            />
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={listQuery}
              onChange={(e) => setListQuery(e.target.value)}
              placeholder="بحث برقم السند أو الاسم..."
              className="w-full pr-9 pl-3 h-11 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl"
            />
          </div>

          {historyList.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center text-xs text-slate-500">
              لا توجد سندات مسجلة.
            </div>
          ) : (
            <div className="space-y-2">
              {historyList.map((v) => (
                <div
                  key={v.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                      {v.partyName || getVoucherTypeLabel(v.type)}
                    </p>
                    <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                      {v.voucherNumber} · {getVoucherTypeLabel(v.type)} · {v.date}
                    </p>
                  </div>
                  <span className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                    {formatMoney(v.amount, symbol)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
