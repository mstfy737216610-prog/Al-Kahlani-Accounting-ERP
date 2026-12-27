import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Building2,
  Check,
  Copy,
  FileSpreadsheet,
  MessageSquare,
  Pencil,
  Printer,
  Receipt,
  Save,
  Send,
  ShieldAlert,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import { useStore } from '../context/StoreContext';
import type { ViewMode, Voucher, VoucherType } from '../types/accounting';
import {
  checkDailyExpenseLimit,
  getResolvedExpenseCategories,
} from '../utils/attendanceExpenseStocktake';
import { ExpenseReportPanel } from './ExpenseReportPanel';
import {
  formatMoney,
  getVoucherDirection,
  getVoucherTypeLabel,
  scopeByBranch,
} from '../utils/rules';
import {
  buildPaymentReceiptMessage,
  buildSmsUrl,
  buildWhatsAppUrl,
  formatTemplateMessage,
  getBranchPrintHeader,
  getResolvedMessaging,
} from '../utils/erpHelpers';
import { isGroupAccount, resolveAccount } from '../utils/journalEngine';
import { filterCashboxesForUser, resolveDefaultCashboxId } from '../utils/rbacNumbering';
import { AutocompleteSelect, type AutocompleteOption } from './ui/AutocompleteSelect';
import { AdminBranchScopeBar } from './ui/AdminBranchScopeBar';
import { SmartDateRangeBar } from './ui/SmartDateRangeBar';
import {
  groupRecordsByDay,
  isDateInRange,
  resolveDateRangePreset,
  type DateRangePreset,
} from '../utils/dateFilterHelpers';
import { PrintPreviewModal } from './PrintPreviewModal';
import {
  filterAccountsForUser,
  filterCustomersForUser,
  filterVouchersForUser,
  generateNextSmartCode,
  getResolvedNumbering,
  hasBranchPermission,
} from '../utils/rbacNumbering';

const VOUCHER_TYPES: VoucherType[] = [
  'receipt_customer',
  'payment_customer',
  'payment_supplier',
  'salary_payment',
  'general_expense',
  'bank_deposit',
  'bank_withdrawal',
];

export function VouchersView() {
  const {
    state,
    currentUser,
    activeBranchId,
    setActiveBranchId,
    setActiveNav,
    jumpToRecord,
    workingBranchId,
    todayIso,
    createVoucher,
    updateVoucher,
    deleteVoucher,
    deepLink,
    clearDeepLink,
    logCustomerMessage,
    updateSettings,
    pushToast,
  } = useStore();

  const [viewMode, setViewMode] = useState<ViewMode | 'expense_report'>('form');
  const [type, setType] = useState<VoucherType>('receipt_customer');
  const [date, setDate] = useState(todayIso);
  const [cashboxId, setCashboxId] = useState('');
  const [accountId, setAccountId] = useState('acc-102');
  const [manualAccountOverride, setManualAccountOverride] = useState(false);
  const [partyId, setPartyId] = useState('');
  const [customParty, setCustomParty] = useState('');
  const [expenseCategoryId, setExpenseCategoryId] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [pendingApprovalMsg, setPendingApprovalMsg] = useState('');
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<string>('all');
  const [recentDatePreset, setRecentDatePreset] = useState<DateRangePreset>('today');
  const [recentFromDate, setRecentFromDate] = useState(() => resolveDateRangePreset('today', todayIso).fromDate);
  const [recentToDate, setRecentToDate] = useState(() => resolveDateRangePreset('today', todayIso).toDate);
  const [previewVoucher, setPreviewVoucher] = useState<Voucher | null>(null);
  const [instantMsg, setInstantMsg] = useState<{
    customerId: string;
    customerName: string;
    phone: string;
    text: string;
    docNo: string;
    remaining: number;
  } | null>(null);
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [highlightedVoucherId, setHighlightedVoucherId] = useState<string | null>(null);
  const [editingVoucher, setEditingVoucher] = useState<Voucher | null>(null);
  const [editVAmount, setEditVAmount] = useState('');
  const [editVDate, setEditVDate] = useState('');
  const [editVNotes, setEditVNotes] = useState('');
  const [editVCashboxId, setEditVCashboxId] = useState('');
  const [editVReason, setEditVReason] = useState('');

  useEffect(() => {
    if (!deepLink || deepLink.nav !== 'vouchers') return;
    if (deepLink.tab === 'expense_report') {
      setViewMode('expense_report');
    } else if (deepLink.tab === 'datasheet' || deepLink.recordId) {
      setViewMode('datasheet');
      setSearch('');
      setFilterType('all');
    }
    if (deepLink.recordId) {
      setHighlightedVoucherId(deepLink.recordId);
      const matched = state.vouchers.find((x) => x.id === deepLink.recordId);
      if (matched) setPreviewVoucher(matched);
    }
    clearDeepLink();
  }, [deepLink, clearDeepLink, state.vouchers]);

  const symbol = state.settings.currencySymbol;

  const workingBranch = state.branches.find((b) => b.id === workingBranchId) || null;
  const branchCashboxes = useMemo(
    () =>
      filterCashboxesForUser(
        state.cashboxes.filter((cb) => cb.branchId === workingBranchId),
        currentUser
      ),
    [state.cashboxes, workingBranchId, currentUser]
  );
  const branchCustomers = useMemo(
    () =>
      filterCustomersForUser(
        state.customers.filter((c) => c.branchId === workingBranchId),
        currentUser
      ),
    [state.customers, workingBranchId, currentUser]
  );
  const branchSuppliers = useMemo(
    () => state.suppliers.filter((s) => s.branchId === workingBranchId),
    [state.suppliers, workingBranchId]
  );
  const availableAccounts = useMemo(() => {
    const leafOnly = state.accounts.filter(
      (a) =>
        a.parentId !== null &&
        a.isActive !== false &&
        !a.isGroup &&
        !isGroupAccount(a.id, state.accounts) &&
        !a.linkedEntityId &&
        !a.linkedCashboxId &&
        !a.linkedCustomerId &&
        !a.linkedSupplierId &&
        !a.linkedItemId &&
        (a.branchId === null || a.branchId === workingBranchId)
    );
    return filterAccountsForUser(leafOnly, currentUser);
  }, [state.accounts, workingBranchId, currentUser]);

  useEffect(() => {
    setCashboxId(resolveDefaultCashboxId(state.cashboxes, workingBranch, currentUser));
    setPartyId('');
  }, [workingBranchId, branchCashboxes.length, currentUser?.id, currentUser?.defaultCashboxId, workingBranch?.defaultCashboxId]);

  // Suggest matching leaf Chart of Accounts entry dynamically when voucher type changes
  useEffect(() => {
    setPartyId('');
    setCustomParty('');
    setRecipientName('');
    setExpenseCategoryId('');
    setError('');
    setManualAccountOverride(false);
    if (type === 'receipt_customer' || type === 'payment_customer') {
      const ar = resolveAccount(availableAccounts, ['acc-102'], 'asset', '1103', 'ذمم العملاء');
      setAccountId(ar.accountId);
    } else if (type === 'payment_supplier') {
      const ap = resolveAccount(availableAccounts, ['acc-201'], 'liability', '2101', 'ذمم الموردين');
      setAccountId(ap.accountId);
    } else if (type === 'salary_payment') {
      const sal = resolveAccount(availableAccounts, ['acc-501'], 'expense', '5101', 'رواتب وأجور الموظفين');
      setAccountId(sal.accountId);
    } else if (type === 'general_expense') {
      const exp =
        availableAccounts.find((a) => a.category === 'expense' && a.id !== 'acc-501' && a.id !== 'acc-502') ||
        resolveAccount(availableAccounts, ['acc-503'], 'expense', '5102', 'مصروفات تشغيلية وعامة');
      setAccountId('id' in exp ? exp.id : exp.accountId);
    } else if (type === 'bank_deposit' || type === 'bank_withdrawal') {
      const bank = resolveAccount(availableAccounts, ['acc-103'], 'asset', '1102', 'البنوك والمصارف');
      setAccountId(bank.accountId);
    }
  }, [type, availableAccounts]);

  // Keep counterpart account accurately synchronized with the selected customer/supplier sub-account
  useEffect(() => {
    if (manualAccountOverride) return;
    if ((type === 'receipt_customer' || type === 'payment_customer') && partyId) {
      const cust = branchCustomers.find((c) => c.id === partyId);
      if (cust?.accountId && state.accounts.some((a) => a.id === cust.accountId)) {
        setAccountId(cust.accountId);
        return;
      }
      const ar = resolveAccount(availableAccounts, ['acc-102'], 'asset', '1103', 'ذمم العملاء');
      setAccountId(ar.accountId);
    } else if (type === 'payment_supplier' && partyId) {
      const sup = branchSuppliers.find((s) => s.id === partyId);
      const linkedSupAcc = sup
        ? state.accounts.find((a) => (a as { linkedSupplierId?: string }).linkedSupplierId === sup.id)
        : undefined;
      if (linkedSupAcc) {
        setAccountId(linkedSupAcc.id);
        return;
      }
      const ap = resolveAccount(availableAccounts, ['acc-201'], 'liability', '2101', 'ذمم الموردين');
      setAccountId(ap.accountId);
    }
  }, [partyId, type, manualAccountOverride, branchCustomers, branchSuppliers, availableAccounts, state.accounts]);

  const expenseCategories = useMemo(
    () => getResolvedExpenseCategories(state.settings).filter((c) => c.isActive),
    [state.settings]
  );

  const customerOptions: AutocompleteOption[] = useMemo(
    () =>
      branchCustomers.map((c) => ({
        id: c.id,
        label: c.name,
        sublabel: `آخر سداد: ${c.lastPaymentDate || 'لا يوجد'}`,
        rightText: formatMoney(c.balance, symbol),
        rightTone: c.balance > 0 ? 'warning' : 'success',
        keywords: `${c.code} ${c.phone}`,
      })),
    [branchCustomers, symbol]
  );

  const supplierOptions: AutocompleteOption[] = useMemo(
    () =>
      branchSuppliers.map((s) => ({
        id: s.id,
        label: s.name,
        sublabel: `${s.city || 'بدون مدينة'} · ${s.phone || ''}`,
        rightText: formatMoney(s.balance, symbol),
        keywords: `${s.code} ${s.phone}`,
      })),
    [branchSuppliers, symbol]
  );

  const scopedVouchers = useMemo(() => {
    if (!currentUser) return [];
    const byBranch = scopeByBranch(state.vouchers, activeBranchId, currentUser.role, currentUser.branchId);
    return filterVouchersForUser(byBranch, state.customers, currentUser)
      .filter((v) => isDateInRange(v.date, recentFromDate, recentToDate))
      .filter((v) => (filterType === 'all' ? true : v.type === filterType))
      .filter((v) => {
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return (
          v.voucherNumber.toLowerCase().includes(q) ||
          (v.partyName ?? '').toLowerCase().includes(q) ||
          v.notes.toLowerCase().includes(q)
        );
      });
  }, [state.vouchers, state.customers, activeBranchId, currentUser, filterType, search, recentFromDate, recentToDate]);

  const groupedScopedVouchers = useMemo(
    () => groupRecordsByDay(scopedVouchers, (v) => v.date),
    [scopedVouchers]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const numAmount = Number(amount);
    if (!numAmount || numAmount <= 0) {
      setError('يرجى إدخال مبلغ صحيح أكبر من صفر.');
      return;
    }

    if (type === 'general_expense') {
      if (!expenseCategoryId) {
        setError('يرجى اختيار بند المصروف (قائمة إلزامية).');
        return;
      }
      if (!recipientName.trim()) {
        setError('يرجى إدخال اسم المستلم الفعلي للمصروف.');
        return;
      }
    }

    const chosenCategory = expenseCategories.find((c) => c.id === expenseCategoryId);

    let partyName =
      type === 'general_expense'
        ? recipientName.trim() || undefined
        : customParty.trim() || undefined;
    if (type === 'receipt_customer' || type === 'payment_customer') {
      partyName = branchCustomers.find((c) => c.id === partyId)?.name;
    } else if (type === 'payment_supplier') {
      partyName = branchSuppliers.find((s) => s.id === partyId)?.name;
    }

    const res = createVoucher({
      type,
      date,
      cashboxId,
      accountId,
      partyId:
        type === 'receipt_customer' || type === 'payment_customer' || type === 'payment_supplier'
          ? partyId
          : undefined,
      partyName,
      amount: numAmount,
      reference,
      notes:
        notes.trim() ||
        (type === 'general_expense' ? chosenCategory?.name : undefined) ||
        getVoucherTypeLabel(type),
      expenseCategoryId: type === 'general_expense' ? expenseCategoryId : undefined,
      expenseCategoryName: type === 'general_expense' ? chosenCategory?.name : undefined,
      recipientName: type === 'general_expense' ? recipientName.trim() : undefined,
    });

    if (!res.ok) {
      if (res.pendingApproval) {
        setError('');
        setPendingApprovalMsg(
          res.error ||
            'تجاوز المصروف الحد اليومي — تم رفع طلب موافقة للإدارة ولم يُخصم المبلغ من الصندوق بعد.'
        );
        pushToast('warning', res.error || 'تم رفع طلب موافقة تجاوز سقف المصروف للإدارة.');
        setAmount('');
        setReference('');
        setNotes('');
        setRecipientName('');
        setExpenseCategoryId('');
        return;
      }
      setPendingApprovalMsg('');
      setError(res.error || 'تعذّر تسجيل السند.');
      return;
    }
    setPendingApprovalMsg('');

    if (res.voucher) {
      if (state.settings.autoPrintAfterSave) {
        setPreviewVoucher(res.voucher);
        setTimeout(() => window.print(), 250);
      } else {
        pushToast('success', `تم حفظ السند رقم ${res.voucher.voucherNumber} بنجاح.`);
      }
      if (type === 'receipt_customer' && partyId) {
        const cus = branchCustomers.find((c) => c.id === partyId);
        if (cus) {
          const remaining = Math.round((cus.balance - numAmount) * 100) / 100;
          const br = state.branches.find((b) => b.id === res.voucher!.branchId);
          const msgSettings = getResolvedMessaging(state.settings);
          const text = buildPaymentReceiptMessage({
            customerName: cus.name,
            amount: numAmount,
            previousBalance: cus.balance,
            remainingBalance: remaining,
            notes: notes.trim() || undefined,
            docNo: res.voucher.voucherNumber,
            date: res.voucher.date,
            companyName: state.settings.companyName,
            branchName: br?.name,
            branchPhone: br?.phone || state.settings.phone,
            symbol,
            customTemplate: msgSettings.receiptTemplate,
            useCustomTemplate: msgSettings.useCustomTemplates,
            blocks: msgSettings.receiptBlocks || msgSettings.blocks,
          });
          setInstantMsg({
            customerId: cus.id,
            customerName: cus.name,
            phone: cus.phone || '',
            text,
            docNo: res.voucher.voucherNumber,
            remaining,
          });
          if (msgSettings.mode === 'auto' && msgSettings.sendOnReceiptVoucher) {
            logCustomerMessage({
              customerId: cus.id,
              customerName: cus.name,
              phone: cus.phone || '',
              channel: msgSettings.defaultChannel === 'sms' ? 'sms' : 'whatsapp',
              mode: 'auto',
              body: text,
            });
            pushToast('success', `تم تجهيز وتسجيل رسالة تأكيد الاستلام المباشرة للعميل "${cus.name}".`);
          }
        }
      } else if ((type === 'payment_supplier' || type === 'payment_customer') && partyId) {
        const party =
          type === 'payment_supplier'
            ? branchSuppliers.find((s) => s.id === partyId)
            : branchCustomers.find((c) => c.id === partyId);
        if (party) {
          const remaining =
            type === 'payment_supplier'
              ? Math.round((party.balance - numAmount) * 100) / 100
              : Math.round((party.balance + numAmount) * 100) / 100;
          const br = state.branches.find((b) => b.id === res.voucher!.branchId);
          const msgSettings = getResolvedMessaging(state.settings);
          const paymentTpl =
            msgSettings.paymentTemplate ||
            'تم صرف مبلغ {amount} لصالح {customer} بموجب سند الصرف رقم {docNo} بتاريخ {date}. الرصيد المتبقي: {balance}. ({company})';
          const text = formatTemplateMessage(paymentTpl, {
            customer: party.name,
            amount: formatMoney(numAmount, symbol),
            balance: formatMoney(remaining, symbol),
            docNo: res.voucher.voucherNumber,
            date: res.voucher.date,
            company: br?.name || state.settings.companyName,
            phone: br?.phone || state.settings.phone,
            notes: notes.trim(),
          });
          setInstantMsg({
            customerId: party.id,
            customerName: party.name,
            phone: party.phone || '',
            text,
            docNo: res.voucher.voucherNumber,
            remaining,
          });
        }
      } else {
        setInstantMsg(null);
      }
    }

    setAmount('');
    setReference('');
    setNotes('');
    setPartyId('');
    setCustomParty('');
    setRecipientName('');
    setExpenseCategoryId('');
  };

  const branchAllVouchers = useMemo(() => {
    if (!currentUser) return [];
    const byBranch = scopeByBranch(state.vouchers, activeBranchId, currentUser.role, currentUser.branchId);
    const scoped = filterVouchersForUser(byBranch, state.customers, currentUser);
    return scoped.filter((v) => isDateInRange(v.date, recentFromDate, recentToDate));
  }, [
    state.vouchers,
    state.customers,
    activeBranchId,
    currentUser,
    recentFromDate,
    recentToDate,
  ]);

  const cashFlowKpis = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    let countIn = 0;
    let countOut = 0;
    for (const v of branchAllVouchers) {
      if (v.direction === 'in') {
        totalIn += v.amount;
        countIn += 1;
      } else {
        totalOut += v.amount;
        countOut += 1;
      }
    }
    return {
      totalIn,
      totalOut,
      netFlow: totalIn - totalOut,
      countIn,
      countOut,
      totalCount: branchAllVouchers.length,
    };
  }, [branchAllVouchers]);

  const workingBranchObj = state.branches.find((b) => b.id === workingBranchId) ?? null;
  const workingBranchIdx = Math.max(
    1,
    state.branches.findIndex((b) => b.id === workingBranchId) + 1
  );
  const numberingCfg = useMemo(() => getResolvedNumbering(state.settings), [state.settings]);
  const nextVoucherNumber = useMemo(
    () => {
      const rule = numberingCfg[type];
      const scopedExisting = !rule?.includeBranchCode
        ? state.vouchers
            .filter((v) => v.branchId === workingBranchId && v.type === type)
            .map((v) => v.voucherNumber)
        : state.vouchers.map((v) => v.voucherNumber);
      return generateNextSmartCode({
        docKey: type,
        config: numberingCfg,
        existingCodes: scopedExisting,
        branch: workingBranchObj,
        branchIndex: workingBranchIdx,
        dateIso: date,
      });
    },
    [type, numberingCfg, state.vouchers, workingBranchId, workingBranchObj, workingBranchIdx, date]
  );

  const direction = getVoucherDirection(type);
  const parsedAmount = Number(amount) > 0 ? Number(amount) : 0;
  const selectedCashbox = branchCashboxes.find((cb) => cb.id === cashboxId);
  const cashboxBefore = selectedCashbox?.balance ?? 0;
  const cashboxAfter =
    direction === 'in' ? cashboxBefore + parsedAmount : cashboxBefore - parsedAmount;
  const cashboxWillGoNegative = direction === 'out' && parsedAmount > 0 && cashboxAfter < 0;

  const dailyLimitStatus = useMemo(
    () =>
      type === 'general_expense' && currentUser
        ? checkDailyExpenseLimit({
            branch: workingBranchObj,
            vouchers: state.vouchers,
            dateIso: date,
            newAmount: parsedAmount,
            isAdmin: currentUser.role === 'admin',
          })
        : null,
    [type, workingBranchObj, state.vouchers, date, parsedAmount, currentUser]
  );

  const selectedPartyCustomer =
    type === 'receipt_customer' ? branchCustomers.find((c) => c.id === partyId) : undefined;
  const selectedPartySupplier =
    type === 'payment_supplier' ? branchSuppliers.find((s) => s.id === partyId) : undefined;
  const activeParty = selectedPartyCustomer || selectedPartySupplier;
  const partyBefore = activeParty?.balance ?? 0;
  const partyAfter = partyBefore - parsedAmount;

  const getVoucherMeta = (vt: VoucherType) => {
    switch (vt) {
      case 'receipt_customer':
        return { icon: ArrowDownLeft, hint: 'تحصيل من عميل' };
      case 'payment_customer':
        return { icon: ArrowUpRight, hint: 'صرف / رد لعميل' };
      case 'payment_supplier':
        return { icon: ArrowUpRight, hint: 'سداد لمورد' };
      case 'salary_payment':
        return { icon: Users, hint: 'رواتب ومستحقات' };
      case 'general_expense':
        return { icon: Receipt, hint: 'مصروف تشغيلي' };
      case 'bank_deposit':
        return { icon: Building2, hint: 'توريد / بنك' };
      case 'bank_withdrawal':
        return { icon: Wallet, hint: 'سحب من بنك' };
      default:
        return { icon: Receipt, hint: 'سند مالي' };
    }
  };

  if (!currentUser) return null;

  return (
    <div className="space-y-2.5 w-full max-w-full overflow-x-hidden">
      <div className="space-y-2.5 no-print">
        <AdminBranchScopeBar
          isAdmin={currentUser.role === 'admin'}
          branches={state.branches}
          value={currentUser.role === 'admin' ? activeBranchId : currentUser.branchId}
          onChange={(bid) => setActiveBranchId(bid)}
          sectionLabel="السندات"
          onOpenReports={() =>
            jumpToRecord({
              nav: 'reports',
              tab: 'cashbox_statement',
              branchId: currentUser.role === 'admin' ? activeBranchId : currentUser.branchId,
            })
          }
          reportsLabel="كشف الصندوق والسندات"
        />
        {/* Top Compact Rounded Toolbar Card */}
        <div
          data-testid="vouchers-kpi-grid"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl px-3 py-2.5 shadow-xs space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`px-2.5 py-1 text-[11px] font-display font-extrabold rounded-lg text-white ${
                  direction === 'in' ? 'bg-emerald-600' : 'bg-rose-600'
                }`}
              >
                السندات المالية ({direction === 'in' ? 'وارد +' : 'صادر -'})
              </span>

              <button
                type="button"
                onClick={() => {
                  setViewMode('form');
                  setAmount('');
                  setReference('');
                  setNotes('');
                  setPartyId('');
                  setCustomParty('');
                  setError('');
                }}
                className="h-8 px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 text-slate-800 dark:text-slate-100 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
              >
                <span>F2 سند جديد</span>
              </button>

              <button
                type="button"
                onClick={() => setViewMode(viewMode === 'datasheet' ? 'form' : 'datasheet')}
                className="h-8 px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 text-slate-800 dark:text-slate-100 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-brand-600 dark:text-sky-400" />
                <span>
                  {viewMode !== 'datasheet'
                    ? `F7 السجل (${scopedVouchers.length})`
                    : 'العودة للنموذج'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setViewMode(viewMode === 'expense_report' ? 'form' : 'expense_report')}
                className={`h-8 px-2.5 rounded-xl border inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer ${
                  viewMode === 'expense_report'
                    ? 'border-rose-500 bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                    : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                <span>
                  {viewMode === 'expense_report' ? 'العودة للنموذج' : 'تقرير المصروفات'}
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              <span>
                الوارد:{' '}
                <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  +{formatMoney(cashFlowKpis.totalIn, symbol)}
                </strong>
              </span>
              <span className="text-slate-300">|</span>
              <span>
                الصادر:{' '}
                <strong className="font-mono tabular-nums text-rose-700 dark:text-rose-400">
                  -{formatMoney(cashFlowKpis.totalOut, symbol)}
                </strong>
              </span>
              <span className="text-slate-300">|</span>
              <span>
                الصافي:{' '}
                <strong
                  className={`font-mono tabular-nums ${
                    cashFlowKpis.netFlow >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {cashFlowKpis.netFlow >= 0 ? '+' : ''}
                  {formatMoney(cashFlowKpis.netFlow, symbol)}
                </strong>
              </span>
              <span className="font-mono text-slate-400">({cashFlowKpis.totalCount})</span>
            </div>
          </div>
        </div>

        {instantMsg && (
          <div
            data-testid="voucher-instant-msg-strip"
            className="bg-emerald-50/90 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <div className="min-w-0 flex-1">
              <div className="font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                <Send className="w-3.5 h-3.5 shrink-0" />
                <span>جاهز لإرسال إشعار السند ({instantMsg.docNo}) إلى {instantMsg.customerName}</span>
              </div>
              <div className="text-[11px] text-emerald-800/90 dark:text-emerald-300/90 mt-0.5 line-clamp-2">
                {instantMsg.text}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {instantMsg.phone && (
                <>
                  <a
                    href={buildWhatsAppUrl(instantMsg.phone, instantMsg.text)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="erp-btn h-7 px-2.5 text-[11px] font-bold bg-emerald-600 text-white border-emerald-700 inline-flex items-center gap-1"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>واتساب</span>
                  </a>
                  <a
                    href={buildSmsUrl(instantMsg.phone, instantMsg.text)}
                    className="erp-btn h-7 px-2.5 text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>SMS</span>
                  </a>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(instantMsg.text).catch(() => {});
                  pushToast('success', 'تم نسخ نص الرسالة.');
                }}
                className="erp-btn h-7 px-2 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                title="نسخ نص الرسالة"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>نسخ</span>
              </button>
              <button
                type="button"
                aria-label="إغلاق شريط الرسالة"
                onClick={() => setInstantMsg(null)}
                className="erp-btn h-7 w-7 p-0 inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {viewMode === 'form' ? (
          <form onSubmit={handleSubmit} className="space-y-2.5">
            {/* Scrollable Voucher Type Pill Strip */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-2 shadow-xs">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                {VOUCHER_TYPES.map((vt) => {
                  const isIn = getVoucherDirection(vt) === 'in';
                  const active = type === vt;
                  const meta = getVoucherMeta(vt);
                  const Icon = meta.icon;
                  return (
                    <button
                      key={vt}
                      type="button"
                      onClick={() => setType(vt)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold rounded-xl border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        active
                          ? isIn
                            ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                            : 'bg-rose-600 border-rose-600 text-white shadow-xs'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <Icon
                        className={`w-3.5 h-3.5 ${
                          active
                            ? 'text-white'
                            : isIn
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                        }`}
                      />
                      <span>{getVoucherTypeLabel(vt)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Card 1: بيانات السند */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-3 sm:p-4 shadow-xs space-y-2.5 text-xs">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                <h2 className="text-xs font-display font-extrabold text-slate-900 dark:text-slate-100">
                  بيانات السند — {getVoucherTypeLabel(type)}
                </h2>
                <span
                  className={`px-2 py-0.5 rounded-lg text-[11px] font-bold ${
                    direction === 'in'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                      : 'bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
                  }`}
                >
                  {direction === 'in' ? 'مقبوضات (+)' : 'مدفوعات (-)'}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 items-end">
                <div className="col-span-1 sm:col-span-3">
                  <label
                    htmlFor="voucher-auto-number"
                    className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
                  >
                    رقم السند
                  </label>
                  <input
                    id="voucher-auto-number"
                    data-testid="voucher-auto-number"
                    type="text"
                    readOnly
                    value={nextVoucherNumber}
                    title="ترقيم تلقائي متسلسل مستقل ضمن الفرع"
                    className="h-9 px-2 w-full text-center text-[11px] font-mono font-bold bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl"
                  />
                </div>

                <div className="col-span-1 sm:col-span-3">
                  <label
                    htmlFor="voucher-date"
                    className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
                  >
                    التاريخ
                  </label>
                  <input
                    id="voucher-date"
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="h-9 px-2 w-full text-[11px] font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                  />
                </div>

                <div className="col-span-2 sm:col-span-6">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    {type === 'receipt_customer'
                      ? 'العميل *'
                      : type === 'payment_supplier'
                        ? 'المورد *'
                        : type === 'general_expense'
                          ? 'بند المصروف *'
                          : type === 'salary_payment'
                            ? 'الموظف'
                            : 'المستفيد / الجهة'}
                  </label>
                  {type === 'receipt_customer' ? (
                    <AutocompleteSelect
                      id="voucher-customer"
                      label=""
                      placeholder="اختر أو ابحث باسم العميل..."
                      options={customerOptions}
                      value={partyId}
                      onChange={setPartyId}
                      required
                    />
                  ) : type === 'payment_supplier' ? (
                    <AutocompleteSelect
                      id="voucher-supplier"
                      label=""
                      placeholder="اختر أو ابحث باسم المورد..."
                      options={supplierOptions}
                      value={partyId}
                      onChange={setPartyId}
                      required
                    />
                  ) : type === 'general_expense' ? (
                    <AutocompleteSelect
                      id="voucher-expense-category"
                      label=""
                      placeholder="ابحث واختر بند المصروف (إلزامي)..."
                      options={expenseCategories.map((c) => ({
                        id: c.id,
                        label: c.name,
                      }))}
                      value={expenseCategoryId}
                      onChange={setExpenseCategoryId}
                      required
                    />
                  ) : (
                    <input
                      id="voucher-custom-party"
                      type="text"
                      value={customParty}
                      onChange={(e) => setCustomParty(e.target.value)}
                      placeholder={
                        type === 'salary_payment' ? 'اسم الموظف — راتب الشهر' : 'الجهة / اختياري'
                      }
                      className="h-9 px-3 w-full text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 items-end">
                <div className="col-span-1 sm:col-span-4">
                  <label
                    htmlFor="voucher-amount"
                    className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
                  >
                    المبلغ ({symbol}) <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="voucher-amount"
                    type="number"
                    min="0.01"
                    step="any"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0.00"
                    className="h-9 px-2.5 w-full text-center text-sm font-mono font-extrabold bg-amber-50/70 dark:bg-amber-950/30 border border-amber-400 dark:border-amber-700 rounded-xl text-slate-900 dark:text-amber-200"
                  />
                </div>

                <div className="col-span-1 sm:col-span-4">
                  <label
                    htmlFor="voucher-ref"
                    className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
                  >
                    المرجع / رقم الإيصال
                  </label>
                  <input
                    id="voucher-ref"
                    type="text"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="اختياري"
                    className="h-9 px-2.5 w-full text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                  />
                </div>

                <div className="col-span-2 sm:col-span-4">
                  <label
                    htmlFor="voucher-cashbox"
                    className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
                  >
                    الصندوق
                  </label>
                  <select
                    id="voucher-cashbox"
                    value={cashboxId}
                    onChange={(e) => setCashboxId(e.target.value)}
                    className="h-9 px-2.5 w-full text-xs font-semibold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                  >
                    {branchCashboxes.map((cb) => (
                      <option key={cb.id} value={cb.id}>
                        {cb.name} ({formatMoney(cb.balance, symbol)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <div className="sm:col-span-5">
                  <span className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    الحساب المقابل
                  </span>
                  {type !== 'general_expense' && !manualAccountOverride ? (
                    <div className="flex items-center justify-between gap-1.5 h-9 px-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-[11px]">
                      <span className="truncate font-semibold text-slate-700 dark:text-slate-200">
                        {(() => {
                          const acc =
                            availableAccounts.find((a) => a.id === accountId) ||
                            state.accounts.find((a) => a.id === accountId);
                          return acc ? `${acc.code} — ${acc.name} (تلقائي)` : accountId;
                        })()}
                      </span>
                      {currentUser.role === 'admin' && (
                        <button
                          type="button"
                          onClick={() => setManualAccountOverride(true)}
                          className="text-[11px] font-bold text-brand-600 dark:text-sky-400 hover:underline shrink-0 cursor-pointer"
                        >
                          تغيير
                        </button>
                      )}
                    </div>
                  ) : (
                    <AutocompleteSelect
                      id="voucher-account"
                      label=""
                      placeholder="ابحث باسم أو رمز الحساب..."
                      options={[...availableAccounts]
                        .sort((a, b) => {
                          const preferredCat =
                            type === 'receipt_customer' || type === 'payment_customer' || type === 'bank_deposit' || type === 'bank_withdrawal'
                              ? 'asset'
                              : type === 'payment_supplier'
                                ? 'liability'
                                : 'expense';
                          const aMatch = a.category === preferredCat ? 0 : 1;
                          const bMatch = b.category === preferredCat ? 0 : 1;
                          if (aMatch !== bMatch) return aMatch - bMatch;
                          return (a.code || '').localeCompare(b.code || '');
                        })
                        .map((acc) => {
                          const preferredCat =
                            type === 'receipt_customer' || type === 'payment_customer' || type === 'bank_deposit' || type === 'bank_withdrawal'
                              ? 'asset'
                              : type === 'payment_supplier'
                                ? 'liability'
                                : 'expense';
                          return {
                            id: acc.id,
                            label: `${acc.code} — ${acc.name}`,
                            sublabel: acc.category === preferredCat ? 'مناسب لنوع السند' : 'حساب آخر',
                            rightTone: acc.category === preferredCat ? 'success' : undefined,
                          };
                        })}
                      value={accountId}
                      onChange={setAccountId}
                    />
                  )}
                </div>

                <div className="sm:col-span-7">
                  <label
                    htmlFor="voucher-notes"
                    className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
                  >
                    البيان / ملاحظات
                  </label>
                  <input
                    id="voucher-notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="وصف مختصر للحركة المالية..."
                    className="h-9 px-3 w-full text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                  />
                </div>
              </div>

              {/* Extra Expense Control row for general_expense */}
              {type === 'general_expense' && (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="voucher-recipient"
                      className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
                    >
                      اسم المستلم الفعلي <span className="text-red-600">*</span>
                    </label>
                    <input
                      id="voucher-recipient"
                      type="text"
                      required
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                      placeholder="الاسم الكامل للشخص أو الجهة المستلمة"
                      className="h-9 px-3 w-full text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                    />
                  </div>
                  <div className="md:col-span-7 flex flex-wrap items-center gap-2 text-[11px]">
                    {dailyLimitStatus && dailyLimitStatus.limit !== null ? (
                      <div
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border font-semibold num ${
                          dailyLimitStatus.exceedsLimit
                            ? 'bg-red-50 dark:bg-red-950/40 border-red-400 text-red-800 dark:text-red-200'
                            : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 text-emerald-900 dark:text-emerald-200'
                        }`}
                      >
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          سقف الفرع اليومي: {formatMoney(dailyLimitStatus.limit, symbol)} · المصروف اليوم:{' '}
                          {formatMoney(dailyLimitStatus.spentToday, symbol)} · المتبقي:{' '}
                          {formatMoney(dailyLimitStatus.remainingBefore ?? 0, symbol)}
                        </span>
                      </div>
                    ) : (
                      <span className="text-slate-500">
                        لا يوجد سقف صرف يومي محدد لهذا الفرع (يمكن ضبطه من «تقرير المصروفات»).
                      </span>
                    )}
                  </div>
                </div>
              )}

              {dailyLimitStatus?.blocked && (
                <div
                  role="alert"
                  className="text-xs font-bold text-red-900 dark:text-red-200 bg-red-50 dark:bg-red-950/60 border border-red-400 rounded-xl px-3 py-2 flex items-center gap-2"
                >
                  <ShieldAlert className="w-4 h-4 text-red-700 shrink-0" />
                  <span>
                    توقف: المبلغ المطلوب يتجاوز سقف الصرف اليومي المسموح للفرع ({formatMoney(dailyLimitStatus.limit ?? 0, symbol)}). يرجى طلب موافقة مدير النظام لإتمام الصرف.
                  </span>
                </div>
              )}

              {pendingApprovalMsg && (
                <div
                  role="status"
                  data-testid="voucher-pending-approval-banner"
                  className="text-xs font-bold text-amber-950 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border border-amber-400 rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                >
                  <span>⏳ {pendingApprovalMsg}</span>
                  <button
                    type="button"
                    onClick={() => setPendingApprovalMsg('')}
                    className="p-0.5 cursor-pointer"
                    aria-label="إغلاق التنبيه"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="text-xs font-bold text-red-800 dark:text-red-200 bg-red-50 dark:bg-red-950/50 border border-red-400 rounded-xl px-3 py-2"
                >
                  {error}
                </div>
              )}
            </div>

            {/* Card 2: ملخص السند وحفظ */}
            <div
              data-testid="voucher-balance-impact"
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-3 sm:p-4 shadow-xs space-y-2.5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1.5 font-mono text-[11px]">
                    <span className="font-sans font-bold text-slate-600 dark:text-slate-300">
                      {selectedCashbox?.name || 'الصندوق'}:
                    </span>
                    <span>{formatMoney(cashboxBefore, symbol)}</span>
                    <ArrowLeft className="w-3 h-3 text-slate-400" />
                    <strong
                      className={
                        cashboxWillGoNegative
                          ? 'text-rose-700 dark:text-rose-400'
                          : direction === 'in'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-900 dark:text-white'
                      }
                    >
                      {formatMoney(cashboxAfter, symbol)}
                    </strong>
                  </div>

                  {activeParty && (
                    <div className="inline-flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1.5 font-mono text-[11px]">
                      <span className="font-sans font-bold text-slate-600 dark:text-slate-300">
                        {activeParty.name}:
                      </span>
                      <span>{formatMoney(partyBefore, symbol)}</span>
                      <ArrowLeft className="w-3 h-3 text-slate-400" />
                      <strong className="text-brand-600 dark:text-sky-300">
                        {formatMoney(partyAfter, symbol)}
                      </strong>
                    </div>
                  )}

                  {cashboxWillGoNegative && (
                    <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
                      ⚠️ الصرف أكبر من رصيد الصندوق!
                    </span>
                  )}
                </div>

                <div
                  className={`flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl border font-display font-extrabold ${
                    direction === 'in'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
                      : 'bg-rose-50 border-rose-200 text-rose-900 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-300'
                  }`}
                >
                  <span className="text-xs">قيمة السند:</span>
                  <span className="font-mono text-base tabular-nums">
                    {direction === 'in' ? '+' : '-'} {formatMoney(parsedAmount, symbol)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={Boolean(dailyLimitStatus?.blocked)}
                  className={`flex-1 sm:flex-none h-10 px-5 rounded-xl font-bold text-white inline-flex items-center justify-center gap-1.5 text-xs cursor-pointer whitespace-nowrap shadow-xs disabled:opacity-45 disabled:cursor-not-allowed ${
                    direction === 'in'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  <Save className="w-4 h-4" />
                  <span>
                    {dailyLimitStatus?.blocked
                      ? 'يتطلب موافقة المدير'
                      : direction === 'in'
                        ? 'حفظ سند القبض'
                        : 'حفظ سند الصرف'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAmount('');
                    setReference('');
                    setNotes('');
                    setPartyId('');
                    setCustomParty('');
                    setError('');
                  }}
                  className="erp-btn h-10 px-4 font-bold text-xs cursor-pointer"
                >
                  F2 جديد
                </button>
                <button
                  type="button"
                  data-testid="voucher-auto-print-toggle"
                  onClick={() =>
                    updateSettings({ autoPrintAfterSave: !state.settings.autoPrintAfterSave })
                  }
                  className={`h-10 px-3 rounded-[5px] border text-[11px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
                    state.settings.autoPrintAfterSave
                      ? 'bg-[#eef4fb] dark:bg-sky-950/60 border-[#1b59a3] text-[#0f3b6f] dark:text-sky-300'
                      : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  طباعة تلقائية: {state.settings.autoPrintAfterSave ? 'مفعّلة' : 'مغلقة'}
                </button>
              </div>
            </div>

            {/* Card 3: السندات المسجلة مؤخراً */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden shadow-xs">
              <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <SmartDateRangeBar
                  preset={recentDatePreset}
                  fromDate={recentFromDate}
                  toDate={recentToDate}
                  todayIso={todayIso}
                  onChange={(next) => {
                    setRecentDatePreset(next.preset);
                    setRecentFromDate(next.fromDate);
                    setRecentToDate(next.toDate);
                  }}
                />
                <span className="text-slate-500 font-mono">{branchAllVouchers.length} سند</span>
              </div>

              <div className="overflow-x-auto max-h-[300px] overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                    <tr>
                      <th className="text-center py-2 px-2 w-10">م</th>
                      <th className="text-right py-2 px-3 w-32">رقم السند</th>
                      <th className="text-center py-2 px-2.5 w-24">التاريخ</th>
                      <th className="text-right py-2 px-3 w-36">نوع السند</th>
                      <th className="text-right py-2 px-3">الطرف / البيان</th>
                      <th className="text-right py-2 px-3 w-32">الصندوق</th>
                      <th className="text-left py-2 px-3 w-28">المبلغ</th>
                      <th className="text-center py-2 px-2 w-20">إجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {branchAllVouchers.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-12 text-center text-slate-400 dark:text-slate-500">
                          {recentDatePreset === 'today'
                            ? `لا توجد سندات مسجلة اليوم (${todayIso}) — اختر "الكل" أو "آخر 7 أيام" لمشاهدة السندات السابقة.`
                            : 'لا توجد سندات مطابقة للفترة المختارة.'}
                        </td>
                      </tr>
                    ) : (
                      branchAllVouchers.slice(0, 50).map((v, idx) => (
                        <tr key={v.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-1.5 px-2 text-center font-mono font-bold text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="py-1.5 px-3 font-mono font-semibold whitespace-nowrap">{v.voucherNumber}</td>
                          <td className="py-1.5 px-2.5 text-center font-mono text-[11px] whitespace-nowrap">{v.date}</td>
                          <td className="py-1.5 px-3 whitespace-nowrap">{getVoucherTypeLabel(v.type)}</td>
                          <td className="py-1.5 px-3">
                            {v.expenseCategoryName && v.type === 'general_expense' && (
                              <span className="inline-block px-1.5 py-0.5 ml-1.5 rounded bg-rose-100 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 text-[11px] font-bold">
                                {v.expenseCategoryName}
                              </span>
                            )}
                            <span className="font-semibold">{v.recipientName || v.partyName || '—'}</span>
                            {v.notes && (
                              <span className="text-[11px] text-slate-500 mr-1.5">· {v.notes}</span>
                            )}
                          </td>
                          <td className="py-1.5 px-3 text-[11px] whitespace-nowrap">
                            {state.cashboxes.find((c) => c.id === v.cashboxId)?.name}
                          </td>
                          <td
                            className={`py-1.5 px-3 text-left font-mono font-bold tabular-nums whitespace-nowrap ${
                              v.direction === 'in'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-700 dark:text-rose-400'
                            }`}
                          >
                            {v.direction === 'in' ? '+' : '-'} {formatMoney(v.amount, symbol)}
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <div className="flex items-center justify-center gap-1">
                              {hasBranchPermission(currentUser, v.branchId, 'canEditVoucher') &&
                                (!(v.isSynced || v.syncFlag === 1) ||
                                  hasBranchPermission(currentUser, v.branchId, 'canEditPostedVoucher')) && (
                                  <button
                                    type="button"
                                    aria-label={`تعديل ${v.voucherNumber}`}
                                    onClick={() => {
                                      setEditingVoucher(v);
                                      setEditVAmount(String(v.amount));
                                      setEditVDate(v.date);
                                      setEditVNotes(v.notes);
                                      setEditVCashboxId(v.cashboxId);
                                      setEditVReason('');
                                    }}
                                    className="p-1 text-slate-600 hover:text-brand-600 cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              <button
                                type="button"
                                aria-label={`طباعة ${v.voucherNumber}`}
                                onClick={() => setPreviewVoucher(v)}
                                className="p-1 text-brand-600 hover:text-brand-800 cursor-pointer"
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </form>
        ) : viewMode === 'expense_report' ? (
          <ExpenseReportPanel />
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden shadow-xs">
            <div className="erp-form-band px-3 py-2 border-b space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <select
                  aria-label="تصفية حسب نوع السند"
                  value={filterType}
                  onChange={(e) => setFilterType(e.target.value)}
                  className="erp-input h-7 px-2 text-xs font-semibold"
                >
                  <option value="all">جميع أنواع السندات</option>
                  {VOUCHER_TYPES.map((vt) => (
                    <option key={vt} value={vt}>
                      {getVoucherTypeLabel(vt)}
                    </option>
                  ))}
                </select>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث برقم السند أو البيان..."
                  className="erp-input h-7 px-2.5 text-xs w-full sm:w-64"
                />
              </div>
              <SmartDateRangeBar
                preset={recentDatePreset}
                fromDate={recentFromDate}
                toDate={recentToDate}
                todayIso={todayIso}
                onChange={(next) => {
                  setRecentDatePreset(next.preset);
                  setRecentFromDate(next.fromDate);
                  setRecentToDate(next.toDate);
                }}
              />
            </div>
            <div className="overflow-x-auto min-h-[380px]">
              <table className="w-full text-xs">
                <thead>
                  <tr>
                    <th className="text-right py-2 px-3">رقم السند</th>
                    <th className="text-center py-2 px-3">التاريخ</th>
                    <th className="text-right py-2 px-3">النوع</th>
                    <th className="text-right py-2 px-3">الطرف / البيان</th>
                    <th className="text-right py-2 px-3">الصندوق</th>
                    <th className="text-left py-2 px-3">المبلغ</th>
                    <th className="text-center py-2 px-3">حالة المزامنة</th>
                    <th className="text-center py-2 px-3">إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {scopedVouchers.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-400">
                        لا توجد سندات مطابقة.
                      </td>
                    </tr>
                  ) : (
                    groupedScopedVouchers.map((bucket) => {
                      const dayIn = bucket.items
                        .filter((x) => x.direction === 'in')
                        .reduce((s, x) => s + (x.amount || 0), 0);
                      const dayOut = bucket.items
                        .filter((x) => x.direction !== 'in')
                        .reduce((s, x) => s + (x.amount || 0), 0);
                      return (
                        <React.Fragment key={bucket.date}>
                          <tr className="bg-slate-100/90 dark:bg-slate-800/80 border-y border-slate-200 dark:border-slate-700 text-[10.5px]">
                            <td colSpan={8} className="py-1.5 px-3 font-bold text-slate-700 dark:text-slate-200">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-mono">{bucket.date} · ({bucket.count} سند)</span>
                                <div className="flex flex-wrap items-center gap-3 font-mono">
                                  <span className="text-emerald-700 dark:text-emerald-400">وارد: +{formatMoney(dayIn, symbol)}</span>
                                  <span className="text-rose-700 dark:text-rose-400">صادر: -{formatMoney(dayOut, symbol)}</span>
                                </div>
                              </div>
                            </td>
                          </tr>
                          {bucket.items.map((v) => {
                      const isPendingSync =
                        v.syncFlag === 0 ||
                        (state.syncOutbox || []).some(
                          (o) =>
                            (o.tableName === 'expenses' || o.tableName === 'vouchers') &&
                            o.recordId === v.id &&
                            (o.status === 'pending' || o.status === 'failed')
                        );
                      const canDeleteThisVoucher = hasBranchPermission(currentUser, v.branchId, 'canDelete');
                      const canEditThisVoucher =
                        hasBranchPermission(currentUser, v.branchId, 'canEditVoucher') &&
                        (!(v.isSynced || v.syncFlag === 1) ||
                          hasBranchPermission(currentUser, v.branchId, 'canEditPostedVoucher'));
                      return (
                      <tr
                        key={v.id}
                        className={
                          highlightedVoucherId === v.id
                            ? 'bg-brand-50/80 dark:bg-brand-950/30 ring-1 ring-inset ring-brand-500'
                            : ''
                        }
                      >
                        <td className="py-1.5 px-3 font-mono font-semibold">
                          <span>{v.voucherNumber}</span>
                          {v.version && v.version > 1 && (
                            <span className="mr-1 px-1 py-0.5 rounded bg-amber-100 text-amber-800 text-[11px] font-bold">
                              عُدّل
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 px-3 text-center font-mono text-[11px]">{v.date}</td>
                        <td className="py-1.5 px-3 whitespace-nowrap">{getVoucherTypeLabel(v.type)}</td>
                        <td className="py-1.5 px-3">
                          <div className="font-semibold">{v.partyName || '—'}</div>
                          <div className="text-[11px] text-slate-500">{v.notes}</div>
                        </td>
                        <td className="py-1.5 px-3 text-[11px]">
                          {state.cashboxes.find((c) => c.id === v.cashboxId)?.name}
                        </td>
                        <td
                          className={`py-1.5 px-3 text-left font-mono font-bold tabular-nums whitespace-nowrap ${
                            v.direction === 'in'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {v.direction === 'in' ? '+' : '-'} {formatMoney(v.amount, symbol)}
                        </td>
                        <td className="py-1.5 px-3 text-center whitespace-nowrap">
                          {isPendingSync ? (
                            <span className="inline-block px-1.5 py-0.5 rounded-[2px] text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                              بانتظار الرفع
                            </span>
                          ) : (
                            <span className="inline-block px-1.5 py-0.5 rounded-[2px] text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                              متزامن
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 px-3">
                          <div className="flex items-center justify-center gap-1">
                            {canEditThisVoucher && (
                              <button
                                type="button"
                                aria-label={`تعديل ${v.voucherNumber}`}
                                onClick={() => {
                                  setEditingVoucher(v);
                                  setEditVAmount(String(v.amount));
                                  setEditVDate(v.date);
                                  setEditVNotes(v.notes);
                                  setEditVCashboxId(v.cashboxId);
                                  setEditVReason('');
                                }}
                                className="p-1 text-slate-600 hover:text-brand-600 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label={`طباعة ${v.voucherNumber}`}
                              onClick={() => setPreviewVoucher(v)}
                              className="p-1 text-[#1b59a3] hover:text-[#0d2f5a] cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            {canDeleteThisVoucher && (
                              <button
                                type="button"
                                aria-label={`حذف ${v.voucherNumber}`}
                                onClick={() => {
                                  const res = deleteVoucher(v.id);
                                  if (!res.ok && res.error) pushToast('error', res.error);
                                }}
                                className="p-1 text-red-600 hover:text-red-800 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                          })}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Printable Voucher Preview (A4 / Thermal 80mm + Zoom + Per-Branch Logo/Phones + Instant Receipt Message) */}
      {previewVoucher && (() => {
        const vBranch = state.branches.find((b) => b.id === previewVoucher.branchId);
        const header = getBranchPrintHeader(vBranch, state.settings, DEFAULT_BRAND_LOGO);
        const activeCustomer =
          previewVoucher.type === 'receipt_customer' && previewVoucher.partyId
            ? state.customers.find((c) => c.id === previewVoucher.partyId)
            : undefined;
        const activePaymentParty =
          (previewVoucher.type === 'payment_supplier' || previewVoucher.type === 'payment_customer') &&
          previewVoucher.partyId
            ? previewVoucher.type === 'payment_supplier'
              ? state.suppliers.find((s) => s.id === previewVoucher.partyId)
              : state.customers.find((c) => c.id === previewVoucher.partyId)
            : undefined;
        const resolvedMsgCfg = getResolvedMessaging(state.settings);
        const msgBox =
          instantMsg && instantMsg.docNo === previewVoucher.voucherNumber
            ? instantMsg
            : activeCustomer
              ? {
                  customerId: activeCustomer.id,
                  customerName: activeCustomer.name,
                  phone: activeCustomer.phone || '',
                  remaining: activeCustomer.balance,
                  docNo: previewVoucher.voucherNumber,
                  text: buildPaymentReceiptMessage({
                    customerName: activeCustomer.name,
                    amount: previewVoucher.amount,
                    remainingBalance: activeCustomer.balance,
                    docNo: previewVoucher.voucherNumber,
                    date: previewVoucher.date,
                    companyName: state.settings.companyName,
                    branchName: vBranch?.name,
                    branchPhone: vBranch?.phone || state.settings.phone,
                    symbol,
                    customTemplate: resolvedMsgCfg.receiptTemplate,
                    useCustomTemplate: resolvedMsgCfg.useCustomTemplates,
                    blocks: resolvedMsgCfg.receiptBlocks || resolvedMsgCfg.blocks,
                  }),
                }
              : activePaymentParty
                ? {
                    customerId: activePaymentParty.id,
                    customerName: activePaymentParty.name,
                    phone: activePaymentParty.phone || '',
                    remaining: activePaymentParty.balance,
                    docNo: previewVoucher.voucherNumber,
                    text: formatTemplateMessage(
                      resolvedMsgCfg.paymentTemplate ||
                        'تم صرف مبلغ {amount} لصالح {customer} بموجب سند الصرف رقم {docNo} بتاريخ {date}. الرصيد المتبقي: {balance}. ({company})',
                      {
                        customer: activePaymentParty.name,
                        amount: formatMoney(previewVoucher.amount, symbol),
                        balance: formatMoney(activePaymentParty.balance, symbol),
                        docNo: previewVoucher.voucherNumber,
                        date: previewVoucher.date,
                        company: vBranch?.name || state.settings.companyName,
                        phone: vBranch?.phone || state.settings.phone,
                        notes: previewVoucher.notes || '',
                      }
                    ),
                  }
                : null;

        return (
          <PrintPreviewModal
            open={true}
            onClose={() => setPreviewVoucher(null)}
            title={`${getVoucherTypeLabel(previewVoucher.type)} — ${previewVoucher.voucherNumber}`}
            filename={`voucher-${previewVoucher.voucherNumber}.html`}
            header={header}
            headerFields={state.settings.printHeaderFields}
            defaultPaper={state.settings.defaultPrintPaper || 'a4'}
            defaultFontScale={state.settings.printFontScale || 'md'}
            showLogo={state.settings.showLogoOnInvoice !== false}
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5">
                <div>
                  <div className="font-display font-bold text-sm text-brand-700">
                    {getVoucherTypeLabel(previewVoucher.type)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 num">
                    التاريخ: {previewVoucher.date}
                  </div>
                </div>
                <div className="text-left">
                  <div className="font-mono font-bold text-sm text-slate-900">
                    {previewVoucher.voucherNumber}
                  </div>
                  {previewVoucher.reference && (
                    <div className="text-[11px] text-slate-500">مرجع: {previewVoucher.reference}</div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 py-2 border-y border-slate-200">
                <div>
                  <div className="text-[11px] text-slate-500">المبلغ</div>
                  <div className="text-lg font-bold num text-brand-800 mt-0.5">
                    {formatMoney(previewVoucher.amount, symbol)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">الصندوق</div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {state.cashboxes.find((c) => c.id === previewVoucher.cashboxId)?.name || '—'}
                  </div>
                </div>
                <div className="col-span-2">
                  <span className="text-slate-500">الطرف / المستلم الفعلي: </span>
                  <strong className="text-slate-900">
                    {previewVoucher.recipientName || previewVoucher.partyName || '—'}
                  </strong>
                  {previewVoucher.expenseCategoryName && (
                    <span className="mr-3 text-slate-600">
                      · البند: <strong>{previewVoucher.expenseCategoryName}</strong>
                    </span>
                  )}
                </div>
                {msgBox && (
                  <div className="col-span-2">
                    <span className="text-slate-500">الرصيد المتبقي بعد السند: </span>
                    <strong className="num text-slate-900">
                      {msgBox.remaining > 0
                        ? `${formatMoney(msgBox.remaining, symbol)} (عليكم)`
                        : msgBox.remaining < 0
                          ? `${formatMoney(Math.abs(msgBox.remaining), symbol)} (لكم)`
                          : `0 ${symbol} (مسدّد بالكامل)`}
                    </strong>
                  </div>
                )}
                <div className="col-span-2">
                  <span className="text-slate-500">البيان: </span>
                  <span>{previewVoucher.notes}</span>
                </div>
              </div>

              <div className="pt-8 grid grid-cols-3 gap-4 text-center text-[11px] text-slate-500">
                <div>
                  <div className="font-semibold text-slate-700">المحرر</div>
                  <div className="mt-4">{previewVoucher.createdByName}</div>
                </div>
                <div>
                  <div className="font-semibold text-slate-700">المستلم</div>
                  <div className="mt-4 border-t border-dashed border-slate-300 pt-1">التوقيع</div>
                </div>
                <div>
                  <div className="font-semibold text-slate-700">الختم الرسمي</div>
                  <div className="mt-4 border-t border-dashed border-slate-300 pt-1">الفرع</div>
                </div>
              </div>

              {/* Instant Payment Receipt Messaging Box (screen only, hidden when printing) */}
              {msgBox && (
                <div className="no-print mt-4 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2.5 text-right">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                      <MessageSquare className="w-4 h-4 text-emerald-700" />
                      <span>رسالة تأكيد استلام المبلغ المباشرة للعميل</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(msgBox.text).catch(() => {});
                        setCopiedMsg(true);
                        setTimeout(() => setCopiedMsg(false), 1600);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-emerald-300 text-[11px] font-semibold text-emerald-800 cursor-pointer"
                    >
                      {copiedMsg ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedMsg ? 'تم النسخ' : 'نسخ النص'}</span>
                    </button>
                  </div>
                  <p className="text-[11px] text-emerald-950 bg-white border border-emerald-200 rounded-lg p-2.5 leading-relaxed">
                    {msgBox.text}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={buildWhatsAppUrl(msgBox.phone, msgBox.text)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        logCustomerMessage({
                          customerId: msgBox.customerId,
                          customerName: msgBox.customerName,
                          phone: msgBox.phone,
                          channel: 'whatsapp',
                          mode: 'manual',
                          body: msgBox.text,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>إرسال واتساب فوراً</span>
                    </a>
                    <a
                      href={buildSmsUrl(msgBox.phone, msgBox.text)}
                      onClick={() =>
                        logCustomerMessage({
                          customerId: msgBox.customerId,
                          customerName: msgBox.customerName,
                          phone: msgBox.phone,
                          channel: 'sms',
                          mode: 'manual',
                          body: msgBox.text,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-bold"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>إرسال SMS</span>
                    </a>
                    {!msgBox.phone && (
                      <span className="text-[11px] text-amber-700">
                        (لا يوجد رقم هاتف محفوظ للعميل)
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </PrintPreviewModal>
        );
      })()}
      {editingVoucher && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = updateVoucher({
                id: editingVoucher.id,
                date: editVDate,
                cashboxId: editVCashboxId,
                amount: Number(editVAmount),
                notes: editVNotes,
                reason: editVReason.trim() || undefined,
              });
              if (!res.ok && res.error) {
                pushToast('error', res.error);
                return;
              }
              setEditingVoucher(null);
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-5 space-y-4 shadow-xl text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-display font-bold">
                تعديل السند المالي ({editingVoucher.voucherNumber})
              </h3>
              <button
                type="button"
                aria-label="إغلاق"
                onClick={() => setEditingVoucher(null)}
                className="p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium mb-1">المبلغ ({symbol}) *</label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  required
                  value={editVAmount}
                  onChange={(e) => setEditVAmount(e.target.value)}
                  className="w-full h-9 px-2.5 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg font-bold"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">التاريخ *</label>
                <input
                  type="date"
                  required
                  value={editVDate}
                  onChange={(e) => setEditVDate(e.target.value)}
                  className="w-full h-9 px-2.5 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-medium mb-1">الصندوق</label>
                <select
                  value={editVCashboxId}
                  onChange={(e) => setEditVCashboxId(e.target.value)}
                  className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {state.cashboxes
                    .filter((cb) => cb.branchId === editingVoucher.branchId)
                    .map((cb) => (
                      <option key={cb.id} value={cb.id}>
                        {cb.name} ({formatMoney(cb.balance, symbol)})
                      </option>
                    ))}
                </select>
              </div>
              <div className="col-span-2">
                <label className="block font-medium mb-1">البيان</label>
                <input
                  type="text"
                  required
                  value={editVNotes}
                  onChange={(e) => setEditVNotes(e.target.value)}
                  className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-medium mb-1">سبب التعديل (للمراجعة والرقابة)</label>
                <input
                  type="text"
                  value={editVReason}
                  onChange={(e) => setEditVReason(e.target.value)}
                  placeholder="مثال: تصحيح مبلغ السند"
                  className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setEditingVoucher(null)}
                className="h-9 px-4 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="erp-btn-save h-9 px-5 inline-flex items-center gap-1.5 font-bold cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>حفظ التعديل وعكس الأثر</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
