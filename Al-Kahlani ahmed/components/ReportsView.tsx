import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpLeft,
  BarChart3,
  CalendarClock,
  Columns3,
  Download,
  Eye,
  FileSpreadsheet,
  Landmark,
  Lock,
  MapPin,
  MessageCircle,
  Phone,
  Printer,
  Scale,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { CustomerFollowUpModal } from './CustomerFollowUpModal';
import {
  exportToCsv,
  formatMoney,
  getInvoiceTypeLabel,
  getItemTotalStock,
  getRoleLabel,
  getVoucherTypeLabel,
  scopeByBranch,
} from '../utils/rules';
import { AutocompleteSelect } from './ui/AutocompleteSelect';
import { matchesSmartQuery } from '../utils/searchUtils';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import { getBranchPrintHeader } from '../utils/erpHelpers';
import {
  filterCustomersForUser,
  filterInvoicesForUser,
  filterVouchersForUser,
  getEffectiveBranchAssignment,
  hasBranchPermission,
} from '../utils/rbacNumbering';
import {
  computeBalanceSheet,
  computeIncomeStatement,
  computeInvoiceLevelArAging,
  computeTrialBalance,
} from '../utils/journalEngine';
import {
  REPORT_CATEGORY_GROUPS,
  UNIFIED_REPORT_CATALOG,
  buildCustomerGroupTotalsReport,
  buildItemGroupTotalsReport,
  buildScopedCustomerStatement,
  buildScopedSupplierStatement,
  buildSupplierGroupTotalsReport,
  type ReportCategoryId,
} from '../utils/reportBuilders';
import {
  buildOverdueCustomersRangeReport,
  computeBranchCollectionRanking,
} from '../utils/alertsOversightEngine';
import {
  buildSingleItemTraceReport,
  formatInventoryStockUnit,
} from '../utils/inventoryUnitsService';
import {
  WORKER_EXPENSE_CATEGORY_ID,
  computeDailyExpenseCapForStatus,
  computeMonthlyAttendanceSummary,
  getAttendanceStatusLabelAr,
  getOverdrawStatusLabelAr,
  getResolvedWorkSchedule,
} from '../utils/attendanceExpenseStocktake';
import { resolveWorkerExpensesAccount } from '../utils/journalEngine';
import { buildDailyMovementReport } from '../utils/dailyMovementEngine';
import {
  ReportColumnCustomizerModal,
  loadReportPrintPrefs,
  type ReportColumnSpec,
  type ReportPrintPrefs,
} from './ui/ReportColumnCustomizerModal';
import { formatEnglishDateTime } from '../utils/dateFilterHelpers';
import { DocumentDrillDownModal, type DrillDownTarget } from './ui/DocumentDrillDownModal';

type ReportKey =
  | 'daily_movement'
  | 'daily_sales'
  | 'top_items_customers'
  | 'customer_statement'
  | 'supplier_statement'
  | 'group_balances_summary'
  | 'customer_aging'
  | 'overdue_customers_range'
  | 'region_customers'
  | 'inventory_valuation'
  | 'single_item_trace'
  | 'expiry_alert'
  | 'stocktake_variance'
  | 'invoices_vouchers_overview'
  | 'income_statement'
  | 'cashbox_statement'
  | 'trial_balance'
  | 'balance_sheet'
  | 'payroll_attendance'
  | 'worker_expenses_attendance'
  | 'branch_collection_performance'
  | 'transfers'
  | 'branch_comparison'
  | 'audit_log_report';

type ReportCategory = 'all' | ReportCategoryId;

const REPORT_CATEGORIES: Array<{ id: ReportCategory; label: string }> = [
  { id: 'all', label: `كل التقارير (${UNIFIED_REPORT_CATALOG.length})` },
  ...REPORT_CATEGORY_GROUPS,
];

const REPORT_LIST: Array<{ id: ReportKey; label: string; category: ReportCategoryId; keywords: string }> =
  UNIFIED_REPORT_CATALOG.map((r, idx) => ({
    id: r.id as ReportKey,
    label: `${idx + 1}. ${r.label}`,
    category: r.category,
    keywords: r.keywords,
  }));

export function ReportsView() {
  const { state, currentUser, activeBranchId, todayIso, deepLink, clearDeepLink, jumpToRecord } = useStore();
  const [report, setReport] = useState<ReportKey>('daily_movement');
  const [reportCategory, setReportCategory] = useState<ReportCategory>('all');
  const [reportDepth, setReportDepth] = useState<'detailed' | 'summary' | 'items'>('detailed');
  const [includeCashInvoices, setIncludeCashInvoices] = useState<boolean>(false);
  const [drillDownTarget, setDrillDownTarget] = useState<DrillDownTarget | null>(null);
  const [dmOpType, setDmOpType] = useState<string>('all');
  const [dmCurrency, setDmCurrency] = useState<string>('all');
  const [dmUser, setDmUser] = useState<string>('all');
  const [fromDate, setFromDate] = useState(todayIso);

  useEffect(() => {
    if (reportDepth === 'items' && report !== 'customer_statement' && report !== 'supplier_statement') {
      setReportDepth('detailed');
    }
  }, [report, reportDepth]);

  useEffect(() => {
    if (!deepLink || deepLink.nav !== 'reports') return;
    if (deepLink.branchId && currentUser?.role === 'admin') {
      setReportBranchFilter(deepLink.branchId);
    }
    if (deepLink.tab === 'audit' || deepLink.tab === 'audit_log_report') {
      setReport('audit_log_report');
      clearDeepLink();
    } else if (deepLink.tab === 'customer_statement') {
      setReport('customer_statement');
      if (deepLink.recordId) {
        setSelectedCustomerId(deepLink.recordId);
        setFilterCustomerId(deepLink.recordId);
      }
      clearDeepLink();
    } else if (deepLink.tab === 'supplier_statement') {
      setReport('supplier_statement');
      if (deepLink.recordId) setSelectedSupplierId(deepLink.recordId);
      clearDeepLink();
    } else if (deepLink.tab === 'single_item_trace' || deepLink.tab === 'item_statement') {
      setReport('single_item_trace');
      if (deepLink.recordId) setSelectedTraceItemId(deepLink.recordId);
      clearDeepLink();
    } else if (deepLink.tab === 'cashbox_statement') {
      setReport('cashbox_statement');
      if (deepLink.recordId) setSelectedCashboxId(deepLink.recordId);
      clearDeepLink();
    } else if (deepLink.tab === 'worker_expenses_attendance') {
      setReport('worker_expenses_attendance');
      if (deepLink.recordId) {
        setWorkerReportMode('single_employee');
        setWorkerReportEmpId(deepLink.recordId);
      }
      clearDeepLink();
    } else if (deepLink.tab && UNIFIED_REPORT_CATALOG.some((r) => r.id === deepLink.tab)) {
      setReport(deepLink.tab as ReportKey);
      clearDeepLink();
    } else if (deepLink.branchId) {
      clearDeepLink();
    }
  }, [deepLink, clearDeepLink, currentUser?.role]);
  const [stmtFollowUp, setStmtFollowUp] = useState<'message' | 'promise' | null>(null);
  const [followUpTarget, setFollowUpTarget] = useState<{
    id: string;
    name: string;
    phone: string;
    branchId: string;
    balance: number;
    overdueAmount?: number;
    daysOverdue?: number;
    responsibleUserId?: string;
    mode: 'message' | 'promise';
  } | null>(null);
  const [toDate, setToDate] = useState(todayIso);
  const [reportBranchFilter, setReportBranchFilter] = useState<string>('follow');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [filterCustomerId, setFilterCustomerId] = useState('');
  const [selectedCashboxId, setSelectedCashboxId] = useState('all');
  const [selectedTraceItemId, setSelectedTraceItemId] = useState('');
  const [overdueMinDays, setOverdueMinDays] = useState('30');
  const [overdueMaxDays, setOverdueMaxDays] = useState('');
  const [regionTabMode, setRegionTabMode] = useState<'regions' | 'suspended'>('regions');
  const [groupSummaryMode, setGroupSummaryMode] = useState<'customers' | 'items' | 'suppliers'>('customers');
  const [expandedGroupKeys, setExpandedGroupKeys] = useState<Record<string, boolean>>({});
  const [auditSearch, setAuditSearch] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState<
    'all' | 'sessions' | 'login_failed' | 'create' | 'update' | 'delete' | 'override'
  >('all');
  const [overviewSearch, setOverviewSearch] = useState('');
  const [overviewGroupByBranch, setOverviewGroupByBranch] = useState(false);
  const [overviewEntityFilter, setOverviewEntityFilter] = useState<
    'all' | 'invoices' | 'vouchers' | 'customers' | 'items' | 'employees'
  >('all');
  const [workerReportMode, setWorkerReportMode] = useState<'branch_total' | 'all_branches' | 'single_employee'>('branch_total');
  const [workerReportMonth, setWorkerReportMonth] = useState<string>(todayIso.slice(0, 7));
  const [workerReportEmpId, setWorkerReportEmpId] = useState<string>('');
  const [customizerOpen, setCustomizerOpen] = useState(false);

  const defaultReportColumns = useMemo<ReportColumnSpec[]>(
    () => [
      { id: 'date', label: 'التاريخ', visible: true, width: 'sm' },
      { id: 'doc', label: 'رقم المستند', visible: true, width: 'sm' },
      { id: 'desc', label: 'البيان / الوصف', visible: true, width: 'lg' },
      { id: 'branch', label: 'الفرع / المخزن', visible: true, width: 'md' },
      { id: 'debit', label: 'مدين / وارد', visible: true, width: 'md' },
      { id: 'credit', label: 'دائن / صادر', visible: true, width: 'md' },
      { id: 'balance', label: 'الرصيد / الصافي', visible: true, width: 'md' },
    ],
    []
  );
  const [reportPrintPrefs, setReportPrintPrefs] = useState<ReportPrintPrefs>(() => {
    const loaded = loadReportPrintPrefs(report, defaultReportColumns);
    const defaultPaper = state.settings.defaultPrintPaper;
    const normalizedPaper =
      defaultPaper === 'a4_half_top' || defaultPaper === 'a4_duplicate'
        ? 'a4'
        : defaultPaper || loaded.paper;
    return {
      ...loaded,
      paper: normalizedPaper,
      fontScale: state.settings.printFontScale || loaded.fontScale,
    };
  });
  useEffect(() => {
    const loaded = loadReportPrintPrefs(report, defaultReportColumns);
    setReportPrintPrefs(loaded);
  }, [report, defaultReportColumns]);

  const effectiveBranchId =
    currentUser?.role === 'admin'
      ? reportBranchFilter === 'follow'
        ? activeBranchId
        : reportBranchFilter
      : currentUser?.branchId || activeBranchId;

  const symbol = state.settings.currencySymbol;
  const activeBranchObj = useMemo(
    () =>
      effectiveBranchId !== 'all'
        ? state.branches.find((b) => b.id === effectiveBranchId)
        : currentUser
          ? state.branches.find((b) => b.id === currentUser.branchId)
          : undefined,
    [state.branches, effectiveBranchId, currentUser]
  );
  const printHeader = useMemo(
    () => getBranchPrintHeader(activeBranchObj, state.settings, DEFAULT_BRAND_LOGO),
    [activeBranchObj, state.settings]
  );
  const canExportReports = currentUser
    ? hasBranchPermission(currentUser, effectiveBranchId, 'canExportReports')
    : false;
  const canViewAuditLog = currentUser
    ? hasBranchPermission(
        currentUser,
        effectiveBranchId === 'all' ? currentUser.branchId : effectiveBranchId,
        'canViewBranchAuditLog'
      )
    : false;
  const isAdminOrAllBranches = Boolean(
    currentUser && (currentUser.role === 'admin' || currentUser.permissions?.canViewAllBranches)
  );
  const canViewBranchCollectionRanking = currentUser
    ? isAdminOrAllBranches &&
      (currentUser.role === 'admin' ||
        hasBranchPermission(
          currentUser,
          effectiveBranchId === 'all' ? currentUser.branchId : effectiveBranchId,
          'canViewBranchCollectionRanking'
        ))
    : false;
  const canViewOverdueCustomerAlerts = currentUser
    ? currentUser.role === 'admin' ||
      hasBranchPermission(
        currentUser,
        effectiveBranchId === 'all' ? currentUser.branchId : effectiveBranchId,
        'canViewOverdueCustomerAlerts'
      )
    : false;
  const canViewCostPrice = currentUser
    ? Boolean(
        currentUser.role === 'admin' ||
          getEffectiveBranchAssignment(currentUser, effectiveBranchId).canViewCostPrice
      )
    : false;

  const scopedCustomers = useMemo(() => {
    if (!currentUser) return [];
    const branchKey = currentUser.role === 'admin' ? effectiveBranchId : currentUser.branchId;
    const byBranch =
      branchKey === 'all'
        ? state.customers
        : state.customers.filter(
            (c) => c.branchId === branchKey || (c.sharedBranchIds || []).includes(branchKey)
          );
    return filterCustomersForUser(byBranch, currentUser);
  }, [state.customers, effectiveBranchId, currentUser]);
  const scopedInvoices = useMemo(
    () =>
      currentUser
        ? filterInvoicesForUser(
            scopeByBranch(state.invoices, effectiveBranchId, currentUser.role, currentUser.branchId),
            state.customers,
            currentUser
          )
        : [],
    [state.invoices, state.customers, effectiveBranchId, currentUser]
  );
  const scopedVouchers = useMemo(
    () =>
      currentUser
        ? filterVouchersForUser(
            scopeByBranch(state.vouchers, effectiveBranchId, currentUser.role, currentUser.branchId),
            state.customers,
            currentUser
          )
        : [],
    [state.vouchers, state.customers, effectiveBranchId, currentUser]
  );
  const scopedItems = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.items, effectiveBranchId, currentUser.role, currentUser.branchId)
        : [],
    [state.items, effectiveBranchId, currentUser]
  );
  const scopedCashboxes = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.cashboxes, effectiveBranchId, currentUser.role, currentUser.branchId)
        : [],
    [state.cashboxes, effectiveBranchId, currentUser]
  );
  const scopedRegions = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.regions, effectiveBranchId, currentUser.role, currentUser.branchId)
        : [],
    [state.regions, effectiveBranchId, currentUser]
  );
  const scopedAuditLogs = useMemo(() => {
    if (!currentUser) return [];
    const base = scopeByBranch(
      state.auditLogs,
      effectiveBranchId,
      currentUser.role,
      currentUser.branchId,
      currentUser.role === 'admin'
    );
    const linkedCustomer = filterCustomerId
      ? state.customers.find((c) => c.id === filterCustomerId)
      : undefined;
    const customerFiltered = linkedCustomer
      ? base.filter(
          (a) =>
            a.entityId === linkedCustomer.id ||
            (a.newValue ?? '').includes(linkedCustomer.name) ||
            (a.oldValue ?? '').includes(linkedCustomer.name) ||
            a.entityLabel.includes(linkedCustomer.name)
        )
      : base;
    const actionFiltered = customerFiltered.filter((a) => {
      if (auditActionFilter === 'all') return true;
      if (auditActionFilter === 'sessions') return a.action === 'login' || a.action === 'logout' || a.action === 'login_failed';
      return a.action === auditActionFilter;
    });
    const q = auditSearch.trim();
    if (!q) return actionFiltered;
    return actionFiltered.filter((a) =>
      matchesSmartQuery([a.userName, a.entityType, a.entityLabel, a.oldValue, a.newValue, a.action], q)
    );
  }, [state.auditLogs, state.customers, effectiveBranchId, currentUser, auditSearch, auditActionFilter, filterCustomerId]);

  const auditStats = useMemo(() => {
    const base = currentUser
      ? scopeByBranch(state.auditLogs, effectiveBranchId, currentUser.role, currentUser.branchId, currentUser.role === 'admin')
      : [];
    return {
      total: base.length,
      sessions: base.filter((a) => a.action === 'login' || a.action === 'logout').length,
      failed: base.filter((a) => a.action === 'login_failed').length,
      updates: base.filter((a) => a.action === 'update' || a.action === 'override').length,
      deletes: base.filter((a) => a.action === 'delete').length,
    };
  }, [state.auditLogs, effectiveBranchId, currentUser]);

  const effectiveCustomer =
    scopedCustomers.find((c) => c.id === selectedCustomerId) ?? scopedCustomers[0] ?? null;

  const customerStmt = useMemo(() => {
    if (!effectiveCustomer) return null;
    return buildScopedCustomerStatement({
      customer: effectiveCustomer,
      invoices: state.invoices,
      vouchers: state.vouchers,
      journalEntries: state.journalEntries || [],
      branches: state.branches,
      scopeBranchId: currentUser?.role === 'admin' ? effectiveBranchId : currentUser?.branchId || effectiveBranchId,
      symbol,
      fromDate,
      toDate,
      detailed: reportDepth === 'detailed',
      includeCashInvoices,
    });
  }, [
    effectiveCustomer,
    state.invoices,
    state.vouchers,
    state.journalEntries,
    state.branches,
    currentUser,
    effectiveBranchId,
    symbol,
    fromDate,
    toDate,
    reportDepth,
    includeCashInvoices,
  ]);

  const branchCollectionRankingRows = useMemo(
    () => {
      if (!currentUser) return [];
      const allowedBranches = isAdminOrAllBranches
        ? state.branches
        : state.branches.filter((b) => b.id === currentUser.branchId);
      return computeBranchCollectionRanking({
        branches: allowedBranches,
        customers: state.customers,
        invoices: state.invoices,
        vouchers: state.vouchers,
        todayIso,
        graceDays: state.settings.defaultGraceAlertDays || 30,
        fromDate,
        toDate,
      });
    },
    [state.branches, state.customers, state.invoices, state.vouchers, todayIso, state.settings.defaultGraceAlertDays, fromDate, toDate, currentUser, isAdminOrAllBranches]
  );

  const scopedSuppliers = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.suppliers, effectiveBranchId, currentUser.role, currentUser.branchId)
        : [],
    [state.suppliers, effectiveBranchId, currentUser]
  );

  const effectiveSupplier =
    scopedSuppliers.find((s) => s.id === selectedSupplierId) ?? scopedSuppliers[0] ?? null;

  const supplierStmt = useMemo(() => {
    if (!effectiveSupplier) return null;
    return buildScopedSupplierStatement({
      supplier: effectiveSupplier,
      invoices: state.invoices,
      vouchers: state.vouchers,
      branches: state.branches,
      scopeBranchId:
        currentUser?.role === 'admin'
          ? effectiveBranchId
          : currentUser?.branchId || effectiveBranchId,
      symbol,
      fromDate,
      toDate,
      detailed: reportDepth === 'detailed',
      includeCashInvoices,
    });
  }, [
    effectiveSupplier,
    state.invoices,
    state.vouchers,
    state.branches,
    currentUser,
    effectiveBranchId,
    symbol,
    fromDate,
    toDate,
    reportDepth,
    includeCashInvoices,
  ]);

  const customerGroupTotalsData = useMemo(
    () =>
      buildCustomerGroupTotalsReport({
        customers: scopedCustomers,
        customerGroups: state.customerGroups || [],
        invoices: scopedInvoices,
        vouchers: scopedVouchers,
        fromDate,
        toDate,
      }),
    [scopedCustomers, state.customerGroups, scopedInvoices, scopedVouchers, fromDate, toDate]
  );

  const itemGroupTotalsData = useMemo(
    () => buildItemGroupTotalsReport(scopedItems),
    [scopedItems]
  );

  const supplierGroupTotalsData = useMemo(
    () =>
      buildSupplierGroupTotalsReport({
        suppliers: scopedSuppliers,
        invoices: scopedInvoices,
        vouchers: scopedVouchers,
        fromDate,
        toDate,
      }),
    [scopedSuppliers, scopedInvoices, scopedVouchers, fromDate, toDate]
  );

  const scopedStockTransfers = useMemo(() => {
    if (!currentUser) return [];
    const targetBranch = currentUser.role === 'admin' ? effectiveBranchId : currentUser.branchId;
    return state.stockTransfers.filter((t) => {
      if (targetBranch !== 'all' && t.fromBranchId !== targetBranch && t.toBranchId !== targetBranch) {
        return false;
      }
      if (fromDate && t.date < fromDate) return false;
      if (toDate && t.date > toDate) return false;
      return true;
    });
  }, [state.stockTransfers, currentUser, effectiveBranchId, fromDate, toDate]);

  const overdueCustomersRangeRows = useMemo(
    () =>
      buildOverdueCustomersRangeReport({
        customers: scopedCustomers,
        branches: state.branches,
        invoices: state.invoices,
        vouchers: state.vouchers,
        journalEntries: state.journalEntries || [],
        todayIso,
        minDaysOverdue: Math.max(0, Number(overdueMinDays) || 0),
        maxDaysOverdue: overdueMaxDays.trim() ? Math.max(0, Number(overdueMaxDays)) : null,
        branchId: currentUser?.role === 'admin' ? effectiveBranchId : currentUser?.branchId || effectiveBranchId,
        defaultGraceDays: state.settings.defaultGraceAlertDays || 30,
      }),
    [
      scopedCustomers,
      state.branches,
      state.invoices,
      state.vouchers,
      state.journalEntries,
      state.settings.defaultGraceAlertDays,
      todayIso,
      overdueMinDays,
      overdueMaxDays,
      currentUser,
      effectiveBranchId,
    ]
  );

  const effectiveTraceItem =
    scopedItems.find((i) => i.id === selectedTraceItemId) ?? scopedItems[0] ?? null;

  const singleItemTraceData = useMemo(() => {
    if (!effectiveTraceItem) return null;
    return buildSingleItemTraceReport({
      item: effectiveTraceItem,
      invoices: state.invoices,
      warehouseEntries: state.warehouseEntries || [],
      stockTransfers: state.stockTransfers || [],
      branches: state.branches,
      fromDate,
      toDate,
      branchId: currentUser?.role === 'admin' ? effectiveBranchId : currentUser?.branchId || effectiveBranchId,
    });
  }, [
    effectiveTraceItem,
    state.invoices,
    state.warehouseEntries,
    state.stockTransfers,
    state.branches,
    fromDate,
    toDate,
    currentUser,
    effectiveBranchId,
  ]);

  const regionRows = useMemo(() => {
    return scopedRegions.map((reg) => {
      const regInvoices = scopedInvoices.filter(
        (i) =>
          i.type === 'sale' &&
          i.regionId === reg.id &&
          i.date >= fromDate &&
          i.date <= toDate &&
          (!filterCustomerId || i.partyId === filterCustomerId)
      );
      const sales = regInvoices.reduce((s, i) => s + i.netTotal, 0);
      const cost = regInvoices.reduce((s, i) => s + i.totalCost, 0);
      const profit = sales - cost;
      const debt = scopedCustomers
        .filter((c) => c.regionId === reg.id && (!filterCustomerId || c.id === filterCustomerId))
        .reduce((s, c) => s + c.balance, 0);
      return { reg, count: regInvoices.length, sales, cost, profit, debt };
    });
  }, [scopedRegions, scopedInvoices, scopedCustomers, fromDate, toDate, filterCustomerId]);

  const periodInvoices = useMemo(
    () =>
      scopedInvoices.filter(
        (i) =>
          i.date >= fromDate &&
          i.date <= toDate &&
          (!filterCustomerId || i.partyId === filterCustomerId)
      ),
    [scopedInvoices, fromDate, toDate, filterCustomerId]
  );
  const periodVouchers = useMemo(
    () =>
      scopedVouchers.filter(
        (v) =>
          v.date >= fromDate &&
          v.date <= toDate &&
          (!filterCustomerId || v.partyId === filterCustomerId)
      ),
    [scopedVouchers, fromDate, toDate, filterCustomerId]
  );

  const topItemsAndCustomers = useMemo(() => {
    const itemStats = new Map<string, { itemName: string; unit: string; qty: number; revenue: number }>();
    const custStats = new Map<string, { customerName: string; count: number; total: number }>();
    for (const inv of periodInvoices) {
      if (inv.type !== 'sale') continue;
      const cKey = inv.partyId || 'cash';
      const prevC = custStats.get(cKey) || { customerName: inv.partyName || 'عميل نقدي', count: 0, total: 0 };
      prevC.count += 1;
      prevC.total += inv.netTotal;
      custStats.set(cKey, prevC);

      for (const ln of inv.lines) {
        const prevI = itemStats.get(ln.itemId) || { itemName: ln.itemName, unit: ln.unit, qty: 0, revenue: 0 };
        prevI.qty += ln.quantityInBaseUnit || ln.quantity;
        prevI.revenue += ln.lineTotal;
        itemStats.set(ln.itemId, prevI);
      }
    }
    return {
      topItems: Array.from(itemStats.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 20),
      topCustomers: Array.from(custStats.values()).sort((a, b) => b.total - a.total).slice(0, 20),
    };
  }, [periodInvoices]);

  const cashboxTx = useMemo(() => {
    return periodVouchers.filter((v) =>
      selectedCashboxId === 'all' ? true : v.cashboxId === selectedCashboxId
    );
  }, [periodVouchers, selectedCashboxId]);

  const employeeRows = useMemo(() => {
    if (!currentUser) return [];
    const visibleUsers = state.users.filter((u) =>
      currentUser.role !== 'admin'
        ? u.branchId === currentUser.branchId
        : effectiveBranchId === 'all' || u.branchId === effectiveBranchId
    );
    return visibleUsers.map((u) => {
      const userSales = periodInvoices.filter(
        (i) => i.type === 'sale' && i.createdByUserId === u.id
      );
      const userReturns = periodInvoices.filter(
        (i) => i.type === 'sale_return' && i.createdByUserId === u.id
      );
      const userReceipts = periodVouchers.filter(
        (v) => v.direction === 'in' && v.createdByUserId === u.id
      );
      const userVouchersCount = periodVouchers.filter((v) => v.createdByUserId === u.id).length;
      const overridesCount = userSales.reduce(
        (cnt, inv) => cnt + inv.lines.filter((ln) => ln.overrideApplied).length,
        0
      );
      const salesTotal = userSales.reduce((s, i) => s + i.netTotal, 0);
      const returnsTotal = userReturns.reduce((s, i) => s + i.netTotal, 0);
      const collectionsTotal = userReceipts.reduce((s, v) => s + v.amount, 0);
      const branchName = state.branches.find((b) => b.id === u.branchId)?.name ?? '—';
      return {
        user: u,
        branchName,
        salesCount: userSales.length,
        salesTotal,
        returnsTotal,
        netSales: salesTotal - returnsTotal,
        vouchersCount: userVouchersCount,
        collectionsTotal,
        overridesCount,
      };
    });
  }, [state.users, state.branches, periodInvoices, periodVouchers, currentUser, effectiveBranchId]);

  const overviewData = useMemo(() => {
    const q = overviewSearch.trim();
    const branchNameById = new Map(state.branches.map((b) => [b.id, b.name]));
    const invoices = periodInvoices.filter((inv) =>
      !q
        ? true
        : matchesSmartQuery(
            [
              inv.invoiceNumber,
              inv.partyName,
              inv.createdByName,
              getInvoiceTypeLabel(inv.type),
              branchNameById.get(inv.branchId),
              inv.notes,
            ],
            q
          )
    );
    const vouchers = periodVouchers.filter((v) =>
      !q
        ? true
        : matchesSmartQuery(
            [
              v.voucherNumber,
              v.partyName,
              v.createdByName,
              getVoucherTypeLabel(v.type),
              branchNameById.get(v.branchId),
              v.notes,
            ],
            q
          )
    );
    const customers = scopedCustomers.filter((c) =>
      !q ? true : matchesSmartQuery([c.code, c.name, c.phone, branchNameById.get(c.branchId)], q)
    );
    const items = scopedItems.filter((it) =>
      !q ? true : matchesSmartQuery([it.code, it.name, it.itemType, it.barcode, branchNameById.get(it.branchId)], q)
    );
    const employees = (currentUser
      ? state.users.filter((u) =>
          currentUser.role !== 'admin'
            ? u.branchId === currentUser.branchId
            : effectiveBranchId === 'all' || u.branchId === effectiveBranchId
        )
      : []
    ).filter((u) =>
      !q ? true : matchesSmartQuery([u.fullName, u.username, u.employeeNumber, getRoleLabel(u.role), branchNameById.get(u.branchId)], q)
    );
    return { invoices, vouchers, customers, items, employees, branchNameById };
  }, [
    overviewSearch,
    state.branches,
    state.users,
    periodInvoices,
    periodVouchers,
    scopedCustomers,
    scopedItems,
    currentUser,
    effectiveBranchId,
  ]);

  const trialBalanceData = useMemo(
    () =>
      computeTrialBalance({
        accounts: state.accounts,
        entries: state.journalEntries || [],
        branchId: effectiveBranchId,
        fromDate,
        toDate,
      }),
    [state.accounts, state.journalEntries, effectiveBranchId, fromDate, toDate]
  );

  const incomeStatementData = useMemo(
    () =>
      computeIncomeStatement({
        entries: state.journalEntries || [],
        accounts: state.accounts,
        invoices: state.invoices,
        vouchers: state.vouchers,
        branchId: effectiveBranchId,
        fromDate,
        toDate,
      }),
    [state.journalEntries, state.accounts, state.invoices, state.vouchers, effectiveBranchId, fromDate, toDate]
  );

  const balanceSheetData = useMemo(
    () =>
      computeBalanceSheet({
        state,
        branchId: effectiveBranchId,
        asOfDate: toDate,
      }),
    [state, effectiveBranchId, toDate]
  );

  const arAgingData = useMemo(
    () =>
      computeInvoiceLevelArAging({
        customers: filterCustomerId
          ? scopedCustomers.filter((c) => c.id === filterCustomerId)
          : scopedCustomers,
        invoices: scopedInvoices,
        vouchers: scopedVouchers,
        journalEntries: state.journalEntries || [],
        asOfDate: toDate,
        defaultGraceDays: state.settings.defaultGraceAlertDays || 30,
      }),
    [
      scopedCustomers,
      filterCustomerId,
      scopedInvoices,
      scopedVouchers,
      state.journalEntries,
      state.settings.defaultGraceAlertDays,
      toDate,
    ]
  );

  const suspendedCustomersList = useMemo(() => {
    const branchNameMap = new Map(state.branches.map((b) => [b.id, b.name]));
    return scopedCustomers
      .filter((c) => Boolean(c.isSuspended))
      .map((c) => ({
        customer: c,
        branchName: branchNameMap.get(c.branchId) ?? '—',
      }))
      .sort((a, b) => (b.customer.suspendedAt || '').localeCompare(a.customer.suspendedAt || ''));
  }, [scopedCustomers, state.branches]);

  const dailyMovementReport = useMemo(
    () =>
      buildDailyMovementReport({
        branches: state.branches,
        cashboxes: state.cashboxes,
        invoices: state.invoices,
        vouchers: state.vouchers,
        cashTransfers: state.cashTransfers || [],
        fromDate,
        toDate,
        branchId: currentUser?.role !== 'admin' ? currentUser?.branchId || 'all' : effectiveBranchId,
        defaultCurrency: state.settings.currency || 'YER',
      }),
    [
      state.branches,
      state.cashboxes,
      state.invoices,
      state.vouchers,
      state.cashTransfers,
      fromDate,
      toDate,
      effectiveBranchId,
      currentUser?.role,
      currentUser?.branchId,
      state.settings.currency,
    ]
  );

  const dailyOperationsData = useMemo(() => {
    const branchNameMap = new Map(state.branches.map((b) => [b.id, b.name]));
    const branchAllowed = (brId: string) =>
      currentUser?.role !== 'admin'
        ? brId === currentUser?.branchId
        : effectiveBranchId === 'all' || brId === effectiveBranchId;

    const transfersInRange = state.stockTransfers.filter(
      (t) =>
        (branchAllowed(t.fromBranchId) || branchAllowed(t.toBranchId)) &&
        t.date >= fromDate &&
        t.date <= toDate
    );
    const requestsInRange = (state.stockRequests || []).filter(
      (r) =>
        (branchAllowed(r.fromBranchId) || branchAllowed(r.toBranchId)) &&
        r.date >= fromDate &&
        r.date <= toDate
    );
    const attendanceInRange = (state.attendanceRecords || []).filter(
      (a) => branchAllowed(a.branchId) && a.date >= fromDate && a.date <= toDate
    );

    const feed: Array<{
      id: string;
      date: string;
      kind: string;
      ref: string;
      branchName: string;
      detail: string;
      amountText: string;
      userName: string;
    }> = [];

    for (const inv of periodInvoices) {
      feed.push({
        id: `inv-${inv.id}`,
        date: inv.date,
        kind: getInvoiceTypeLabel(inv.type),
        ref: inv.invoiceNumber,
        branchName: branchNameMap.get(inv.branchId) ?? '—',
        detail: `${inv.partyName || 'نقدي'} (${inv.lines.length} أصناف)`,
        amountText: formatMoney(inv.netTotal, symbol),
        userName: inv.createdByName,
      });
    }
    for (const v of periodVouchers) {
      feed.push({
        id: `vou-${v.id}`,
        date: v.date,
        kind: getVoucherTypeLabel(v.type),
        ref: v.voucherNumber,
        branchName: branchNameMap.get(v.branchId) ?? '—',
        detail: v.partyName ? `${v.partyName} — ${v.notes}` : v.notes || '—',
        amountText: formatMoney(v.amount, symbol),
        userName: v.createdByName,
      });
    }
    for (const tr of transfersInRange) {
      feed.push({
        id: `tr-${tr.id}`,
        date: tr.date,
        kind: 'تحويل مخزني',
        ref: tr.transferNumber,
        branchName: `${branchNameMap.get(tr.fromBranchId) ?? '—'} ← ${branchNameMap.get(tr.toBranchId) ?? '—'}`,
        detail: `${tr.itemName} (${tr.quantity})`,
        amountText: tr.status,
        userName: tr.createdByName,
      });
    }
    for (const rq of requestsInRange) {
      feed.push({
        id: `rq-${rq.id}`,
        date: rq.date,
        kind: 'طلب بضاعة بين الفروع',
        ref: rq.requestNumber,
        branchName: `${branchNameMap.get(rq.toBranchId) ?? '—'} ← ${branchNameMap.get(rq.fromBranchId) ?? '—'}`,
        detail: `${rq.itemName} (مطلوب: ${rq.requestedQty})`,
        amountText: rq.status,
        userName: rq.requestedByName,
      });
    }
    for (const att of attendanceInRange) {
      const emp = (state.employees || []).find((e) => e.id === att.employeeId);
      feed.push({
        id: `att-${att.id}`,
        date: att.date,
        kind: 'تحضير موظف',
        ref: att.date,
        branchName: branchNameMap.get(att.branchId) ?? '—',
        detail: `${emp?.fullName || 'موظف'} — ${att.status}`,
        amountText:
          att.lateMinutes > 0
            ? `تأخير ${Math.round((att.lateMinutes / 60) * 10) / 10} س`
            : 'منضبط',
        userName: att.recordedByName,
      });
    }

    feed.sort((a, b) => b.date.localeCompare(a.date));

    return {
      invoicesCount: periodInvoices.length,
      vouchersCount: periodVouchers.length,
      transfersCount: transfersInRange.length,
      requestsCount: requestsInRange.length,
      attendanceCount: attendanceInRange.length,
      feed,
    };
  }, [
    state.branches,
    state.stockTransfers,
    state.stockRequests,
    state.attendanceRecords,
    state.employees,
    periodInvoices,
    periodVouchers,
    currentUser,
    effectiveBranchId,
    fromDate,
    toDate,
    symbol,
  ]);

  const unitDisplayMode = state.settings.unitDisplayMode || 'hierarchy';

  const workerExpenseReport = useMemo(() => {
    const isAdmin = currentUser?.role === 'admin';
    const penaltyRate = state.settings.hourlyDelayPenalty ?? 500;
    const allEmployees = state.employees || [];
    const attendanceRecords = state.attendanceRecords || [];
    const holidays = state.holidays || [];
    const branchNameMap = new Map(state.branches.map((b) => [b.id, b.name]));
    const cashboxNameMap = new Map(state.cashboxes.map((c) => [c.id, c.name]));

    const buildSummaryForEmp = (emp: (typeof allEmployees)[number]) => {
      const br = state.branches.find((b) => b.id === emp.branchId) ?? null;
      const sched = getResolvedWorkSchedule(state.settings, br, emp);
      return computeMonthlyAttendanceSummary({
        employee: emp,
        monthIso: workerReportMonth,
        records: attendanceRecords,
        holidays,
        schedule: sched,
        todayIso,
        hourlyDelayPenalty: penaltyRate,
        employeeVouchers: state.vouchers,
      });
    };

    const branchEmployees = allEmployees.filter((emp) =>
      effectiveBranchId === 'all' && isAdmin
        ? true
        : emp.branchId === (isAdmin ? effectiveBranchId : currentUser?.branchId)
    );
    const branchSummaries = branchEmployees.map((emp) => ({
      emp,
      branchName: branchNameMap.get(emp.branchId) ?? '—',
      summary: buildSummaryForEmp(emp),
    }));

    const branchTotals = branchSummaries.reduce(
      (acc, row) => {
        const s = row.summary;
        acc.presentDays += s.presentDays;
        acc.halfDays += s.halfDays;
        acc.absentDays += s.absentDays;
        acc.lateMinutes += s.lateMinutes;
        acc.delayPenalty += s.delayPenaltyAmount;
        acc.absenceAndHalf += s.absenceDeductionAmount + s.halfDayDeductionAmount;
        acc.paidWorkerExpense += s.paidWorkerExpenseFromCashbox;
        acc.approvedOverdraw += s.approvedCompanyOverdrawTotal;
        acc.rejectedOrPendingOverdraw += s.rejectedSalaryOverdrawTotal + s.pendingOverdrawTotal;
        acc.netPayable += s.netPayableBalance;
        return acc;
      },
      {
        presentDays: 0,
        halfDays: 0,
        absentDays: 0,
        lateMinutes: 0,
        delayPenalty: 0,
        absenceAndHalf: 0,
        paidWorkerExpense: 0,
        approvedOverdraw: 0,
        rejectedOrPendingOverdraw: 0,
        netPayable: 0,
      }
    );

    const allBranchRows = isAdmin
      ? state.branches.map((br) => {
          const emps = allEmployees.filter((e) => e.branchId === br.id);
          const sums = emps.map((e) => buildSummaryForEmp(e));
          return {
            branchId: br.id,
            branchName: br.name,
            employeeCount: emps.length,
            paidWorkerExpense: sums.reduce((s, r) => s + r.paidWorkerExpenseFromCashbox, 0),
            approvedOverdraw: sums.reduce((s, r) => s + r.approvedCompanyOverdrawTotal, 0),
            rejectedOrPendingOverdraw: sums.reduce(
              (s, r) => s + r.rejectedSalaryOverdrawTotal + r.pendingOverdrawTotal,
              0
            ),
            absentDays: sums.reduce((s, r) => s + r.absentDays, 0),
            halfDays: sums.reduce((s, r) => s + r.halfDays, 0),
            totalSalaryDeductions: sums.reduce(
              (s, r) =>
                s +
                r.delayPenaltyAmount +
                r.halfDayDeductionAmount +
                r.absenceDeductionAmount +
                r.excessDailyExpenseDeduction,
              0
            ),
          };
        })
      : [];

    const selectedEmpRow =
      branchSummaries.find((r) => r.emp.id === workerReportEmpId) || branchSummaries[0] || null;

    const selectedEmpDailyRows = selectedEmpRow
      ? (() => {
          const { emp, summary } = selectedEmpRow;
          const empVouchers = state.vouchers.filter(
            (v) =>
              v.partyId === emp.id &&
              v.date.startsWith(workerReportMonth) &&
              (v.expenseCategoryId === WORKER_EXPENSE_CATEGORY_ID ||
                v.expenseCategoryName === 'خرجيات عمال' ||
                v.type === 'general_expense')
          );
          const daysSet = new Set<string>();
          for (const rec of summary.records) daysSet.add(rec.date);
          for (const v of empVouchers) daysSet.add(v.date);
          const days = Array.from(daysSet).sort((a, b) => a.localeCompare(b));
          const dailyWorkingRate = emp.baseSalary / 30;
          return days.map((dateStr) => {
            const rec = summary.records.find((r) => r.date === dateStr);
            const dayWorkerVouchers = empVouchers.filter(
              (v) =>
                v.date === dateStr &&
                (v.expenseCategoryId === WORKER_EXPENSE_CATEGORY_ID ||
                  v.expenseCategoryName === 'خرجيات عمال')
            );
            const paidAmount = dayWorkerVouchers.reduce((s, v) => s + v.amount, 0);
            const cashboxNames = Array.from(
              new Set(dayWorkerVouchers.map((v) => cashboxNameMap.get(v.cashboxId) || 'صندوق'))
            ).join('، ');
            const cap =
              rec?.dailyExpenseCapAmount ??
              computeDailyExpenseCapForStatus(
                emp.dailyExpenseAllowance ?? 0,
                rec?.status || 'absent'
              );
            const overdrawAmount =
              rec?.dailyExpenseOverdrawAmount ?? Math.max(0, paidAmount - cap);
            const overdrawStatus = overdrawAmount > 0 ? rec?.dailyExpenseOverdrawStatus || 'pending' : undefined;
            const lateHours = rec ? Math.round((rec.lateMinutes / 60) * 100) / 100 : 0;
            const delayAmount =
              rec?.status === 'present' && lateHours > 0 ? Math.round(lateHours * penaltyRate) : 0;
            let salaryDeduction = delayAmount;
            const reasons: string[] = [];
            if (delayAmount > 0) reasons.push(`تأخير ${lateHours} س`);
            if (rec?.status === 'half_day') {
              const halfAmt = Math.round(dailyWorkingRate * 0.5);
              salaryDeduction += halfAmt;
              reasons.push('نصف يوم');
            } else if (rec?.status === 'absent') {
              const absAmt = Math.round(dailyWorkingRate);
              salaryDeduction += absAmt;
              reasons.push('غياب');
            }
            if (overdrawAmount > 0 && overdrawStatus !== 'approved_company') {
              salaryDeduction += overdrawAmount;
              reasons.push(
                overdrawStatus === 'rejected_deduct_salary'
                  ? 'زيادة خرج مرفوضة'
                  : 'زيادة خرج معلّقة'
              );
            }
            return {
              date: dateStr,
              checkInTime: rec?.checkInTime || '—',
              statusLabel: rec
                ? getAttendanceStatusLabelAr(rec.status, rec.lateMinutes)
                : 'بدون سجل',
              status: rec?.status,
              lateHours,
              delayAmount,
              cap,
              paidAmount,
              cashboxNames: cashboxNames || '—',
              overdrawAmount,
              overdrawStatusLabel: overdrawAmount > 0 ? getOverdrawStatusLabelAr(overdrawStatus) : '—',
              overdrawReason: rec?.dailyExpenseOverdrawReason || '',
              overdrawBy: rec?.dailyExpenseOverdrawApprovedByName || '',
              salaryDeduction,
              deductionReason: reasons.length > 0 ? reasons.join(' · ') : '—',
            };
          });
        })()
      : [];

    const workerExpenseAccount = resolveWorkerExpensesAccount(
      state.accounts,
      effectiveBranchId === 'all' ? undefined : effectiveBranchId
    );

    return {
      branchSummaries,
      branchTotals,
      allBranchRows,
      selectedEmpRow,
      selectedEmpDailyRows,
      workerExpenseAccount,
      isAdmin,
    };
  }, [
    currentUser,
    state.settings,
    state.employees,
    state.attendanceRecords,
    state.holidays,
    state.branches,
    state.cashboxes,
    state.vouchers,
    state.accounts,
    effectiveBranchId,
    workerReportMonth,
    workerReportEmpId,
    todayIso,
  ]);

  const handleExportCsv = () => {
    if (report === 'customer_statement' && effectiveCustomer && customerStmt) {
      exportToCsv(
        `كشف-حساب-${effectiveCustomer.code}.csv`,
        ['التاريخ', 'الفرع', 'المرجع', 'الملاحظات', 'مدين', 'دائن', 'الرصيد'],
        customerStmt.rows.map((r) => [r.date, r.branchName, r.docNumber, r.notes, r.debit, r.credit, r.balanceAfter])
      );
    } else if (report === 'supplier_statement' && effectiveSupplier && supplierStmt) {
      exportToCsv(
        `كشف-حساب-مورد-${effectiveSupplier.code}.csv`,
        ['التاريخ', 'الفرع', 'المرجع', 'البيان', 'مدين (سداد/مرتجع)', 'دائن (مشتريات)', 'المستحق للمورد'],
        supplierStmt.rows.map((r) => [r.date, r.branchName, r.docNumber, r.notes, r.debit, r.credit, r.balanceAfter])
      );
    } else if (report === 'overdue_customers_range') {
      exportToCsv(
        'العملاء-المتأخرون-حسب-الفترة.csv',
        ['الكود', 'العميل', 'الهاتف', 'الفرع', 'الرصيد', 'آخر سداد', 'أيام التأخير', 'التصنيف'],
        overdueCustomersRangeRows.map((r) => [
          r.code,
          r.name,
          r.phone,
          r.branchName,
          r.balance,
          r.lastPaymentDate || '—',
          r.daysOverdue,
          r.riskTier,
        ])
      );
    } else if (report === 'branch_collection_performance') {
      exportToCsv(
        'ترتيب-تحصيل-الفروع.csv',
        ['الترتيب', 'الفرع', 'المحصّل النقدي', 'ذمم قائمة', 'نسبة التحصيل %', 'الالتزام %', 'صافي التدفق', 'النقاط'],
        branchCollectionRankingRows.map((r) => [
          r.rank,
          r.branchName,
          r.cashCollectedTotal,
          r.outstandingReceivables,
          r.collectionRatio,
          r.onTimeRate,
          r.netCashInflow,
          r.score,
        ])
      );
    } else if (report === 'single_item_trace' && effectiveTraceItem && singleItemTraceData) {
      exportToCsv(
        `تتبع-صنف-${effectiveTraceItem.code}.csv`,
        ['التاريخ', 'المستند', 'الحركة', 'الفرع', 'الجهة/المرجع', 'وارد', 'منصرف', 'الرصيد المتحرك'],
        singleItemTraceData.rows.map((r) => [
          r.date,
          r.docNumber,
          r.movementLabel,
          r.branchName,
          r.partyOrRef,
          r.qtyIn,
          r.qtyOut,
          r.runningBalance,
        ])
      );
    } else if (report === 'group_balances_summary') {
      if (groupSummaryMode === 'customers') {
        exportToCsv(
          `إجماليات-مجموعات-العملاء-${todayIso}.csv`,
          ['المجموعة', 'عدد العملاء', 'الرصيد الافتتاحي', 'المبيعات الآجلة', 'المرتجعات', 'التحصيلات', 'الرصيد الصافي المتبقي', 'النسبة %'],
          customerGroupTotalsData.rows.map((r) => [
            r.groupName,
            r.customerCount,
            r.openingBalance,
            r.creditSales,
            r.returnsTotal,
            r.collectionsTotal,
            r.closingBalance,
            `${r.sharePercent}%`,
          ])
        );
      } else if (groupSummaryMode === 'items') {
        exportToCsv(
          `إجماليات-مجموعات-الأصناف-${todayIso}.csv`,
          ['مجموعة الصنف', 'عدد الأصناف', 'إجمالي الكمية', 'قيمة التكلفة', 'قيمة البيع المتوقعة', 'الربح المتوقع', 'النسبة %'],
          itemGroupTotalsData.rows.map((r) => [
            r.groupName,
            r.itemCount,
            r.totalQty,
            r.totalCostValue,
            r.totalSellValue,
            r.expectedProfit,
            `${r.sharePercent}%`,
          ])
        );
      } else {
        exportToCsv(
          `إجماليات-مجموعات-الموردين-${todayIso}.csv`,
          ['المجموعة / المدينة', 'عدد الموردين', 'الرصيد الافتتاحي', 'المشتريات', 'المرتجعات', 'المدفوعات', 'الرصيد المستحق', 'النسبة %'],
          supplierGroupTotalsData.rows.map((r) => [
            r.groupName,
            r.supplierCount,
            r.openingBalance,
            r.purchasesTotal,
            r.returnsTotal,
            r.paymentsTotal,
            r.closingBalance,
            `${r.sharePercent}%`,
          ])
        );
      }
    } else if (report === 'region_customers') {
      exportToCsv(
        'تقرير-المناطق.csv',
        ['المنطقة', 'عدد الفواتير', 'المبيعات', 'التكلفة', 'الربح', 'الذمم الحالية'],
        regionRows.map((r) => [r.reg.name, r.count, r.sales, r.cost, r.profit, r.debt])
      );
    } else if (report === 'inventory_valuation') {
      exportToCsv(
        'تقرير-المخزون.csv',
        ['الكود', 'الصنف', 'النوع', 'الوحدة', 'الكمية', 'حد الطلب', 'التكلفة', 'القيمة'],
        scopedItems.map((i) => {
          const q = getItemTotalStock(i);
          return [
            i.code,
            i.name,
            i.itemType,
            i.unit,
            formatInventoryStockUnit(i, q, unitDisplayMode),
            i.reorderLevel,
            i.costPrice,
            q * i.costPrice,
          ];
        })
      );
    } else if (report === 'audit_log_report') {
      exportToCsv(
        'سجل-التدقيق.csv',
        ['الوقت', 'المستخدم', 'الصلاحية', 'العملية', 'الكيان', 'المرجع', 'القيمة القديمة', 'القيمة الجديدة'],
        scopedAuditLogs.map((a) => [
          a.timestamp,
          a.userName,
          getRoleLabel(a.userRole),
          a.action,
          a.entityType,
          a.entityLabel,
          a.oldValue ?? '',
          a.newValue ?? '',
        ])
      );
    } else if (report === 'payroll_attendance') {
      exportToCsv(
        'تقرير-أداء-الموظفين.csv',
        ['الموظف', 'الصلاحية', 'الفرع', 'فواتير البيع', 'إجمالي المبيعات', 'المردودات', 'صافي المبيعات', 'السندات', 'التحصيلات', 'التجاوزات'],
        employeeRows.map((r) => [
          r.user.fullName,
          getRoleLabel(r.user.role),
          r.branchName,
          r.salesCount,
          r.salesTotal,
          r.returnsTotal,
          r.netSales,
          r.vouchersCount,
          r.collectionsTotal,
          r.overridesCount,
        ])
      );
    } else if (report === 'worker_expenses_attendance') {
      if (workerReportMode === 'all_branches' && workerExpenseReport.isAdmin) {
        exportToCsv(
          `ملخص-خرجيات-العمال-الفروع-${workerReportMonth}.csv`,
          ['الفرع', 'عدد الموظفين', 'خرجيات العمال', 'الزيادات المعتمدة', 'الزيادات المخصومة/المعلقة', 'أيام الغياب', 'أنصاف الأيام'],
          workerExpenseReport.allBranchRows.map((r) => [
            r.branchName,
            r.employeeCount,
            r.paidWorkerExpense,
            r.approvedOverdraw,
            r.rejectedOrPendingOverdraw,
            r.absentDays,
            r.halfDays,
          ])
        );
      } else if (workerReportMode === 'single_employee' && workerExpenseReport.selectedEmpRow) {
        exportToCsv(
          `تفصيلي-خرجيات-دوام-${workerExpenseReport.selectedEmpRow.emp.fullName}-${workerReportMonth}.csv`,
          ['التاريخ', 'وقت الحضور', 'الحالة', 'ساعات التأخير', 'خصم التأخير', 'سقف الخرج', 'المصروف فعلياً', 'الصندوق', 'الزيادة', 'قرار الأدمن', 'الخصم من الراتب', 'السبب'],
          workerExpenseReport.selectedEmpDailyRows.map((r) => [
            r.date,
            r.checkInTime,
            r.statusLabel,
            r.lateHours,
            r.delayAmount,
            r.cap,
            r.paidAmount,
            r.cashboxNames,
            r.overdrawAmount,
            r.overdrawStatusLabel,
            r.salaryDeduction,
            r.deductionReason,
          ])
        );
      } else {
        exportToCsv(
          `كشف-خرجيات-عمال-والدوام-${workerReportMonth}.csv`,
          ['الاسم', 'أيام الحضور', 'أنصاف الأيام', 'أيام الغياب', 'ساعات التأخير', 'خصم التأخير', 'خصم الغياب وأنصاف الأيام', 'إجمالي الخرج المصروف', 'الزيادات المعتمدة على الشركة', 'الزيادات المخصومة من الراتب', 'صافي الراتب المستحق'],
          workerExpenseReport.branchSummaries.map((row) => [
            row.emp.fullName,
            row.summary.presentDays,
            row.summary.halfDays,
            row.summary.absentDays,
            Math.round((row.summary.lateMinutes / 60) * 100) / 100,
            row.summary.delayPenaltyAmount,
            row.summary.absenceDeductionAmount + row.summary.halfDayDeductionAmount,
            row.summary.paidWorkerExpenseFromCashbox,
            row.summary.approvedCompanyOverdrawTotal,
            row.summary.rejectedSalaryOverdrawTotal + row.summary.pendingOverdrawTotal,
            row.summary.netPayableBalance,
          ])
        );
      }
    } else if (report === 'invoices_vouchers_overview') {
      const rows: Array<Array<string | number>> = [];
      for (const inv of overviewData.invoices) {
        rows.push([
          'فاتورة',
          inv.invoiceNumber,
          inv.date,
          overviewData.branchNameById.get(inv.branchId) ?? '—',
          inv.partyName || 'نقدي',
          getInvoiceTypeLabel(inv.type),
          inv.netTotal,
        ]);
      }
      for (const v of overviewData.vouchers) {
        rows.push([
          'سند',
          v.voucherNumber,
          v.date,
          overviewData.branchNameById.get(v.branchId) ?? '—',
          v.partyName || v.notes || '—',
          getVoucherTypeLabel(v.type),
          v.amount,
        ]);
      }
      exportToCsv(
        'التقرير-الشامل-للفواتير-والسندات-والكيانات.csv',
        ['النوع', 'المرجع / الكود', 'التاريخ', 'الفرع', 'البيان / الاسم', 'التصنيف', 'القيمة'],
        rows
      );
    } else if (report === 'branch_comparison') {
      const targetBranches = state.branches.filter((b) =>
        currentUser?.role !== 'admin'
          ? b.id === currentUser?.branchId
          : effectiveBranchId === 'all' || b.id === effectiveBranchId
      );
      exportToCsv(
        'ملخص-الفروع.csv',
        ['الفرع', 'المبيعات', 'المشتريات', 'المصروفات', 'ذمم العملاء', 'ذمم الموردين', 'أرصدة الصناديق'],
        targetBranches.map((b) => [
          b.name,
          state.invoices
            .filter((i) => i.branchId === b.id && i.type === 'sale' && i.date >= fromDate && i.date <= toDate)
            .reduce((s, i) => s + i.netTotal, 0),
          state.invoices
            .filter((i) => i.branchId === b.id && i.type === 'purchase' && i.date >= fromDate && i.date <= toDate)
            .reduce((s, i) => s + i.netTotal, 0),
          state.vouchers
            .filter(
              (v) =>
                v.branchId === b.id &&
                (v.type === 'general_expense' || v.type === 'salary_payment') &&
                v.date >= fromDate &&
                v.date <= toDate
            )
            .reduce((s, v) => s + v.amount, 0),
          state.customers.filter((c) => c.branchId === b.id).reduce((s, c) => s + c.balance, 0),
          state.suppliers.filter((u) => u.branchId === b.id).reduce((s, u) => s + u.balance, 0),
          state.cashboxes.filter((c) => c.branchId === b.id).reduce((s, c) => s + c.balance, 0),
        ])
      );
    } else if (report === 'trial_balance') {
      exportToCsv(
        'ميزان-المراجعة.csv',
        ['الرمز', 'الحساب', 'مدين الفترة', 'دائن الفترة', 'رصيد مدين ختامي', 'رصيد دائن ختامي'],
        trialBalanceData.rows.map((r) => [
          r.code,
          r.name,
          r.periodDebit,
          r.periodCredit,
          r.closingDebit,
          r.closingCredit,
        ])
      );
    } else if (report === 'income_statement') {
      exportToCsv(
        'قائمة-الدخل.csv',
        ['البند', 'المبلغ'],
        [
          ['إجمالي المبيعات', incomeStatementData.grossSalesRevenue],
          ['مردودات المبيعات', incomeStatementData.salesReturns],
          ['صافي المبيعات', incomeStatementData.netSalesRevenue],
          ['تكلفة البضاعة المباعة', incomeStatementData.costOfGoodsSold],
          ['مجمل الربح', incomeStatementData.grossProfit],
          ['إيرادات أخرى', incomeStatementData.otherRevenues],
          ['المصروفات التشغيلية', incomeStatementData.operatingExpenses],
          ['رواتب وأجور الموظفين', incomeStatementData.payrollExpenses],
          ['صافي الدخل', incomeStatementData.netIncome],
        ]
      );
    } else if (report === 'balance_sheet') {
      exportToCsv(
        'الميزانية-العمومية.csv',
        ['التصنيف', 'البند', 'المبلغ'],
        [
          ['الأصول', 'الصناديق والنقدية', balanceSheetData.assets.cashAndCashboxes],
          ['الأصول', 'ذمم العملاء', balanceSheetData.assets.accountsReceivable],
          ['الأصول', 'قيمة المخزون بالتكلفة', balanceSheetData.assets.inventoryValuation],
          ['الأصول', 'أصول أخرى', balanceSheetData.assets.otherAssets],
          ['الأصول', 'إجمالي الأصول', balanceSheetData.assets.totalAssets],
          ['الخصوم', 'ذمم الموردين', balanceSheetData.liabilities.accountsPayable],
          ['الخصوم', 'التزامات وسلف أخرى', balanceSheetData.liabilities.otherLiabilities],
          ['الخصوم', 'إجمالي الخصوم', balanceSheetData.liabilities.totalLiabilities],
          ['حقوق الملكية', 'رأس المال والأرصدة الافتتاحية', balanceSheetData.equity.capitalAndOpening],
          ['حقوق الملكية', 'صافي دخل الفترة', balanceSheetData.equity.currentNetIncome],
          ['حقوق الملكية', 'إجمالي حقوق الملكية', balanceSheetData.equity.totalEquity],
        ]
      );
    } else if (report === 'customer_aging') {
      exportToCsv(
        'أعمار-الديون-بالفواتير.csv',
        ['العميل', 'الهاتف', 'إجمالي الرصيد', '0-30 يوم', '31-60 يوم', '61-90 يوم', '+90 يوم', 'أقدم فاتورة', 'أقصى تأخير (يوم)'],
        arAgingData.map((r) => [
          r.customerName,
          r.phone,
          r.totalBalance,
          r.bucket0to30,
          r.bucket31to60,
          r.bucket61to90,
          r.bucket90Plus,
          r.oldestDueInvoiceDate,
          r.maxAgeDays,
        ])
      );
    } else {
      exportToCsv(
        `تقرير-${report}.csv`,
        ['الفواتير', 'التاريخ', 'الطرف', 'النوع', 'الصافي'],
        periodInvoices.map((inv) => [
          inv.invoiceNumber,
          inv.date,
          inv.partyName || 'نقدي',
          getInvoiceTypeLabel(inv.type),
          inv.netTotal,
        ])
      );
    }
  };

  if (!currentUser) return null;

  const accessibleReportsCount = REPORT_LIST.filter(
    (r) =>
      (r.id !== 'audit_log_report' || canViewAuditLog) &&
      (r.id !== 'branch_collection_performance' || canViewBranchCollectionRanking) &&
      (r.id !== 'branch_comparison' || isAdminOrAllBranches) &&
      (r.id !== 'overdue_customers_range' || canViewOverdueCustomerAlerts)
  ).length;
  const visibleReports = REPORT_LIST.filter(
    (r) =>
      (r.id !== 'audit_log_report' || canViewAuditLog) &&
      (r.id !== 'branch_collection_performance' || canViewBranchCollectionRanking) &&
      (r.id !== 'branch_comparison' || isAdminOrAllBranches) &&
      (r.id !== 'overdue_customers_range' || canViewOverdueCustomerAlerts) &&
      (reportCategory === 'all' || r.category === reportCategory)
  );
  const currentReportIdx = visibleReports.findIndex((r) => r.id === report);

  return (
    <div className="space-y-4">
      {/* High-Contrast Financial Statements & Key Reports Quick Launcher */}
      <div
        data-testid="financial-statements-quick-bar"
        className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 no-print"
      >
        {(
          [
            { id: 'daily_movement', label: 'حركة اليوم', sub: 'ملخص الصناديق والعمليات', icon: CalendarClock, accent: 'border-sky-600/50 bg-white dark:bg-slate-900 hover:border-sky-600 text-sky-900 dark:text-sky-200', iconBg: 'bg-sky-600 text-white' },
            { id: 'trial_balance', label: 'ميزان المراجعة', sub: 'الأرصدة والحركة', icon: Scale, accent: 'border-brand-600/40 bg-white dark:bg-slate-900 hover:border-brand-600 text-brand-900 dark:text-sky-200', iconBg: 'bg-brand-600 text-white' },
            { id: 'income_statement', label: 'قائمة الدخل', sub: 'الأرباح والخسائر', icon: TrendingUp, accent: 'border-emerald-600/40 bg-white dark:bg-slate-900 hover:border-emerald-600 text-emerald-900 dark:text-emerald-200', iconBg: 'bg-emerald-600 text-white' },
            { id: 'balance_sheet', label: 'الميزانية العمومية', sub: 'المركز المالي', icon: Landmark, accent: 'border-indigo-600/40 bg-white dark:bg-slate-900 hover:border-indigo-600 text-indigo-900 dark:text-indigo-200', iconBg: 'bg-indigo-600 text-white' },
            { id: 'customer_statement', label: 'كشف حساب عميل', sub: 'حركة ورصيد تفصيلي', icon: Users, accent: 'border-sky-600/40 bg-white dark:bg-slate-900 hover:border-sky-600 text-sky-900 dark:text-sky-200', iconBg: 'bg-sky-600 text-white' },
            { id: 'customer_aging', label: 'أعمار الديون', sub: 'المتأخرات والتحصيل', icon: BarChart3, accent: 'border-amber-600/40 bg-white dark:bg-slate-900 hover:border-amber-600 text-amber-900 dark:text-amber-200', iconBg: 'bg-amber-600 text-white' },
            { id: 'inventory_valuation', label: 'تقييم المخزون', sub: 'الكميات والتكلفة', icon: FileSpreadsheet, accent: 'border-slate-500/40 bg-white dark:bg-slate-900 hover:border-slate-700 text-slate-900 dark:text-slate-100', iconBg: 'bg-slate-800 dark:bg-slate-700 text-white' },
          ] as Array<{
            id: ReportKey;
            label: string;
            sub: string;
            icon: React.ComponentType<{ className?: string }>;
            accent: string;
            iconBg: string;
          }>
        ).map((item) => {
          const Icon = item.icon;
          const active = report === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`quick-report-${item.id}`}
              onClick={() => {
                setReportCategory('all');
                setReport(item.id);
              }}
              className={`group rounded-xl border p-2.5 flex items-center gap-2.5 text-right transition-all cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-sky-600 dark:border-sky-500'
                  : item.accent
              }`}
            >
              <span
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                  active ? 'bg-white/15 text-white' : item.iconBg
                }`}
              >
                <Icon className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-[11.5px] font-display font-extrabold truncate leading-tight">
                  {item.label}
                </div>
                <div
                  className={`text-[10px] truncate mt-0.5 ${
                    active ? 'text-white/80' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {item.sub}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Categorized + Searchable Report Selector */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2 sm:p-3 space-y-1.5 sm:space-y-2 no-print">
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          {REPORT_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                setReportCategory(cat.id);
                const matching = REPORT_LIST.filter(
                  (r) =>
                    (r.id !== 'audit_log_report' || canViewAuditLog) &&
                    (r.id !== 'branch_collection_performance' || canViewBranchCollectionRanking) &&
                    (r.id !== 'branch_comparison' || isAdminOrAllBranches) &&
                    (r.id !== 'overdue_customers_range' || canViewOverdueCustomerAlerts) &&
                    (cat.id === 'all' || r.category === cat.id)
                );
                if (matching.length > 0 && !matching.some((r) => r.id === report)) {
                  setReport(matching[0].id);
                }
              }}
              className={`px-2.5 py-1 text-[10.5px] sm:text-[11px] font-bold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                reportCategory === cat.id
                  ? 'bg-brand-600 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {cat.id === 'all' ? `كل التقارير (${accessibleReportsCount})` : cat.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 flex-nowrap">
          <div className="flex-1 min-w-0">
            <AutocompleteSelect
              id="report-selector-autocomplete"
              label=""
              placeholder="ابحث واختر التقرير المطلوب..."
              options={visibleReports.map((r) => ({
                id: r.id,
                label: r.label,
                sublabel: r.keywords,
                rightText: REPORT_CATEGORIES.find((c) => c.id === r.category)?.label,
              }))}
              value={report}
              onChange={(val) => {
                if (val) setReport(val as ReportKey);
              }}
            />
          </div>
          {visibleReports.length > 1 && (
            <div className="inline-flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const prevIdx = currentReportIdx <= 0 ? visibleReports.length - 1 : currentReportIdx - 1;
                  setReport(visibleReports[prevIdx].id);
                }}
                className="erp-btn h-8 sm:h-9 px-2 sm:px-3 text-[10.5px] sm:text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <span className="sm:hidden">السابق</span>
                <span className="hidden sm:inline">التقرير السابق</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const nextIdx = (currentReportIdx + 1) % visibleReports.length;
                  setReport(visibleReports[nextIdx].id);
                }}
                className="erp-btn h-8 sm:h-9 px-2 sm:px-3 text-[10.5px] sm:text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <span className="sm:hidden">التالي</span>
                <span className="hidden sm:inline">التقرير التالي</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Filters & Actions */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2 sm:p-3 flex flex-col sm:flex-row sm:flex-wrap sm:items-end sm:justify-between gap-1.5 sm:gap-2.5 no-print">
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-end gap-1.5 sm:gap-2.5 w-full sm:w-auto">
          {currentUser.role === 'admin' && (
            <div className="col-span-2 sm:col-span-1 sm:min-w-[180px]">
              <AutocompleteSelect
                id="report-branch-filter"
                label="نطاق الفرع"
                placeholder="اختر الفرع..."
                options={[
                  { id: 'follow', label: 'الفرع المحدد حالياً' },
                  { id: 'all', label: `جميع الفروع (${state.branches.length})` },
                  ...state.branches.map((br) => ({ id: br.id, label: br.name })),
                ]}
                value={reportBranchFilter}
                onChange={(val) => setReportBranchFilter(val || 'follow')}
              />
            </div>
          )}
          {report !== 'inventory_valuation' && report !== 'audit_log_report' && (
            <>
              <div className="col-span-2 sm:col-span-1 flex flex-wrap items-center gap-1" data-testid="report-date-presets">
                {(() => {
                  const shiftDays = (iso: string, delta: number) => {
                    const d = new Date(`${iso}T12:00:00Z`);
                    d.setUTCDate(d.getUTCDate() + delta);
                    return d.toISOString().slice(0, 10);
                  };
                  const yesterdayIso = shiftDays(todayIso, -1);
                  const last7Iso = shiftDays(todayIso, -6);
                  const monthStartIso = `${todayIso.slice(0, 7)}-01`;
                  const prevMonthEnd = shiftDays(monthStartIso, -1);
                  const prevMonthStart = `${prevMonthEnd.slice(0, 7)}-01`;
                  const yearStartIso = `${todayIso.slice(0, 4)}-01-01`;
                  const presets = [
                    { id: 'today', label: 'اليوم', from: todayIso, to: todayIso },
                    { id: 'yesterday', label: 'أمس', from: yesterdayIso, to: yesterdayIso },
                    { id: 'week', label: 'آخر 7 أيام', from: last7Iso, to: todayIso },
                    { id: 'month', label: 'هذا الشهر', from: monthStartIso, to: todayIso },
                    { id: 'prev_month', label: 'الشهر الماضي', from: prevMonthStart, to: prevMonthEnd },
                    { id: 'year', label: 'السنة', from: yearStartIso, to: todayIso },
                  ];
                  return presets.map((p) => {
                    const active = fromDate === p.from && toDate === p.to;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        data-testid={`report-preset-${p.id}`}
                        onClick={() => {
                          setFromDate(p.from);
                          setToDate(p.to);
                        }}
                        className={`h-8 px-2 text-[10.5px] font-bold rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-[#0c2747] text-white border-[#0c2747] dark:bg-sky-600 dark:border-sky-500'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  });
                })()}
              </div>
              <div className="col-span-1">
                <label className="block text-[10px] sm:text-[11px] text-slate-500 mb-0.5">من تاريخ</label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="w-full h-8 sm:h-9 px-2 text-[11px] sm:text-xs num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md sm:rounded-lg"
                />
              </div>
              <div className="col-span-1">
                <label className="block text-[10px] sm:text-[11px] text-slate-500 mb-0.5">إلى تاريخ</label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="w-full h-8 sm:h-9 px-2 text-[11px] sm:text-xs num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md sm:rounded-lg"
                />
              </div>
            </>
          )}

          {report === 'customer_statement' ? (
            <div className="col-span-2 sm:col-span-1 flex items-end gap-1.5 w-full sm:w-auto">
              <div className="flex-1 sm:w-64 min-w-0">
                <AutocompleteSelect
                  id="rpt-customer"
                  label="العميل"
                  options={scopedCustomers.map((c) => ({
                    id: c.id,
                    label: c.name,
                    sublabel: c.phone || c.code,
                    rightText: formatMoney(c.balance, symbol),
                  }))}
                  value={effectiveCustomer?.id ?? ''}
                  onChange={(id) => {
                    setSelectedCustomerId(id);
                    setFilterCustomerId(id);
                  }}
                />
              </div>
              {effectiveCustomer && (
                <button
                  type="button"
                  onClick={() => jumpToRecord({ nav: 'customer_map', recordId: effectiveCustomer.id })}
                  className="h-8 sm:h-9 px-2 sm:px-3 rounded-md sm:rounded-lg border border-brand-300 dark:border-emerald-800 bg-brand-50 dark:bg-emerald-950/30 text-brand-700 dark:text-emerald-300 text-[10.5px] sm:text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span className="sm:hidden">الخريطة</span>
                  <span className="hidden sm:inline">موقعه على الخريطة</span>
                </button>
              )}
            </div>
          ) : report === 'supplier_statement' ? (
            <div className="col-span-2 sm:col-span-1 w-full sm:w-64">
              <AutocompleteSelect
                id="rpt-supplier"
                label="المورد"
                placeholder="اختر أو ابحث عن المورد..."
                options={scopedSuppliers.map((s) => ({
                  id: s.id,
                  label: s.name,
                  sublabel: s.phone || s.code,
                  rightText: formatMoney(s.balance, symbol),
                }))}
                value={effectiveSupplier?.id ?? ''}
                onChange={(id) => setSelectedSupplierId(id)}
              />
            </div>
          ) : [
              'daily_movement',
              'daily_sales',
              'top_items_customers',
              'group_balances_summary',
              'customer_aging',
              'overdue_customers_range',
              'region_customers',
              'invoices_vouchers_overview',
              'audit_log_report',
            ].includes(report) ? (
            <div className="col-span-2 sm:col-span-1 flex items-end gap-1.5 w-full sm:w-auto" data-testid="reports-global-customer-filter">
              <div className="flex-1 sm:w-60 min-w-0">
                <AutocompleteSelect
                  id="rpt-global-customer"
                  label="ربط التقرير بعميل محدد (اختياري)"
                  placeholder="جميع العملاء — ابحث بالاسم..."
                  options={scopedCustomers.map((c) => ({
                    id: c.id,
                    label: c.name,
                    sublabel: c.phone || c.code,
                    rightText: formatMoney(c.balance, symbol),
                  }))}
                  value={filterCustomerId}
                  onChange={(id) => {
                    setFilterCustomerId(id);
                    if (id) setSelectedCustomerId(id);
                  }}
                />
              </div>
              {filterCustomerId && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCustomerId(filterCustomerId);
                      setReport('customer_statement');
                    }}
                    className="h-9 px-2.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>كشف حسابه</span>
                    <ArrowUpLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToRecord({ nav: 'customer_map', recordId: filterCustomerId })}
                    className="h-9 px-2.5 rounded-lg border border-brand-300 dark:border-emerald-800 text-brand-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>الخريطة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterCustomerId('')}
                    aria-label="إلغاء فلتر العميل"
                    className="h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-500 hover:text-red-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          ) : null}

          {report === 'cashbox_statement' && (
            <div className="w-56">
              <AutocompleteSelect
                id="rpt-cashbox-select"
                label="الصندوق"
                placeholder="جميع الصناديق..."
                options={[
                  { id: 'all', label: 'جميع الصناديق' },
                  ...scopedCashboxes.map((cb) => ({
                    id: cb.id,
                    label: cb.name,
                    rightText: formatMoney(cb.balance, symbol),
                  })),
                ]}
                value={selectedCashboxId}
                onChange={(val) => setSelectedCashboxId(val || 'all')}
              />
            </div>
          )}

          {report === 'single_item_trace' && (
            <div className="w-64">
              <AutocompleteSelect
                id="rpt-trace-item"
                label="الصنف المطلوب تتبعه"
                placeholder="اختر الصنف..."
                options={scopedItems.map((it) => ({
                  id: it.id,
                  label: it.name,
                  sublabel: it.unit,
                  rightText: it.code,
                }))}
                value={effectiveTraceItem?.id ?? ''}
                onChange={(val) => setSelectedTraceItemId(val)}
              />
            </div>
          )}

          {report === 'overdue_customers_range' && (
            <div className="flex items-end gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">أيام التأخير من</label>
                <input
                  type="number"
                  min="0"
                  value={overdueMinDays}
                  onChange={(e) => setOverdueMinDays(e.target.value)}
                  className="w-24 h-9 px-2.5 text-xs num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">إلى (اختياري)</label>
                <input
                  type="number"
                  min="0"
                  value={overdueMaxDays}
                  onChange={(e) => setOverdueMaxDays(e.target.value)}
                  placeholder="مفتوح"
                  className="w-24 h-9 px-2.5 text-xs num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
          )}

          {report === 'audit_log_report' && (
            <input
              type="search"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="بحث بالمستخدم أو المستند أو التفاصيل..."
              className="h-9 px-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg w-72"
            />
          )}

          {report === 'invoices_vouchers_overview' && (
            <input
              type="search"
              data-testid="overview-report-search"
              value={overviewSearch}
              onChange={(e) => setOverviewSearch(e.target.value)}
              placeholder="بحث في الفواتير والسندات والعملاء والأصناف والموظفين..."
              className="h-9 px-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg w-full sm:w-80"
            />
          )}
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-1 sm:gap-2 overflow-x-auto flex-nowrap pt-1 sm:pt-0 border-t border-slate-100 dark:border-slate-800 sm:border-t-0">
          <div className="flex items-center p-0.5 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-[10.5px] sm:text-xs shrink-0">
            <button
              type="button"
              data-testid="reports-depth-summary"
              onClick={() => setReportDepth('summary')}
              className={`h-7 sm:h-8 px-2 sm:px-2.5 rounded font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                reportDepth === 'summary'
                  ? 'bg-[#0f3b6f] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              إجمالي
            </button>
            <button
              type="button"
              data-testid="reports-depth-detailed"
              onClick={() => setReportDepth('detailed')}
              className={`h-7 sm:h-8 px-2 sm:px-2.5 rounded font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                reportDepth === 'detailed'
                  ? 'bg-[#0f3b6f] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              تفصيلي
            </button>
            {(report === 'customer_statement' || report === 'supplier_statement') && (
              <button
                type="button"
                data-testid="reports-depth-items"
                onClick={() => setReportDepth('items')}
                className={`h-7 sm:h-8 px-2 sm:px-2.5 rounded font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                  reportDepth === 'items'
                    ? 'bg-[#0f3b6f] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                }`}
              >
                أصناف
              </button>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {canExportReports && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1 h-8 sm:h-9 px-2 sm:px-3 text-[10.5px] sm:text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-md sm:rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="sm:hidden">CSV</span>
                <span className="hidden sm:inline">تصدير CSV</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setCustomizerOpen(true)}
              data-testid="report-customize-columns-btn"
              className="inline-flex items-center gap-1 h-8 sm:h-9 px-2 sm:px-3 text-[10.5px] sm:text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-md sm:rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Columns3 className="w-3.5 h-3.5 text-brand-600 dark:text-emerald-400" />
              <span className="sm:hidden">أعمدة</span>
              <span className="hidden sm:inline">تخصيص الطباعة والأعمدة</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1 h-8 sm:h-9 px-2.5 sm:px-3 text-[10.5px] sm:text-xs font-semibold bg-brand-600 hover:bg-brand-700 text-white rounded-md sm:rounded-lg cursor-pointer whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة</span>
            </button>
          </div>
        </div>
      </div>

      {/* Dynamic Print Page Size / Orientation Style */}
      <style>{`@media print { @page { size: ${
        reportPrintPrefs.paper === 'thermal58'
          ? '58mm auto'
          : reportPrintPrefs.paper === 'thermal80'
            ? '80mm auto'
            : reportPrintPrefs.paper === 'a5'
              ? `A5 ${reportPrintPrefs.orientation}`
              : `A4 ${reportPrintPrefs.orientation}`
      }; margin: 8mm; } }`}</style>

      {/* Report Body */}
      <div
        className={`report-print-root bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden ${
          reportPrintPrefs.fontScale === 'sm'
            ? 'text-[11px]'
            : reportPrintPrefs.fontScale === 'lg'
              ? 'text-[13.5px]'
              : ''
        }`}
      >
        {/* Centered-Logo Print Header (Print-Only: hidden on screen before printing) */}
        <div className="hidden print:flex px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex-col items-center text-center gap-1">
          <img
            src={printHeader.logoUrl}
            alt={printHeader.branchName || printHeader.companyName}
            className="w-12 h-12 rounded-lg object-contain border border-slate-200 dark:border-slate-700 bg-white"
          />
          <div
            className="text-sm font-display font-extrabold text-slate-900 dark:text-slate-100 leading-tight"
            data-testid="report-print-header-name"
          >
            {printHeader.branchName || printHeader.companyName}
          </div>
          <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
            {REPORT_LIST.find((r) => r.id === report)?.label.replace(/^\d+\.\s*/, '') || 'تقرير مالي'}
          </div>
          <div className="text-[10px] text-slate-500 num">
            {report === 'worker_expenses_attendance'
              ? `الشهر: ${workerReportMonth}`
              : `${fromDate} ← ${toDate}`}
          </div>
        </div>

        {/* 1. Customer Statement (Scoped for shared customers + itemized notes) */}
        {report === 'customer_statement' && effectiveCustomer && customerStmt && (
          <div>
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-display font-bold">
                  كشف حساب العميل: {effectiveCustomer.name}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 num">
                  الفترة: {fromDate} إلى {toDate} · الرصيد الافتتاحي للفترة:{' '}
                  {formatMoney(customerStmt.openingBalance, symbol)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-left text-xs num">
                <div className="flex flex-wrap items-center gap-1.5 font-sans no-print">
                  {(effectiveCustomer.phone || '').replace(/[^\d+]/g, '') && (
                    <a
                      href={`tel:${(effectiveCustomer.phone || '').replace(/[^\d+]/g, '')}`}
                      className="erp-btn px-2 py-1 text-[11px] font-bold inline-flex items-center gap-1 text-blue-700 dark:text-sky-300"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>اتصال</span>
                    </a>
                  )}
                  <button
                    type="button"
                    data-testid="statement-message-btn"
                    onClick={() => setStmtFollowUp('message')}
                    className="px-2.5 py-1 rounded-[3px] bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>رسالة / واتساب</span>
                  </button>
                  <button
                    type="button"
                    data-testid="statement-promise-btn"
                    onClick={() => setStmtFollowUp('promise')}
                    className="erp-btn px-2 py-1 text-[11px] font-bold inline-flex items-center gap-1 text-amber-800 dark:text-amber-300 cursor-pointer"
                  >
                    <CalendarClock className="w-3.5 h-3.5" />
                    <span>موعد سداد</span>
                  </button>
                </div>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-sans text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeCashInvoices}
                    onChange={(e) => setIncludeCashInvoices(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>إظهار الفواتير النقدية</span>
                </label>
                <div>
                  <div className="text-slate-500">الرصيد الختامي</div>
                  <div className="text-base font-bold text-brand-700 dark:text-emerald-400">
                    {formatMoney(customerStmt.closingBalance, symbol)}
                  </div>
                </div>
              </div>
            </div>
            {reportDepth === 'summary' ? (
              <div className="p-5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pb-28 lg:pb-5">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">عدد الحركات بالفترة</div>
                  <div className="text-lg font-bold num mt-1">{customerStmt.rows.length}</div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">إجمالي المسحوبات (مدين)</div>
                  <div className="text-lg font-bold num text-slate-900 dark:text-slate-100 mt-1">
                    {formatMoney(customerStmt.totalDebit, symbol)}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                  <div className="text-emerald-700 dark:text-emerald-400">إجمالي التسديدات (دائن)</div>
                  <div className="text-lg font-bold num text-emerald-700 dark:text-emerald-300 mt-1">
                    {formatMoney(customerStmt.totalCredit, symbol)}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-brand-50 dark:bg-brand-950/30 border border-brand-200 dark:border-brand-900">
                  <div className="text-brand-700 dark:text-brand-300">الرصيد الختامي</div>
                  <div className="text-lg font-bold num text-brand-700 dark:text-brand-200 mt-1">
                    {formatMoney(customerStmt.closingBalance, symbol)}
                  </div>
                </div>
              </div>
            ) : reportDepth === 'items' ? (
              (() => {
                const branchScope = currentUser?.role === 'admin' ? effectiveBranchId : currentUser?.branchId || effectiveBranchId;
                const itemRows = state.invoices
                  .filter(
                    (inv) =>
                      inv.partyId === effectiveCustomer.id &&
                      (inv.type === 'sale' || inv.type === 'sale_return') &&
                      inv.status !== 'cancelled' &&
                      inv.status !== 'void' &&
                      inv.status !== 'draft' &&
                      (branchScope === 'all' || inv.branchId === branchScope) &&
                      (includeCashInvoices || inv.paymentMethod !== 'cash') &&
                      (!fromDate || inv.date >= fromDate) &&
                      (!toDate || inv.date <= toDate)
                  )
                  .sort((a, b) => a.date.localeCompare(b.date) || a.invoiceNumber.localeCompare(b.invoiceNumber))
                  .flatMap((inv) =>
                    (inv.lines || []).map((ln) => ({
                      key: `${inv.id}-${ln.id}`,
                      invId: inv.id,
                      date: inv.date,
                      invoiceNumber: inv.invoiceNumber,
                      isReturn: inv.type === 'sale_return',
                      itemName: ln.itemName,
                      unit: ln.unitName || ln.unit,
                      quantity: ln.quantity,
                      unitPrice: ln.unitPrice,
                      lineTotal: ln.lineTotal,
                      paymentMethod: inv.paymentMethod,
                    }))
                  );
                const totalQty = itemRows.reduce((s, r) => s + (r.isReturn ? -r.quantity : r.quantity), 0);
                const totalVal = itemRows.reduce((s, r) => s + (r.isReturn ? -r.lineTotal : r.lineTotal), 0);
                return (
                  <div className="overflow-x-auto pb-28 lg:pb-0" data-testid="customer-statement-items-table">
                    <table className="w-full text-xs">
                      <thead className="bg-[#1b59a3] text-white">
                        <tr>
                          <th className="text-right py-2 px-3 font-semibold">التاريخ</th>
                          <th className="text-right py-2 px-3 font-semibold">الفاتورة</th>
                          <th className="text-right py-2 px-3 font-semibold">الصنف</th>
                          <th className="text-center py-2 px-2 font-semibold">الكمية</th>
                          <th className="text-left py-2 px-3 font-semibold">السعر</th>
                          <th className="text-left py-2 px-3 font-semibold">الإجمالي</th>
                          <th className="text-center py-2 px-2 font-semibold no-print">إجراء</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {itemRows.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="py-8 text-center text-slate-400">
                              لا توجد أصناف فواتير ضمن هذه الفترة.
                            </td>
                          </tr>
                        ) : (
                          itemRows.map((ir) => (
                            <tr key={ir.key} className={ir.isReturn ? 'bg-rose-50/40 dark:bg-rose-950/15' : ''}>
                              <td className="py-1.5 px-3 num text-slate-500 whitespace-nowrap">{ir.date}</td>
                              <td className="py-1.5 px-3 font-mono whitespace-nowrap">
                                {ir.invoiceNumber}
                                {ir.paymentMethod === 'cash' && <span className="mr-1 text-[9.5px] text-emerald-700 font-sans">(نقدي)</span>}
                              </td>
                              <td className="py-1.5 px-3 font-semibold">
                                {ir.isReturn && <span className="text-rose-600 ml-1">[مرتجع]</span>}
                                {ir.itemName}
                              </td>
                              <td className="py-1.5 px-2 text-center num whitespace-nowrap">
                                {ir.quantity} <span className="text-slate-400">{ir.unit}</span>
                              </td>
                              <td className="py-1.5 px-3 text-left num whitespace-nowrap">{formatMoney(ir.unitPrice, symbol)}</td>
                              <td className="py-1.5 px-3 text-left num font-bold whitespace-nowrap">{formatMoney(ir.lineTotal, symbol)}</td>
                              <td className="py-1.5 px-2 text-center no-print">
                                <button
                                  type="button"
                                  data-testid={`stmt-item-view-${ir.invoiceNumber}`}
                                  onClick={() => setDrillDownTarget({ docType: 'invoice', docId: ir.invId, docNumber: ir.invoiceNumber })}
                                  className="h-6 px-2 rounded bg-[#0f3b6f] hover:bg-[#1b59a3] text-white text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Eye className="w-3 h-3" />
                                  <span>عرض</span>
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      <tfoot className="bg-slate-50 dark:bg-slate-800/60 font-bold">
                        <tr>
                          <td colSpan={3} className="py-2 px-3">صافي الأصناف ({itemRows.length} سطر)</td>
                          <td className="py-2 px-2 text-center num">{totalQty}</td>
                          <td className="py-2 px-3" />
                          <td className="py-2 px-3 text-left num">{formatMoney(totalVal, symbol)}</td>
                          <td className="no-print" />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                );
              })()
            ) : (
            <div className="overflow-x-auto pb-28 lg:pb-0">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2 px-3 font-medium">التاريخ</th>
                    <th className="text-right py-2 px-3 font-medium">الفرع</th>
                    <th className="text-right py-2 px-3 font-medium">المرجع</th>
                    <th className="text-right py-2 px-3 font-medium">الملاحظات (الأصناف والكميات والأسعار)</th>
                    <th className="text-left py-2 px-3 font-medium">مدين (عليه)</th>
                    <th className="text-left py-2 px-3 font-medium">دائن (له)</th>
                    <th className="text-left py-2 px-3 font-medium">الرصيد التراكمي</th>
                    <th className="text-center py-2 px-2 font-medium no-print">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {customerStmt.rows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400">
                        لا توجد حركات خلال هذه الفترة.
                      </td>
                    </tr>
                  ) : (
                    customerStmt.rows.map((r) => {
                      const canDrill = r.docKind !== 'opening';
                      const drillType: DrillDownTarget['docType'] =
                        r.docKind === 'voucher' ? 'voucher' : r.docKind === 'journal' ? 'journal_entry' : 'invoice';
                      const rawId =
                        r.docKind === 'voucher'
                          ? r.id.replace(/^vch-/, '')
                          : r.docKind === 'cash_invoice'
                            ? r.id.replace(/^inv-cash-/, '')
                            : r.docKind === 'invoice' || r.docKind === 'return'
                              ? r.id.replace(/^inv-/, '')
                              : undefined;
                      return (
                        <tr key={r.id}>
                          <td className="py-1.5 px-3 num text-slate-500 whitespace-nowrap">{r.date}</td>
                          <td className="py-1.5 px-3 text-slate-500 whitespace-nowrap">{r.branchName}</td>
                          <td className="py-1.5 px-3 font-mono whitespace-nowrap">{r.docNumber}</td>
                          <td className="py-1.5 px-3">{r.notes}</td>
                          <td className="py-1.5 px-3 text-left num">
                            {r.debit > 0 ? formatMoney(r.debit, symbol) : '—'}
                          </td>
                          <td className="py-1.5 px-3 text-left num text-emerald-700 dark:text-emerald-400">
                            {r.credit > 0 ? formatMoney(r.credit, symbol) : '—'}
                          </td>
                          <td className="py-1.5 px-3 text-left num font-semibold">
                            {formatMoney(r.balanceAfter, symbol)}
                          </td>
                          <td className="py-1.5 px-2 text-center no-print whitespace-nowrap">
                            {canDrill ? (
                              <button
                                type="button"
                                data-testid={`stmt-row-view-${r.docNumber}`}
                                onClick={() =>
                                  setDrillDownTarget({ docType: drillType, docId: rawId, docNumber: r.docNumber })
                                }
                                className="h-6 px-2 rounded bg-[#0f3b6f] hover:bg-[#1b59a3] text-white text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Eye className="w-3 h-3" />
                                <span>عرض</span>
                              </button>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                <tfoot className="bg-slate-50 dark:bg-slate-800/60 font-bold">
                  <tr>
                    <td colSpan={4} className="py-2 px-3">
                      الإجمالي
                    </td>
                    <td className="py-2 px-3 text-left num">
                      {formatMoney(customerStmt.totalDebit, symbol)}
                    </td>
                    <td className="py-2 px-3 text-left num">
                      {formatMoney(customerStmt.totalCredit, symbol)}
                    </td>
                    <td className="py-2 px-3 text-left num">
                      {formatMoney(customerStmt.closingBalance, symbol)}
                    </td>
                    <td className="no-print" />
                  </tr>
                </tfoot>
              </table>
            </div>
            )}
            {/* Pinned Colored Mobile Bottom Balance Bar */}
            <div
              data-testid="statement-pinned-bottom-bar"
              className="lg:hidden fixed bottom-13 inset-x-0 z-20 bg-white dark:bg-slate-900 border-t-2 border-[#0f3b6f] shadow-[0_-4px_14px_rgba(15,59,111,0.12)] grid grid-cols-4 text-center no-print"
            >
              <div className="py-1.5 px-1 border-l border-slate-200 dark:border-slate-800">
                <div className="text-[9.5px] font-semibold text-slate-500">افتتاحي</div>
                <div className="text-[11px] font-bold num text-slate-800 dark:text-slate-100 truncate">
                  {formatMoney(customerStmt.openingBalance, '')}
                </div>
              </div>
              <div className="py-1.5 px-1 border-l border-slate-200 dark:border-slate-800 bg-emerald-50/70 dark:bg-emerald-950/30">
                <div className="text-[9.5px] font-semibold text-emerald-700 dark:text-emerald-400">دائن (له)</div>
                <div className="text-[11px] font-bold num text-emerald-700 dark:text-emerald-300 truncate">
                  {formatMoney(customerStmt.totalCredit, '')}
                </div>
              </div>
              <div className="py-1.5 px-1 border-l border-slate-200 dark:border-slate-800 bg-rose-50/70 dark:bg-rose-950/30">
                <div className="text-[9.5px] font-semibold text-rose-700 dark:text-rose-400">مدين (عليه)</div>
                <div className="text-[11px] font-bold num text-rose-700 dark:text-rose-300 truncate">
                  {formatMoney(customerStmt.totalDebit, '')}
                </div>
              </div>
              <div
                className={`py-1.5 px-1 ${
                  customerStmt.closingBalance > 0
                    ? 'bg-rose-600 text-white'
                    : customerStmt.closingBalance < 0
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#0f3b6f] text-white'
                }`}
              >
                <div className="text-[9.5px] font-semibold opacity-90">
                  {customerStmt.closingBalance > 0 ? 'عليكم' : customerStmt.closingBalance < 0 ? 'لكم' : 'الرصيد'}
                </div>
                <div className="text-[11px] font-extrabold num truncate">
                  {formatMoney(Math.abs(customerStmt.closingBalance), '')}
                </div>
              </div>
            </div>
          </div>
        )}
        {report === 'customer_statement' && !effectiveCustomer && (
          <div className="p-8 text-center text-xs text-slate-400">
            لا يوجد عملاء مسجلون في هذا الفرع بعد — أضف عميلاً لعرض كشف حسابه التفصيلي أو التجميعي.
          </div>
        )}

        {/* Supplier Statement (Detailed / Summary) */}
        {report === 'supplier_statement' && (
          effectiveSupplier && supplierStmt ? (
            <div data-testid="supplier-statement-report">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-display font-bold">
                    كشف حساب المورد: {effectiveSupplier.name}
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5 num">
                    {effectiveSupplier.code ? `رقم: ${effectiveSupplier.code} · ` : ''}
                    {effectiveSupplier.phone ? `${effectiveSupplier.phone} · ` : ''}
                    الفترة: {fromDate} إلى {toDate} · الرصيد الافتتاحي:{' '}
                    {formatMoney(supplierStmt.openingBalance, symbol)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-left text-xs num">
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-sans text-slate-600 dark:text-slate-300 cursor-pointer no-print">
                    <input
                      type="checkbox"
                      checked={includeCashInvoices}
                      onChange={(e) => setIncludeCashInvoices(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>إظهار الفواتير النقدية</span>
                  </label>
                  <div>
                    <div className="text-[10px] text-slate-500">المستحق للمورد</div>
                    <div className="text-sm font-bold text-brand-700 dark:text-emerald-400">
                      {formatMoney(supplierStmt.closingBalance, symbol)}
                    </div>
                  </div>
                </div>
              </div>
              {reportDepth === 'summary' ? (
                <div className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pb-28 lg:pb-4">
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <div className="text-slate-500">عدد الحركات</div>
                    <div className="text-base font-bold num mt-0.5">{supplierStmt.rows.length}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <div className="text-slate-500">المشتريات (دائن له)</div>
                    <div className="text-base font-bold num mt-0.5">
                      {formatMoney(supplierStmt.totalCredit, symbol)}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                    <div className="text-emerald-700 dark:text-emerald-400">السداد والمرتجع (مدين)</div>
                    <div className="text-base font-bold num text-emerald-700 dark:text-emerald-300 mt-0.5">
                      {formatMoney(supplierStmt.totalDebit, symbol)}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-brand-50 dark:bg-brand-950/30 border border-brand-200 dark:border-brand-900">
                    <div className="text-brand-700 dark:text-brand-300">الرصيد المستحق له</div>
                    <div className="text-base font-bold num text-brand-700 dark:text-brand-200 mt-0.5">
                      {formatMoney(supplierStmt.closingBalance, symbol)}
                    </div>
                  </div>
                </div>
              ) : reportDepth === 'items' ? (
                (() => {
                  const branchScope = currentUser?.role === 'admin' ? effectiveBranchId : currentUser?.branchId || effectiveBranchId;
                  const itemRows = state.invoices
                    .filter(
                      (inv) =>
                        inv.partyId === effectiveSupplier.id &&
                        (inv.type === 'purchase' || inv.type === 'purchase_return') &&
                        inv.status !== 'cancelled' &&
                        inv.status !== 'void' &&
                        inv.status !== 'draft' &&
                        (branchScope === 'all' || inv.branchId === branchScope) &&
                        (includeCashInvoices || inv.paymentMethod !== 'cash') &&
                        (!fromDate || inv.date >= fromDate) &&
                        (!toDate || inv.date <= toDate)
                    )
                    .sort((a, b) => a.date.localeCompare(b.date) || a.invoiceNumber.localeCompare(b.invoiceNumber))
                    .flatMap((inv) =>
                      (inv.lines || []).map((ln) => ({
                        key: `${inv.id}-${ln.id}`,
                        invId: inv.id,
                        date: inv.date,
                        invoiceNumber: inv.invoiceNumber,
                        isReturn: inv.type === 'purchase_return',
                        itemName: ln.itemName,
                        unit: ln.unitName || ln.unit,
                        quantity: ln.quantity,
                        unitPrice: ln.unitPrice,
                        lineTotal: ln.lineTotal,
                        paymentMethod: inv.paymentMethod,
                      }))
                    );
                  const totalQty = itemRows.reduce((s, r) => s + (r.isReturn ? -r.quantity : r.quantity), 0);
                  const totalVal = itemRows.reduce((s, r) => s + (r.isReturn ? -r.lineTotal : r.lineTotal), 0);
                  return (
                    <div className="overflow-x-auto pb-28 lg:pb-0">
                      <table className="w-full text-xs">
                        <thead className="bg-[#1b59a3] text-white">
                          <tr>
                            <th className="text-right py-2 px-3 font-semibold">التاريخ</th>
                            <th className="text-right py-2 px-3 font-semibold">الفاتورة</th>
                            <th className="text-right py-2 px-3 font-semibold">الصنف</th>
                            <th className="text-center py-2 px-2 font-semibold">الكمية</th>
                            <th className="text-left py-2 px-3 font-semibold">السعر</th>
                            <th className="text-left py-2 px-3 font-semibold">الإجمالي</th>
                            <th className="text-center py-2 px-2 font-semibold no-print">إجراء</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {itemRows.length === 0 ? (
                            <tr>
                              <td colSpan={7} className="py-8 text-center text-slate-400">
                                لا توجد أصناف مشتريات ضمن هذه الفترة.
                              </td>
                            </tr>
                          ) : (
                            itemRows.map((ir) => (
                              <tr key={ir.key} className={ir.isReturn ? 'bg-rose-50/40 dark:bg-rose-950/15' : ''}>
                                <td className="py-1.5 px-3 num text-slate-500 whitespace-nowrap">{ir.date}</td>
                                <td className="py-1.5 px-3 font-mono whitespace-nowrap">{ir.invoiceNumber}</td>
                                <td className="py-1.5 px-3 font-semibold">
                                  {ir.isReturn && <span className="text-rose-600 ml-1">[مرتجع]</span>}
                                  {ir.itemName}
                                </td>
                                <td className="py-1.5 px-2 text-center num whitespace-nowrap">
                                  {ir.quantity} <span className="text-slate-400">{ir.unit}</span>
                                </td>
                                <td className="py-1.5 px-3 text-left num whitespace-nowrap">{formatMoney(ir.unitPrice, symbol)}</td>
                                <td className="py-1.5 px-3 text-left num font-bold whitespace-nowrap">{formatMoney(ir.lineTotal, symbol)}</td>
                                <td className="py-1.5 px-2 text-center no-print">
                                  <button
                                    type="button"
                                    onClick={() => setDrillDownTarget({ docType: 'invoice', docId: ir.invId, docNumber: ir.invoiceNumber })}
                                    className="h-6 px-2 rounded bg-[#0f3b6f] hover:bg-[#1b59a3] text-white text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Eye className="w-3 h-3" />
                                    <span>عرض</span>
                                  </button>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                        <tfoot className="bg-slate-50 dark:bg-slate-800/70 font-bold">
                          <tr>
                            <td colSpan={3} className="py-2 px-3">صافي الأصناف ({itemRows.length} سطر)</td>
                            <td className="py-2 px-2 text-center num">{totalQty}</td>
                            <td />
                            <td className="py-2 px-3 text-left num">{formatMoney(totalVal, symbol)}</td>
                            <td className="no-print" />
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  );
                })()
              ) : (
                <div className="overflow-x-auto pb-28 lg:pb-0">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="text-right py-2 px-3 font-medium">التاريخ</th>
                        <th className="text-right py-2 px-3 font-medium">الفرع</th>
                        <th className="text-right py-2 px-3 font-medium">المرجع</th>
                        <th className="text-right py-2 px-3 font-medium">البيان (الأصناف والملاحظات)</th>
                        <th className="text-left py-2 px-3 font-medium">مدين (سداد/مرتجع)</th>
                        <th className="text-left py-2 px-3 font-medium">دائن (مشتريات له)</th>
                        <th className="text-left py-2 px-3 font-medium">المستحق التراكمي</th>
                        <th className="text-center py-2 px-2 font-medium no-print">إجراء</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {supplierStmt.rows.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-8 text-center text-slate-400">
                            لا توجد حركات للمورد ضمن هذه الفترة.
                          </td>
                        </tr>
                      ) : (
                        supplierStmt.rows.map((r) => {
                          const canDrill = r.docKind !== 'opening';
                          const drillType: DrillDownTarget['docType'] = r.docKind === 'voucher' ? 'voucher' : 'invoice';
                          const rawId =
                            r.docKind === 'voucher'
                              ? r.id.replace(/^sup-vch-/, '')
                              : r.docKind === 'cash_invoice'
                                ? r.id.replace(/^sup-cash-/, '')
                                : r.id.replace(/^sup-inv-/, '');
                          return (
                            <tr key={r.id}>
                              <td className="py-1.5 px-3 num text-slate-500 whitespace-nowrap">{r.date}</td>
                              <td className="py-1.5 px-3 text-slate-500 whitespace-nowrap">{r.branchName}</td>
                              <td className="py-1.5 px-3 font-mono whitespace-nowrap">{r.docNumber}</td>
                              <td className="py-1.5 px-3">{r.notes}</td>
                              <td className="py-1.5 px-3 text-left num text-emerald-700 dark:text-emerald-400">
                                {r.debit > 0 ? formatMoney(r.debit, symbol) : '—'}
                              </td>
                              <td className="py-1.5 px-3 text-left num">
                                {r.credit > 0 ? formatMoney(r.credit, symbol) : '—'}
                              </td>
                              <td className="py-1.5 px-3 text-left num font-bold">
                                {formatMoney(r.balanceAfter, symbol)}
                              </td>
                              <td className="py-1.5 px-2 text-center no-print whitespace-nowrap">
                                {canDrill ? (
                                  <button
                                    type="button"
                                    onClick={() => setDrillDownTarget({ docType: drillType, docId: rawId, docNumber: r.docNumber })}
                                    className="h-6 px-2 rounded bg-[#0f3b6f] hover:bg-[#1b59a3] text-white text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Eye className="w-3 h-3" />
                                    <span>عرض</span>
                                  </button>
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                    <tfoot className="bg-slate-50 dark:bg-slate-800/70 font-bold border-t border-slate-200 dark:border-slate-700">
                      <tr>
                        <td colSpan={4} className="py-2 px-3">الإجمالي</td>
                        <td className="py-2 px-3 text-left num">{formatMoney(supplierStmt.totalDebit, symbol)}</td>
                        <td className="py-2 px-3 text-left num">{formatMoney(supplierStmt.totalCredit, symbol)}</td>
                        <td className="py-2 px-3 text-left num">{formatMoney(supplierStmt.closingBalance, symbol)}</td>
                        <td className="no-print" />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
              <div className="lg:hidden fixed bottom-13 inset-x-0 z-20 bg-white dark:bg-slate-900 border-t-2 border-[#0f3b6f] shadow-[0_-4px_14px_rgba(15,59,111,0.12)] grid grid-cols-4 text-center no-print">
                <div className="py-1.5 px-1 border-l border-slate-200 dark:border-slate-800">
                  <div className="text-[9.5px] font-semibold text-slate-500">افتتاحي</div>
                  <div className="text-[11px] font-bold num text-slate-800 dark:text-slate-100 truncate">
                    {formatMoney(supplierStmt.openingBalance, '')}
                  </div>
                </div>
                <div className="py-1.5 px-1 border-l border-slate-200 dark:border-slate-800 bg-rose-50/70 dark:bg-rose-950/30">
                  <div className="text-[9.5px] font-semibold text-rose-700 dark:text-rose-400">دائن (له)</div>
                  <div className="text-[11px] font-bold num text-rose-700 dark:text-rose-300 truncate">
                    {formatMoney(supplierStmt.totalCredit, '')}
                  </div>
                </div>
                <div className="py-1.5 px-1 border-l border-slate-200 dark:border-slate-800 bg-emerald-50/70 dark:bg-emerald-950/30">
                  <div className="text-[9.5px] font-semibold text-emerald-700 dark:text-emerald-400">مدين (سداد)</div>
                  <div className="text-[11px] font-bold num text-emerald-700 dark:text-emerald-300 truncate">
                    {formatMoney(supplierStmt.totalDebit, '')}
                  </div>
                </div>
                <div className={`py-1.5 px-1 ${supplierStmt.closingBalance > 0 ? 'bg-amber-600 text-white' : 'bg-emerald-600 text-white'}`}>
                  <div className="text-[9.5px] font-semibold opacity-90">{supplierStmt.closingBalance > 0 ? 'مستحق له' : 'رصيد'}</div>
                  <div className="text-[11px] font-extrabold num truncate">{formatMoney(Math.abs(supplierStmt.closingBalance), '')}</div>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-8 text-center text-xs text-slate-400">لا يوجد موردون مسجلون في هذا الفرع.</div>
          )
        )}

        {/* Interactive Reconciled Daily Movement Report (5 Distinct Sections) */}
        {report === 'daily_movement' && (() => {
          const allDmRows = [
            ...dailyMovementReport.cashInflows,
            ...dailyMovementReport.cashOutflows,
            ...dailyMovementReport.creditMovements,
          ];
          const currencies = Array.from(new Set(allDmRows.map((r) => r.currency).filter(Boolean)));
          const users = Array.from(new Set(allDmRows.map((r) => r.userName).filter(Boolean))) as string[];
          const matchesDm = (r: (typeof allDmRows)[number]) =>
            (dmOpType === 'all' || r.category === dmOpType) &&
            (dmCurrency === 'all' || r.currency === dmCurrency) &&
            (dmUser === 'all' || r.userName === dmUser);

          const filteredInflows = dailyMovementReport.cashInflows.filter(matchesDm);
          const filteredOutflows = dailyMovementReport.cashOutflows.filter(matchesDm);
          const filteredCredit = dailyMovementReport.creditMovements.filter(matchesDm);
          const filteredTotalIn = filteredInflows.reduce((s, r) => s + r.amount, 0);
          const filteredTotalOut = filteredOutflows.reduce((s, r) => s + r.amount, 0);

          // Compute qty in / qty out for posted invoices in range
          const branchScope = currentUser?.role !== 'admin' ? currentUser?.branchId || 'all' : effectiveBranchId;
          let qtyInTotal = 0;
          let qtyOutTotal = 0;
          for (const inv of state.invoices) {
            if (inv.status === 'cancelled' || inv.status === 'void' || inv.status === 'draft') continue;
            if (branchScope !== 'all' && inv.branchId !== branchScope) continue;
            if (fromDate && inv.date < fromDate) continue;
            if (toDate && inv.date > toDate) continue;
            if (dmUser !== 'all' && inv.createdByName !== dmUser) continue;
            const q = (inv.lines || []).reduce((s, l) => s + (Number(l.quantity) || 0), 0);
            if (inv.type === 'purchase' || inv.type === 'sale_return') qtyInTotal += q;
            else qtyOutTotal += q;
          }

          const openDmDrill = (r: (typeof allDmRows)[number]) => {
            if (r.targetNav === 'vouchers') {
              setDrillDownTarget({ docType: 'voucher', docId: r.targetRecordId, docNumber: r.docNumber });
            } else if (
              r.targetNav === 'sales' ||
              r.targetNav === 'sales_return' ||
              r.targetNav === 'purchases' ||
              r.targetNav === 'purchases_return'
            ) {
              setDrillDownTarget({ docType: 'invoice', docId: r.targetRecordId, docNumber: r.docNumber });
            } else {
              jumpToRecord({ nav: r.targetNav, recordId: r.targetRecordId, branchId: r.branchId });
            }
          };

          return (
          <div className="p-2 sm:p-3 space-y-2 text-xs pb-28 lg:pb-3" data-testid="daily-movement-report">
            {/* Compact Filter Bar (Operation Type & Currency side-by-side / Branch User below on mobile) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 p-1.5 sm:p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 no-print">
              <label className="block col-span-1">
                <span className="text-[10px] sm:text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">نوع العملية</span>
                <select
                  value={dmOpType}
                  onChange={(e) => setDmOpType(e.target.value)}
                  data-testid="dm-filter-optype"
                  className="w-full mt-0.5 h-8 px-1.5 sm:px-2 text-[11px] sm:text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md"
                >
                  <option value="all">الكل</option>
                  <option value="sale_cash">فاتورة مبيعات نقدية</option>
                  <option value="sale_credit">فاتورة مبيعات آجلة</option>
                  <option value="purchase_cash">فاتورة مشتريات نقدية</option>
                  <option value="purchase_credit">فاتورة مشتريات آجلة</option>
                  <option value="sale_return_cash">مردود مبيعات نقدي</option>
                  <option value="sale_return_credit">مردود مبيعات آجل</option>
                  <option value="purchase_return_cash">مردود مشتريات نقدي</option>
                  <option value="purchase_return_credit">مردود مشتريات آجل</option>
                  <option value="receipt_voucher">سند قبض</option>
                  <option value="payment_voucher">سند صرف</option>
                  <option value="expense">مصروف عام</option>
                  <option value="worker_expense">خرجية / راتب موظف</option>
                  <option value="cash_transfer_in">تحويل نقدي وارد</option>
                  <option value="cash_transfer_out">تحويل نقدي صادر</option>
                </select>
              </label>
              <label className="block col-span-1">
                <span className="text-[10px] sm:text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">العملة</span>
                <select
                  value={dmCurrency}
                  onChange={(e) => setDmCurrency(e.target.value)}
                  data-testid="dm-filter-currency"
                  className="w-full mt-0.5 h-8 px-1.5 sm:px-2 text-[11px] sm:text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md"
                >
                  <option value="all">الكل</option>
                  {currencies.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label className="block col-span-2 sm:col-span-1">
                <span className="text-[10px] sm:text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">مستخدم الفرع</span>
                <select
                  value={dmUser}
                  onChange={(e) => setDmUser(e.target.value)}
                  data-testid="dm-filter-user"
                  className="w-full mt-0.5 h-8 px-1.5 sm:px-2 text-[11px] sm:text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md"
                >
                  <option value="all">الكل</option>
                  {users.map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              </label>
            </div>

            {/* Summary KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-1.5">
              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60">
                <div className="text-[10.5px] text-slate-500">الرصيد الافتتاحي</div>
                <div className="font-mono font-bold text-sm mt-0.5">{formatMoney(dailyMovementReport.totals.openingBalance, symbol)}</div>
              </div>
              <div className="p-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30">
                <div className="text-[10.5px] text-emerald-700 dark:text-emerald-300">المقبوضات (الداخل)</div>
                <div className="font-mono font-bold text-sm text-emerald-800 dark:text-emerald-200 mt-0.5">{formatMoney(filteredTotalIn, symbol)}</div>
              </div>
              <div className="p-2.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30">
                <div className="text-[10.5px] text-rose-700 dark:text-rose-300">المدفوعات (الخارج)</div>
                <div className="font-mono font-bold text-sm text-rose-800 dark:text-rose-200 mt-0.5">{formatMoney(filteredTotalOut, symbol)}</div>
              </div>
              <div className="p-2.5 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30">
                <div className="text-[10.5px] text-sky-700 dark:text-sky-300">صافي حركة اليوم</div>
                <div className="font-mono font-bold text-sm text-sky-800 dark:text-sky-200 mt-0.5">{formatMoney(filteredTotalIn - filteredTotalOut, symbol)}</div>
              </div>
              <div className="p-2.5 rounded-lg border border-brand-300 dark:border-brand-700 bg-brand-50 dark:bg-brand-950/40 col-span-2 lg:col-span-1">
                <div className="text-[10.5px] font-bold text-brand-800 dark:text-brand-200">الرصيد الختامي الفعلي</div>
                <div className="font-mono font-extrabold text-sm text-brand-900 dark:text-white mt-0.5">{formatMoney(dailyMovementReport.totals.closingBalance, symbol)}</div>
              </div>
            </div>

            {dailyMovementReport.totalsByCurrency.length > 1 && (
              <div
                data-testid="daily-movement-currency-breakdown"
                className="flex flex-wrap gap-2 p-2.5 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/60 dark:bg-amber-950/25 text-[11px]"
              >
                <span className="font-bold text-amber-900 dark:text-amber-200 w-full">
                  إجماليات مفصولة حسب العملة (دون خلط):
                </span>
                {dailyMovementReport.totalsByCurrency.map((tc) => (
                  <div
                    key={tc.currency}
                    className="px-2.5 py-1.5 rounded bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-amber-800/60 flex items-center gap-2 num"
                  >
                    <span className="font-bold text-slate-800 dark:text-slate-100">{tc.currency}</span>
                    <span className="text-emerald-700 dark:text-emerald-400">
                      داخل: {tc.totalCashIn.toLocaleString('en-US')}
                    </span>
                    <span className="text-rose-700 dark:text-rose-400">
                      خارج: {tc.totalCashOut.toLocaleString('en-US')}
                    </span>
                    <span className="font-bold text-brand-700 dark:text-brand-300">
                      ختامي: {tc.closingBalance.toLocaleString('en-US')}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* 1. Opening & Closing Balances per Cashbox & Currency */}
            <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
              <div className="px-3 py-1.5 bg-[#1b59a3] text-white font-bold text-[11.5px]">
                1) الرصيد الافتتاحي والختامي لكل صندوق وعملة
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[11px]">
                  <thead className="bg-slate-50 dark:bg-slate-900 text-slate-600">
                    <tr className="font-bold">
                      <th className="py-1.5 px-2 text-right">اسم الصندوق</th>
                      <th className="py-1.5 px-2 text-right">الفرع التابع له</th>
                      <th className="py-1.5 px-2 text-center">العملة</th>
                      <th className="py-1.5 px-2 text-left">الرصيد الافتتاحي</th>
                      <th className="py-1.5 px-2 text-left">إجمالي المقبوضات (وارد)</th>
                      <th className="py-1.5 px-2 text-left">إجمالي المدفوعات (صادر)</th>
                      <th className="py-1.5 px-2 text-left">الرصيد الختامي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {dailyMovementReport.cashboxSummaries.length === 0 ? (
                      <tr><td colSpan={7} className="py-4 text-center text-slate-400">لا توجد صناديق ضمن النطاق.</td></tr>
                    ) : dailyMovementReport.cashboxSummaries.map((cs) => (
                      <tr key={cs.cashboxId}>
                        <td className="py-1.5 px-2 font-semibold">{cs.cashboxName}</td>
                        <td className="py-1.5 px-2">{cs.branchName}</td>
                        <td className="py-1.5 px-2 text-center font-mono">{cs.currency}</td>
                        <td className="py-1.5 px-2 text-left font-mono tabular-nums">{formatMoney(cs.openingBalance, symbol)}</td>
                        <td className="py-1.5 px-2 text-left font-mono tabular-nums text-emerald-700">{formatMoney(cs.totalIn, symbol)}</td>
                        <td className="py-1.5 px-2 text-left font-mono tabular-nums text-rose-700">{formatMoney(cs.totalOut, symbol)}</td>
                        <td className="py-1.5 px-2 text-left font-mono tabular-nums font-bold">{formatMoney(cs.closingBalance, symbol)}</td>
                      </tr>
                    ))}
                  </tbody>
                  {dailyMovementReport.cashboxSummaries.length > 0 && (
                    <tfoot className="bg-slate-100 dark:bg-slate-800/80 border-t border-slate-300 dark:border-slate-700 font-bold">
                      <tr>
                        <td colSpan={3} className="py-1.5 px-2 text-right text-slate-800 dark:text-slate-100">الإجمالي العام ({dailyMovementReport.cashboxSummaries.length} صندوق)</td>
                        <td className="py-1.5 px-2 text-left font-mono tabular-nums">{formatMoney(dailyMovementReport.totals.openingBalance, symbol)}</td>
                        <td className="py-1.5 px-2 text-left font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatMoney(dailyMovementReport.totals.totalCashIn, symbol)}</td>
                        <td className="py-1.5 px-2 text-left font-mono tabular-nums text-rose-700 dark:text-rose-400">{formatMoney(dailyMovementReport.totals.totalCashOut, symbol)}</td>
                        <td className="py-1.5 px-2 text-left font-mono tabular-nums text-[#0c2747] dark:text-sky-200">{formatMoney(dailyMovementReport.totals.closingBalance, symbol)}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>

            {reportDepth !== 'summary' && (
              <>
                {/* 2. Cash Inflows (Overlay Drill-Down) */}
                <div className="border border-emerald-200 dark:border-emerald-900 rounded-lg overflow-hidden">
                  <div className="px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/40 font-bold text-[11.5px] text-emerald-900 dark:text-emerald-200 flex items-center justify-between">
                    <span>2) المقبوضات والداخل ({filteredInflows.length})</span>
                    <span className="font-mono">{formatMoney(filteredTotalIn, symbol)}</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-[11px]">
                      <thead className="bg-emerald-50/40 dark:bg-emerald-950/20 text-emerald-900 dark:text-emerald-200 border-b border-emerald-200/70 dark:border-emerald-900/60">
                        <tr>
                          <th className="py-1.5 px-2 text-right font-bold">التاريخ</th>
                          <th className="py-1.5 px-2 text-right font-bold">رقم المستند</th>
                          <th className="py-1.5 px-2 text-right font-bold">نوع العملية</th>
                          <th className="py-1.5 px-2 text-right font-bold">العميل / البيان والفرع</th>
                          <th className="py-1.5 px-2 text-left font-bold">المبلغ المقبوض</th>
                          <th className="py-1.5 px-2 text-center font-bold no-print">التفاصيل</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredInflows.length === 0 ? (
                          <tr><td colSpan={6} className="py-4 text-center text-slate-400">لا توجد مقبوضات نقدية في الفترة ({fromDate} ← {toDate}).</td></tr>
                        ) : filteredInflows.map((r) => (
                          <tr key={r.id} className="hover:bg-emerald-50/50 dark:hover:bg-emerald-950/20">
                            <td className="py-1.5 px-2 font-mono whitespace-nowrap">{r.date}</td>
                            <td className="py-1.5 px-2 font-mono font-semibold text-brand-700 dark:text-emerald-400 whitespace-nowrap">{r.docNumber}</td>
                            <td className="py-1.5 px-2 font-semibold whitespace-nowrap">{r.label}</td>
                            <td className="py-1.5 px-2">{r.partyOrDetail} · <span className="text-slate-400">{r.branchName}</span></td>
                            <td className="py-1.5 px-2 text-left font-mono tabular-nums font-bold text-emerald-700 whitespace-nowrap">{formatMoney(r.amount, symbol)}</td>
                            <td className="py-1.5 px-2 text-center no-print whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => openDmDrill(r)}
                                className="h-6 px-2 rounded bg-[#0f3b6f] hover:bg-[#1b59a3] text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Eye className="w-3 h-3" />
                                <span>عرض</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* 3. Cash Outflows (Overlay Drill-Down) */}
                <div className="border border-rose-200 dark:border-rose-900 rounded-lg overflow-hidden">
                  <div className="px-3 py-1.5 bg-rose-50 dark:bg-rose-950/40 font-bold text-[11.5px] text-rose-900 dark:text-rose-200 flex items-center justify-between">
                    <span>3) المدفوعات والخارج ({filteredOutflows.length})</span>
                    <span className="font-mono tabular-nums">{formatMoney(filteredTotalOut, symbol)}</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-[11px]">
                      <thead className="bg-rose-50/40 dark:bg-rose-950/20 text-rose-900 dark:text-rose-200 border-b border-rose-200/70 dark:border-rose-900/60">
                        <tr>
                          <th className="py-1.5 px-2 text-right font-bold">التاريخ</th>
                          <th className="py-1.5 px-2 text-right font-bold">رقم المستند</th>
                          <th className="py-1.5 px-2 text-right font-bold">نوع العملية</th>
                          <th className="py-1.5 px-2 text-right font-bold">المورد / المستفيد والفرع</th>
                          <th className="py-1.5 px-2 text-left font-bold">المبلغ المدفوع</th>
                          <th className="py-1.5 px-2 text-center font-bold no-print">التفاصيل</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredOutflows.length === 0 ? (
                          <tr><td colSpan={6} className="py-4 text-center text-slate-400">لا توجد مدفوعات نقدية في الفترة ({fromDate} ← {toDate}).</td></tr>
                        ) : filteredOutflows.map((r) => (
                          <tr key={r.id} className="hover:bg-rose-50/50 dark:hover:bg-rose-950/20">
                            <td className="py-1.5 px-2 font-mono whitespace-nowrap">{r.date}</td>
                            <td className="py-1.5 px-2 font-mono font-semibold text-brand-700 dark:text-emerald-400 whitespace-nowrap">{r.docNumber}</td>
                            <td className="py-1.5 px-2 font-semibold whitespace-nowrap">{r.label}</td>
                            <td className="py-1.5 px-2">{r.partyOrDetail} · <span className="text-slate-400">{r.branchName}</span></td>
                            <td className="py-1.5 px-2 text-left font-mono tabular-nums font-bold text-rose-700 whitespace-nowrap">{formatMoney(r.amount, symbol)}</td>
                            <td className="py-1.5 px-2 text-center no-print whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => openDmDrill(r)}
                                className="h-6 px-2 rounded bg-[#0f3b6f] hover:bg-[#1b59a3] text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Eye className="w-3 h-3" />
                                <span>عرض</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* 4. Credit / Receivables & Payables (STRICTLY separated from Cash) */}
                <div className="border border-amber-200 dark:border-amber-900 rounded-lg overflow-hidden">
                  <div className="px-3 py-1.5 bg-amber-50 dark:bg-amber-950/40 font-bold text-[11.5px] text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
                    <span>4) الآجل / الذمم — منفصل تماماً عن الصندوق ({filteredCredit.length})</span>
                    <span className="font-mono tabular-nums text-[10.5px]">
                      مبيعات آجلة: {formatMoney(dailyMovementReport.totals.totalCreditSales, symbol)} · مشتريات آجلة: {formatMoney(dailyMovementReport.totals.totalCreditPurchases, symbol)}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-[11px]">
                      <thead className="bg-amber-50/40 dark:bg-amber-950/20 text-amber-900 dark:text-amber-200 border-b border-amber-200/70 dark:border-amber-900/60">
                        <tr>
                          <th className="py-1.5 px-2 text-right font-bold">التاريخ</th>
                          <th className="py-1.5 px-2 text-right font-bold">رقم الفاتورة</th>
                          <th className="py-1.5 px-2 text-right font-bold">نوع العملية</th>
                          <th className="py-1.5 px-2 text-right font-bold">العميل / المورد والفرع</th>
                          <th className="py-1.5 px-2 text-left font-bold">قيمة الآجل</th>
                          <th className="py-1.5 px-2 text-center font-bold no-print">التفاصيل</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredCredit.length === 0 ? (
                          <tr><td colSpan={6} className="py-4 text-center text-slate-400">لا توجد حركات آجلة في الفترة ({fromDate} ← {toDate}).</td></tr>
                        ) : filteredCredit.map((r) => (
                          <tr key={r.id} className="hover:bg-amber-50/50 dark:hover:bg-amber-950/20">
                            <td className="py-1.5 px-2 font-mono whitespace-nowrap">{r.date}</td>
                            <td className="py-1.5 px-2 font-mono font-semibold text-brand-700 dark:text-emerald-400 whitespace-nowrap">{r.docNumber}</td>
                            <td className="py-1.5 px-2 font-semibold whitespace-nowrap">{r.label}</td>
                            <td className="py-1.5 px-2">{r.partyOrDetail} · <span className="text-slate-400">{r.branchName}</span></td>
                            <td className="py-1.5 px-2 text-left font-mono font-bold text-amber-800 dark:text-amber-300 whitespace-nowrap">{formatMoney(r.amount, symbol)}</td>
                            <td className="py-1.5 px-2 text-center no-print whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => openDmDrill(r)}
                                className="h-6 px-2 rounded bg-[#0f3b6f] hover:bg-[#1b59a3] text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Eye className="w-3 h-3" />
                                <span>عرض</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            {/* Pinned Mobile Bottom Bar (credit / debit / qty out / qty in) */}
            <div
              data-testid="dm-pinned-bottom-bar"
              className="lg:hidden fixed bottom-13 inset-x-0 z-20 bg-white dark:bg-slate-900 border-t-2 border-[#0f3b6f] shadow-[0_-4px_14px_rgba(15,59,111,0.12)] grid grid-cols-4 text-center no-print"
            >
              <div className="py-1.5 px-1 border-l border-slate-200 dark:border-slate-800">
                <div className="text-[9.5px] font-bold text-rose-700 dark:text-rose-400">دائن</div>
                <div className="text-[11px] font-extrabold num text-rose-700 dark:text-rose-300 truncate">
                  {formatMoney(filteredTotalOut, '')}
                </div>
              </div>
              <div className="py-1.5 px-1 border-l border-slate-200 dark:border-slate-800">
                <div className="text-[9.5px] font-bold text-emerald-700 dark:text-emerald-400">مدين</div>
                <div className="text-[11px] font-extrabold num text-emerald-700 dark:text-emerald-300 truncate">
                  {formatMoney(filteredTotalIn, '')}
                </div>
              </div>
              <div className="py-1.5 px-1 border-l border-slate-200 dark:border-slate-800">
                <div className="text-[9.5px] font-bold text-slate-600 dark:text-slate-300">كمية منصرف</div>
                <div className="text-[11px] font-extrabold num text-slate-900 dark:text-white truncate">{qtyOutTotal}</div>
              </div>
              <div className="py-1.5 px-1">
                <div className="text-[9.5px] font-bold text-[#0f3b6f] dark:text-sky-300">كمية واردة</div>
                <div className="text-[11px] font-extrabold num text-[#0f3b6f] dark:text-sky-200 truncate">{qtyInTotal}</div>
              </div>
            </div>
          </div>
          );
        })()}

        {/* Daily Sales & Top Items/Customers */}
        {report === 'daily_sales' && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-right py-2 px-3 font-medium">الفاتورة</th>
                  <th className="text-right py-2 px-3 font-medium">النوع</th>
                  <th className="text-right py-2 px-3 font-medium">التاريخ</th>
                  <th className="text-right py-2 px-3 font-medium">الطرف</th>
                  <th className="text-right py-2 px-3 font-medium">الدفع</th>
                  <th className="text-left py-2 px-3 font-medium">الصافي</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {periodInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">لا توجد فواتير في الفترة.</td>
                  </tr>
                ) : (
                  periodInvoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="py-1.5 px-3 font-mono font-semibold">{inv.invoiceNumber}</td>
                      <td className="py-1.5 px-3">{getInvoiceTypeLabel(inv.type)}</td>
                      <td className="py-1.5 px-3 num text-slate-500">{inv.date}</td>
                      <td className="py-1.5 px-3">{inv.partyName || 'نقدي'}</td>
                      <td className="py-1.5 px-3">{inv.paymentMethod === 'cash' ? 'نقدي' : 'آجل'}</td>
                      <td className="py-1.5 px-3 text-left num font-bold">{formatMoney(inv.netTotal, symbol)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {report === 'top_items_customers' && (
          <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 font-bold">الأصناف الأكثر مبيعاً</div>
              <table className="w-full">
                <thead>
                  <tr className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <th className="text-right py-1.5 px-3">الصنف</th>
                    <th className="text-left py-1.5 px-3">الكمية</th>
                    <th className="text-left py-1.5 px-3">الإيراد</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {topItemsAndCustomers.topItems.map((it, idx) => (
                    <tr key={idx}>
                      <td className="py-1.5 px-3 font-semibold">{it.itemName}</td>
                      <td className="py-1.5 px-3 text-left num">{it.qty} {it.unit}</td>
                      <td className="py-1.5 px-3 text-left num font-bold">{formatMoney(it.revenue, symbol)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 font-bold">العملاء الأكثر تعاملاً</div>
              <table className="w-full">
                <thead>
                  <tr className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <th className="text-right py-1.5 px-3">العميل</th>
                    <th className="text-center py-1.5 px-3">الفواتير</th>
                    <th className="text-left py-1.5 px-3">الإجمالي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {topItemsAndCustomers.topCustomers.map((c, idx) => (
                    <tr key={idx}>
                      <td className="py-1.5 px-3 font-semibold">{c.customerName}</td>
                      <td className="py-1.5 px-3 text-center num">{c.count}</td>
                      <td className="py-1.5 px-3 text-left num font-bold">{formatMoney(c.total, symbol)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Overdue Customers Range Report */}
        {report === 'overdue_customers_range' && (
          !canViewOverdueCustomerAlerts ? (
            <div className="p-8 text-center text-xs text-red-700 dark:text-red-300 space-y-2">
              <Lock className="w-7 h-7 mx-auto opacity-80" />
              <div className="font-bold">يتطلب عرض تقرير العملاء المتأخرين صلاحية تنبيهات العملاء المتأخرين.</div>
            </div>
          ) : (
            <div className="overflow-x-auto" data-testid="overdue-range-report">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2 px-3 font-medium">الكود</th>
                    <th className="text-right py-2 px-3 font-medium">العميل</th>
                    <th className="text-right py-2 px-3 font-medium">الفرع</th>
                    <th className="text-right py-2 px-3 font-medium">آخر سداد</th>
                    <th className="text-center py-2 px-3 font-medium">أيام التأخير</th>
                    <th className="text-left py-2 px-3 font-medium">الرصيد</th>
                    <th className="text-center py-2 px-3 font-medium no-print">تواصل وتحصيل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {overdueCustomersRangeRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        لا يوجد عملاء متأخرون ضمن نطاق الأيام المحدد.
                      </td>
                    </tr>
                  ) : (
                    overdueCustomersRangeRows.map((r) => {
                      const cusObj = state.customers.find((c) => c.id === r.customerId);
                      const cleanPhone = (cusObj?.phone || '').replace(/[^\d+]/g, '');
                      return (
                        <tr key={r.customerId}>
                          <td className="py-1.5 px-3 font-mono text-slate-500">{r.code}</td>
                          <td className="py-1.5 px-3 font-semibold">{r.name}</td>
                          <td className="py-1.5 px-3 text-slate-500">{r.branchName}</td>
                          <td className="py-1.5 px-3 num text-slate-500">{r.lastPaymentDate || '—'}</td>
                          <td className="py-1.5 px-3 text-center num font-bold text-red-600">{r.daysOverdue} يوم</td>
                          <td className="py-1.5 px-3 text-left num font-bold">{formatMoney(r.balance, symbol)}</td>
                          <td className="py-1.5 px-3 text-center no-print">
                            <div className="inline-flex items-center justify-center gap-1">
                              {cleanPhone && (
                                <a
                                  href={`tel:${cleanPhone}`}
                                  title={`اتصال مباشر: ${cusObj?.phone}`}
                                  className="h-7 px-2 inline-flex items-center gap-1 rounded-lg border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 text-[10.5px] font-bold"
                                >
                                  <Phone className="w-3 h-3" />
                                  <span>اتصال</span>
                                </a>
                              )}
                              <button
                                type="button"
                                title="رسالة / واتساب للعميل"
                                onClick={() =>
                                  setFollowUpTarget({
                                    id: r.customerId,
                                    name: r.name,
                                    phone: cusObj?.phone || '',
                                    branchId: cusObj?.branchId || activeBranchId,
                                    balance: r.balance,
                                    overdueAmount: r.balance,
                                    daysOverdue: r.daysOverdue,
                                    responsibleUserId: cusObj?.responsibleUserId,
                                    mode: 'message',
                                  })
                                }
                                className="h-7 px-2 inline-flex items-center gap-1 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[10.5px] font-bold cursor-pointer"
                              >
                                <MessageCircle className="w-3 h-3" />
                                <span>واتساب</span>
                              </button>
                              <button
                                type="button"
                                title="تحديد موعد ووعد السداد"
                                onClick={() =>
                                  setFollowUpTarget({
                                    id: r.customerId,
                                    name: r.name,
                                    phone: cusObj?.phone || '',
                                    branchId: cusObj?.branchId || activeBranchId,
                                    balance: r.balance,
                                    overdueAmount: r.balance,
                                    daysOverdue: r.daysOverdue,
                                    responsibleUserId: cusObj?.responsibleUserId,
                                    mode: 'promise',
                                  })
                                }
                                className="h-7 px-2 inline-flex items-center gap-1 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-[10.5px] font-bold cursor-pointer"
                              >
                                <CalendarClock className="w-3 h-3" />
                                <span>وعد</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )
        )}

        {/* Branch Collection Performance Ranking Report */}
        {report === 'branch_collection_performance' && (
          !canViewBranchCollectionRanking ? (
            <div className="p-8 text-center text-xs text-red-700 dark:text-red-300 space-y-2">
              <Lock className="w-7 h-7 mx-auto opacity-80" />
              <div className="font-bold">يتطلب عرض ترتيب تحصيل الفروع صلاحية مقارنة وأداء تحصيل الفروع.</div>
            </div>
          ) : (
            <div className="overflow-x-auto" data-testid="branch-collection-ranking-report">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-center py-2 px-3 font-medium">الترتيب</th>
                    <th className="text-right py-2 px-3 font-medium">الفرع</th>
                    <th className="text-left py-2 px-3 font-medium">المحصّل النقدي</th>
                    <th className="text-left py-2 px-3 font-medium">الذمم القائمة</th>
                    <th className="text-center py-2 px-3 font-medium">نسبة التحصيل</th>
                    <th className="text-center py-2 px-3 font-medium">نسبة الالتزام</th>
                    <th className="text-center py-2 px-3 font-medium">التقييم العام</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {branchCollectionRankingRows.map((row) => (
                    <tr key={row.branchId}>
                      <td className="py-1.5 px-3 text-center font-bold num">#{row.rank}</td>
                      <td className="py-1.5 px-3 font-semibold">{row.branchName}</td>
                      <td className="py-1.5 px-3 text-left num font-bold text-emerald-700 dark:text-emerald-400">
                        {formatMoney(row.cashCollectedTotal, symbol)}
                      </td>
                      <td className="py-1.5 px-3 text-left num">{formatMoney(row.outstandingReceivables, symbol)}</td>
                      <td className="py-1.5 px-3 text-center num">{row.collectionRatio}%</td>
                      <td className="py-1.5 px-3 text-center num">{row.onTimeRate}%</td>
                      <td className="py-1.5 px-3 text-center num font-bold text-brand-700 dark:text-emerald-400">
                        {row.score} / 100
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {/* Single Item Trace Report */}
        {report === 'single_item_trace' && effectiveTraceItem && singleItemTraceData && (
          <div className="p-3 sm:p-4 space-y-2.5" data-testid="single-item-trace-report">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display font-extrabold text-slate-900 dark:text-slate-100">
                  {effectiveTraceItem.name}
                </span>
                <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                  {effectiveTraceItem.code}
                </span>
                <span className="text-slate-500">
                  {effectiveTraceItem.itemType} · {effectiveTraceItem.unit}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 num text-[11px]">
                <span>
                  البيع: <strong className="text-slate-900 dark:text-slate-100">{formatMoney(effectiveTraceItem.sellPrice, symbol)}</strong>
                </span>
                {canViewCostPrice && (
                  <span>
                    التكلفة: <strong className="text-slate-900 dark:text-slate-100">{formatMoney(effectiveTraceItem.costPrice, symbol)}</strong>
                  </span>
                )}
                <span>
                  الرصيد الفعلي:{' '}
                  <strong className="text-emerald-700 dark:text-emerald-400">
                    {formatInventoryStockUnit(effectiveTraceItem, getItemTotalStock(effectiveTraceItem), unitDisplayMode)}
                  </strong>
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">رصيد أول الفترة</div>
                <div className="font-bold num mt-0.5">
                  {formatInventoryStockUnit(effectiveTraceItem, singleItemTraceData.openingBalance, unitDisplayMode)}
                </div>
              </div>
              <div className="p-2.5 rounded border border-emerald-200 dark:border-emerald-900">
                <div className="text-emerald-700 dark:text-emerald-400">إجمالي الوارد (+)</div>
                <div className="font-bold num mt-0.5">
                  {formatInventoryStockUnit(effectiveTraceItem, singleItemTraceData.totalIn, unitDisplayMode)}
                </div>
              </div>
              <div className="p-2.5 rounded border border-rose-200 dark:border-rose-900">
                <div className="text-rose-700 dark:text-rose-400">إجمالي المنصرف (-)</div>
                <div className="font-bold num mt-0.5">
                  {formatInventoryStockUnit(effectiveTraceItem, singleItemTraceData.totalOut, unitDisplayMode)}
                </div>
              </div>
              <div className="p-2.5 rounded border border-brand-200 dark:border-brand-900">
                <div className="text-brand-700 dark:text-emerald-400">الرصيد الختامي</div>
                <div className="font-bold num mt-0.5">
                  {formatInventoryStockUnit(effectiveTraceItem, singleItemTraceData.closingBalance, unitDisplayMode)}
                </div>
              </div>
            </div>
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2 px-3">التاريخ</th>
                    <th className="text-right py-2 px-3">المستند</th>
                    <th className="text-right py-2 px-3">الحركة</th>
                    <th className="text-right py-2 px-3">الفرع</th>
                    <th className="text-right py-2 px-3">الجهة / البيان</th>
                    <th className="text-left py-2 px-3">وارد</th>
                    <th className="text-left py-2 px-3">منصرف</th>
                    <th className="text-left py-2 px-3">الرصيد المتحرك</th>
                    <th className="text-center py-2 px-2 no-print">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {singleItemTraceData.rows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-6 text-center text-slate-400">لا توجد حركات للصنف خلال الفترة.</td>
                    </tr>
                  ) : (
                    singleItemTraceData.rows.map((r) => {
                      const isInv = r.id.startsWith('inv-');
                      return (
                        <tr key={r.id}>
                          <td className="py-1.5 px-3 num text-slate-500 whitespace-nowrap">{r.date}</td>
                          <td className="py-1.5 px-3 font-mono whitespace-nowrap">{r.docNumber}</td>
                          <td className="py-1.5 px-3 font-semibold whitespace-nowrap">{r.movementLabel}</td>
                          <td className="py-1.5 px-3 text-slate-500 whitespace-nowrap">{r.branchName}</td>
                          <td className="py-1.5 px-3">{r.partyOrRef}</td>
                          <td className="py-1.5 px-3 text-left num text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                            {r.qtyIn > 0 ? formatInventoryStockUnit(effectiveTraceItem, r.qtyIn, unitDisplayMode) : '—'}
                          </td>
                          <td className="py-1.5 px-3 text-left num text-rose-700 dark:text-rose-400 whitespace-nowrap">
                            {r.qtyOut > 0 ? formatInventoryStockUnit(effectiveTraceItem, r.qtyOut, unitDisplayMode) : '—'}
                          </td>
                          <td className="py-1.5 px-3 text-left num font-bold whitespace-nowrap">
                            {formatInventoryStockUnit(effectiveTraceItem, r.runningBalance, unitDisplayMode)}
                          </td>
                          <td className="py-1.5 px-2 text-center no-print whitespace-nowrap">
                            {isInv ? (
                              <button
                                type="button"
                                onClick={() => setDrillDownTarget({ docType: 'invoice', docNumber: r.docNumber })}
                                className="h-6 px-2 rounded bg-[#0f3b6f] hover:bg-[#1b59a3] text-white text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Eye className="w-3 h-3" />
                                <span>عرض</span>
                              </button>
                            ) : (
                              <span className="text-slate-300">—</span>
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
        )}
        {report === 'single_item_trace' && !effectiveTraceItem && (
          <div className="p-8 text-center text-xs text-slate-400">
            لا توجد أصناف مسجلة في هذا الفرع بعد — أضف صنفاً لعرض كشفه وسجل حركته.
          </div>
        )}

        {/* Expiry & Low Stock Alert Report */}
        {report === 'expiry_alert' && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-right py-2 px-3">الكود</th>
                  <th className="text-right py-2 px-3">الصنف</th>
                  <th className="text-right py-2 px-3">تاريخ الانتهاء</th>
                  <th className="text-left py-2 px-3">الرصيد</th>
                  <th className="text-left py-2 px-3">حد إعادة الطلب</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {scopedItems
                  .filter((i) => getItemTotalStock(i) <= i.reorderLevel || Boolean(i.expiryDate))
                  .map((i) => (
                    <tr key={i.id}>
                      <td className="py-1.5 px-3 font-mono text-slate-500">{i.code}</td>
                      <td className="py-1.5 px-3 font-semibold">{i.name}</td>
                      <td className="py-1.5 px-3 num">{i.expiryDate || '—'}</td>
                      <td className="py-1.5 px-3 text-left num font-bold text-red-600">
                        {formatInventoryStockUnit(i, getItemTotalStock(i), unitDisplayMode)}
                      </td>
                      <td className="py-1.5 px-3 text-left num">{i.reorderLevel}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Stocktake Variance Report */}
        {report === 'stocktake_variance' && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-right py-2 px-3">رقم الجرد</th>
                  <th className="text-right py-2 px-3">التاريخ</th>
                  <th className="text-right py-2 px-3">المخزن</th>
                  <th className="text-center py-2 px-3">عدد الأصناف</th>
                  <th className="text-left py-2 px-3">صافي فرق القيمة</th>
                  <th className="text-right py-2 px-3">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(state.stocktakeReports || []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">لا توجد جلسات جرد فعلي مسجلة بعد.</td>
                  </tr>
                ) : (
                  (state.stocktakeReports || []).map((st) => (
                    <tr key={st.id}>
                      <td className="py-1.5 px-3 font-mono">{st.reportNumber}</td>
                      <td className="py-1.5 px-3 num">{st.date}</td>
                      <td className="py-1.5 px-3">{st.warehouseName}</td>
                      <td className="py-1.5 px-3 text-center num">{st.lines.length}</td>
                      <td className="py-1.5 px-3 text-left num font-bold">{formatMoney(st.netVarianceValue, symbol)}</td>
                      <td className="py-1.5 px-3">
                        {st.status === 'settled'
                          ? 'مُسوّى'
                          : st.status === 'sent_to_admin'
                            ? 'بانتظار الإدارة'
                            : st.status === 'rejected'
                              ? 'مرفوض'
                              : 'محفوظ'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Separate Group Totals Report (Customers / Items / Suppliers) */}
        {report === 'group_balances_summary' && (
          <div className="p-4 space-y-3 text-xs" data-testid="group-balances-summary-report">
            <div className="flex flex-wrap items-center justify-between gap-2 no-print">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setGroupSummaryMode('customers')}
                  className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                    groupSummaryMode === 'customers'
                      ? 'bg-[#1b59a3] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  مجموعات العملاء ({customerGroupTotalsData.grandTotals.groupCount})
                </button>
                <button
                  type="button"
                  onClick={() => setGroupSummaryMode('items')}
                  className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                    groupSummaryMode === 'items'
                      ? 'bg-[#1b59a3] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  مجموعات الأصناف ({itemGroupTotalsData.grandTotals.groupCount})
                </button>
                <button
                  type="button"
                  onClick={() => setGroupSummaryMode('suppliers')}
                  className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                    groupSummaryMode === 'suppliers'
                      ? 'bg-[#1b59a3] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  مجموعات الموردين ({supplierGroupTotalsData.grandTotals.groupCount})
                </button>
              </div>
              {groupSummaryMode === 'customers' && (
                <span className="text-[11px] text-slate-500">
                  اضغط على أي مجموعة لعرض تفاصيل الحسابات بداخلها
                </span>
              )}
            </div>

            {groupSummaryMode === 'customers' && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                    <div className="text-[11px] text-slate-500">عدد المجموعات / العملاء</div>
                    <div className="font-bold num text-slate-900 dark:text-white mt-0.5">
                      {customerGroupTotalsData.grandTotals.groupCount} مجموعة · {customerGroupTotalsData.grandTotals.customerCount} عميل
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900">
                    <div className="text-[11px] text-slate-500">إجمالي الأرصدة الافتتاحية</div>
                    <div className="font-bold num text-sky-800 dark:text-sky-300 mt-0.5">
                      {formatMoney(customerGroupTotalsData.grandTotals.openingBalance, symbol)}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                    <div className="text-[11px] text-slate-500">إجمالي التحصيلات (القبض)</div>
                    <div className="font-bold num text-emerald-700 dark:text-emerald-400 mt-0.5">
                      {formatMoney(customerGroupTotalsData.grandTotals.collectionsTotal, symbol)}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900">
                    <div className="text-[11px] text-slate-500">صافي إجمالي المبالغ المستحقة</div>
                    <div className="font-bold num text-amber-800 dark:text-amber-300 mt-0.5">
                      {formatMoney(customerGroupTotalsData.grandTotals.closingBalance, symbol)}
                    </div>
                  </div>
                </div>
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="text-right py-2.5 px-3 font-bold">المجموعة</th>
                        <th className="text-center py-2.5 px-2 font-medium">العملاء</th>
                        <th className="text-left py-2.5 px-3 font-medium">افتتاحي</th>
                        <th className="text-left py-2.5 px-3 font-medium">مبيعات آجلة</th>
                        <th className="text-left py-2.5 px-3 font-medium">مرتجعات</th>
                        <th className="text-left py-2.5 px-3 font-medium">تحصيلات</th>
                        <th className="text-left py-2.5 px-3 font-bold">الإجمالي المستحق</th>
                        <th className="text-center py-2.5 px-2 font-medium">النسبة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {customerGroupTotalsData.rows.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-8 text-center text-slate-500">
                            لا توجد مجموعات عملاء مطابقة للفرع أو الفترة الحالية.
                          </td>
                        </tr>
                      ) : (
                        customerGroupTotalsData.rows.map((grp) => {
                          const isExp = Boolean(expandedGroupKeys[grp.groupKey]);
                          return (
                            <React.Fragment key={grp.groupKey}>
                              <tr
                                onClick={() =>
                                  setExpandedGroupKeys((prev) => ({
                                    ...prev,
                                    [grp.groupKey]: !isExp,
                                  }))
                                }
                                className="cursor-pointer hover:bg-sky-50/60 dark:hover:bg-slate-800/50 transition-colors"
                              >
                                <td className="py-2.5 px-3 font-bold text-[#0c2747] dark:text-slate-100">
                                  <span className="inline-block ml-1.5 text-[10px] text-[#1b59a3] dark:text-sky-400">
                                    {isExp ? '▼' : '◀'}
                                  </span>
                                  {grp.groupName}
                                </td>
                                <td className="py-2.5 px-2 text-center num">{grp.customerCount}</td>
                                <td className="py-2.5 px-3 text-left num">{formatMoney(grp.openingBalance, symbol)}</td>
                                <td className="py-2.5 px-3 text-left num">{formatMoney(grp.creditSales, symbol)}</td>
                                <td className="py-2.5 px-3 text-left num text-rose-700 dark:text-rose-400">
                                  {formatMoney(grp.returnsTotal, symbol)}
                                </td>
                                <td className="py-2.5 px-3 text-left num text-emerald-700 dark:text-emerald-400">
                                  {formatMoney(grp.collectionsTotal, symbol)}
                                </td>
                                <td className="py-2.5 px-3 text-left num font-extrabold text-[#154682] dark:text-sky-300">
                                  {formatMoney(grp.closingBalance, symbol)}
                                </td>
                                <td className="py-2.5 px-2 text-center num font-bold text-slate-600 dark:text-slate-300">
                                  {grp.sharePercent}%
                                </td>
                              </tr>
                              {isExp &&
                                grp.customers.map((c) => {
                                  const cleanDigits = (c.phone || '').replace(/[^\d+]/g, '');
                                  const waDigits = cleanDigits.replace(/[^\d]/g, '');
                                  const waHref = waDigits
                                    ? `https://wa.me/${waDigits.startsWith('0') ? '967' + waDigits.slice(1) : waDigits}?text=${encodeURIComponent(`مرحباً ${c.name}، إجمالي رصيدكم الحالي هو ${formatMoney(c.closingBalance, symbol)}.`)}`
                                    : null;
                                  return (
                                    <tr key={c.id} className="bg-slate-50/70 dark:bg-slate-950/60 text-[11px]">
                                      <td className="py-1.5 pr-8 pl-3">
                                        <span className="font-mono text-slate-400 ml-1.5">{c.code}</span>
                                        <span className="font-semibold text-slate-800 dark:text-slate-200">{c.name}</span>
                                        {cleanDigits && (
                                          <span className="inline-flex items-center gap-1 mr-2 no-print">
                                            <a
                                              href={`tel:${cleanDigits}`}
                                              onClick={(e) => e.stopPropagation()}
                                              className="p-0.5 text-sky-700 dark:text-sky-400 hover:underline"
                                              title="اتصال مباشر"
                                            >
                                              <Phone className="w-3 h-3" />
                                            </a>
                                            {waHref && (
                                              <a
                                                href={waHref}
                                                onClick={(e) => e.stopPropagation()}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="p-0.5 text-emerald-700 dark:text-emerald-400 hover:underline"
                                                title="رسالة واتساب"
                                              >
                                                <MessageCircle className="w-3 h-3" />
                                              </a>
                                            )}
                                          </span>
                                        )}
                                      </td>
                                      <td className="py-1.5 px-2 text-center text-slate-400">—</td>
                                      <td className="py-1.5 px-3 text-left num text-slate-600 dark:text-slate-400">
                                        {formatMoney(c.openingBalance, symbol)}
                                      </td>
                                      <td className="py-1.5 px-3 text-left num text-slate-600 dark:text-slate-400">
                                        {formatMoney(c.creditSales, symbol)}
                                      </td>
                                      <td className="py-1.5 px-3 text-left num text-slate-600 dark:text-slate-400">
                                        {formatMoney(c.returnsTotal, symbol)}
                                      </td>
                                      <td className="py-1.5 px-3 text-left num text-emerald-700 dark:text-emerald-400">
                                        {formatMoney(c.collectionsTotal, symbol)}
                                      </td>
                                      <td className="py-1.5 px-3 text-left num font-bold text-slate-900 dark:text-slate-100">
                                        {formatMoney(c.closingBalance, symbol)}
                                      </td>
                                      <td className="py-1.5 px-2 text-center">
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setFollowUpTarget({
                                              id: c.id,
                                              name: c.name,
                                              phone: c.phone || '',
                                              branchId: c.branchId,
                                              balance: c.closingBalance,
                                              mode: 'promise',
                                            });
                                          }}
                                          className="text-[10px] font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer no-print"
                                        >
                                          موعد سداد
                                        </button>
                                      </td>
                                    </tr>
                                  );
                                })}
                            </React.Fragment>
                          );
                        })
                      )}
                    </tbody>
                    {customerGroupTotalsData.rows.length > 0 && (
                      <tfoot className="bg-[#edf4fc] dark:bg-slate-800 font-bold text-[#0c2747] dark:text-white border-t-2 border-[#84a5cc] dark:border-slate-600">
                        <tr>
                          <td className="py-2.5 px-3">الإجمالي العام لجميع المجموعات</td>
                          <td className="py-2.5 px-2 text-center num">{customerGroupTotalsData.grandTotals.customerCount}</td>
                          <td className="py-2.5 px-3 text-left num">{formatMoney(customerGroupTotalsData.grandTotals.openingBalance, symbol)}</td>
                          <td className="py-2.5 px-3 text-left num">{formatMoney(customerGroupTotalsData.grandTotals.creditSales, symbol)}</td>
                          <td className="py-2.5 px-3 text-left num">{formatMoney(customerGroupTotalsData.grandTotals.returnsTotal, symbol)}</td>
                          <td className="py-2.5 px-3 text-left num text-emerald-700 dark:text-emerald-400">
                            {formatMoney(customerGroupTotalsData.grandTotals.collectionsTotal, symbol)}
                          </td>
                          <td className="py-2.5 px-3 text-left num font-extrabold">
                            {formatMoney(customerGroupTotalsData.grandTotals.closingBalance, symbol)}
                          </td>
                          <td className="py-2.5 px-2 text-center num">100%</td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </>
            )}

            {groupSummaryMode === 'items' && (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2.5 px-3 font-bold">مجموعة الصنف</th>
                      <th className="text-center py-2.5 px-2 font-medium">عدد الأصناف</th>
                      <th className="text-left py-2.5 px-3 font-medium">إجمالي الكمية</th>
                      <th className="text-left py-2.5 px-3 font-medium">قيمة التكلفة</th>
                      <th className="text-left py-2.5 px-3 font-medium">قيمة البيع المتوقعة</th>
                      <th className="text-left py-2.5 px-3 font-bold">الربح المتوقع</th>
                      <th className="text-center py-2.5 px-2 font-medium">النسبة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {itemGroupTotalsData.rows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-500">لا توجد مجموعات أصناف في هذا الفرع.</td>
                      </tr>
                    ) : (
                      itemGroupTotalsData.rows.map((r) => (
                        <tr key={r.groupKey}>
                          <td className="py-2 px-3 font-bold">{r.groupName}</td>
                          <td className="py-2 px-2 text-center num">{r.itemCount}</td>
                          <td className="py-2 px-3 text-left num">{r.totalQty.toLocaleString('en-US')}</td>
                          <td className="py-2 px-3 text-left num">{canViewCostPrice ? formatMoney(r.totalCostValue, symbol) : '—'}</td>
                          <td className="py-2 px-3 text-left num font-semibold">{formatMoney(r.totalSellValue, symbol)}</td>
                          <td className="py-2 px-3 text-left num font-bold text-emerald-700 dark:text-emerald-400">
                            {canViewCostPrice ? formatMoney(r.expectedProfit, symbol) : '—'}
                          </td>
                          <td className="py-2 px-2 text-center num font-bold">{r.sharePercent}%</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  {itemGroupTotalsData.rows.length > 0 && (
                    <tfoot className="bg-[#edf4fc] dark:bg-slate-800 font-bold border-t-2 border-[#84a5cc] dark:border-slate-600">
                      <tr>
                        <td className="py-2.5 px-3">الإجمالي العام</td>
                        <td className="py-2.5 px-2 text-center num">{itemGroupTotalsData.grandTotals.itemCount}</td>
                        <td className="py-2.5 px-3 text-left num">{itemGroupTotalsData.grandTotals.totalQty.toLocaleString('en-US')}</td>
                        <td className="py-2.5 px-3 text-left num">{canViewCostPrice ? formatMoney(itemGroupTotalsData.grandTotals.totalCostValue, symbol) : '—'}</td>
                        <td className="py-2.5 px-3 text-left num">{formatMoney(itemGroupTotalsData.grandTotals.totalSellValue, symbol)}</td>
                        <td className="py-2.5 px-3 text-left num text-emerald-700 dark:text-emerald-400">
                          {canViewCostPrice ? formatMoney(itemGroupTotalsData.grandTotals.expectedProfit, symbol) : '—'}
                        </td>
                        <td className="py-2.5 px-2 text-center num">100%</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            )}

            {groupSummaryMode === 'suppliers' && (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2.5 px-3 font-bold">مجموعة الموردين / المدينة</th>
                      <th className="text-center py-2.5 px-2 font-medium">عدد الموردين</th>
                      <th className="text-left py-2.5 px-3 font-medium">افتتاحي</th>
                      <th className="text-left py-2.5 px-3 font-medium">مشتريات</th>
                      <th className="text-left py-2.5 px-3 font-medium">مرتجعات</th>
                      <th className="text-left py-2.5 px-3 font-medium">مدفوعات</th>
                      <th className="text-left py-2.5 px-3 font-bold">المستحق للموردين</th>
                      <th className="text-center py-2.5 px-2 font-medium">النسبة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {supplierGroupTotalsData.rows.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-slate-500">لا توجد مجموعات موردين في هذا الفرع.</td>
                      </tr>
                    ) : (
                      supplierGroupTotalsData.rows.map((r) => (
                        <tr key={r.groupKey}>
                          <td className="py-2 px-3 font-bold">{r.groupName}</td>
                          <td className="py-2 px-2 text-center num">{r.supplierCount}</td>
                          <td className="py-2 px-3 text-left num">{formatMoney(r.openingBalance, symbol)}</td>
                          <td className="py-2 px-3 text-left num">{formatMoney(r.purchasesTotal, symbol)}</td>
                          <td className="py-2 px-3 text-left num">{formatMoney(r.returnsTotal, symbol)}</td>
                          <td className="py-2 px-3 text-left num text-emerald-700 dark:text-emerald-400">{formatMoney(r.paymentsTotal, symbol)}</td>
                          <td className="py-2 px-3 text-left num font-bold text-[#154682] dark:text-sky-300">{formatMoney(r.closingBalance, symbol)}</td>
                          <td className="py-2 px-2 text-center num font-bold">{r.sharePercent}%</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  {supplierGroupTotalsData.rows.length > 0 && (
                    <tfoot className="bg-[#edf4fc] dark:bg-slate-800 font-bold border-t-2 border-[#84a5cc] dark:border-slate-600">
                      <tr>
                        <td className="py-2.5 px-3">الإجمالي العام</td>
                        <td className="py-2.5 px-2 text-center num">{supplierGroupTotalsData.grandTotals.supplierCount}</td>
                        <td className="py-2.5 px-3 text-left num">{formatMoney(supplierGroupTotalsData.grandTotals.openingBalance, symbol)}</td>
                        <td className="py-2.5 px-3 text-left num">{formatMoney(supplierGroupTotalsData.grandTotals.purchasesTotal, symbol)}</td>
                        <td className="py-2.5 px-3 text-left num">{formatMoney(supplierGroupTotalsData.grandTotals.returnsTotal, symbol)}</td>
                        <td className="py-2.5 px-3 text-left num">{formatMoney(supplierGroupTotalsData.grandTotals.paymentsTotal, symbol)}</td>
                        <td className="py-2.5 px-3 text-left num font-extrabold">{formatMoney(supplierGroupTotalsData.grandTotals.closingBalance, symbol)}</td>
                        <td className="py-2.5 px-2 text-center num">100%</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            )}
          </div>
        )}

        {/* Region Customers Report */}
        {report === 'region_customers' && (
          <div className="space-y-3 p-4">
            <div className="flex items-center gap-1.5 no-print text-xs">
              <button
                type="button"
                onClick={() => setRegionTabMode('regions')}
                className={`px-3 py-1 rounded font-semibold cursor-pointer ${
                  regionTabMode === 'regions' ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-slate-800'
                }`}
              >
                كشف المناطق ({regionRows.length})
              </button>
              <button
                type="button"
                onClick={() => setRegionTabMode('suspended')}
                className={`px-3 py-1 rounded font-semibold cursor-pointer ${
                  regionTabMode === 'suspended' ? 'bg-red-600 text-white' : 'bg-slate-100 dark:bg-slate-800'
                }`}
              >
                العملاء الموقوفون ({suspendedCustomersList.length})
              </button>
            </div>
            {regionTabMode === 'regions' ? (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2 px-3 font-medium">المنطقة</th>
                      <th className="text-left py-2 px-3 font-medium">الفواتير</th>
                      <th className="text-left py-2 px-3 font-medium">المبيعات</th>
                      <th className="text-left py-2 px-3 font-medium">التكلفة</th>
                      <th className="text-left py-2 px-3 font-medium">مجمل الربح</th>
                      <th className="text-left py-2 px-3 font-medium">الذمم القائمة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {regionRows.map((r) => (
                      <tr key={r.reg.id}>
                        <td className="py-2 px-3 font-semibold">{r.reg.name}</td>
                        <td className="py-2 px-3 text-left num">{r.count}</td>
                        <td className="py-2 px-3 text-left num font-medium">{formatMoney(r.sales, symbol)}</td>
                        <td className="py-2 px-3 text-left num text-slate-500">{formatMoney(r.cost, symbol)}</td>
                        <td className="py-2 px-3 text-left num font-semibold text-emerald-700 dark:text-emerald-400">
                          {formatMoney(r.profit, symbol)}
                        </td>
                        <td className="py-2 px-3 text-left num">{formatMoney(r.debt, symbol)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2 px-3 font-medium">الكود</th>
                      <th className="text-right py-2 px-3 font-medium">العميل</th>
                      <th className="text-right py-2 px-3 font-medium">الفرع</th>
                      <th className="text-right py-2 px-3 font-medium">سبب الإيقاف</th>
                      <th className="text-left py-2 px-3 font-medium">الرصيد</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {suspendedCustomersList.map(({ customer, branchName }) => (
                      <tr key={customer.id}>
                        <td className="py-1.5 px-3 font-mono">{customer.code}</td>
                        <td className="py-1.5 px-3 font-semibold">{customer.name}</td>
                        <td className="py-1.5 px-3 text-slate-500">{branchName}</td>
                        <td className="py-1.5 px-3 text-red-600">{customer.suspendedReason || 'غير محدد'}</td>
                        <td className="py-1.5 px-3 text-left num font-bold">{formatMoney(customer.balance, symbol)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* 3. Branch Comparison */}
        {report === 'branch_comparison' && (
          !isAdminOrAllBranches ? (
            <div className="p-8 text-center text-xs text-red-700 dark:text-red-300 space-y-2">
              <Lock className="w-7 h-7 mx-auto opacity-80" />
              <div className="font-bold">يتطلب تقرير مقارنة الفروع صلاحية المدير العام أو عرض جميع الفروع.</div>
            </div>
          ) : (() => {
          const branchSummaryRows = state.branches
            .filter((b) =>
              currentUser.role !== 'admin'
                ? b.id === currentUser.branchId
                : effectiveBranchId === 'all' || b.id === effectiveBranchId
            )
            .map((b) => {
              const brS = state.invoices
                .filter((i) => i.branchId === b.id && i.type === 'sale' && i.date >= fromDate && i.date <= toDate)
                .reduce((s, i) => s + i.netTotal, 0);
              const brP = state.invoices
                .filter((i) => i.branchId === b.id && i.type === 'purchase' && i.date >= fromDate && i.date <= toDate)
                .reduce((s, i) => s + i.netTotal, 0);
              const brE = state.vouchers
                .filter(
                  (v) =>
                    v.branchId === b.id &&
                    (v.type === 'general_expense' || v.type === 'salary_payment') &&
                    v.date >= fromDate &&
                    v.date <= toDate
                )
                .reduce((s, v) => s + v.amount, 0);
              const brCD = state.customers.filter((c) => c.branchId === b.id).reduce((s, c) => s + c.balance, 0);
              const brSD = state.suppliers.filter((u) => u.branchId === b.id).reduce((s, u) => s + u.balance, 0);
              const brCB = state.cashboxes.filter((c) => c.branchId === b.id).reduce((s, c) => s + c.balance, 0);
              return { branch: b, brS, brP, brE, brCD, brSD, brCB };
            });
          const totals = branchSummaryRows.reduce(
            (acc, r) => ({
              brS: acc.brS + r.brS,
              brP: acc.brP + r.brP,
              brE: acc.brE + r.brE,
              brCD: acc.brCD + r.brCD,
              brSD: acc.brSD + r.brSD,
              brCB: acc.brCB + r.brCB,
            }),
            { brS: 0, brP: 0, brE: 0, brCD: 0, brSD: 0, brCB: 0 }
          );
          return (
            <div className="space-y-3 p-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="p-2.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                  <div className="text-slate-500">إجمالي المبيعات المجمّع</div>
                  <div className="font-bold num text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {formatMoney(totals.brS, symbol)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900">
                  <div className="text-slate-500">إجمالي المصروفات المجمّع</div>
                  <div className="font-bold num text-red-700 dark:text-red-400 mt-0.5">
                    {formatMoney(totals.brE, symbol)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900">
                  <div className="text-slate-500">إجمالي ذمم العملاء</div>
                  <div className="font-bold num text-amber-800 dark:text-amber-300 mt-0.5">
                    {formatMoney(totals.brCD, symbol)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900">
                  <div className="text-slate-500">إجمالي سيولة الصناديق</div>
                  <div className="font-bold num text-sky-700 dark:text-sky-400 mt-0.5">
                    {formatMoney(totals.brCB, symbol)}
                  </div>
                </div>
              </div>
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2.5 px-4 font-medium">الفرع</th>
                      <th className="text-left py-2.5 px-4 font-medium">المبيعات</th>
                      <th className="text-left py-2.5 px-4 font-medium">المشتريات</th>
                      <th className="text-left py-2.5 px-4 font-medium">المصروفات</th>
                      <th className="text-left py-2.5 px-4 font-medium">ذمم العملاء</th>
                      <th className="text-left py-2.5 px-4 font-medium">ذمم الموردين</th>
                      <th className="text-left py-2.5 px-4 font-medium">أرصدة الصناديق</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {branchSummaryRows.map(({ branch: b, brS, brP, brE, brCD, brSD, brCB }) => (
                      <tr key={b.id}>
                        <td className="py-3 px-4 font-semibold">{b.name}</td>
                        <td className="py-3 px-4 text-left num">{formatMoney(brS, symbol)}</td>
                        <td className="py-3 px-4 text-left num">{formatMoney(brP, symbol)}</td>
                        <td className="py-3 px-4 text-left num text-red-700 dark:text-red-400">
                          {formatMoney(brE, symbol)}
                        </td>
                        <td className="py-3 px-4 text-left num">{formatMoney(brCD, symbol)}</td>
                        <td className="py-3 px-4 text-left num">{formatMoney(brSD, symbol)}</td>
                        <td className="py-3 px-4 text-left num font-bold text-emerald-700 dark:text-emerald-400">
                          {formatMoney(brCB, symbol)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-100 dark:bg-slate-800 font-bold border-t-2 border-slate-300 dark:border-slate-700">
                    <tr>
                      <td className="py-2.5 px-4">الإجمالي المجمع ({branchSummaryRows.length} فروع)</td>
                      <td className="py-2.5 px-4 text-left num">{formatMoney(totals.brS, symbol)}</td>
                      <td className="py-2.5 px-4 text-left num">{formatMoney(totals.brP, symbol)}</td>
                      <td className="py-2.5 px-4 text-left num text-red-700 dark:text-red-400">
                        {formatMoney(totals.brE, symbol)}
                      </td>
                      <td className="py-2.5 px-4 text-left num">{formatMoney(totals.brCD, symbol)}</td>
                      <td className="py-2.5 px-4 text-left num">{formatMoney(totals.brSD, symbol)}</td>
                      <td className="py-2.5 px-4 text-left num text-emerald-700 dark:text-emerald-400">
                        {formatMoney(totals.brCB, symbol)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          );
        })()
        )}

        {/* 4. Cashbox Statement */}
        {report === 'cashbox_statement' && (
          <div>
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <span className="text-slate-500">إجمالي المقبوضات (الداخل):</span>
                <div className="text-base font-bold num text-emerald-700 dark:text-emerald-400 mt-0.5">
                  {formatMoney(
                    cashboxTx.filter((v) => v.direction === 'in').reduce((s, v) => s + v.amount, 0),
                    symbol
                  )}
                </div>
              </div>
              <div>
                <span className="text-slate-500">إجمالي المصروفات (الخارج):</span>
                <div className="text-base font-bold num text-red-700 dark:text-red-400 mt-0.5">
                  {formatMoney(
                    cashboxTx.filter((v) => v.direction === 'out').reduce((s, v) => s + v.amount, 0),
                    symbol
                  )}
                </div>
              </div>
              <div>
                <span className="text-slate-500">الرصيد الحالي للصندوق المحدد:</span>
                <div className="text-base font-bold num mt-0.5">
                  {formatMoney(
                    scopedCashboxes
                      .filter((c) => selectedCashboxId === 'all' || c.id === selectedCashboxId)
                      .reduce((s, c) => s + c.balance, 0),
                    symbol
                  )}
                </div>
              </div>
            </div>
            {reportDepth === 'detailed' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium">رقم السند</th>
                    <th className="text-right py-2.5 px-4 font-medium">التاريخ</th>
                    <th className="text-right py-2.5 px-4 font-medium">النوع</th>
                    <th className="text-right py-2.5 px-4 font-medium">البيان</th>
                    <th className="text-left py-2.5 px-4 font-medium">قبض (+)</th>
                    <th className="text-left py-2.5 px-4 font-medium">صرف (-)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {cashboxTx.map((v) => (
                    <tr key={v.id}>
                      <td className="py-2.5 px-4 font-mono">{v.voucherNumber}</td>
                      <td className="py-2.5 px-4 num text-slate-500">{v.date}</td>
                      <td className="py-2.5 px-4">{getVoucherTypeLabel(v.type)}</td>
                      <td className="py-2.5 px-4">
                        {v.partyName ? `${v.partyName} — ` : ''}
                        {v.notes}
                      </td>
                      <td className="py-2.5 px-4 text-left num text-emerald-700 dark:text-emerald-400">
                        {v.direction === 'in' ? formatMoney(v.amount, symbol) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-left num text-red-700 dark:text-red-400">
                        {v.direction === 'out' ? formatMoney(v.amount, symbol) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            )}
          </div>
        )}

        {/* 5. Inventory Valuation Report */}
        {report === 'inventory_valuation' && (
          <div>
            {reportDepth === 'summary' ? (
              <div className="p-5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">إجمالي الأصناف المسجلة</div>
                  <div className="text-lg font-bold num mt-1">{scopedItems.length}</div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">إجمالي الوحدات المتوفرة</div>
                  <div className="text-lg font-bold num mt-1">
                    {scopedItems.reduce((s, i) => s + getItemTotalStock(i), 0).toLocaleString('en-US')}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900">
                  <div className="text-red-700 dark:text-red-400">أصناف تحت حد الطلب</div>
                  <div className="text-lg font-bold num text-red-700 dark:text-red-300 mt-1">
                    {scopedItems.filter((i) => getItemTotalStock(i) <= i.reorderLevel).length}
                  </div>
                </div>
                {canViewCostPrice && (
                  <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                    <div className="text-emerald-700 dark:text-emerald-400">إجمالي قيمة المخزون بالتكلفة</div>
                    <div className="text-lg font-bold num text-emerald-700 dark:text-emerald-300 mt-1">
                      {formatMoney(
                        scopedItems.reduce((s, i) => s + getItemTotalStock(i) * i.costPrice, 0),
                        symbol
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium">الكود</th>
                    <th className="text-right py-2.5 px-4 font-medium">الصنف</th>
                    <th className="text-right py-2.5 px-4 font-medium">النوع · الوحدة</th>
                    <th className="text-left py-2.5 px-4 font-medium">المتوفر</th>
                    <th className="text-left py-2.5 px-4 font-medium">حد الطلب</th>
                    {canViewCostPrice && (
                      <th className="text-left py-2.5 px-4 font-medium">القيمة بالتكلفة</th>
                    )}
                    <th className="text-right py-2.5 px-4 font-medium">الحالة</th>
                    <th className="text-center py-2.5 px-2 font-medium no-print">الكشف</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {scopedItems.map((i) => {
                    const q = getItemTotalStock(i);
                    const low = q <= i.reorderLevel;
                    return (
                      <tr key={i.id}>
                        <td className="py-2.5 px-4 font-mono text-slate-500">{i.code}</td>
                        <td className="py-2.5 px-4 font-semibold">{i.name}</td>
                        <td className="py-2.5 px-4 text-slate-500">
                          {i.itemType} · {i.unit}
                        </td>
                        <td className="py-2 px-3 text-left num font-bold">
                          {formatInventoryStockUnit(i, q, unitDisplayMode)}
                        </td>
                        <td className="py-2 px-3 text-left num text-slate-500">{i.reorderLevel}</td>
                        {canViewCostPrice && (
                          <td className="py-2 px-3 text-left num">
                            {formatMoney(q * i.costPrice, symbol)}
                          </td>
                        )}
                        <td className="py-2 px-3">
                          <span className={low ? 'text-red-700 dark:text-red-400 font-semibold' : 'text-emerald-700 dark:text-emerald-400'}>
                            {low ? 'قارب على النفاد' : 'متوفر'}
                          </span>
                        </td>
                        <td className="py-2 px-2 text-center no-print">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTraceItemId(i.id);
                              setReport('single_item_trace');
                            }}
                            className="px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                          >
                            كشف
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            )}
          </div>
        )}

        {/* 7. Transfers Report */}
        {report === 'transfers' && (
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
                  <th className="text-right py-2.5 px-4 font-medium">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {scopedStockTransfers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      لا توجد تحويلات مخزنية مطابقة للفرع أو الفترة الحالية.
                    </td>
                  </tr>
                ) : (
                  scopedStockTransfers.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2.5 px-4 font-mono">{t.transferNumber}</td>
                    <td className="py-2.5 px-4 num">{t.date}</td>
                    <td className="py-2.5 px-4">
                      {state.branches.find((b) => b.id === t.fromBranchId)?.name}
                    </td>
                    <td className="py-2.5 px-4">
                      {state.branches.find((b) => b.id === t.toBranchId)?.name}
                    </td>
                    <td className="py-2.5 px-4 font-medium">{t.itemName}</td>
                    <td className="py-2.5 px-4 text-left num font-semibold">
                      {t.quantity} {t.unit}
                    </td>
                    <td className="py-2.5 px-4">
                      {t.status === 'received'
                        ? 'مستلم'
                        : t.status === 'pending'
                        ? 'قيد الانتظار'
                        : 'ملغي'}
                    </td>
                  </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* 9. Immutable Audit Log */}
        {report === 'audit_log_report' && !canViewAuditLog && (
          <div className="p-8 text-center text-xs text-red-700 dark:text-red-300 space-y-2">
            <Lock className="w-8 h-8 mx-auto opacity-80" />
            <div className="font-bold text-sm">غير مصرح بالاطلاع على سجل التدقيق</div>
            <p className="text-slate-500">
              صلاحية عرض سجل الدخول والتعديل والحذف مقتصرة على مدير النظام أو من تم تفويضه.
            </p>
          </div>
        )}
        {report === 'audit_log_report' && canViewAuditLog && (
          <div>
            <div className="px-4 py-3 bg-[#edf4fc] dark:bg-slate-800/70 border-b border-[#b8cce2] dark:border-slate-700 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[#16365c] dark:text-sky-200 font-bold">
                  <Lock className="w-3.5 h-3.5 text-[#1b59a3] dark:text-emerald-400 shrink-0" />
                  <span>
                    سجل جلسات الدخول والتعديل والحذف — محمي للقراءة فقط (لا يمكن لأي مستخدم حذفه أو تعديله)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    exportToCsv(
                      `alkahlani-audit-log-${todayIso}.csv`,
                      ['الوقت', 'المستخدم', 'الدور', 'نوع العملية', 'الكيان', 'المرجع', 'قبل', 'بعد'],
                      scopedAuditLogs.map((a) => [
                        a.timestamp.slice(0, 19).replace('T', ' '),
                        a.userName,
                        getRoleLabel(a.userRole),
                        a.action,
                        a.entityType,
                        a.entityLabel,
                        a.oldValue || '',
                        a.newValue || '',
                      ])
                    )
                  }
                  className="erp-btn h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تصدير Excel/CSV</span>
                </button>
              </div>

              {/* KPI Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <div className="bg-white dark:bg-slate-900 border border-[#bfd1e5] dark:border-slate-700 rounded-[2px] px-2.5 py-1.5">
                  <div className="text-[10px] text-slate-500">إجمالي السجلات</div>
                  <div className="font-extrabold num text-[#154682] dark:text-sky-300">{auditStats.total}</div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-800 rounded-[2px] px-2.5 py-1.5">
                  <div className="text-[10px] text-emerald-700 dark:text-emerald-400">دخول وخروج</div>
                  <div className="font-extrabold num text-emerald-800 dark:text-emerald-300">{auditStats.sessions}</div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-red-300 dark:border-red-800 rounded-[2px] px-2.5 py-1.5">
                  <div className="text-[10px] text-red-700 dark:text-red-400">محاولات دخول فاشلة</div>
                  <div className="font-extrabold num text-red-700 dark:text-red-300">{auditStats.failed}</div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 rounded-[2px] px-2.5 py-1.5">
                  <div className="text-[10px] text-amber-800 dark:text-amber-400">التعديلات والتجاوز</div>
                  <div className="font-extrabold num text-amber-800 dark:text-amber-300">{auditStats.updates}</div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 rounded-[2px] px-2.5 py-1.5">
                  <div className="text-[10px] text-rose-700 dark:text-rose-400">عمليات الحذف</div>
                  <div className="font-extrabold num text-rose-800 dark:text-rose-300">{auditStats.deletes}</div>
                </div>
              </div>

              {/* Filter Buttons */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['all', 'الكل'],
                    ['sessions', 'جلسات الدخول والخروج'],
                    ['login_failed', 'دخول فاشل'],
                    ['create', 'إنشاء'],
                    ['update', 'تعديل'],
                    ['delete', 'حذف'],
                    ['override', 'تجاوز مدير'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setAuditActionFilter(key)}
                    className={`px-2.5 py-1 rounded-[2px] text-[11px] font-bold border cursor-pointer transition-colors ${
                      auditActionFilter === key
                        ? 'bg-[#1b59a3] text-white border-[#103665]'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-[#9bb7d8] dark:border-slate-700 hover:bg-[#dcebfa]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium">الوقت والتاريخ</th>
                    <th className="text-right py-2.5 px-4 font-medium">المستخدم</th>
                    <th className="text-right py-2.5 px-4 font-medium">العملية · الكيان</th>
                    <th className="text-right py-2.5 px-4 font-medium">القيمة السابقة (قبل)</th>
                    <th className="text-right py-2.5 px-4 font-medium">القيمة الجديدة (بعد)</th>
                    <th className="text-center py-2.5 px-3 font-medium w-24">انتقال</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {scopedAuditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        لا توجد سجلات مطابقة للفلتر المحدد.
                      </td>
                    </tr>
                  ) : scopedAuditLogs.map((a) => {
                    const actionMeta =
                      a.action === 'delete'
                        ? { text: 'حذف', cls: 'bg-red-100 text-red-800 border-red-300 dark:bg-red-950/60 dark:text-red-300' }
                        : a.action === 'login_failed'
                        ? { text: 'دخول فاشل', cls: 'bg-red-600 text-white border-red-800' }
                        : a.action === 'login'
                        ? { text: 'دخول', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300' }
                        : a.action === 'logout'
                        ? { text: 'خروج', cls: 'bg-slate-200 text-slate-800 border-slate-400 dark:bg-slate-700 dark:text-slate-200' }
                        : a.action === 'update'
                        ? { text: 'تعديل', cls: 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300' }
                        : a.action === 'override'
                        ? { text: 'تجاوز مدير', cls: 'bg-indigo-100 text-indigo-800 border-indigo-300 dark:bg-indigo-950/60 dark:text-indigo-300' }
                        : a.action === 'create'
                        ? { text: 'إنشاء', cls: 'bg-sky-100 text-sky-900 border-sky-300 dark:bg-sky-950/60 dark:text-sky-300' }
                        : { text: a.action, cls: 'bg-slate-100 text-slate-700 border-slate-300' };
                    return (
                    <tr
                      key={a.id}
                      className={
                        a.action === 'login_failed' || a.action === 'delete'
                          ? 'bg-red-50/40 dark:bg-red-950/15 hover:bg-red-50/70'
                          : a.isAdminOverride
                          ? 'bg-indigo-50/40 dark:bg-indigo-950/20 hover:bg-indigo-50/70'
                          : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/25'
                      }
                    >
                      <td className="py-2.5 px-4 num text-slate-500 whitespace-nowrap">
                        {a.timestamp.slice(0, 16).replace('T', ' ')}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="font-medium flex items-center gap-1.5">
                          <span>{a.userName}</span>
                          {a.isAdminOverride && (
                            <span className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                              (تعديل مدير)
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400">{getRoleLabel(a.userRole)}</div>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className={`inline-block px-1.5 py-0.5 ml-1.5 text-[10px] font-bold border rounded-[2px] ${actionMeta.cls}`}>
                          {actionMeta.text}
                        </span>
                        <span className="font-medium">{a.entityType}</span>{' '}
                        <span className="font-mono text-slate-500">· {a.entityLabel}</span>
                      </td>
                      <td className="py-2.5 px-4 text-slate-500 max-w-xs">
                        {a.fieldChanges && a.fieldChanges.length > 0 ? (
                          <div className="space-y-0.5 text-[11px]">
                            {a.fieldChanges.map((fc, i) => (
                              <div key={i}>
                                <span className="text-slate-400">{fc.field}: </span>
                                <span className="line-through text-red-600 dark:text-red-400">
                                  {fc.before}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="truncate block">{a.oldValue || '—'}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-slate-800 dark:text-slate-200 max-w-sm">
                        {a.fieldChanges && a.fieldChanges.length > 0 ? (
                          <div className="space-y-0.5 text-[11px]">
                            {a.fieldChanges.map((fc, i) => (
                              <div key={i}>
                                <span className="text-slate-400">{fc.field}: </span>
                                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                  {fc.after}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span>{a.newValue || '—'}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        {a.targetNav ? (
                          <button
                            type="button"
                            onClick={() =>
                              jumpToRecord({
                                nav: a.targetNav!,
                                branchId: a.branchId || undefined,
                                tab: a.targetTab,
                                recordId: a.targetRecordId || a.entityId,
                              })
                            }
                            className="inline-flex items-center gap-0.5 px-2 py-1 text-[11px] font-semibold text-brand-700 dark:text-emerald-400 hover:bg-brand-50 dark:hover:bg-emerald-950/40 rounded cursor-pointer"
                            title="الانتقال المباشر إلى المستند"
                          >
                            <span>فتح</span>
                            <ArrowUpLeft className="w-3 h-3" />
                          </button>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 10. Payroll & Employee Performance Report */}
        {report === 'payroll_attendance' && (
          <div>
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-display font-bold">تقرير أداء الموظفين</h2>
                <p className="text-xs text-slate-500 mt-0.5 num">
                  الفترة: {fromDate} إلى {toDate}
                </p>
              </div>
              <div className="text-xs text-slate-500 num">
                إجمالي الموظفين: {employeeRows.length}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium">الموظف · الصلاحية</th>
                    <th className="text-right py-2.5 px-4 font-medium">الفرع</th>
                    <th className="text-left py-2.5 px-4 font-medium">فواتير البيع</th>
                    <th className="text-left py-2.5 px-4 font-medium">إجمالي المبيعات</th>
                    <th className="text-left py-2.5 px-4 font-medium">المردودات</th>
                    <th className="text-left py-2.5 px-4 font-medium">صافي المبيعات</th>
                    <th className="text-left py-2.5 px-4 font-medium">السندات</th>
                    <th className="text-left py-2.5 px-4 font-medium">التحصيلات</th>
                    <th className="text-left py-2.5 px-4 font-medium">تجاوزات المميز</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {employeeRows.map((r) => (
                    <tr key={r.user.id}>
                      <td className="py-3 px-4">
                        <div className="font-semibold">{r.user.fullName}</div>
                        <div className="text-[11px] text-slate-500">
                          {getRoleLabel(r.user.role)}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-500">{r.branchName}</td>
                      <td className="py-3 px-4 text-left num">{r.salesCount}</td>
                      <td className="py-3 px-4 text-left num">{formatMoney(r.salesTotal, symbol)}</td>
                      <td className="py-3 px-4 text-left num text-red-700 dark:text-red-400">
                        {r.returnsTotal > 0 ? formatMoney(r.returnsTotal, symbol) : '—'}
                      </td>
                      <td className="py-3 px-4 text-left num font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatMoney(r.netSales, symbol)}
                      </td>
                      <td className="py-3 px-4 text-left num">{r.vouchersCount}</td>
                      <td className="py-3 px-4 text-left num">
                        {formatMoney(r.collectionsTotal, symbol)}
                      </td>
                      <td className="py-3 px-4 text-left num">
                        <span
                          className={
                            r.overridesCount > 0
                              ? 'text-amber-700 dark:text-amber-400 font-semibold'
                              : 'text-slate-400'
                          }
                        >
                          {r.overridesCount}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 10b. Unified Worker Expenses & Attendance Report */}
        {report === 'worker_expenses_attendance' && (
          <div data-testid="worker-expenses-attendance-report">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 no-print">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="worker-report-mode-branch"
                  onClick={() => setWorkerReportMode('branch_total')}
                  className={`h-7 px-2.5 text-[11px] font-bold rounded-md border cursor-pointer ${
                    workerReportMode === 'branch_total'
                      ? 'bg-[#154682] text-white border-[#154682]'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  إجمالي الفرع
                </button>
                {workerExpenseReport.isAdmin && (
                  <button
                    type="button"
                    data-testid="worker-report-mode-all-branches"
                    onClick={() => setWorkerReportMode('all_branches')}
                    className={`h-7 px-2.5 text-[11px] font-bold rounded-md border cursor-pointer ${
                      workerReportMode === 'all_branches'
                        ? 'bg-[#154682] text-white border-[#154682]'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    ملخص جميع الفروع
                  </button>
                )}
                <button
                  type="button"
                  data-testid="worker-report-mode-single"
                  onClick={() => setWorkerReportMode('single_employee')}
                  className={`h-7 px-2.5 text-[11px] font-bold rounded-md border cursor-pointer ${
                    workerReportMode === 'single_employee'
                      ? 'bg-[#154682] text-white border-[#154682]'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  تفصيلي موظف واحد
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <label className="flex items-center gap-1 font-semibold text-slate-600 dark:text-slate-300">
                  <span>الشهر:</span>
                  <input
                    type="month"
                    value={workerReportMonth}
                    onChange={(e) => setWorkerReportMonth(e.target.value)}
                    className="h-7 px-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-[11px]"
                  />
                </label>
                {workerReportMode === 'single_employee' && (
                  <select
                    value={workerExpenseReport.selectedEmpRow?.emp.id || ''}
                    onChange={(e) => setWorkerReportEmpId(e.target.value)}
                    aria-label="اختيار الموظف"
                    className="h-7 px-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-bold"
                  >
                    {workerExpenseReport.branchSummaries.map((row) => (
                      <option key={row.emp.id} value={row.emp.id}>
                        {row.emp.fullName}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {workerReportMode === 'branch_total' && (
              <div className="overflow-x-auto">
                <table className="w-full text-[10.5px] border-collapse">
                  <thead className="bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                    <tr>
                      <th className="text-right py-1.5 px-2 border border-slate-300 dark:border-slate-700">الاسم</th>
                      <th className="text-center py-1.5 px-1.5 border border-slate-300 dark:border-slate-700">حضور</th>
                      <th className="text-center py-1.5 px-1.5 border border-slate-300 dark:border-slate-700">نصف يوم</th>
                      <th className="text-center py-1.5 px-1.5 border border-slate-300 dark:border-slate-700">غياب</th>
                      <th className="text-center py-1.5 px-1.5 border border-slate-300 dark:border-slate-700">تأخير (س)</th>
                      <th className="text-left py-1.5 px-2 border border-slate-300 dark:border-slate-700">خصم التأخير</th>
                      <th className="text-left py-1.5 px-2 border border-slate-300 dark:border-slate-700">خصم الغياب وأنصاف الأيام</th>
                      <th className="text-left py-1.5 px-2 border border-slate-300 dark:border-slate-700">خرجيات الصندوق</th>
                      <th className="text-left py-1.5 px-2 border border-slate-300 dark:border-slate-700">زيادات معتمدة (شركة)</th>
                      <th className="text-left py-1.5 px-2 border border-slate-300 dark:border-slate-700">زيادات مخصومة (راتب)</th>
                      <th className="text-left py-1.5 px-2 border border-slate-300 dark:border-slate-700">صافي الراتب المستحق</th>
                    </tr>
                  </thead>
                  <tbody>
                    {workerExpenseReport.branchSummaries.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="py-6 text-center text-slate-500 border border-slate-200 dark:border-slate-800">
                          لا توجد بيانات موظفين في هذا النطاق.
                        </td>
                      </tr>
                    ) : (
                      workerExpenseReport.branchSummaries.map(({ emp, summary }, idx) => (
                        <tr
                          key={emp.id}
                          className={idx % 2 === 1 ? 'bg-slate-50/70 dark:bg-slate-800/30' : ''}
                        >
                          <td className="py-1 px-2 font-bold border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                            {emp.fullName}
                          </td>
                          <td className="py-1 px-1.5 text-center num border border-slate-200 dark:border-slate-700">
                            {summary.presentDays}
                          </td>
                          <td className="py-1 px-1.5 text-center num text-amber-700 dark:text-amber-300 border border-slate-200 dark:border-slate-700">
                            {summary.halfDays}
                          </td>
                          <td className="py-1 px-1.5 text-center num text-red-700 dark:text-red-400 border border-slate-200 dark:border-slate-700">
                            {summary.absentDays}
                          </td>
                          <td className="py-1 px-1.5 text-center num border border-slate-200 dark:border-slate-700">
                            {Math.round((summary.lateMinutes / 60) * 100) / 100}
                          </td>
                          <td className="py-1 px-2 text-left num text-red-700 dark:text-red-400 border border-slate-200 dark:border-slate-700">
                            {formatMoney(summary.delayPenaltyAmount, symbol)}
                          </td>
                          <td className="py-1 px-2 text-left num text-red-700 dark:text-red-400 border border-slate-200 dark:border-slate-700">
                            {formatMoney(summary.absenceDeductionAmount + summary.halfDayDeductionAmount, symbol)}
                          </td>
                          <td className="py-1 px-2 text-left num font-semibold border border-slate-200 dark:border-slate-700">
                            {formatMoney(summary.paidWorkerExpenseFromCashbox, symbol)}
                          </td>
                          <td className="py-1 px-2 text-left num text-emerald-700 dark:text-emerald-400 border border-slate-200 dark:border-slate-700">
                            {formatMoney(summary.approvedCompanyOverdrawTotal, symbol)}
                          </td>
                          <td className="py-1 px-2 text-left num text-amber-800 dark:text-amber-300 border border-slate-200 dark:border-slate-700">
                            {formatMoney(summary.rejectedSalaryOverdrawTotal + summary.pendingOverdrawTotal, symbol)}
                          </td>
                          <td className="py-1 px-2 text-left num font-extrabold text-[#154682] dark:text-sky-300 border border-slate-200 dark:border-slate-700">
                            {formatMoney(summary.netPayableBalance, symbol)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  {workerExpenseReport.branchSummaries.length > 0 && (
                    <tfoot className="bg-slate-200/80 dark:bg-slate-800 font-extrabold">
                      <tr>
                        <td className="py-1.5 px-2 border border-slate-300 dark:border-slate-600">الإجمالي</td>
                        <td className="py-1.5 px-1.5 text-center num border border-slate-300 dark:border-slate-600">
                          {workerExpenseReport.branchTotals.presentDays}
                        </td>
                        <td className="py-1.5 px-1.5 text-center num border border-slate-300 dark:border-slate-600">
                          {workerExpenseReport.branchTotals.halfDays}
                        </td>
                        <td className="py-1.5 px-1.5 text-center num border border-slate-300 dark:border-slate-600">
                          {workerExpenseReport.branchTotals.absentDays}
                        </td>
                        <td className="py-1.5 px-1.5 text-center num border border-slate-300 dark:border-slate-600">
                          {Math.round((workerExpenseReport.branchTotals.lateMinutes / 60) * 100) / 100}
                        </td>
                        <td className="py-1.5 px-2 text-left num border border-slate-300 dark:border-slate-600">
                          {formatMoney(workerExpenseReport.branchTotals.delayPenalty, symbol)}
                        </td>
                        <td className="py-1.5 px-2 text-left num border border-slate-300 dark:border-slate-600">
                          {formatMoney(workerExpenseReport.branchTotals.absenceAndHalf, symbol)}
                        </td>
                        <td className="py-1.5 px-2 text-left num border border-slate-300 dark:border-slate-600">
                          {formatMoney(workerExpenseReport.branchTotals.paidWorkerExpense, symbol)}
                        </td>
                        <td className="py-1.5 px-2 text-left num border border-slate-300 dark:border-slate-600">
                          {formatMoney(workerExpenseReport.branchTotals.approvedOverdraw, symbol)}
                        </td>
                        <td className="py-1.5 px-2 text-left num border border-slate-300 dark:border-slate-600">
                          {formatMoney(workerExpenseReport.branchTotals.rejectedOrPendingOverdraw, symbol)}
                        </td>
                        <td className="py-1.5 px-2 text-left num border border-slate-300 dark:border-slate-600">
                          {formatMoney(workerExpenseReport.branchTotals.netPayable, symbol)}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            )}

            {workerReportMode === 'all_branches' && workerExpenseReport.isAdmin && (
              <div className="overflow-x-auto">
                <table className="w-full text-[10.5px] border-collapse">
                  <thead className="bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                    <tr>
                      <th className="text-right py-1.5 px-2 border border-slate-300 dark:border-slate-700">الفرع</th>
                      <th className="text-center py-1.5 px-2 border border-slate-300 dark:border-slate-700">الموظفون</th>
                      <th className="text-left py-1.5 px-2 border border-slate-300 dark:border-slate-700">خرجيات العمال</th>
                      <th className="text-left py-1.5 px-2 border border-slate-300 dark:border-slate-700">الزيادات المعتمدة (شركة)</th>
                      <th className="text-left py-1.5 px-2 border border-slate-300 dark:border-slate-700">الزيادات المرفوضة/المعلّقة</th>
                      <th className="text-center py-1.5 px-2 border border-slate-300 dark:border-slate-700">الغيابات</th>
                      <th className="text-center py-1.5 px-2 border border-slate-300 dark:border-slate-700">أنصاف الأيام</th>
                    </tr>
                  </thead>
                  <tbody>
                    {workerExpenseReport.allBranchRows.map((br, idx) => (
                      <tr key={br.branchId} className={idx % 2 === 1 ? 'bg-slate-50/70 dark:bg-slate-800/30' : ''}>
                        <td className="py-1 px-2 font-bold border border-slate-200 dark:border-slate-700">{br.branchName}</td>
                        <td className="py-1 px-2 text-center num border border-slate-200 dark:border-slate-700">{br.employeeCount}</td>
                        <td className="py-1 px-2 text-left num font-semibold border border-slate-200 dark:border-slate-700">
                          {formatMoney(br.paidWorkerExpense, symbol)}
                        </td>
                        <td className="py-1 px-2 text-left num text-emerald-700 dark:text-emerald-400 border border-slate-200 dark:border-slate-700">
                          {formatMoney(br.approvedOverdraw, symbol)}
                        </td>
                        <td className="py-1 px-2 text-left num text-amber-800 dark:text-amber-300 border border-slate-200 dark:border-slate-700">
                          {formatMoney(br.rejectedOrPendingOverdraw, symbol)}
                        </td>
                        <td className="py-1 px-2 text-center num text-red-700 dark:text-red-400 border border-slate-200 dark:border-slate-700">
                          {br.absentDays}
                        </td>
                        <td className="py-1 px-2 text-center num text-amber-700 dark:text-amber-300 border border-slate-200 dark:border-slate-700">
                          {br.halfDays}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-200/80 dark:bg-slate-800 font-extrabold">
                    <tr>
                      <td className="py-1.5 px-2 border border-slate-300 dark:border-slate-600">الإجمالي العام</td>
                      <td className="py-1.5 px-2 text-center num border border-slate-300 dark:border-slate-600">
                        {workerExpenseReport.allBranchRows.reduce((s, r) => s + r.employeeCount, 0)}
                      </td>
                      <td className="py-1.5 px-2 text-left num border border-slate-300 dark:border-slate-600">
                        {formatMoney(workerExpenseReport.allBranchRows.reduce((s, r) => s + r.paidWorkerExpense, 0), symbol)}
                      </td>
                      <td className="py-1.5 px-2 text-left num border border-slate-300 dark:border-slate-600">
                        {formatMoney(workerExpenseReport.allBranchRows.reduce((s, r) => s + r.approvedOverdraw, 0), symbol)}
                      </td>
                      <td className="py-1.5 px-2 text-left num border border-slate-300 dark:border-slate-600">
                        {formatMoney(workerExpenseReport.allBranchRows.reduce((s, r) => s + r.rejectedOrPendingOverdraw, 0), symbol)}
                      </td>
                      <td className="py-1.5 px-2 text-center num border border-slate-300 dark:border-slate-600">
                        {workerExpenseReport.allBranchRows.reduce((s, r) => s + r.absentDays, 0)}
                      </td>
                      <td className="py-1.5 px-2 text-center num border border-slate-300 dark:border-slate-600">
                        {workerExpenseReport.allBranchRows.reduce((s, r) => s + r.halfDays, 0)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}

            {workerReportMode === 'single_employee' && (
              <div className="space-y-1">
                {workerExpenseReport.selectedEmpRow && (
                  <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold">
                      الموظف: {workerExpenseReport.selectedEmpRow.emp.fullName}
                    </span>
                    <span className="num text-slate-600 dark:text-slate-300">
                      الراتب الأساسي: {formatMoney(workerExpenseReport.selectedEmpRow.emp.baseSalary, symbol)} · صافي المستحق:{' '}
                      <strong className="text-[#154682] dark:text-sky-300">
                        {formatMoney(workerExpenseReport.selectedEmpRow.summary.netPayableBalance, symbol)}
                      </strong>
                    </span>
                  </div>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-[10.5px] border-collapse">
                    <thead className="bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                      <tr>
                        <th className="text-center py-1.5 px-2 border border-slate-300 dark:border-slate-700">التاريخ</th>
                        <th className="text-center py-1.5 px-1.5 border border-slate-300 dark:border-slate-700">الوقت</th>
                        <th className="text-center py-1.5 px-2 border border-slate-300 dark:border-slate-700">الحالة</th>
                        <th className="text-left py-1.5 px-2 border border-slate-300 dark:border-slate-700">التأخير ومبلغه</th>
                        <th className="text-left py-1.5 px-2 border border-slate-300 dark:border-slate-700">سقف الخرج</th>
                        <th className="text-left py-1.5 px-2 border border-slate-300 dark:border-slate-700">المصروف فعلياً</th>
                        <th className="text-right py-1.5 px-2 border border-slate-300 dark:border-slate-700">الصندوق</th>
                        <th className="text-right py-1.5 px-2 border border-slate-300 dark:border-slate-700">الزيادة وقرار الأدمن</th>
                        <th className="text-right py-1.5 px-2 border border-slate-300 dark:border-slate-700">الخصم من الراتب والسبب</th>
                      </tr>
                    </thead>
                    <tbody>
                      {workerExpenseReport.selectedEmpDailyRows.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-6 text-center text-slate-500 border border-slate-200 dark:border-slate-800">
                            لا توجد سجلات حضور أو خرجيات لهذا الموظف خلال الشهر المحدد.
                          </td>
                        </tr>
                      ) : (
                        workerExpenseReport.selectedEmpDailyRows.map((d, idx) => (
                          <tr key={d.date} className={idx % 2 === 1 ? 'bg-slate-50/70 dark:bg-slate-800/30' : ''}>
                            <td className="py-1 px-2 text-center num border border-slate-200 dark:border-slate-700 whitespace-nowrap">{d.date}</td>
                            <td className="py-1 px-1.5 text-center num border border-slate-200 dark:border-slate-700">{d.checkInTime}</td>
                            <td className="py-1 px-2 text-center font-semibold border border-slate-200 dark:border-slate-700 whitespace-nowrap">{d.statusLabel}</td>
                            <td className="py-1 px-2 text-left num border border-slate-200 dark:border-slate-700">
                              {d.delayAmount > 0 ? `${d.lateHours} س (${formatMoney(d.delayAmount, symbol)})` : '—'}
                            </td>
                            <td className="py-1 px-2 text-left num border border-slate-200 dark:border-slate-700">{formatMoney(d.cap, symbol)}</td>
                            <td className="py-1 px-2 text-left num font-semibold border border-slate-200 dark:border-slate-700">{formatMoney(d.paidAmount, symbol)}</td>
                            <td className="py-1 px-2 border border-slate-200 dark:border-slate-700">{d.cashboxNames}</td>
                            <td className="py-1 px-2 border border-slate-200 dark:border-slate-700">
                              {d.overdrawAmount > 0 ? (
                                <span>
                                  <strong className="num">{formatMoney(d.overdrawAmount, symbol)}</strong> — {d.overdrawStatusLabel}
                                  {d.overdrawBy ? ` (${d.overdrawBy})` : ''}
                                  {d.overdrawReason ? ` · ${d.overdrawReason}` : ''}
                                </span>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="py-1 px-2 border border-slate-200 dark:border-slate-700">
                              {d.salaryDeduction > 0 ? (
                                <span className="text-red-700 dark:text-red-400 font-semibold">
                                  {formatMoney(d.salaryDeduction, symbol)} ({d.deductionReason})
                                </span>
                              ) : (
                                '—'
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 11. Comprehensive Invoices, Vouchers & Entities Overview */}
        {report === 'invoices_vouchers_overview' && (
          <div className="space-y-5 p-5" data-testid="invoices-vouchers-overview-report">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <h2 className="text-sm font-display font-bold">
                  التقرير الشامل للفواتير والسندات والكيانات
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 num">
                  الفترة: {fromDate} إلى {toDate} · النطاق:{' '}
                  {effectiveBranchId === 'all'
                    ? `جميع الفروع (${state.branches.length})`
                    : overviewData.branchNameById.get(effectiveBranchId) ?? 'الفرع المحدد'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 no-print">
                <button
                  type="button"
                  data-testid="overview-mode-unified"
                  onClick={() => setOverviewGroupByBranch(false)}
                  className={`h-8 px-3 text-xs font-semibold rounded-lg border cursor-pointer ${
                    !overviewGroupByBranch
                      ? 'bg-brand-600 text-white border-brand-700'
                      : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  عرض موحّد
                </button>
                <button
                  type="button"
                  data-testid="overview-mode-per-branch"
                  onClick={() => setOverviewGroupByBranch(true)}
                  className={`h-8 px-3 text-xs font-semibold rounded-lg border cursor-pointer ${
                    overviewGroupByBranch
                      ? 'bg-brand-600 text-white border-brand-700'
                      : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  تفصيل حسب الفرع
                </button>
              </div>
            </div>

            {/* KPI Totals Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">إجمالي الفواتير</div>
                <div className="text-base font-bold num mt-1">{overviewData.invoices.length}</div>
                <div className="text-[11px] text-emerald-700 dark:text-emerald-400 num">
                  {formatMoney(
                    overviewData.invoices.reduce((s, i) => s + i.netTotal, 0),
                    symbol
                  )}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">إجمالي السندات</div>
                <div className="text-base font-bold num mt-1">{overviewData.vouchers.length}</div>
                <div className="text-[11px] text-brand-700 dark:text-brand-300 num">
                  {formatMoney(
                    overviewData.vouchers.reduce((s, v) => s + v.amount, 0),
                    symbol
                  )}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">العملاء</div>
                <div className="text-base font-bold num mt-1">{overviewData.customers.length}</div>
                <div className="text-[11px] text-amber-700 dark:text-amber-300 num">
                  {formatMoney(
                    overviewData.customers.reduce((s, c) => s + c.balance, 0),
                    symbol
                  )}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">الأصناف</div>
                <div className="text-base font-bold num mt-1">{overviewData.items.length}</div>
                <div className="text-[11px] text-slate-500 num">
                  {overviewData.items.reduce((s, it) => s + getItemTotalStock(it), 0)} وحدة
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">الموظفون</div>
                <div className="text-base font-bold num mt-1">{overviewData.employees.length}</div>
                <div className="text-[11px] text-slate-500 num">
                  نشط: {overviewData.employees.filter((e) => e.isActive).length}
                </div>
              </div>
            </div>

            {/* Section Filter Buttons */}
            <div className="flex flex-wrap gap-1.5 no-print">
              {(
                [
                  ['all', 'كل الأقسام'],
                  ['invoices', `الفواتير (${overviewData.invoices.length})`],
                  ['vouchers', `السندات (${overviewData.vouchers.length})`],
                  ['customers', `العملاء (${overviewData.customers.length})`],
                  ['items', `الأصناف (${overviewData.items.length})`],
                  ['employees', `الموظفون (${overviewData.employees.length})`],
                ] as const
              ).map(([secKey, secLabel]) => (
                <button
                  key={secKey}
                  type="button"
                  onClick={() => setOverviewEntityFilter(secKey)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                    overviewEntityFilter === secKey
                      ? 'bg-brand-600 text-white border-brand-700'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {secLabel}
                </button>
              ))}
            </div>

            {/* Per-branch summary cards when enabled */}
            {overviewGroupByBranch && (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 text-xs font-bold">
                  توزيع الحركة حسب الفروع
                </div>
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/40 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2 px-3 font-medium">الفرع</th>
                      <th className="text-center py-2 px-3 font-medium">الفواتير</th>
                      <th className="text-center py-2 px-3 font-medium">السندات</th>
                      <th className="text-center py-2 px-3 font-medium">العملاء</th>
                      <th className="text-center py-2 px-3 font-medium">الأصناف</th>
                      <th className="text-center py-2 px-3 font-medium">الموظفون</th>
                      <th className="text-left py-2 px-3 font-medium">صافي الفواتير</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {state.branches
                      .filter((b) =>
                        currentUser.role !== 'admin'
                          ? b.id === currentUser.branchId
                          : effectiveBranchId === 'all' || b.id === effectiveBranchId
                      )
                      .map((b) => {
                        const bInv = overviewData.invoices.filter((i) => i.branchId === b.id);
                        const bVou = overviewData.vouchers.filter((v) => v.branchId === b.id);
                        const bCus = overviewData.customers.filter((c) => c.branchId === b.id);
                        const bItm = overviewData.items.filter((it) => it.branchId === b.id);
                        const bEmp = overviewData.employees.filter((e) => e.branchId === b.id);
                        return (
                          <tr key={b.id}>
                            <td className="py-2 px-3 font-semibold">{b.name}</td>
                            <td className="py-2 px-3 text-center num">{bInv.length}</td>
                            <td className="py-2 px-3 text-center num">{bVou.length}</td>
                            <td className="py-2 px-3 text-center num">{bCus.length}</td>
                            <td className="py-2 px-3 text-center num">{bItm.length}</td>
                            <td className="py-2 px-3 text-center num">{bEmp.length}</td>
                            <td className="py-2 px-3 text-left num font-bold text-emerald-700 dark:text-emerald-400">
                              {formatMoney(
                                bInv.reduce((s, i) => s + i.netTotal, 0),
                                symbol
                              )}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Invoices Section */}
            {(overviewEntityFilter === 'all' || overviewEntityFilter === 'invoices') && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 text-xs font-bold flex items-center justify-between">
                  <span>الفواتير ({overviewData.invoices.length})</span>
                  {reportDepth === 'summary' && (
                    <span className="num text-emerald-700 dark:text-emerald-400">
                      الإجمالي: {formatMoney(overviewData.invoices.reduce((s, i) => s + i.netTotal, 0), symbol)}
                    </span>
                  )}
                </div>
                {reportDepth === 'detailed' && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50/70 dark:bg-slate-900 text-slate-500">
                        <tr>
                          <th className="text-right py-2 px-3">رقم الفاتورة</th>
                          <th className="text-right py-2 px-3">النوع</th>
                          <th className="text-right py-2 px-3">التاريخ</th>
                          <th className="text-right py-2 px-3">الفرع</th>
                          <th className="text-right py-2 px-3">الطرف</th>
                          <th className="text-left py-2 px-3">الصافي</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {overviewData.invoices.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-4 text-center text-slate-400">
                              لا توجد فواتير مطابقة.
                            </td>
                          </tr>
                        ) : (
                          overviewData.invoices.slice(0, 100).map((inv) => (
                            <tr key={inv.id}>
                              <td className="py-2 px-3 font-mono font-semibold">{inv.invoiceNumber}</td>
                              <td className="py-2 px-3">{getInvoiceTypeLabel(inv.type)}</td>
                              <td className="py-2 px-3 num text-slate-500">{inv.date}</td>
                              <td className="py-2 px-3 text-slate-500">
                                {overviewData.branchNameById.get(inv.branchId) ?? '—'}
                              </td>
                              <td className="py-2 px-3">{inv.partyName || 'عميل نقدي'}</td>
                              <td className="py-2 px-3 text-left num font-bold">
                                {formatMoney(inv.netTotal, symbol)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Vouchers Section */}
            {(overviewEntityFilter === 'all' || overviewEntityFilter === 'vouchers') && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 text-xs font-bold flex items-center justify-between">
                  <span>السندات ({overviewData.vouchers.length})</span>
                  {reportDepth === 'summary' && (
                    <span className="num text-brand-700 dark:text-brand-300">
                      الإجمالي: {formatMoney(overviewData.vouchers.reduce((s, v) => s + v.amount, 0), symbol)}
                    </span>
                  )}
                </div>
                {reportDepth === 'detailed' && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50/70 dark:bg-slate-900 text-slate-500">
                        <tr>
                          <th className="text-right py-2 px-3">رقم السند</th>
                          <th className="text-right py-2 px-3">النوع</th>
                          <th className="text-right py-2 px-3">التاريخ</th>
                          <th className="text-right py-2 px-3">الفرع</th>
                          <th className="text-right py-2 px-3">البيان / الطرف</th>
                          <th className="text-left py-2 px-3">المبلغ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {overviewData.vouchers.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-4 text-center text-slate-400">
                              لا توجد سندات مطابقة.
                            </td>
                          </tr>
                        ) : (
                          overviewData.vouchers.slice(0, 100).map((v) => (
                            <tr key={v.id}>
                              <td className="py-2 px-3 font-mono font-semibold">{v.voucherNumber}</td>
                              <td className="py-2 px-3">{getVoucherTypeLabel(v.type)}</td>
                              <td className="py-2 px-3 num text-slate-500">{v.date}</td>
                              <td className="py-2 px-3 text-slate-500">
                                {overviewData.branchNameById.get(v.branchId) ?? '—'}
                              </td>
                              <td className="py-2 px-3">{v.partyName || v.notes || '—'}</td>
                              <td className="py-2 px-3 text-left num font-bold">
                                {formatMoney(v.amount, symbol)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Customers Section */}
            {(overviewEntityFilter === 'all' || overviewEntityFilter === 'customers') && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 text-xs font-bold flex items-center justify-between">
                  <span>العملاء ({overviewData.customers.length})</span>
                  {reportDepth === 'summary' && (
                    <span className="num text-amber-700 dark:text-amber-300">
                      إجمالي الذمم: {formatMoney(overviewData.customers.reduce((s, c) => s + c.balance, 0), symbol)}
                    </span>
                  )}
                </div>
                {reportDepth === 'detailed' && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50/70 dark:bg-slate-900 text-slate-500">
                        <tr>
                          <th className="text-right py-2 px-3">العميل</th>
                          <th className="text-right py-2 px-3">الفرع</th>
                          <th className="text-right py-2 px-3">تاريخ الاستحقاق</th>
                          <th className="text-left py-2 px-3">الرصيد</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {overviewData.customers.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="py-4 text-center text-slate-400">
                              لا يوجد عملاء مطابقون.
                            </td>
                          </tr>
                        ) : (
                          overviewData.customers.slice(0, 100).map((c) => (
                            <tr key={c.id}>
                              <td className="py-2 px-3 font-semibold">{c.name}</td>
                              <td className="py-2 px-3 text-slate-500">
                                {overviewData.branchNameById.get(c.branchId) ?? '—'}
                              </td>
                              <td className="py-2 px-3 num text-slate-500">
                                {c.nextPaymentDueDate || '—'}
                              </td>
                              <td className="py-2 px-3 text-left num font-bold">
                                {formatMoney(c.balance, symbol)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Items Section */}
            {(overviewEntityFilter === 'all' || overviewEntityFilter === 'items') && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 text-xs font-bold flex items-center justify-between">
                  <span>الأصناف ({overviewData.items.length})</span>
                  {reportDepth === 'summary' && (
                    <span className="num text-slate-600 dark:text-slate-300">
                      إجمالي المخزون: {overviewData.items.reduce((s, it) => s + getItemTotalStock(it), 0)} وحدة
                    </span>
                  )}
                </div>
                {reportDepth === 'detailed' && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50/70 dark:bg-slate-900 text-slate-500">
                        <tr>
                          <th className="text-right py-2 px-3">الصنف</th>
                          <th className="text-right py-2 px-3">الفرع</th>
                          <th className="text-center py-2 px-3">الكمية</th>
                          <th className="text-left py-2 px-3">سعر البيع</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {overviewData.items.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="py-4 text-center text-slate-400">
                              لا توجد أصناف مطابقة.
                            </td>
                          </tr>
                        ) : (
                          overviewData.items.slice(0, 100).map((it) => (
                            <tr key={it.id}>
                              <td className="py-2 px-3 font-semibold">{it.name}</td>
                              <td className="py-2 px-3 text-slate-500">
                                {overviewData.branchNameById.get(it.branchId) ?? '—'}
                              </td>
                              <td className="py-2 px-3 text-center num">
                                {getItemTotalStock(it)} {it.unit}
                              </td>
                              <td className="py-2 px-3 text-left num font-bold">
                                {formatMoney(it.sellPrice, symbol)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Employees Section */}
            {(overviewEntityFilter === 'all' || overviewEntityFilter === 'employees') && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 text-xs font-bold flex items-center justify-between">
                  <span>الموظفون ({overviewData.employees.length})</span>
                  {reportDepth === 'summary' && (
                    <span className="num text-slate-600 dark:text-slate-300">
                      النشطون: {overviewData.employees.filter((e) => e.isActive).length}
                    </span>
                  )}
                </div>
                {reportDepth === 'detailed' && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50/70 dark:bg-slate-900 text-slate-500">
                        <tr>
                          <th className="text-right py-2 px-3">الاسم الكامل</th>
                          <th className="text-right py-2 px-3">الصلاحية</th>
                          <th className="text-right py-2 px-3">الفرع</th>
                          <th className="text-center py-2 px-3">الحالة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {overviewData.employees.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="py-4 text-center text-slate-400">
                              لا يوجد موظفون مطابقون.
                            </td>
                          </tr>
                        ) : (
                          overviewData.employees.slice(0, 100).map((emp) => (
                            <tr key={emp.id}>
                              <td className="py-2 px-3 font-semibold">{emp.fullName}</td>
                              <td className="py-2 px-3">{getRoleLabel(emp.role)}</td>
                              <td className="py-2 px-3 text-slate-500">
                                {overviewData.branchNameById.get(emp.branchId) ?? '—'}
                              </td>
                              <td className="py-2 px-3 text-center">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                    emp.isActive
                                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                      : 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                                  }`}
                                >
                                  {emp.isActive ? 'نشط' : 'موقوف'}
                                </span>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* 12. Trial Balance */}
        {report === 'trial_balance' && (
          <div className="p-5 space-y-4" data-testid="trial-balance-report">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-display font-bold">ميزان المراجعة (بالمجاميع والأرصدة)</h2>
                <p className="text-xs text-slate-500 mt-0.5 num">
                  الفترة: {fromDate} إلى {toDate}
                </p>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-xs font-bold ${
                  trialBalanceData.isBalanced
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                }`}
              >
                {trialBalanceData.isBalanced ? 'ميزان المراجعة متوازن تماماً' : 'تنبيه: يوجد فرق في توازن القيود'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">مجموع مدين الفترة</div>
                <div className="font-bold num mt-1 text-emerald-700 dark:text-emerald-400">
                  {formatMoney(trialBalanceData.totalPeriodDebit, symbol)}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">مجموع دائن الفترة</div>
                <div className="font-bold num mt-1 text-sky-700 dark:text-sky-400">
                  {formatMoney(trialBalanceData.totalPeriodCredit, symbol)}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">إجمالي الأرصدة المدينة</div>
                <div className="font-bold num mt-1">
                  {formatMoney(trialBalanceData.totalClosingDebit, symbol)}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">إجمالي الأرصدة الدائنة</div>
                <div className="font-bold num mt-1">
                  {formatMoney(trialBalanceData.totalClosingCredit, symbol)}
                </div>
              </div>
            </div>

            {reportDepth === 'detailed' && (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2.5 px-3 font-medium">الرمز</th>
                      <th className="text-right py-2.5 px-3 font-medium">اسم الحساب</th>
                      <th className="text-left py-2.5 px-3 font-medium">مدين الفترة</th>
                      <th className="text-left py-2.5 px-3 font-medium">دائن الفترة</th>
                      <th className="text-left py-2.5 px-3 font-medium">رصيد مدين ختامي</th>
                      <th className="text-left py-2.5 px-3 font-medium">رصيد دائن ختامي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {trialBalanceData.rows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-400">
                          لا توجد قيود يومية ضمن هذه الفترة — يتم ترحيل كل فاتورة وسند تلقائياً فور حفظه.
                        </td>
                      </tr>
                    ) : (
                      trialBalanceData.rows.map((r) => (
                        <tr key={r.accountId}>
                          <td className="py-2.5 px-3 font-mono text-slate-500">{r.code}</td>
                          <td className="py-2.5 px-3 font-semibold">{r.name}</td>
                          <td className="py-2.5 px-3 text-left num text-emerald-700 dark:text-emerald-400">
                            {formatMoney(r.periodDebit, symbol)}
                          </td>
                          <td className="py-2.5 px-3 text-left num text-sky-700 dark:text-sky-400">
                            {formatMoney(r.periodCredit, symbol)}
                          </td>
                          <td className="py-2.5 px-3 text-left num font-semibold">
                            {r.closingDebit > 0 ? formatMoney(r.closingDebit, symbol) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-left num font-semibold">
                            {r.closingCredit > 0 ? formatMoney(r.closingCredit, symbol) : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* 13. Income Statement */}
        {report === 'income_statement' && (
          <div className="p-5 space-y-5" data-testid="income-statement-report">
            <div>
              <h2 className="text-sm font-display font-bold">قائمة الدخل (الأرباح والخسائر)</h2>
              <p className="text-xs text-slate-500 mt-0.5 num">الفترة: {fromDate} إلى {toDate}</p>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden text-xs">
              <table className="w-full">
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  <tr>
                    <td className="py-2.5 px-4 font-medium">إجمالي إيرادات المبيعات</td>
                    <td className="py-2.5 px-4 text-left num font-semibold text-emerald-700 dark:text-emerald-400">
                      {formatMoney(incomeStatementData.grossSalesRevenue, symbol)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 text-slate-500">(-) مردودات المبيعات</td>
                    <td className="py-2.5 px-4 text-left num text-red-600">
                      ({formatMoney(incomeStatementData.salesReturns, symbol)})
                    </td>
                  </tr>
                  <tr className="bg-slate-50/70 dark:bg-slate-800/40 font-bold">
                    <td className="py-2.5 px-4">صافي المبيعات</td>
                    <td className="py-2.5 px-4 text-left num">
                      {formatMoney(incomeStatementData.netSalesRevenue, symbol)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 text-slate-500">(-) تكلفة البضاعة المباعة (COGS)</td>
                    <td className="py-2.5 px-4 text-left num text-amber-700 dark:text-amber-400">
                      ({formatMoney(incomeStatementData.costOfGoodsSold, symbol)})
                    </td>
                  </tr>
                  <tr className="bg-emerald-50/60 dark:bg-emerald-950/20 font-bold">
                    <td className="py-2.5 px-4">مجمل الربح</td>
                    <td className="py-2.5 px-4 text-left num text-emerald-700 dark:text-emerald-400">
                      {formatMoney(incomeStatementData.grossProfit, symbol)}
                    </td>
                  </tr>
                  {incomeStatementData.otherRevenues !== 0 && (
                    <tr>
                      <td className="py-2.5 px-4">(+) إيرادات أخرى (قيود يدوية)</td>
                      <td className="py-2.5 px-4 text-left num text-sky-700 dark:text-sky-400">
                        {formatMoney(incomeStatementData.otherRevenues, symbol)}
                      </td>
                    </tr>
                  )}
                  <tr>
                    <td className="py-2.5 px-4 text-slate-500">(-) المصروفات التشغيلية والعامة</td>
                    <td className="py-2.5 px-4 text-left num text-red-600">
                      ({formatMoney(incomeStatementData.operatingExpenses, symbol)})
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 text-slate-500">(-) رواتب وأجور الموظفين</td>
                    <td className="py-2.5 px-4 text-left num text-red-600">
                      ({formatMoney(incomeStatementData.payrollExpenses, symbol)})
                    </td>
                  </tr>
                  <tr className="bg-brand-50/70 dark:bg-emerald-950/30 text-sm font-display font-bold">
                    <td className="py-3 px-4">صافي الربح / (الخسارة)</td>
                    <td
                      className={`py-3 px-4 text-left num ${
                        incomeStatementData.netIncome >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600'
                      }`}
                    >
                      {formatMoney(incomeStatementData.netIncome, symbol)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {reportDepth === 'detailed' && incomeStatementData.expenseBreakdown.length > 0 && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden text-xs">
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 font-bold">
                  تفصيل بنود المصروفات
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {incomeStatementData.expenseBreakdown.map((item) => (
                    <div key={item.label} className="px-4 py-2 flex items-center justify-between">
                      <span>{item.label}</span>
                      <span className="num font-semibold">{formatMoney(item.amount, symbol)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 14. Balance Sheet */}
        {report === 'balance_sheet' && (
          <div className="p-4 space-y-4" data-testid="balance-sheet-report">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-display font-bold">الميزانية العمومية (المركز المالي)</h2>
                <p className="text-xs text-slate-500 mt-0.5 num">كما في تاريخ: {toDate}</p>
              </div>
              <span
                className={`px-3 py-1 rounded-md text-xs font-bold border ${
                  balanceSheetData.isBalanced
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                    : 'bg-red-50 text-red-800 border-red-300 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800'
                }`}
              >
                {balanceSheetData.isBalanced
                  ? 'الميزانية متوازنة (الأصول = الخصوم + حقوق الملكية)'
                  : `غير متوازنة — الفارق: ${balanceSheetData.balanceDifference > 0 ? '+' : ''}${formatMoney(balanceSheetData.balanceDifference, symbol)}`}
              </span>
            </div>

            {/* Pinpoint Variance Diagnostic Panel — shows WHERE the imbalance is coming from */}
            {!balanceSheetData.isBalanced || balanceSheetData.diagnostics.length > 0 ? (
              <div
                data-testid="balance-sheet-diagnostics"
                className="rounded-lg border border-red-300 dark:border-red-900 bg-red-50/70 dark:bg-red-950/25 p-3 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-red-200/80 dark:border-red-900/60 pb-2">
                  <div className="font-bold text-red-900 dark:text-red-200">
                    تشخيص مكان الفارق في الميزانية ({balanceSheetData.diagnostics.length})
                  </div>
                  <div className="font-mono font-extrabold text-red-800 dark:text-red-300 num">
                    صافي الفارق: {balanceSheetData.balanceDifference > 0 ? '+' : ''}
                    {formatMoney(balanceSheetData.balanceDifference, symbol)}
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {balanceSheetData.diagnostics.map((d) => (
                    <div
                      key={d.id}
                      className="rounded-md bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/70 p-2.5 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-slate-100">{d.label}</div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                          {d.detail}
                        </div>
                        <div className="font-mono font-bold text-red-700 dark:text-red-400 num mt-1">
                          القيمة: {d.amount > 0 ? '+' : ''}{formatMoney(d.amount, symbol)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          jumpToRecord({
                            nav: d.targetNav,
                            tab: d.targetTab,
                            branchId: effectiveBranchId !== 'all' ? effectiveBranchId : undefined,
                          })
                        }
                        className="erp-btn h-7 px-2.5 text-[11px] font-bold shrink-0 cursor-pointer"
                      >
                        مراجعة
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="px-4 py-2 bg-emerald-50/70 dark:bg-emerald-950/30 font-bold text-emerald-800 dark:text-emerald-300">
                  جانب الأصول (الموجودات)
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  <div className="px-4 py-2 flex justify-between">
                    <span>النقدية والصناديق</span>
                    <span className="num font-semibold">{formatMoney(balanceSheetData.assets.cashAndCashboxes, symbol)}</span>
                  </div>
                  <div className="px-4 py-2 flex justify-between">
                    <span>ذمم العملاء (المدينون)</span>
                    <span className="num font-semibold">{formatMoney(balanceSheetData.assets.accountsReceivable, symbol)}</span>
                  </div>
                  <div className="px-4 py-2 flex justify-between">
                    <span>قيمة المخزون السلعي (بالتكلفة)</span>
                    <span className="num font-semibold">{formatMoney(balanceSheetData.assets.inventoryValuation, symbol)}</span>
                  </div>
                  <div className="px-4 py-2 flex justify-between">
                    <span>أصول أخرى</span>
                    <span className="num font-semibold">{formatMoney(balanceSheetData.assets.otherAssets, symbol)}</span>
                  </div>
                  <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/50 flex justify-between font-bold text-sm">
                    <span>إجمالي الأصول</span>
                    <span className="num text-emerald-700 dark:text-emerald-400">
                      {formatMoney(balanceSheetData.assets.totalAssets, symbol)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="px-4 py-2 bg-sky-50/70 dark:bg-sky-950/30 font-bold text-sky-800 dark:text-sky-300">
                  جانب الخصوم وحقوق الملكية (المطلوبات)
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  <div className="px-4 py-2 flex justify-between">
                    <span>ذمم الموردين (الدائنون)</span>
                    <span className="num font-semibold">{formatMoney(balanceSheetData.liabilities.accountsPayable, symbol)}</span>
                  </div>
                  <div className="px-4 py-2 flex justify-between">
                    <span>التزامات وأرصدة دائنة أخرى</span>
                    <span className="num font-semibold">{formatMoney(balanceSheetData.liabilities.otherLiabilities, symbol)}</span>
                  </div>
                  <div className="px-4 py-2 bg-slate-50/50 dark:bg-slate-900 flex justify-between font-bold">
                    <span>إجمالي الخصوم</span>
                    <span className="num">{formatMoney(balanceSheetData.liabilities.totalLiabilities, symbol)}</span>
                  </div>
                  <div className="px-4 py-2 flex justify-between">
                    <span>رأس المال والأرصدة الافتتاحية والمرحلة</span>
                    <span className="num font-semibold">{formatMoney(balanceSheetData.equity.capitalAndOpening, symbol)}</span>
                  </div>
                  <div className="px-4 py-2 flex justify-between">
                    <span>أرباح محتجزة</span>
                    <span className="num font-semibold">{formatMoney(balanceSheetData.equity.retainedEarnings, symbol)}</span>
                  </div>
                  <div className="px-4 py-2 flex justify-between">
                    <span>صافي دخل الفترة</span>
                    <span className="num font-semibold">{formatMoney(balanceSheetData.equity.currentNetIncome, symbol)}</span>
                  </div>
                  <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/50 flex justify-between font-bold text-sm">
                    <span>إجمالي الخصوم وحقوق الملكية</span>
                    <span className="num text-sky-700 dark:text-sky-400">
                      {formatMoney(balanceSheetData.totalLiabilitiesAndEquity, symbol)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 15. Invoice-Level AR Aging */}
        {report === 'customer_aging' && (
          <div className="p-5 space-y-4" data-testid="ar-aging-report">
            <div>
              <h2 className="text-sm font-display font-bold">تقرير أعمار الديون بالفواتير (FIFO)</h2>
              <p className="text-xs text-slate-500 mt-0.5 num">احتساب التأخير الفعلي حتى تاريخ: {toDate}</p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">إجمالي الذمم</div>
                <div className="font-bold num mt-1">
                  {formatMoney(arAgingData.reduce((s, r) => s + r.totalBalance, 0), symbol)}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-sky-50/50 dark:bg-sky-950/20 border border-sky-200 dark:border-sky-900/40">
                <div className="text-slate-500">حالي (غير مستحق)</div>
                <div className="font-bold num mt-1 text-sky-700 dark:text-sky-400">
                  {formatMoney(arAgingData.reduce((s, r) => s + r.currentNotYetDue, 0), symbol)}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/40">
                <div className="text-slate-500">1 — 30 يوم</div>
                <div className="font-bold num mt-1 text-emerald-700 dark:text-emerald-400">
                  {formatMoney(arAgingData.reduce((s, r) => s + r.bucket1to30, 0), symbol)}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40">
                <div className="text-slate-500">31 — 60 يوم</div>
                <div className="font-bold num mt-1 text-amber-700 dark:text-amber-400">
                  {formatMoney(arAgingData.reduce((s, r) => s + r.bucket31to60, 0), symbol)}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-orange-50/50 dark:bg-orange-950/20 border border-orange-200 dark:border-orange-900/40">
                <div className="text-slate-500">61 — 90 يوم</div>
                <div className="font-bold num mt-1 text-orange-700 dark:text-orange-400">
                  {formatMoney(arAgingData.reduce((s, r) => s + r.bucket61to90, 0), symbol)}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-red-50/50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/40">
                <div className="text-slate-500">أكثر من 90 يوم</div>
                <div className="font-bold num mt-1 text-red-700 dark:text-red-400">
                  {formatMoney(arAgingData.reduce((s, r) => s + r.bucket90Plus, 0), symbol)}
                </div>
              </div>
            </div>

            {reportDepth === 'detailed' && (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2.5 px-3 font-medium sticky right-0 bg-slate-50 dark:bg-slate-800">العميل</th>
                      <th className="text-left py-2.5 px-3 font-medium">الرصيد الدفتري</th>
                      <th className="text-left py-2.5 px-3 font-medium">غير مستحق</th>
                      <th className="text-left py-2.5 px-3 font-medium">1–30</th>
                      <th className="text-left py-2.5 px-3 font-medium">31–60</th>
                      <th className="text-left py-2.5 px-3 font-medium">61–90</th>
                      <th className="text-left py-2.5 px-3 font-medium">+90</th>
                      <th className="text-center py-2.5 px-3 font-medium">أقدم فاتورة / تأخير</th>
                      <th className="text-center py-2.5 px-3 font-medium">نسبة الحد</th>
                      <th className="text-center py-2.5 px-3 font-medium no-print">تواصل وتحصيل</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {arAgingData.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="py-8 text-center text-slate-400">
                          لا توجد ذمم مدينة مستحقة على العملاء ضمن هذا النطاق.
                        </td>
                      </tr>
                    ) : (
                      arAgingData.map((r) => {
                        const cusObj = state.customers.find((c) => c.id === r.customerId);
                        const cleanPhone = (r.phone || cusObj?.phone || '').replace(/[^\d+]/g, '');
                        return (
                          <tr key={r.customerId}>
                            <td className="py-2.5 px-3 sticky right-0 bg-white dark:bg-slate-900">
                              <div className="font-semibold flex items-center gap-1.5">
                                <span>{r.customerName}</span>
                                {r.hasDiscrepancy && (
                                  <span
                                    className="text-[10px] text-amber-700 bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300 px-1.5 py-0.5 rounded"
                                    title={`فرق عن الرصيد المخزن: ${r.balanceDiff}`}
                                  >
                                    تنبيه فرق
                                  </span>
                                )}
                              </div>
                              {r.phone && <div className="text-[11px] text-slate-500 num">{r.phone}</div>}
                            </td>
                            <td className="py-2.5 px-3 text-left num font-bold">{formatMoney(r.totalBalance, symbol)}</td>
                            <td className="py-2.5 px-3 text-left num text-sky-700 dark:text-sky-400">
                              {r.currentNotYetDue > 0 ? formatMoney(r.currentNotYetDue, symbol) : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-left num">{r.bucket1to30 > 0 ? formatMoney(r.bucket1to30, symbol) : '—'}</td>
                            <td className="py-2.5 px-3 text-left num">{r.bucket31to60 > 0 ? formatMoney(r.bucket31to60, symbol) : '—'}</td>
                            <td className="py-2.5 px-3 text-left num">{r.bucket61to90 > 0 ? formatMoney(r.bucket61to90, symbol) : '—'}</td>
                            <td className="py-2.5 px-3 text-left num text-red-600 font-semibold">
                              {r.bucket90Plus > 0 ? formatMoney(r.bucket90Plus, symbol) : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-center num text-slate-500">
                              {r.maxAgeDays > 0
                                ? `${r.maxAgeDays} يوم (${r.oldestOpenInvoiceNumber})`
                                : 'ضمن المهلة'}
                            </td>
                            <td className="py-2.5 px-3 text-center num text-slate-600 dark:text-slate-300">
                              {r.creditLimitUtilizationPct > 0 ? `${Math.round(r.creditLimitUtilizationPct)}%` : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-center no-print">
                              <div className="inline-flex items-center justify-center gap-1">
                                {cleanPhone && (
                                  <a
                                    href={`tel:${cleanPhone}`}
                                    title={`اتصال مباشر: ${r.phone || cusObj?.phone}`}
                                    className="h-7 px-2 inline-flex items-center gap-1 rounded-lg border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 text-[10.5px] font-bold"
                                  >
                                    <Phone className="w-3 h-3" />
                                    <span>اتصال</span>
                                  </a>
                                )}
                                <button
                                  type="button"
                                  title="رسالة / واتساب للعميل"
                                  onClick={() =>
                                    setFollowUpTarget({
                                      id: r.customerId,
                                      name: r.customerName,
                                      phone: r.phone || cusObj?.phone || '',
                                      branchId: cusObj?.branchId || activeBranchId,
                                      balance: r.totalBalance,
                                      overdueAmount: r.totalBalance > 0 ? r.totalBalance : 0,
                                      daysOverdue: r.maxAgeDays > 0 ? r.maxAgeDays : undefined,
                                      responsibleUserId: cusObj?.responsibleUserId,
                                      mode: 'message',
                                    })
                                  }
                                  className="h-7 px-2 inline-flex items-center gap-1 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[10.5px] font-bold cursor-pointer"
                                >
                                  <MessageCircle className="w-3 h-3" />
                                  <span>واتساب</span>
                                </button>
                                <button
                                  type="button"
                                  title="تحديد موعد ووعد السداد"
                                  onClick={() =>
                                    setFollowUpTarget({
                                      id: r.customerId,
                                      name: r.customerName,
                                      phone: r.phone || cusObj?.phone || '',
                                      branchId: cusObj?.branchId || activeBranchId,
                                      balance: r.totalBalance,
                                      overdueAmount: r.totalBalance > 0 ? r.totalBalance : 0,
                                      daysOverdue: r.maxAgeDays > 0 ? r.maxAgeDays : undefined,
                                      responsibleUserId: cusObj?.responsibleUserId,
                                      mode: 'promise',
                                    })
                                  }
                                  className="h-7 px-2 inline-flex items-center gap-1 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-[10.5px] font-bold cursor-pointer"
                                >
                                  <CalendarClock className="w-3 h-3" />
                                  <span>وعد</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Mandatory Official Print Footer (Print-Only) */}
        <div
          data-testid="report-print-footer"
          className="hidden print:flex px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex-wrap items-center justify-between gap-2 text-[9.5px] text-slate-500 num"
        >
          <span>{activeBranchObj?.name || currentUser.fullName}</span>
          <span>
            تاريخ ووقت الطباعة: <span dir="ltr" className="font-mono">{formatEnglishDateTime()}</span>
          </span>
        </div>
      </div>

      {stmtFollowUp && effectiveCustomer && customerStmt && (
        <CustomerFollowUpModal
          customer={{
            id: effectiveCustomer.id,
            name: effectiveCustomer.name,
            phone: effectiveCustomer.phone || '',
            branchId: effectiveCustomer.branchId,
            balance: customerStmt.closingBalance,
            overdueAmount: customerStmt.closingBalance > 0 ? customerStmt.closingBalance : 0,
            responsibleUserId: effectiveCustomer.responsibleUserId,
          }}
          initialMode={stmtFollowUp}
          onClose={() => setStmtFollowUp(null)}
        />
      )}

      {followUpTarget && (
        <CustomerFollowUpModal
          customer={{
            id: followUpTarget.id,
            name: followUpTarget.name,
            phone: followUpTarget.phone,
            branchId: followUpTarget.branchId,
            balance: followUpTarget.balance,
            overdueAmount: followUpTarget.overdueAmount,
            daysOverdue: followUpTarget.daysOverdue,
            responsibleUserId: followUpTarget.responsibleUserId,
          }}
          initialMode={followUpTarget.mode}
          onClose={() => setFollowUpTarget(null)}
        />
      )}

      <ReportColumnCustomizerModal
        open={customizerOpen}
        onClose={() => setCustomizerOpen(false)}
        reportTitle={REPORT_LIST.find((r) => r.id === report)?.label.replace(/^\d+\.\s*/, '') || 'تقرير مالي'}
        reportKey={report}
        defaultColumns={defaultReportColumns}
        prefs={reportPrintPrefs}
        onApply={(next) => setReportPrintPrefs(next)}
      />

      <DocumentDrillDownModal
        target={drillDownTarget}
        onClose={() => setDrillDownTarget(null)}
      />
    </div>
  );
}
