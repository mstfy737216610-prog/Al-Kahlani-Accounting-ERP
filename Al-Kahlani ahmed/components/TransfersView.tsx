import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Banknote,
  CheckCircle2,
  ClipboardCheck,
  Lock,
  PackageCheck,
  Scale,
  Send,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { filterWarehousesForUser, hasBranchPermission } from '../utils/rbacNumbering';
import { formatMoney, getItemWarehouseStock, roundMoney } from '../utils/rules';
import { resolveStockTransferValue } from '../utils/interBranchLedger';
import { AutocompleteSelect } from './ui/AutocompleteSelect';
import { AdminBranchScopeBar } from './ui/AdminBranchScopeBar';
import { SmartDateRangeBar } from './ui/SmartDateRangeBar';
import { InterBranchCurrentAccountPanel } from './InterBranchCurrentAccountPanel';
import {
  isDateInRange,
  type DateRangePreset,
} from '../utils/dateFilterHelpers';

export type TransfersTab = 'stock' | 'requests' | 'cash' | 'reconciliations' | 'customer' | 'current_account';

export function TransfersView({
  initialTab = 'stock',
  lockTab = false,
}: {
  initialTab?: TransfersTab;
  lockTab?: boolean;
} = {}) {
  const {
    state,
    currentUser,
    activeBranchId,
    setActiveBranchId,
    setActiveNav,
    jumpToRecord,
    workingBranchId,
    todayIso,
    createStockTransfer,
    receiveStockTransfer,
    cancelStockTransfer,
    createStockRequest,
    respondToStockRequest,
    confirmStockRequestReceipt,
    decideStockRequestShortage,
    createCashTransfer,
    receiveCashTransfer,
    cancelCashTransfer,
    reconcileTransfer,
    decideBranchApproval,
    createDailyShiftClosing,
    transferCustomer,
    receiveCustomerTransfer,
    cancelCustomerTransfer,
    deepLink,
    clearDeepLink,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState<TransfersTab>(initialTab);
  const [highlightedTransferId, setHighlightedTransferId] = useState<string | null>(null);
  const [datePreset, setDatePreset] = useState<DateRangePreset>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const symbol = state.settings.currencySymbol;

  useEffect(() => {
    if (!deepLink || deepLink.nav !== 'transfers') return;
    if (
      !lockTab &&
      (deepLink.tab === 'stock' ||
        deepLink.tab === 'requests' ||
        deepLink.tab === 'cash' ||
        deepLink.tab === 'reconciliations' ||
        deepLink.tab === 'customer' ||
        deepLink.tab === 'current_account')
    ) {
      setTab(deepLink.tab);
    }
    if (deepLink.recordId) {
      setHighlightedTransferId(deepLink.recordId);
    }
    clearDeepLink();
  }, [deepLink, lockTab, clearDeepLink]);

  // Stock transfer state
  const [date, setDate] = useState(todayIso);
  const [fromWhId, setFromWhId] = useState('');
  const [toBranchId, setToBranchId] = useState('');
  const [toWhId, setToWhId] = useState('');
  const [itemId, setItemId] = useState('');
  const [transferUnitName, setTransferUnitName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [transferPrice, setTransferPrice] = useState('');
  const [stockCurrency, setStockCurrency] = useState(symbol);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  // Cash transfer state
  const [cashDate, setCashDate] = useState(todayIso);
  const [fromCashboxId, setFromCashboxId] = useState('');
  const [cashToBranchId, setCashToBranchId] = useState('');
  const [toCashboxId, setToCashboxId] = useState('');
  const [cashAmount, setCashAmount] = useState('');
  const [cashCurrency, setCashCurrency] = useState(symbol);
  const [cashNotes, setCashNotes] = useState('');
  const [requireCashApproval, setRequireCashApproval] = useState(false);
  const [cashError, setCashError] = useState('');

  // Reconciliation & Daily Shift Closing state
  const [recKind, setRecKind] = useState<'cash' | 'stock'>('cash');
  const [recTransferId, setRecTransferId] = useState('');
  const [recActualVal, setRecActualVal] = useState('');
  const [recNotes, setRecNotes] = useState('');
  const [recError, setRecError] = useState('');

  const [shiftCashboxId, setShiftCashboxId] = useState('');
  const [shiftActualCash, setShiftActualCash] = useState('');
  const [shiftNotes, setShiftNotes] = useState('');
  const [shiftError, setShiftError] = useState('');

  // Customer transfer state
  const [cusId, setCusId] = useState('');
  const [cusToBranchId, setCusToBranchId] = useState('');
  const [cusToRegionId, setCusToRegionId] = useState('');
  const [cusNotes, setCusNotes] = useState('');
  const [cusError, setCusError] = useState('');

  // Inter-branch stock requests state
  const [reqFromBranchId, setReqFromBranchId] = useState('');
  const [reqFromWhId, setReqFromWhId] = useState('');
  const [reqItemId, setReqItemId] = useState('');
  const [reqUnitName, setReqUnitName] = useState('');
  const [reqQty, setReqQty] = useState('1');
  const [reqNotes, setReqNotes] = useState('');
  const [reqError, setReqError] = useState('');
  const [dispatchModal, setDispatchModal] = useState<{
    requestId: string;
    requestNumber: string;
    itemName: string;
    requestedQty: number;
    dispatchedQty: string;
  } | null>(null);
  const [rejectModal, setRejectModal] = useState<{
    requestId: string;
    requestNumber: string;
    reason: string;
  } | null>(null);
  const [receiptModal, setReceiptModal] = useState<{
    requestId: string;
    requestNumber: string;
    itemName: string;
    dispatchedQty: number;
    receiverName: string;
    receivedQty: string;
    shortageNote: string;
  } | null>(null);
  const [shortageModal, setShortageModal] = useState<{
    requestId: string;
    requestNumber: string;
    shortageQty: number;
    senderDecision: string;
    adminNotes: string;
  } | null>(null);

  const otherBranches = useMemo(
    () => state.branches.filter((b) => b.id !== workingBranchId),
    [state.branches, workingBranchId]
  );
  const sourceWarehouses = useMemo(
    () =>
      filterWarehousesForUser(
        state.warehouses.filter((w) => w.branchId === workingBranchId),
        currentUser
      ),
    [state.warehouses, workingBranchId, currentUser]
  );
  const destWarehouses = useMemo(
    () => state.warehouses.filter((w) => w.branchId === toBranchId),
    [state.warehouses, toBranchId]
  );
  const sourceItems = useMemo(
    () => state.items.filter((i) => i.branchId === workingBranchId),
    [state.items, workingBranchId]
  );

  const sourceCashboxes = useMemo(
    () => state.cashboxes.filter((c) => c.branchId === workingBranchId),
    [state.cashboxes, workingBranchId]
  );
  const destCashboxes = useMemo(
    () => state.cashboxes.filter((c) => c.branchId === cashToBranchId),
    [state.cashboxes, cashToBranchId]
  );

  useEffect(() => {
    setFromWhId(sourceWarehouses[0]?.id ?? '');
    setFromCashboxId(sourceCashboxes[0]?.id ?? '');
    setShiftCashboxId(sourceCashboxes[0]?.id ?? '');
    const firstDest = otherBranches[0]?.id ?? '';
    setToBranchId(firstDest);
    setCashToBranchId(firstDest);
    setCusToBranchId(firstDest);
    setReqFromBranchId(firstDest);
    setItemId('');
    setCusId('');
    setReqItemId('');
  }, [workingBranchId]);

  const reqSourceWarehouses = useMemo(
    () => state.warehouses.filter((w) => w.branchId === reqFromBranchId),
    [state.warehouses, reqFromBranchId]
  );
  const reqSourceItems = useMemo(
    () => state.items.filter((i) => i.branchId === reqFromBranchId),
    [state.items, reqFromBranchId]
  );
  useEffect(() => {
    setReqFromWhId(reqSourceWarehouses[0]?.id ?? '');
    setReqItemId('');
  }, [reqFromBranchId, reqSourceWarehouses.length]);

  useEffect(() => {
    setToWhId(destWarehouses[0]?.id ?? '');
  }, [toBranchId, destWarehouses.length]);

  useEffect(() => {
    setToCashboxId(destCashboxes[0]?.id ?? '');
  }, [cashToBranchId, destCashboxes.length]);

  const destRegions = useMemo(
    () => state.regions.filter((r) => r.branchId === cusToBranchId),
    [state.regions, cusToBranchId]
  );

  useEffect(() => {
    setCusToRegionId(destRegions[0]?.id ?? '');
  }, [cusToBranchId, destRegions.length]);

  const visibleStockTransfers = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role !== 'admin') {
      return state.stockTransfers.filter(
        (t) => t.fromBranchId === currentUser.branchId || t.toBranchId === currentUser.branchId
      );
    }
    const base = activeBranchId === 'all'
      ? state.stockTransfers
      : state.stockTransfers.filter(
          (t) => t.fromBranchId === activeBranchId || t.toBranchId === activeBranchId
        );
    return base.filter((t) => isDateInRange(t.date, fromDate, toDate));
  }, [state.stockTransfers, currentUser, activeBranchId, fromDate, toDate]);

  const visibleStockRequests = useMemo(() => {
    const list = state.stockRequests || [];
    if (!currentUser) return [];
    if (currentUser.role !== 'admin') {
      return list.filter(
        (r) => r.fromBranchId === currentUser.branchId || r.toBranchId === currentUser.branchId
      );
    }
    const base = activeBranchId === 'all'
      ? list
      : list.filter((r) => r.fromBranchId === activeBranchId || r.toBranchId === activeBranchId);
    return base.filter((r) => isDateInRange(r.date, fromDate, toDate));
  }, [state.stockRequests, currentUser, activeBranchId, fromDate, toDate]);

  const pendingStockRequestsCount = useMemo(
    () =>
      visibleStockRequests.filter(
        (r) =>
          r.status === 'pending_target' ||
          r.status === 'dispatched' ||
          r.status === 'partial_shortage_pending'
      ).length,
    [visibleStockRequests]
  );

  const visibleCashTransfers = useMemo(() => {
    const list = state.cashTransfers || [];
    if (!currentUser) return [];
    if (currentUser.role !== 'admin') {
      return list.filter(
        (t) => t.fromBranchId === currentUser.branchId || t.toBranchId === currentUser.branchId
      );
    }
    const base = activeBranchId === 'all'
      ? list
      : list.filter((t) => t.fromBranchId === activeBranchId || t.toBranchId === activeBranchId);
    return base.filter((t) => isDateInRange(t.date, fromDate, toDate));
  }, [state.cashTransfers, currentUser, activeBranchId, fromDate, toDate]);

  const pendingApprovals = useMemo(
    () => (state.branchApprovals || []).filter((a) => a.status === 'pending'),
    [state.branchApprovals]
  );

  const handleStockTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const pickedItem = sourceItems.find((i) => i.id === itemId);
    const effUnit = pickedItem ? (transferUnitName || pickedItem.unit) : '';
    const ex = pickedItem?.extraUnits?.find((u) => u.unitName === effUnit);
    const packFactor = pickedItem && effUnit !== pickedItem.unit && ex && ex.packFactor > 0 ? ex.packFactor : 1;
    const rawQty = Number(quantity) || 0;
    const baseQty = roundMoney(rawQty * packFactor);
    const unitNote =
      pickedItem && packFactor > 1
        ? `[${rawQty} ${effUnit} = ${baseQty} ${pickedItem.unit}]`
        : '';
    const mergedNotes = [notes.trim(), unitNote].filter(Boolean).join(' ');
    const parsedTransferPrice =
      transferPrice.trim() !== '' && Number.isFinite(Number(transferPrice)) && Number(transferPrice) >= 0
        ? roundMoney(Number(transferPrice))
        : pickedItem?.costPrice;
    const res = createStockTransfer({
      date,
      fromWarehouseId: fromWhId,
      toBranchId,
      toWarehouseId: toWhId,
      itemId,
      quantity: baseQty,
      transferPrice: parsedTransferPrice,
      currency: stockCurrency || symbol,
      notes: mergedNotes,
    });
    if (!res.ok) {
      setError(res.error || 'تعذّر إنشاء أمر النقل.');
      return;
    }
    setItemId('');
    setTransferUnitName('');
    setQuantity('1');
    setTransferPrice('');
    setNotes('');
  };

  const handleCashTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setCashError('');
    const res = createCashTransfer({
      date: cashDate,
      fromCashboxId,
      toBranchId: cashToBranchId,
      toCashboxId,
      amount: Number(cashAmount),
      currency: cashCurrency || symbol,
      notes: cashNotes,
      requireApproval: requireCashApproval,
    });
    if (!res.ok) {
      setCashError(res.error || 'تعذّر إنشاء التحويل النقدي.');
      return;
    }
    setCashAmount('');
    setCashNotes('');
  };

  const handleReconcileSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setRecError('');
    const res = reconcileTransfer({
      transferType: recKind,
      transferId: recTransferId,
      receivedAmount: Number(recActualVal),
      notes: recNotes,
    });
    if (!res.ok) {
      setRecError(res.error || 'تعذّر تسجيل التسوية.');
      return;
    }
    setRecTransferId('');
    setRecActualVal('');
    setRecNotes('');
  };

  const handleShiftCloseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setShiftError('');
    const res = createDailyShiftClosing({
      cashboxId: shiftCashboxId,
      actualCash: Number(shiftActualCash),
      shiftDate: todayIso,
      notes: shiftNotes,
    });
    if (!res.ok) {
      setShiftError(res.error || 'تعذّر إغلاق الوردية.');
      return;
    }
    setShiftActualCash('');
    setShiftNotes('');
  };

  const handleCustomerTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setCusError('');
    const res = transferCustomer({
      customerId: cusId,
      toBranchId: cusToBranchId,
      toRegionId: cusToRegionId || undefined,
      date: todayIso,
      notes: cusNotes,
    });
    if (!res.ok) {
      setCusError(res.error || 'تعذّر نقل العميل.');
      return;
    }
    setCusId('');
    setCusNotes('');
  };

  if (!currentUser) return null;

  const workingBranchName = state.branches.find((b) => b.id === workingBranchId)?.name;

  return (
    <div className="space-y-4">
      {!lockTab && (
        <AdminBranchScopeBar
          isAdmin={currentUser.role === 'admin'}
          branches={state.branches}
          value={currentUser.role === 'admin' ? activeBranchId : currentUser.branchId}
          onChange={(bid) => setActiveBranchId(bid)}
          sectionLabel="التحويلات والطلبات"
          onOpenReports={() =>
            jumpToRecord({
              nav: 'reports',
              tab: 'transfers',
              branchId: currentUser.role === 'admin' ? activeBranchId : currentUser.branchId,
            })
          }
          reportsLabel="كشف التحويلات"
          className="no-print"
        />
      )}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 no-print">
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
      {!lockTab && (
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setTab('stock')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === 'stock'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            نقل بضاعة بين الفروع
          </button>
          <button
            type="button"
            data-testid="tab-stock-requests"
            onClick={() => setTab('requests')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap inline-flex items-center gap-1 ${
              tab === 'requests'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <PackageCheck className="w-3.5 h-3.5" />
            <span>طلبات البضاعة ({pendingStockRequestsCount || visibleStockRequests.length})</span>
          </button>
          <button
            type="button"
            data-testid="tab-cash-transfers"
            onClick={() => setTab('cash')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap inline-flex items-center gap-1 ${
              tab === 'cash'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Banknote className="w-3.5 h-3.5" />
            <span>تحويل نقدي ({visibleCashTransfers.length})</span>
          </button>
          <button
            type="button"
            data-testid="tab-reconciliations-approvals"
            onClick={() => setTab('reconciliations')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap inline-flex items-center gap-1 ${
              tab === 'reconciliations'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            <span>التسويات والاعتمادات ({pendingApprovals.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('customer')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === 'customer'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            نقل حساب عميل
          </button>
          <button
            type="button"
            data-testid="tab-inter-branch-ledger"
            onClick={() => setTab('current_account')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap inline-flex items-center gap-1 ${
              tab === 'current_account'
                ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Scale className="w-3.5 h-3.5" />
            <span>جاري الفروع والكشوفات</span>
          </button>
        </div>
      )}

      {tab === 'current_account' && (
        <InterBranchCurrentAccountPanel fromDate={fromDate} toDate={toDate} />
      )}

      {tab === 'stock' && (
        <>
          <form
            onSubmit={handleStockTransferSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
                أمر نقل بضاعة من: {workingBranchName}
              </h2>
              <span className="text-xs text-slate-500">
                {state.settings.autoApproveTransfers
                  ? 'الاعتماد التلقائي مفعّل'
                  : 'يُضاف للمستلم بعد تأكيد الاستلام'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  المخزن المصدر
                </label>
                <select
                  value={fromWhId}
                  onChange={(e) => setFromWhId(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {sourceWarehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  الفرع المستلم
                </label>
                <select
                  value={toBranchId}
                  onChange={(e) => setToBranchId(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {otherBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  المخزن المستلم
                </label>
                <select
                  value={toWhId}
                  onChange={(e) => setToWhId(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {destWarehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  التاريخ
                </label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full h-10 px-3 text-sm num bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            {(() => {
              const pickedItem = sourceItems.find((i) => i.id === itemId);
              const effUnit = pickedItem ? transferUnitName || pickedItem.unit : '';
              const ex = pickedItem?.extraUnits?.find((u) => u.unitName === effUnit);
              const pf = pickedItem && effUnit !== pickedItem.unit && ex && ex.packFactor > 0 ? ex.packFactor : 1;
              const availBase = pickedItem ? getItemWarehouseStock(pickedItem, fromWhId) : 0;
              const baseQty = roundMoney((Number(quantity) || 0) * pf);
              return (
                <div className="space-y-2">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    <AutocompleteSelect
                      id="transfer-item"
                      label="الصنف المراد نقله"
                      placeholder="ابحث باسم المبيد أو الكود..."
                      options={sourceItems.map((i) => ({
                        id: i.id,
                        label: i.name,
                        sublabel: `${i.code} · ${i.unit}`,
                        rightText: `المتاح: ${getItemWarehouseStock(i, fromWhId)}`,
                        rightTone: getItemWarehouseStock(i, fromWhId) > 0 ? 'success' : 'danger',
                      }))}
                      value={itemId}
                      onChange={(id) => {
                        setItemId(id);
                        const next = sourceItems.find((i) => i.id === id);
                        setTransferUnitName(next?.unit || '');
                        setTransferPrice(next ? String(next.costPrice) : '');
                      }}
                      required
                      className="md:col-span-4"
                    />
                    <div className="md:col-span-2">
                      <label htmlFor="transfer-unit-select" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                        الوحدة
                      </label>
                      <select
                        id="transfer-unit-select"
                        data-testid="transfer-unit-select"
                        disabled={!pickedItem}
                        value={effUnit}
                        onChange={(e) => setTransferUnitName(e.target.value)}
                        className="w-full h-10 px-2.5 text-xs font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl disabled:opacity-60"
                      >
                        {!pickedItem ? (
                          <option value="">اختر صنفاً</option>
                        ) : (
                          <>
                            <option value={pickedItem.unit}>{pickedItem.unit}</option>
                            {(pickedItem.extraUnits || []).map((u) => (
                              <option key={u.id || u.unitName} value={u.unitName}>
                                {u.unitName} (×{u.packFactor})
                              </option>
                            ))}
                          </>
                        )}
                      </select>
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                        الكمية
                      </label>
                      <input
                        type="number"
                        min="0.1"
                        step="any"
                        value={quantity}
                        onChange={(e) => setQuantity(e.target.value)}
                        className="w-full h-10 px-3 text-sm num font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        ملاحظات
                      </label>
                      <input
                        type="text"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="تفاصيل الشحن..."
                        className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <button
                        type="submit"
                        className="w-full h-10 inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl cursor-pointer whitespace-nowrap"
                      >
                        <ArrowLeftRight className="w-4 h-4" />
                        <span>تنفيذ النقل</span>
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end pt-1">
                    <div className="md:col-span-3">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        سعر التحويل ({stockCurrency || symbol}) — للوحدة الأساسية
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        data-testid="stock-transfer-price-input"
                        value={transferPrice}
                        onChange={(e) => setTransferPrice(e.target.value)}
                        placeholder={pickedItem ? String(pickedItem.costPrice) : '0'}
                        className="w-full h-9 px-3 text-xs num font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        العملة
                      </label>
                      <select
                        value={stockCurrency}
                        onChange={(e) => setStockCurrency(e.target.value)}
                        className="w-full h-9 px-2 text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                      >
                        <option value={symbol}>{symbol}</option>
                        {symbol !== 'USD' && <option value="USD">USD</option>}
                        {symbol !== 'SAR' && <option value="SAR">SAR</option>}
                      </select>
                    </div>
                    <div className="md:col-span-7 flex flex-wrap items-center gap-3 text-[11px] font-semibold pb-2">
                      {pickedItem && (
                        <>
                          <span className="text-slate-600 dark:text-slate-300">
                            المتاح بالمصدر: <strong className="num">{availBase} {pickedItem.unit}</strong>
                            {pf > 1 && (
                              <span className="text-emerald-700 dark:text-emerald-400 mr-1">
                                ({roundMoney(availBase / pf)} {effUnit})
                              </span>
                            )}
                          </span>
                          <span className="text-sky-700 dark:text-sky-300">
                            قيمة النقل البينية:{' '}
                            <strong className="num">
                              {formatMoney(
                                roundMoney(
                                  baseQty *
                                    (transferPrice.trim() !== '' && Number.isFinite(Number(transferPrice))
                                      ? Number(transferPrice)
                                      : pickedItem.costPrice)
                                ),
                                stockCurrency || symbol
                              )}
                            </strong>
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}

            {error && (
              <div role="alert" className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg px-3 py-2">
                {error}
              </div>
            )}
          </form>

          {/* Transfers Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
                سجل عمليات النقل المخزني ({visibleStockTransfers.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium">الرقم</th>
                    <th className="text-right py-2.5 px-4 font-medium">التاريخ</th>
                    <th className="text-right py-2.5 px-4 font-medium">من فرع</th>
                    <th className="text-right py-2.5 px-4 font-medium">إلى فرع</th>
                    <th className="text-right py-2.5 px-4 font-medium">الصنف</th>
                    <th className="text-left py-2.5 px-4 font-medium">الكمية</th>
                    <th className="text-left py-2.5 px-4 font-medium">قيمة النقل</th>
                    <th className="text-right py-2.5 px-4 font-medium">الحالة</th>
                    <th className="text-center py-2.5 px-4 font-medium">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleStockTransfers.map((tr) => {
                    const fromB = state.branches.find((b) => b.id === tr.fromBranchId)?.name;
                    const toB = state.branches.find((b) => b.id === tr.toBranchId)?.name;
                    const val = resolveStockTransferValue(tr);
                    const trCur = tr.currency || symbol;
                    const canReceive =
                      tr.status === 'pending' &&
                      (currentUser.role === 'admin' || currentUser.branchId === tr.toBranchId);
                    const canCancel = tr.status === 'pending' && currentUser.role !== 'junior';
                    return (
                      <tr
                        key={tr.id}
                        className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                          highlightedTransferId === tr.id
                            ? 'bg-brand-50/80 dark:bg-brand-950/30 ring-1 ring-inset ring-brand-500'
                            : ''
                        }`}
                      >
                        <td className="py-2.5 px-4 font-mono">{tr.transferNumber}</td>
                        <td className="py-2.5 px-4 num text-slate-500">{tr.date}</td>
                        <td className="py-2.5 px-4">{fromB}</td>
                        <td className="py-2.5 px-4">{toB}</td>
                        <td className="py-2.5 px-4 font-medium">{tr.itemName}</td>
                        <td className="py-2.5 px-4 text-left num font-semibold">
                          {tr.quantity} {tr.unit}
                        </td>
                        <td className="py-2.5 px-4 text-left num font-semibold text-sky-700 dark:text-sky-300">
                          {formatMoney(val.totalValue, trCur)}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          {tr.status === 'pending' && (
                            <span className="text-amber-700 dark:text-amber-400 font-medium">
                              بانتظار الاستلام
                            </span>
                          )}
                          {tr.status === 'received' && (
                            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                              تم الاستلام ({tr.receivedByName})
                            </span>
                          )}
                          {tr.status === 'cancelled' && (
                            <span className="text-slate-400">ملغي</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="flex items-center justify-center gap-2">
                            {canReceive && (
                              <button
                                type="button"
                                onClick={() => {
                                  const res = receiveStockTransfer(tr.id);
                                  if (!res.ok && res.error) pushToast('error', res.error);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded cursor-pointer whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>تأكيد الاستلام</span>
                              </button>
                            )}
                            {canCancel && (
                              <button
                                type="button"
                                aria-label={`إلغاء ${tr.transferNumber}`}
                                onClick={() => {
                                  const res = cancelStockTransfer(tr.id);
                                  if (!res.ok && res.error) pushToast('error', res.error);
                                }}
                                className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                              >
                                <XCircle className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {tab === 'requests' && (
        <div className="space-y-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setReqError('');
              const pickedReqItem = reqSourceItems.find((i) => i.id === reqItemId);
              const effReqUnit = pickedReqItem ? reqUnitName || pickedReqItem.unit : '';
              const exReq = pickedReqItem?.extraUnits?.find((u) => u.unitName === effReqUnit);
              const reqPf =
                pickedReqItem && effReqUnit !== pickedReqItem.unit && exReq && exReq.packFactor > 0
                  ? exReq.packFactor
                  : 1;
              const rawReqQty = Number(reqQty) || 0;
              const baseReqQty = roundMoney(rawReqQty * reqPf);
              const unitNote =
                pickedReqItem && reqPf > 1
                  ? `[${rawReqQty} ${effReqUnit} = ${baseReqQty} ${pickedReqItem.unit}]`
                  : '';
              const res = createStockRequest({
                fromBranchId: reqFromBranchId,
                fromWarehouseId: reqFromWhId,
                toBranchId: workingBranchId,
                itemId: reqItemId,
                requestedQty: baseReqQty,
                notes: [reqNotes.trim(), unitNote].filter(Boolean).join(' '),
              });
              if (!res.ok) {
                setReqError(res.error || 'تعذّر إرسال طلب البضاعة.');
                return;
              }
              setReqItemId('');
              setReqUnitName('');
              setReqQty('1');
              setReqNotes('');
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
                إنشاء طلب تزويد بضاعة إلى فرع: {workingBranchName}
              </h2>
              <span className="text-xs text-slate-500">
                يُرسل الطلب للفرع المصدر للموافقة والشحن، مع توثيق المستلم وأي عجز للإدارة
              </span>
            </div>

            {(() => {
              const pickedReqItem = reqSourceItems.find((i) => i.id === reqItemId);
              const effReqUnit = pickedReqItem ? reqUnitName || pickedReqItem.unit : '';
              const exReq = pickedReqItem?.extraUnits?.find((u) => u.unitName === effReqUnit);
              const reqPf =
                pickedReqItem && effReqUnit !== pickedReqItem.unit && exReq && exReq.packFactor > 0
                  ? exReq.packFactor
                  : 1;
              const baseReqQty = roundMoney((Number(reqQty) || 0) * reqPf);
              return (
                <div className="space-y-2">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    <div className="md:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        الفرع المطلوب منه
                      </label>
                      <select
                        value={reqFromBranchId}
                        onChange={(e) => setReqFromBranchId(e.target.value)}
                        className="w-full h-10 px-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl"
                      >
                        {otherBranches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        مخزن المصدر
                      </label>
                      <select
                        value={reqFromWhId}
                        onChange={(e) => setReqFromWhId(e.target.value)}
                        className="w-full h-10 px-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl"
                      >
                        {reqSourceWarehouses.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <AutocompleteSelect
                      id="stock-request-item"
                      label="الصنف المطلوب"
                      placeholder="ابحث باسم المبيد في الفرع المصدر..."
                      options={reqSourceItems.map((i) => ({
                        id: i.id,
                        label: i.name,
                        sublabel: `${i.code} · ${i.unit}`,
                        rightText: `المتاح: ${getItemWarehouseStock(i, reqFromWhId)}`,
                        rightTone: getItemWarehouseStock(i, reqFromWhId) > 0 ? 'success' : 'danger',
                      }))}
                      value={reqItemId}
                      onChange={(id) => {
                        setReqItemId(id);
                        const next = reqSourceItems.find((i) => i.id === id);
                        setReqUnitName(next?.unit || '');
                      }}
                      required
                      className="md:col-span-3"
                    />
                    <div className="md:col-span-2">
                      <label htmlFor="stock-request-unit" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                        الوحدة
                      </label>
                      <select
                        id="stock-request-unit"
                        data-testid="stock-request-unit-select"
                        disabled={!pickedReqItem}
                        value={effReqUnit}
                        onChange={(e) => setReqUnitName(e.target.value)}
                        className="w-full h-10 px-2 text-xs font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl disabled:opacity-60"
                      >
                        {!pickedReqItem ? (
                          <option value="">اختر صنفاً</option>
                        ) : (
                          <>
                            <option value={pickedReqItem.unit}>{pickedReqItem.unit}</option>
                            {(pickedReqItem.extraUnits || []).map((u) => (
                              <option key={u.id || u.unitName} value={u.unitName}>
                                {u.unitName} (×{u.packFactor})
                              </option>
                            ))}
                          </>
                        )}
                      </select>
                    </div>
                    <div className="md:col-span-1">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                        الكمية
                      </label>
                      <input
                        type="number"
                        min="0.1"
                        step="any"
                        value={reqQty}
                        onChange={(e) => setReqQty(e.target.value)}
                        className="w-full h-10 px-2 text-sm num font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <button
                        type="submit"
                        data-testid="submit-stock-request-btn"
                        className="w-full h-10 inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>إرسال الطلب</span>
                      </button>
                    </div>
                  </div>
                  {pickedReqItem && reqPf > 1 && (
                    <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                      الكمية الأساسية المطلوبة: <strong className="num">{baseReqQty} {pickedReqItem.unit}</strong> (معامل التحويل ×{reqPf})
                    </div>
                  )}
                </div>
              );
            })()}

            <input
              type="text"
              value={reqNotes}
              onChange={(e) => setReqNotes(e.target.value)}
              placeholder="ملاحظات للفرع المرسل (اختياري)..."
              className="w-full h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
            />

            {reqError && (
              <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {reqError}
              </div>
            )}
          </form>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-display font-bold">
                سجل طلبات البضاعة بين الفروع ({visibleStockRequests.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-3 font-medium">رقم الطلب</th>
                    <th className="text-right py-2.5 px-3 font-medium">التاريخ</th>
                    <th className="text-right py-2.5 px-3 font-medium">من فرع (المرسل)</th>
                    <th className="text-right py-2.5 px-3 font-medium">إلى فرع (الطالب)</th>
                    <th className="text-right py-2.5 px-3 font-medium">الصنف</th>
                    <th className="text-left py-2.5 px-3 font-medium">الكمية (مطلوب / مرسل / مستلم)</th>
                    <th className="text-right py-2.5 px-3 font-medium">الحالة والتفاصيل</th>
                    <th className="text-center py-2.5 px-3 font-medium">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleStockRequests.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400">
                        لا توجد طلبات بضاعة مسجلة بين الفروع حتى الآن.
                      </td>
                    </tr>
                  ) : (
                    visibleStockRequests.map((rq) => {
                      const fromB = state.branches.find((b) => b.id === rq.fromBranchId)?.name || rq.fromBranchId;
                      const toB = state.branches.find((b) => b.id === rq.toBranchId)?.name || rq.toBranchId;
                      const canRespond =
                        rq.status === 'pending_target' &&
                        (currentUser.role === 'admin' || currentUser.branchId === rq.fromBranchId);
                      const canReceive =
                        rq.status === 'dispatched' &&
                        (currentUser.role === 'admin' || currentUser.branchId === rq.toBranchId);
                      const canAdminShortage =
                        rq.status === 'partial_shortage_pending' &&
                        (currentUser.role === 'admin' ||
                          hasBranchPermission(currentUser, rq.fromBranchId, 'canApproveTransferShortage') ||
                          hasBranchPermission(currentUser, rq.toBranchId, 'canApproveTransferShortage'));
                      return (
                        <tr
                          key={rq.id}
                          className={
                            highlightedTransferId === rq.id
                              ? 'bg-brand-50/80 dark:bg-brand-950/30 ring-1 ring-inset ring-brand-500'
                              : ''
                          }
                        >
                          <td className="py-2.5 px-3 font-mono font-bold">{rq.requestNumber}</td>
                          <td className="py-2.5 px-3 num text-slate-500">{rq.date}</td>
                          <td className="py-2.5 px-3">{fromB}</td>
                          <td className="py-2.5 px-3 font-medium">{toB}</td>
                          <td className="py-2.5 px-3 font-semibold">{rq.itemName}</td>
                          <td className="py-2.5 px-3 text-left num">
                            <span className="font-bold">{rq.requestedQty}</span>
                            {rq.dispatchedQty !== undefined && ` / مرسل: ${rq.dispatchedQty}`}
                            {rq.receivedQty !== undefined && ` / مستلم: ${rq.receivedQty}`}
                            {(rq.shortageQty || 0) > 0 && (
                              <span className="block text-[10px] text-red-600 font-bold">
                                عجز: {rq.shortageQty} {rq.unit}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            {rq.status === 'pending_target' && (
                              <span className="text-amber-700 dark:text-amber-400 font-semibold">
                                بانتظار موافقة الفرع المرسل
                              </span>
                            )}
                            {rq.status === 'dispatched' && (
                              <span className="text-sky-700 dark:text-sky-400 font-semibold">
                                تم الشحن ({rq.dispatchedByName}) — بانتظار الاستلام
                              </span>
                            )}
                            {rq.status === 'rejected_by_target' && (
                              <span className="text-red-700 dark:text-red-400 font-semibold">
                                مرفوض: {rq.rejectionReason}
                              </span>
                            )}
                            {rq.status === 'received_full' && (
                              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                مستلم بالكامل ({rq.receiverName})
                              </span>
                            )}
                            {rq.status === 'partial_shortage_pending' && (
                              <div className="text-red-700 dark:text-red-400 font-semibold flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                <span>عجز معلق للمرسل والإدارة ({rq.receiverName})</span>
                              </div>
                            )}
                            {rq.status === 'shortage_approved' && (
                              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                تمت تسوية العجز (معتمد)
                              </span>
                            )}
                            {rq.status === 'shortage_rejected' && (
                              <span className="text-red-700 dark:text-red-400 font-semibold">
                                تم رفض العجز ({rq.adminShortageNotes || rq.senderShortageDecision})
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex flex-wrap items-center justify-center gap-1.5">
                              {canRespond && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDispatchModal({
                                        requestId: rq.id,
                                        requestNumber: rq.requestNumber,
                                        itemName: rq.itemName,
                                        requestedQty: rq.requestedQty,
                                        dispatchedQty: String(rq.requestedQty),
                                      })
                                    }
                                    className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
                                  >
                                    موافقة وصرف
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setRejectModal({
                                        requestId: rq.id,
                                        requestNumber: rq.requestNumber,
                                        reason: '',
                                      })
                                    }
                                    className="px-2 py-1 rounded bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer"
                                  >
                                    رفض
                                  </button>
                                </>
                              )}
                              {canReceive && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReceiptModal({
                                      requestId: rq.id,
                                      requestNumber: rq.requestNumber,
                                      itemName: rq.itemName,
                                      dispatchedQty: rq.dispatchedQty ?? rq.requestedQty,
                                      receiverName: currentUser.fullName,
                                      receivedQty: String(rq.dispatchedQty ?? rq.requestedQty),
                                      shortageNote: '',
                                    })
                                  }
                                  className="px-2 py-1 rounded bg-brand-600 hover:bg-brand-700 text-white font-semibold cursor-pointer"
                                >
                                  تأكيد الاستلام
                                </button>
                              )}
                              {canAdminShortage && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setShortageModal({
                                      requestId: rq.id,
                                      requestNumber: rq.requestNumber,
                                      shortageQty: rq.shortageQty || 0,
                                      senderDecision: rq.senderShortageDecision || 'تأكيد نقص الشحنة عند التسليم',
                                      adminNotes: '',
                                    })
                                  }
                                  className="px-2 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer"
                                >
                                  قرار العجز
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Dispatch Modal */}
          {dispatchModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const res = respondToStockRequest({
                    requestId: dispatchModal.requestId,
                    action: 'dispatch',
                    dispatchedQty: Number(dispatchModal.dispatchedQty),
                  });
                  if (!res.ok) {
                    pushToast('error', res.error || 'تعذّر الصرف');
                    return;
                  }
                  setDispatchModal(null);
                }}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-5 space-y-4 text-xs"
              >
                <h3 className="text-sm font-display font-bold">
                  صرف وشحن طلب البضاعة {dispatchModal.requestNumber}
                </h3>
                <p className="text-slate-600 dark:text-slate-400">
                  الصنف: <strong>{dispatchModal.itemName}</strong> (الكمية المطلوبة: {dispatchModal.requestedQty})
                </p>
                <div>
                  <label className="block font-medium mb-1">الكمية المرسلة فعلياً *</label>
                  <input
                    type="number"
                    min="0.1"
                    step="any"
                    required
                    value={dispatchModal.dispatchedQty}
                    onChange={(e) => setDispatchModal({ ...dispatchModal, dispatchedQty: e.target.value })}
                    className="w-full h-9 px-3 num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setDispatchModal(null)}
                    className="h-9 px-4 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    className="h-9 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg cursor-pointer"
                  >
                    تأكيد الصرف والشحن
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Reject Modal */}
          {rejectModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const res = respondToStockRequest({
                    requestId: rejectModal.requestId,
                    action: 'reject',
                    rejectionReason: rejectModal.reason,
                  });
                  if (!res.ok) {
                    pushToast('error', res.error || 'تعذّر الرفض');
                    return;
                  }
                  setRejectModal(null);
                }}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-5 space-y-4 text-xs"
              >
                <h3 className="text-sm font-display font-bold text-red-700">
                  رفض طلب البضاعة {rejectModal.requestNumber}
                </h3>
                <div>
                  <label className="block font-medium mb-1">سبب الرفض (إجباري) *</label>
                  <input
                    type="text"
                    required
                    value={rejectModal.reason}
                    onChange={(e) => setRejectModal({ ...rejectModal, reason: e.target.value })}
                    placeholder="مثال: الكمية غير متوفرة حالياً بالمخزن..."
                    className="w-full h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setRejectModal(null)}
                    className="h-9 px-4 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    className="h-9 px-4 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg cursor-pointer"
                  >
                    تأكيد الرفض
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Receipt Confirmation Modal */}
          {receiptModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const res = confirmStockRequestReceipt({
                    requestId: receiptModal.requestId,
                    receiverName: receiptModal.receiverName,
                    receivedQty: Number(receiptModal.receivedQty),
                    shortageNote: receiptModal.shortageNote,
                  });
                  if (!res.ok) {
                    pushToast('error', res.error || 'تعذّر تأكيد الاستلام');
                    return;
                  }
                  setReceiptModal(null);
                }}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-5 space-y-3 text-xs"
              >
                <h3 className="text-sm font-display font-bold">
                  تأكيد استلام بضاعة للطلب {receiptModal.requestNumber}
                </h3>
                <p className="text-slate-600 dark:text-slate-400">
                  الصنف: <strong>{receiptModal.itemName}</strong> · المرسل: <strong>{receiptModal.dispatchedQty}</strong>
                </p>
                <div>
                  <label className="block font-medium mb-1">اسم الموظف المستلم *</label>
                  <input
                    type="text"
                    required
                    value={receiptModal.receiverName}
                    onChange={(e) => setReceiptModal({ ...receiptModal, receiverName: e.target.value })}
                    className="w-full h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">الكمية المستلمة فعلياً *</label>
                  <input
                    type="number"
                    min="0"
                    max={receiptModal.dispatchedQty}
                    step="any"
                    required
                    value={receiptModal.receivedQty}
                    onChange={(e) => setReceiptModal({ ...receiptModal, receivedQty: e.target.value })}
                    className="w-full h-9 px-3 num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                {Number(receiptModal.receivedQty) < receiptModal.dispatchedQty && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 space-y-1.5">
                    <div className="font-bold">
                      ⚠️ يوجد عجز قدره {receiptModal.dispatchedQty - Number(receiptModal.receivedQty)} — سيُرسل تنبيه للمرسل والادمن
                    </div>
                    <input
                      type="text"
                      value={receiptModal.shortageNote}
                      onChange={(e) => setReceiptModal({ ...receiptModal, shortageNote: e.target.value })}
                      placeholder="تفاصيل سبب العجز أو النقص عند الجرد..."
                      className="w-full h-8 px-2.5 bg-white border border-amber-300 rounded"
                    />
                  </div>
                )}
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setReceiptModal(null)}
                    className="h-9 px-4 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    className="h-9 px-4 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
                  >
                    اعتماد الاستلام
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Shortage Resolution Modal (Admin) */}
          {shortageModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-5 space-y-3 text-xs">
                <h3 className="text-sm font-display font-bold text-red-700">
                  تسوية عجز الطلب {shortageModal.requestNumber} ({shortageModal.shortageQty})
                </h3>
                <div>
                  <label className="block font-medium mb-1">قرار / إفادة الفرع المرسل *</label>
                  <input
                    type="text"
                    value={shortageModal.senderDecision}
                    onChange={(e) => setShortageModal({ ...shortageModal, senderDecision: e.target.value })}
                    className="w-full h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">ملاحظات وقرار الإدارة النهائي</label>
                  <input
                    type="text"
                    value={shortageModal.adminNotes}
                    onChange={(e) => setShortageModal({ ...shortageModal, adminNotes: e.target.value })}
                    placeholder="اعتماد العجز أو تحميله على المسؤول..."
                    className="w-full h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShortageModal(null)}
                    className="h-9 px-3 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const res = decideStockRequestShortage({
                        requestId: shortageModal.requestId,
                        senderDecision: shortageModal.senderDecision,
                        adminDecision: 'reject',
                        adminNotes: shortageModal.adminNotes,
                      });
                      if (!res.ok) pushToast('error', res.error || 'تعذر التنفيذ');
                      else setShortageModal(null);
                    }}
                    className="h-9 px-3 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg cursor-pointer"
                  >
                    رفض العجز
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const res = decideStockRequestShortage({
                        requestId: shortageModal.requestId,
                        senderDecision: shortageModal.senderDecision,
                        adminDecision: 'approve',
                        adminNotes: shortageModal.adminNotes,
                      });
                      if (!res.ok) pushToast('error', res.error || 'تعذر التنفيذ');
                      else setShortageModal(null);
                    }}
                    className="h-9 px-3 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg cursor-pointer"
                  >
                    اعتماد العجز
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'cash' && (
        <div className="space-y-5">
          <form
            onSubmit={handleCashTransferSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
                أمر تحويل نقدي بين الفروع (cash_transfers) من: {workingBranchName}
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  الصندوق المصدر
                </label>
                <select
                  value={fromCashboxId}
                  onChange={(e) => setFromCashboxId(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {sourceCashboxes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({formatMoney(c.balance, symbol)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  الفرع المستلم
                </label>
                <select
                  value={cashToBranchId}
                  onChange={(e) => setCashToBranchId(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {otherBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  الصندوق المستلم
                </label>
                <select
                  value={toCashboxId}
                  onChange={(e) => setToCashboxId(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {destCashboxes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  التاريخ
                </label>
                <input
                  type="date"
                  value={cashDate}
                  onChange={(e) => setCashDate(e.target.value)}
                  className="w-full h-10 px-3 text-sm num bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  المبلغ المحوّل
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={cashAmount}
                  onChange={(e) => setCashAmount(e.target.value)}
                  placeholder="0"
                  className="w-full h-10 px-3 text-sm num bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  العملة
                </label>
                <select
                  value={cashCurrency}
                  onChange={(e) => setCashCurrency(e.target.value)}
                  className="w-full h-10 px-2 text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value={symbol}>{symbol}</option>
                  {symbol !== 'USD' && <option value="USD">USD</option>}
                  {symbol !== 'SAR' && <option value="SAR">SAR</option>}
                </select>
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  ملاحظات الحوالة النقدية
                </label>
                <input
                  type="text"
                  value={cashNotes}
                  onChange={(e) => setCashNotes(e.target.value)}
                  placeholder="تغذية صندوق الفرع / تسليم نقد..."
                  className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="md:col-span-3 flex items-center h-10">
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requireCashApproval}
                    onChange={(e) => setRequireCashApproval(e.target.checked)}
                    className="accent-emerald-600"
                  />
                  <span>إنشاء طلب اعتماد إداري (branch_approvals)</span>
                </label>
              </div>
              <div className="md:col-span-2">
                <button
                  type="submit"
                  data-testid="submit-cash-transfer-btn"
                  className="w-full h-10 inline-flex items-center justify-center gap-1.5 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Banknote className="w-4 h-4" />
                  <span>ترحيل التحويل</span>
                </button>
              </div>
            </div>

            {cashError && (
              <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {cashError}
              </div>
            )}
          </form>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-display font-bold">
                سجل التحويلات النقدية بين الفروع ({visibleCashTransfers.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium">رقم السند</th>
                    <th className="text-right py-2.5 px-4 font-medium">التاريخ</th>
                    <th className="text-right py-2.5 px-4 font-medium">من فرع</th>
                    <th className="text-right py-2.5 px-4 font-medium">إلى فرع</th>
                    <th className="text-left py-2.5 px-4 font-medium">المبلغ</th>
                    <th className="text-right py-2.5 px-4 font-medium">الحالة</th>
                    <th className="text-center py-2.5 px-4 font-medium">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleCashTransfers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        لا توجد تحويلات نقدية مسجلة بين الفروع بعد.
                      </td>
                    </tr>
                  ) : (
                    visibleCashTransfers.map((ct) => {
                      const fromB = state.branches.find((b) => b.id === ct.fromBranchId)?.name;
                      const toB = state.branches.find((b) => b.id === ct.toBranchId)?.name;
                      const canReceive =
                        ct.status === 'pending' &&
                        (currentUser.role === 'admin' || currentUser.branchId === ct.toBranchId);
                      const canCancel = ct.status === 'pending' && currentUser.role !== 'junior';
                      return (
                        <tr
                          key={ct.id}
                          className={
                            highlightedTransferId === ct.id
                              ? 'bg-brand-50/80 dark:bg-brand-950/30 ring-1 ring-inset ring-brand-500'
                              : ''
                          }
                        >
                          <td className="py-2.5 px-4 font-mono">{ct.transferNumber}</td>
                          <td className="py-2.5 px-4 num text-slate-500">{ct.date}</td>
                          <td className="py-2.5 px-4">{fromB}</td>
                          <td className="py-2.5 px-4">{toB}</td>
                          <td className="py-2.5 px-4 text-left num font-bold text-brand-700 dark:text-emerald-400">
                            {formatMoney(ct.amount, symbol)}
                          </td>
                          <td className="py-2.5 px-4">
                            {ct.status === 'pending' && (
                              <span className="text-amber-700 dark:text-amber-400 font-semibold">بانتظار الاستلام</span>
                            )}
                            {ct.status === 'received' && (
                              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                مستلم ({ct.receivedByName})
                              </span>
                            )}
                            {ct.status === 'cancelled' && <span className="text-slate-400">ملغي</span>}
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="flex items-center justify-center gap-2">
                              {canReceive && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const res = receiveCashTransfer(ct.id);
                                    if (!res.ok && res.error) pushToast('error', res.error);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>اعتماد الاستلام</span>
                                </button>
                              )}
                              {canCancel && (
                                <button
                                  type="button"
                                  aria-label={`إلغاء ${ct.transferNumber}`}
                                  onClick={() => {
                                    const res = cancelCashTransfer(ct.id);
                                    if (!res.ok && res.error) pushToast('error', res.error);
                                  }}
                                  className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                                >
                                  <XCircle className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'reconciliations' && (
        <div className="space-y-5 text-xs">
          {/* Row 1: Reconcile Transfer + Daily Shift Closing */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <form
              onSubmit={handleReconcileSubmit}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-brand-600" />
                <h2 className="text-sm font-display font-bold">
                  تسوية التحويلات بين الفروع (transfer_reconciliations)
                </h2>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-medium mb-1">نوع التحويل</label>
                  <select
                    value={recKind}
                    onChange={(e) => {
                      setRecKind(e.target.value as 'cash' | 'stock');
                      setRecTransferId('');
                    }}
                    className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="cash">تحويل نقدي (cash_transfers)</option>
                    <option value="stock">تحويل مخزني (stock_transfers)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">رقم عملية التحويل *</label>
                  <select
                    required
                    value={recTransferId}
                    onChange={(e) => setRecTransferId(e.target.value)}
                    className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">— اختر العملية —</option>
                    {recKind === 'cash'
                      ? (state.cashTransfers || []).map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.transferNumber} · {formatMoney(t.amount, symbol)}
                          </option>
                        ))
                      : state.stockTransfers.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.transferNumber} · {t.itemName} ({t.quantity})
                          </option>
                        ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-medium mb-1">القيمة/الكمية المستلمة فعلياً *</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={recActualVal}
                    onChange={(e) => setRecActualVal(e.target.value)}
                    className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">ملاحظات التسوية</label>
                  <input
                    type="text"
                    value={recNotes}
                    onChange={(e) => setRecNotes(e.target.value)}
                    placeholder="تفسير أي فرق..."
                    className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
              {recError && <div className="text-red-600 font-semibold">{recError}</div>}
              <button
                type="submit"
                data-testid="submit-reconcile-btn"
                className="erp-btn-save w-full h-9 font-bold cursor-pointer"
              >
                اعتماد التسوية ومطابقة الفروقات
              </button>
            </form>

            {/* Daily Shift Closing */}
            <form
              onSubmit={handleShiftCloseSubmit}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-600" />
                <h2 className="text-sm font-display font-bold">
                  إقفال الوردية اليومية (daily_shift_closings)
                </h2>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-medium mb-1">الصندوق *</label>
                  <select
                    required
                    value={shiftCashboxId}
                    onChange={(e) => setShiftCashboxId(e.target.value)}
                    className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    {sourceCashboxes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} (الدفتري: {formatMoney(c.balance, symbol)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">الجرد النقدي الفعلي *</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={shiftActualCash}
                    onChange={(e) => setShiftActualCash(e.target.value)}
                    className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
              <input
                type="text"
                value={shiftNotes}
                onChange={(e) => setShiftNotes(e.target.value)}
                placeholder="ملاحظات إغلاق الوردية..."
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              {shiftError && <div className="text-red-600 font-semibold">{shiftError}</div>}
              <button
                type="submit"
                data-testid="submit-shift-closing-btn"
                className="w-full h-9 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-brand-600 dark:hover:bg-brand-700 text-white font-bold cursor-pointer"
              >
                ترحيل إقفال الوردية للجدول السحابي
              </button>
            </form>
          </div>

          {/* Branch Approvals Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-brand-600" />
              <h3 className="text-sm font-display font-bold">
                طلبات واعتمادات الفروع (branch_approvals · {(state.branchApprovals || []).length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium">رقم الطلب</th>
                    <th className="text-right py-2.5 px-4 font-medium">النوع</th>
                    <th className="text-right py-2.5 px-4 font-medium">الملخص</th>
                    <th className="text-right py-2.5 px-4 font-medium">مقدم الطلب</th>
                    <th className="text-right py-2.5 px-4 font-medium">الحالة</th>
                    <th className="text-center py-2.5 px-4 font-medium">قرار الإدارة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(state.branchApprovals || []).length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-400">
                        لا توجد طلبات اعتماد معلقة أو منجزة.
                      </td>
                    </tr>
                  ) : (
                    (state.branchApprovals || []).map((ap) => {
                      const canDecideApproval =
                        ap.status === 'pending' &&
                        (currentUser.role === 'admin' ||
                          (ap.requestType === 'expense_limit'
                            ? hasBranchPermission(currentUser, ap.branchId, 'canApproveBranchExpenseOverflow')
                            : ap.requestType === 'stock_transfer'
                              ? hasBranchPermission(currentUser, ap.branchId, 'canApproveTransferShortage') || currentUser.role === 'branch_manager'
                              : currentUser.role === 'branch_manager'));
                      return (
                      <tr key={ap.id}>
                        <td className="py-1.5 px-3 font-mono">{ap.requestNumber}</td>
                        <td className="py-1.5 px-3 font-mono">{ap.requestType}</td>
                        <td className="py-1.5 px-3">{ap.summary}</td>
                        <td className="py-1.5 px-3">{ap.requestedByName}</td>
                        <td className="py-1.5 px-3">
                          {ap.status === 'pending' && <span className="text-amber-600 font-bold">بانتظار القرار</span>}
                          {ap.status === 'approved' && (
                            <span className="text-emerald-700 font-bold">معتمد ({ap.decidedByName})</span>
                          )}
                          {ap.status === 'rejected' && (
                            <span className="text-red-600 font-bold">مرفوض ({ap.decidedByName})</span>
                          )}
                        </td>
                        <td className="py-1.5 px-3">
                          {canDecideApproval ? (
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  const res = decideBranchApproval({ approvalId: ap.id, decision: 'approved' });
                                  if (!res.ok && res.error) pushToast('error', res.error);
                                }}
                                className="px-2 py-1 rounded bg-emerald-600 text-white font-semibold cursor-pointer"
                              >
                                موافقة
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const res = decideBranchApproval({ approvalId: ap.id, decision: 'rejected' });
                                  if (!res.ok && res.error) pushToast('error', res.error);
                                }}
                                className="px-2 py-1 rounded bg-red-600 text-white font-semibold cursor-pointer"
                              >
                                رفض
                              </button>
                            </div>
                          ) : (
                            <span className="text-slate-400 text-center block">—</span>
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

          {/* Reconciliations & Shift Closings Ledgers */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-bold">
                سجل تسويات التحويل ({(state.transferReconciliations || []).length})
              </div>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60">
                  <tr>
                    <th className="text-right py-2 px-3">رقم التسوية</th>
                    <th className="text-right py-2 px-3">التحويل</th>
                    <th className="text-left py-2 px-3">المتوقع</th>
                    <th className="text-left py-2 px-3">الفعلي</th>
                    <th className="text-left py-2 px-3">الفرق</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(state.transferReconciliations || []).map((r) => (
                    <tr
                      key={r.id}
                      className={
                        highlightedTransferId === r.id
                          ? 'bg-brand-50/80 dark:bg-brand-950/30 ring-1 ring-inset ring-brand-500'
                          : ''
                      }
                    >
                      <td className="py-2 px-3 font-mono">{r.reconciliationNumber}</td>
                      <td className="py-2 px-3 font-mono">{r.transferNumber}</td>
                      <td className="py-2 px-3 text-left num">{r.expectedValue}</td>
                      <td className="py-2 px-3 text-left num">{r.actualValue}</td>
                      <td
                        className={`py-2 px-3 text-left num font-bold ${
                          r.discrepancy === 0 ? 'text-emerald-600' : 'text-red-600'
                        }`}
                      >
                        {r.discrepancy}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-bold">
                سجل إقفال الورديات اليومية ({(state.dailyShiftClosings || []).length})
              </div>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60">
                  <tr>
                    <th className="text-right py-2 px-3">الرقم</th>
                    <th className="text-right py-2 px-3">التاريخ</th>
                    <th className="text-left py-2 px-3">المتوقع</th>
                    <th className="text-left py-2 px-3">الفعلي</th>
                    <th className="text-left py-2 px-3">الفارق</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(state.dailyShiftClosings || []).map((sc) => (
                    <tr key={sc.id}>
                      <td className="py-2 px-3 font-mono">{sc.shiftNumber}</td>
                      <td className="py-2 px-3 num">{sc.date}</td>
                      <td className="py-2 px-3 text-left num">{formatMoney(sc.expectedCash, symbol)}</td>
                      <td className="py-2 px-3 text-left num">{formatMoney(sc.actualCash, symbol)}</td>
                      <td
                        className={`py-2 px-3 text-left num font-bold ${
                          sc.variance === 0 ? 'text-emerald-600' : 'text-red-600'
                        }`}
                      >
                        {formatMoney(sc.variance, symbol)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'customer' && (
        /* Customer Account Transfer Tab */
        <div className="space-y-5">
          <form
            onSubmit={handleCustomerTransferSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
          >
            <h2 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
              نقل حساب عميل بالكامل من {workingBranchName}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <AutocompleteSelect
                id="transfer-customer-select"
                label="العميل"
                placeholder="ابحث باسم العميل..."
                options={state.customers
                  .filter((c) => c.branchId === workingBranchId)
                  .map((c) => ({
                    id: c.id,
                    label: c.name,
                    sublabel: `${c.code} · ${c.phone}`,
                    rightText: formatMoney(c.balance, symbol),
                  }))}
                value={cusId}
                onChange={setCusId}
                required
              />
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  الفرع الجديد
                </label>
                <select
                  value={cusToBranchId}
                  onChange={(e) => setCusToBranchId(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {otherBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  المنطقة في الفرع الجديد
                </label>
                <select
                  value={cusToRegionId}
                  onChange={(e) => setCusToRegionId(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {destRegions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <input
                type="text"
                value={cusNotes}
                onChange={(e) => setCusNotes(e.target.value)}
                placeholder="سبب نقل حساب العميل..."
                className="flex-1 min-w-[220px] h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 h-10 px-5 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                <UserCheck className="w-4 h-4" />
                <span>نقل حساب العميل</span>
              </button>
            </div>
            {cusError && (
              <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {cusError}
              </div>
            )}
          </form>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-display font-bold">
                سجل نقل حسابات العملاء ({state.customerTransfers.length})
              </h3>
            </div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-right py-2.5 px-4 font-medium">الرقم</th>
                  <th className="text-right py-2.5 px-4 font-medium">التاريخ</th>
                  <th className="text-right py-2.5 px-4 font-medium">العميل</th>
                  <th className="text-right py-2.5 px-4 font-medium">من فرع</th>
                  <th className="text-right py-2.5 px-4 font-medium">إلى فرع</th>
                  <th className="text-left py-2.5 px-4 font-medium">الرصيد المنقول</th>
                  <th className="text-right py-2.5 px-4 font-medium">الحالة</th>
                  <th className="text-center py-2.5 px-4 font-medium">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {state.customerTransfers.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-400">
                      لا توجد عمليات نقل عملاء مسجلة بعد.
                    </td>
                  </tr>
                ) : (
                  state.customerTransfers.map((ct) => {
                    const effStatus = ct.status ?? 'received';
                    const canReceive =
                      effStatus === 'pending' &&
                      (currentUser.role === 'admin' || currentUser.branchId === ct.toBranchId);
                    const canCancel =
                      effStatus !== 'cancelled' &&
                      currentUser.role !== 'junior' &&
                      (effStatus === 'pending' || currentUser.role === 'admin');
                    return (
                      <tr key={ct.id}>
                        <td className="py-2.5 px-4 font-mono">{ct.transferNumber}</td>
                        <td className="py-2.5 px-4 num">{ct.date}</td>
                        <td className="py-2.5 px-4 font-medium">{ct.customerName}</td>
                        <td className="py-2.5 px-4">
                          {state.branches.find((b) => b.id === ct.fromBranchId)?.name}
                        </td>
                        <td className="py-2.5 px-4">
                          {state.branches.find((b) => b.id === ct.toBranchId)?.name}
                        </td>
                        <td className="py-2.5 px-4 text-left num font-semibold">
                          {formatMoney(ct.transferredBalance, ct.currency || symbol)}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          {effStatus === 'pending' && (
                            <span className="text-amber-700 dark:text-amber-400 font-semibold">قيد الانتظار</span>
                          )}
                          {effStatus === 'received' && (
                            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                              معتمد{ct.receivedByName ? ` (${ct.receivedByName})` : ''}
                            </span>
                          )}
                          {effStatus === 'cancelled' && (
                            <span className="text-slate-400">ملغى</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="flex items-center justify-center gap-2">
                            {canReceive && (
                              <button
                                type="button"
                                onClick={() => {
                                  const res = receiveCustomerTransfer(ct.id);
                                  if (!res.ok && res.error) pushToast('error', res.error);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded cursor-pointer whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>تأكيد الاستلام</span>
                              </button>
                            )}
                            {canCancel && (
                              <button
                                type="button"
                                title={effStatus === 'received' ? 'إلغاء وعكس جاري الفروع' : 'إلغاء الطلب'}
                                onClick={() => {
                                  const res = cancelCustomerTransfer(ct.id);
                                  if (!res.ok && res.error) pushToast('error', res.error);
                                }}
                                className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                              >
                                <XCircle className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
