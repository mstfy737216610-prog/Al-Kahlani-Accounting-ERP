import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Ban,
  BookOpenCheck,
  FileSpreadsheet,
  FileText,
  MessageCircle,
  MessageSquare,
  Pencil,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import type { AccountOrigin, Customer, Supplier } from '../types/accounting';
import {
  MESSAGE_BLOCK_LABELS,
  buildSmsUrl,
  buildVisualBlockMessage,
  buildWhatsAppUrl,
  formatTemplateMessage,
  getBranchPrintHeader,
  getResolvedMessaging,
  resolveMessagingBlocks,
} from '../utils/erpHelpers';
import {
  daysBetween,
  evaluateCustomerOverdueStatus,
  formatMoney,
  scopeByBranch,
} from '../utils/rules';
import {
  filterCustomersForUser,
  generateNextGroupCode,
  generateNextSmartCode,
  getResolvedNumbering,
  hasBranchPermission,
} from '../utils/rbacNumbering';
import { ExcelImportModal, type ExcelImportKind } from './ExcelImportModal';
import { PartyName } from './ui/PartyName';
import { AutocompleteSelect } from './ui/AutocompleteSelect';
import { AdminBranchScopeBar } from './ui/AdminBranchScopeBar';
import { CustomerFollowUpModal } from './CustomerFollowUpModal';

export function PartiesView() {
  const {
    state,
    currentUser,
    activeBranchId,
    setActiveBranchId,
    setActiveNav,
    workingBranchId,
    todayIso,
    deepLink,
    clearDeepLink,
    saveCustomer,
    deleteCustomer,
    transferCustomer,
    saveSupplier,
    deleteSupplier,
    saveRegion,
    deleteRegion,
    saveCustomerGroup,
    deleteCustomerGroup,
    quickSetCustomerRegion,
    jumpToRecord,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState<'customers' | 'suppliers' | 'regions' | 'groups' | 'reports'>('customers');
  const [excelImportKind, setExcelImportKind] = useState<ExcelImportKind | null>(null);
  const [search, setSearch] = useState('');
  const [filterRegion, setFilterRegion] = useState('all');
  const [filterGroup, setFilterGroup] = useState('all');
  const [filterLedgerBook, setFilterLedgerBook] = useState('all');
  const [filterOverdueOnly, setFilterOverdueOnly] = useState(false);
  const [filterSuspendedOnly, setFilterSuspendedOnly] = useState(false);
  const [customerSort, setCustomerSort] = useState<'name_asc' | 'balance_desc' | 'balance_asc' | 'code_asc' | 'last_payment' | 'newest_movement'>('name_asc');
  const [groupByMode, setGroupByMode] = useState<'group' | 'region' | 'branch' | 'none'>('group');
  const [supplierSort, setSupplierSort] = useState<'name_asc' | 'balance_desc' | 'balance_asc' | 'code_asc'>('name_asc');
  const [reportMode, setReportMode] = useState<'summary' | 'detailed' | 'by_book' | 'stopped'>('summary');
  const [reportPartyType, setReportPartyType] = useState<'customers' | 'suppliers'>('customers');

  // Customer modal
  const [cusModal, setCusModal] = useState(false);
  const [editingCus, setEditingCus] = useState<Customer | null>(null);
  const [cusCode, setCusCode] = useState('');
  const [cusName, setCusName] = useState('');
  const [cusPhone, setCusPhone] = useState('');
  const [cusRegionId, setCusRegionId] = useState('');
  const [cusGroupId, setCusGroupId] = useState('');
  const [cusOpening, setCusOpening] = useState('');
  const [cusOrigin, setCusOrigin] = useState<AccountOrigin>('new_account');
  const [cusLedgerRef, setCusLedgerRef] = useState('');
  const [cusLedgerBookName, setCusLedgerBookName] = useState('');
  const [cusLedgerPageNumber, setCusLedgerPageNumber] = useState('');
  const [cusIsSuspended, setCusIsSuspended] = useState(false);
  const [cusSuspendedReason, setCusSuspendedReason] = useState('');
  const [cusCurrency, setCusCurrency] = useState('');
  const [cusCreditLimit, setCusCreditLimit] = useState('');
  const [cusLastPay, setCusLastPay] = useState('');
  const [cusNextDueDate, setCusNextDueDate] = useState('');
  const [cusNotes, setCusNotes] = useState('');
  const [cusSharedBranchIds, setCusSharedBranchIds] = useState<string[]>([]);
  const [custPage, setCustPage] = useState(1);
  const [supPage, setSupPage] = useState(1);
  const PAGE_SIZE = 30;
  const [transferCusModal, setTransferCusModal] = useState<{
    customer: Customer;
    toBranchId: string;
    toRegionId: string;
    notes: string;
  } | null>(null);

  // Supplier modal
  const [supModal, setSupModal] = useState(false);
  const [editingSup, setEditingSup] = useState<Supplier | null>(null);
  const [supCode, setSupCode] = useState('');
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supCity, setSupCity] = useState('');
  const [supOpening, setSupOpening] = useState('');
  const [supOrigin, setSupOrigin] = useState<AccountOrigin>('new_account');
  const [supLedgerRef, setSupLedgerRef] = useState('');

  // Region / Group inline inputs
  const [regName, setRegName] = useState('');
  const [regDesc, setRegDesc] = useState('');
  const [cgCode, setCgCode] = useState('');
  const [cgShortPrefix, setCgShortPrefix] = useState('');
  const [cgName, setCgName] = useState('');
  const [cgDesc, setCgDesc] = useState('');
  const [cgDefaultDiscount, setCgDefaultDiscount] = useState('');
  const [cgDefaultCredit, setCgDefaultCredit] = useState('');

  // WhatsApp notice preview modal (future-ready feature from Al-Kahlani)
  const [waCustomer, setWaCustomer] = useState<Customer | null>(null);

  const symbol = state.settings.currencySymbol;
  const workingRegions = useMemo(
    () => state.regions.filter((r) => r.branchId === workingBranchId),
    [state.regions, workingBranchId]
  );
  const workingGroups = useMemo(
    () => state.customerGroups.filter((g) => g.branchId === workingBranchId),
    [state.customerGroups, workingBranchId]
  );

  const scopedRegions = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.regions, activeBranchId, currentUser.role, currentUser.branchId)
        : [],
    [state.regions, activeBranchId, currentUser]
  );
  const scopedGroups = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.customerGroups, activeBranchId, currentUser.role, currentUser.branchId)
        : [],
    [state.customerGroups, activeBranchId, currentUser]
  );

  useEffect(() => {
    if (deepLink?.nav !== 'parties') return;
    if (deepLink.overdueOnly) {
      setTab('customers');
      setFilterOverdueOnly(true);
      setSearch('');
    } else if (deepLink.recordId) {
      const cust = state.customers.find((c) => c.id === deepLink.recordId);
      if (cust) {
        setTab('customers');
        setFilterOverdueOnly(false);
        setSearch(cust.name);
      } else {
        const sup = state.suppliers.find((s) => s.id === deepLink.recordId);
        if (sup) {
          setTab('suppliers');
          setSearch(sup.name);
        }
      }
    } else if (
      deepLink.tab === 'customers' ||
      deepLink.tab === 'suppliers' ||
      deepLink.tab === 'regions' ||
      deepLink.tab === 'groups' ||
      deepLink.tab === 'reports'
    ) {
      setTab(deepLink.tab);
    }
    clearDeepLink();
  }, [deepLink, clearDeepLink, state.customers, state.suppliers]);

  const graceDays = state.settings.defaultGraceAlertDays || 30;

  const customerStatusById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluateCustomerOverdueStatus>>();
    for (const c of state.customers) {
      map.set(c.id, evaluateCustomerOverdueStatus(c, state.invoices, graceDays, todayIso));
    }
    return map;
  }, [state.customers, state.invoices, graceDays, todayIso]);

  const availableLedgerBooks = useMemo(() => {
    const set = new Set<string>();
    for (const c of state.customers) {
      if (c.ledgerBookName?.trim()) set.add(c.ledgerBookName.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [state.customers]);

  const scopedCustomers = useMemo(() => {
    if (!currentUser) return [];
    const effectiveBranch = currentUser.role === 'admin' ? activeBranchId : currentUser.branchId;
    const baseCustomers = filterCustomersForUser(
      effectiveBranch === 'all'
        ? state.customers
        : state.customers.filter(
            (c) =>
              c.branchId === effectiveBranch ||
              (c.sharedBranchIds || []).includes(effectiveBranch)
          ),
      currentUser
    );
    const list = baseCustomers
      .filter((c) => (filterRegion === 'all' ? true : c.regionId === filterRegion))
      .filter((c) => (filterGroup === 'all' ? true : c.groupId === filterGroup))
      .filter((c) => (filterLedgerBook === 'all' ? true : (c.ledgerBookName || '').trim() === filterLedgerBook))
      .filter((c) => (!filterOverdueOnly ? true : Boolean(customerStatusById.get(c.id)?.isOverdue)))
      .filter((c) => (!filterSuspendedOnly ? true : Boolean(c.isSuspended)))
      .filter((c) => {
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.code.toLowerCase().includes(q) ||
          c.phone.includes(q) ||
          (c.ledgerBookName || '').toLowerCase().includes(q)
        );
      });
    const latestMoveByCust = new Map<string, string>();
    if (customerSort === 'newest_movement') {
      for (const inv of state.invoices) {
        if (inv.type === 'sale' || inv.type === 'sale_return') {
          const prev = latestMoveByCust.get(inv.partyId) || '';
          if (inv.date > prev) latestMoveByCust.set(inv.partyId, inv.date);
        }
      }
      for (const v of state.vouchers) {
        if (v.partyId) {
          const prev = latestMoveByCust.get(v.partyId) || '';
          if (v.date > prev) latestMoveByCust.set(v.partyId, v.date);
        }
      }
    }
    return [...list].sort((a, b) => {
      switch (customerSort) {
        case 'balance_desc':
          return (b.balance || 0) - (a.balance || 0);
        case 'balance_asc':
          return (a.balance || 0) - (b.balance || 0);
        case 'code_asc':
          return (a.code || '').localeCompare(b.code || '', 'ar');
        case 'last_payment':
          return (a.lastPaymentDate || '').localeCompare(b.lastPaymentDate || '');
        case 'newest_movement':
          return (latestMoveByCust.get(b.id) || '').localeCompare(latestMoveByCust.get(a.id) || '');
        case 'name_asc':
        default:
          return (a.name || '').localeCompare(b.name || '', 'ar');
      }
    });
  }, [
    state.customers,
    activeBranchId,
    currentUser,
    filterRegion,
    filterGroup,
    filterLedgerBook,
    filterOverdueOnly,
    filterSuspendedOnly,
    customerStatusById,
    search,
    customerSort,
  ]);

  useEffect(() => {
    setCustPage(1);
    setSupPage(1);
  }, [search, filterRegion, filterGroup, filterLedgerBook, filterOverdueOnly, filterSuspendedOnly, activeBranchId]);

  const totalCustPages = Math.max(1, Math.ceil(scopedCustomers.length / PAGE_SIZE));
  const pagedCustomers = useMemo(
    () => scopedCustomers.slice((custPage - 1) * PAGE_SIZE, custPage * PAGE_SIZE),
    [scopedCustomers, custPage]
  );

  const filteredCustomersTotalDebt = useMemo(
    () => scopedCustomers.reduce((s, c) => s + (Number(c.balance) || 0), 0),
    [scopedCustomers]
  );

  const groupDebtSubtotals = useMemo(() => {
    if (groupByMode === 'none') return [];
    const map = new Map<string, { label: string; count: number; total: number }>();
    for (const c of scopedCustomers) {
      const keyLabel =
        groupByMode === 'region'
          ? state.regions.find((r) => r.id === c.regionId)?.name || 'بدون منطقة'
          : groupByMode === 'branch'
            ? state.branches.find((b) => b.id === c.branchId)?.name || 'بدون فرع'
            : state.customerGroups.find((g) => g.id === c.groupId)?.name || 'بدون مجموعة';
      const entry = map.get(keyLabel) || { label: keyLabel, count: 0, total: 0 };
      entry.count += 1;
      entry.total += Number(c.balance) || 0;
      map.set(keyLabel, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [scopedCustomers, groupByMode, state.customerGroups, state.regions, state.branches]);

  const customerMovementTotalsById = useMemo(() => {
    const map = new Map<string, { debit: number; credit: number }>();
    for (const inv of state.invoices) {
      if (inv.status === 'cancelled' || inv.status === 'void' || inv.status === 'draft') continue;
      if (inv.paymentMethod !== 'credit') continue;
      const cur = map.get(inv.partyId) || { debit: 0, credit: 0 };
      if (inv.type === 'sale') cur.debit += Number(inv.netTotal || 0);
      else if (inv.type === 'sale_return') cur.credit += Number(inv.netTotal || 0);
      map.set(inv.partyId, cur);
    }
    for (const v of state.vouchers) {
      if (v.status === 'cancelled' || v.status === 'void' || v.status === 'draft') continue;
      if (!v.partyId) continue;
      const cur = map.get(v.partyId) || { debit: 0, credit: 0 };
      if (v.type === 'receipt_customer') cur.credit += Number(v.amount || 0);
      else if (v.type === 'payment_customer') cur.debit += Number(v.amount || 0);
      map.set(v.partyId, cur);
    }
    return map;
  }, [state.invoices, state.vouchers]);

  const directoryFooterTotals = useMemo(() => {
    let opening = 0;
    let debit = 0;
    let credit = 0;
    let balance = 0;
    for (const c of scopedCustomers) {
      opening += Number(c.openingBalance || 0);
      const mv = customerMovementTotalsById.get(c.id);
      if (mv) {
        debit += mv.debit;
        credit += mv.credit;
      }
      balance += Number(c.balance || 0);
    }
    return { opening, debit, credit, balance };
  }, [scopedCustomers, customerMovementTotalsById]);

  const overdueCustomersCount = useMemo(() => {
    if (!currentUser) return 0;
    return scopeByBranch(state.customers, activeBranchId, currentUser.role, currentUser.branchId).filter(
      (c) => Boolean(customerStatusById.get(c.id)?.isOverdue)
    ).length;
  }, [state.customers, activeBranchId, currentUser, customerStatusById]);

  const suspendedCustomersCount = useMemo(() => {
    if (!currentUser) return 0;
    return scopeByBranch(state.customers, activeBranchId, currentUser.role, currentUser.branchId).filter(
      (c) => Boolean(c.isSuspended)
    ).length;
  }, [state.customers, activeBranchId, currentUser]);

  const branchCustomerSummaryRows = useMemo(() => {
    return scopedCustomers.map((c) => {
      const custSales = state.invoices
        .filter((i) => i.partyId === c.id && i.type === 'sale')
        .reduce((s, i) => s + i.netTotal, 0);
      const custReturns = state.invoices
        .filter((i) => i.partyId === c.id && i.type === 'sale_return')
        .reduce((s, i) => s + i.netTotal, 0);
      const periodWithdrawals = Math.round((custSales - custReturns) * 100) / 100;
      const periodPaid = state.vouchers
        .filter((v) => v.partyId === c.id && v.type === 'receipt_customer')
        .reduce((s, v) => s + v.amount, 0);
      return {
        customer: c,
        openingBalance: c.openingBalance || 0,
        periodWithdrawals,
        periodPaid,
        actualBalance: c.balance || 0,
      };
    });
  }, [scopedCustomers, state.invoices, state.vouchers]);

  const ledgerBookGroups = useMemo(() => {
    const groups = new Map<string, { bookName: string; customers: Customer[]; totalBalance: number }>();
    for (const c of scopedCustomers) {
      const bookName = c.ledgerBookName?.trim() || 'بدون دفتر مسجل';
      const cur = groups.get(bookName) || { bookName, customers: [], totalBalance: 0 };
      cur.customers.push(c);
      cur.totalBalance += c.balance || 0;
      groups.set(bookName, cur);
    }
    return Array.from(groups.values()).sort((a, b) => a.bookName.localeCompare(b.bookName, 'ar'));
  }, [scopedCustomers]);

  const stoppedCustomersList = useMemo(() => {
    return scopedCustomers.filter((c) => {
      const st = customerStatusById.get(c.id);
      return (
        Boolean(c.isSuspended) ||
        Boolean(st && st.daysSinceActivity !== null && st.daysSinceActivity >= graceDays && c.balance > 0)
      );
    });
  }, [scopedCustomers, customerStatusById, graceDays]);

  const scopedSuppliers = useMemo(() => {
    if (!currentUser) return [];
    const list = scopeByBranch(state.suppliers, activeBranchId, currentUser.role, currentUser.branchId).filter(
      (s) => {
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q) || s.phone.includes(q);
      }
    );
    return [...list].sort((a, b) => {
      switch (supplierSort) {
        case 'balance_desc':
          return (b.balance || 0) - (a.balance || 0);
        case 'balance_asc':
          return (a.balance || 0) - (b.balance || 0);
        case 'code_asc':
          return (a.code || '').localeCompare(b.code || '', 'ar');
        case 'name_asc':
        default:
          return (a.name || '').localeCompare(b.name || '', 'ar');
      }
    });
  }, [state.suppliers, activeBranchId, currentUser, search, supplierSort]);

  const totalSupPages = Math.max(1, Math.ceil(scopedSuppliers.length / PAGE_SIZE));
  const pagedSuppliers = useMemo(
    () => scopedSuppliers.slice((supPage - 1) * PAGE_SIZE, supPage * PAGE_SIZE),
    [scopedSuppliers, supPage]
  );

  const numberingCfg = useMemo(() => getResolvedNumbering(state.settings), [state.settings]);
  const workingBranchObj = useMemo(
    () => state.branches.find((b) => b.id === workingBranchId) ?? null,
    [state.branches, workingBranchId]
  );
  const workingBranchIndex = useMemo(
    () => Math.max(1, state.branches.findIndex((b) => b.id === workingBranchId) + 1),
    [state.branches, workingBranchId]
  );

  const receivablesCoaCode = useMemo(
    () => state.accounts.find((a) => a.id === 'acc-102')?.code || '1103',
    [state.accounts]
  );

  const computeAutoCustomerCode = (groupId: string) => {
    const grp = workingGroups.find((g) => g.id === groupId) ?? null;
    const grpIdx = grp ? Math.max(1, workingGroups.findIndex((g) => g.id === grp.id) + 1) : 1;
    return generateNextSmartCode({
      docKey: 'customer',
      config: numberingCfg,
      existingCodes: state.customers
        .filter((c) => (numberingCfg.customer.includeBranchCode ? true : c.branchId === workingBranchId))
        .map((c) => c.code),
      branch: workingBranchObj,
      branchIndex: workingBranchIndex,
      group: grp,
      groupIndex: grpIdx,
      dateIso: todayIso,
    });
  };

  const computeAutoSupplierCode = () =>
    generateNextSmartCode({
      docKey: 'supplier',
      config: numberingCfg,
      existingCodes: state.suppliers
        .filter((s) => (numberingCfg.supplier.includeBranchCode ? true : s.branchId === workingBranchId))
        .map((s) => s.code),
      branch: workingBranchObj,
      branchIndex: workingBranchIndex,
      dateIso: todayIso,
    });

  const nextAutoGroupCode = useMemo(
    () =>
      generateNextGroupCode({
        branch: workingBranchObj,
        branchIndex: workingBranchIndex,
        existingGroups: state.customerGroups,
        config: numberingCfg,
      }),
    [workingBranchObj, workingBranchIndex, state.customerGroups, numberingCfg]
  );

  const openNewCustomer = () => {
    const firstGroupId = workingGroups[0]?.id ?? '';
    const firstGroup = workingGroups[0];
    setEditingCus(null);
    setCusCode(computeAutoCustomerCode(firstGroupId));
    setCusName('');
    setCusPhone('');
    setCusRegionId(workingRegions[0]?.id ?? '');
    setCusGroupId(firstGroupId);
    setCusOrigin('new_account');
    setCusOpening('');
    setCusLedgerRef('');
    setCusLedgerBookName('');
    setCusLedgerPageNumber('');
    setCusIsSuspended(false);
    setCusSuspendedReason('');
    setCusCurrency(symbol);
    setCusCreditLimit(firstGroup?.defaultCreditLimit ? String(firstGroup.defaultCreditLimit) : '');
    setCusLastPay(todayIso);
    setCusNextDueDate('');
    setCusNotes('');
    setCusSharedBranchIds([]);
    setCusModal(true);
  };

  const openEditCustomer = (c: Customer) => {
    setEditingCus(c);
    setCusCode(c.code);
    setCusName(c.name);
    setCusPhone(c.phone);
    setCusRegionId(c.regionId);
    setCusGroupId(c.groupId);
    setCusOrigin(c.accountOrigin || (c.openingBalance !== 0 ? 'ledger_transfer' : 'new_account'));
    setCusOpening(String(c.openingBalance));
    setCusLedgerRef(c.ledgerBookRef || '');
    setCusLedgerBookName(c.ledgerBookName || '');
    setCusLedgerPageNumber(c.ledgerPageNumber || '');
    setCusIsSuspended(Boolean(c.isSuspended));
    setCusSuspendedReason(c.suspendedReason || '');
    setCusCurrency(c.currencyCode || symbol);
    setCusCreditLimit(c.creditLimit !== undefined ? String(c.creditLimit) : '');
    setCusLastPay(c.lastPaymentDate ?? '');
    setCusNextDueDate(c.nextPaymentDueDate ?? '');
    setCusNotes(c.notes ?? '');
    setCusSharedBranchIds(c.sharedBranchIds || []);
    setCusModal(true);
  };

  const handleSaveCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    const isTransfer = cusOrigin === 'ledger_transfer';
    const openingVal = isTransfer ? Number(cusOpening || 0) : 0;
    const res = saveCustomer({
      id: editingCus?.id,
      code: cusCode,
      name: cusName,
      phone: cusPhone,
      regionId: cusRegionId,
      groupId: cusGroupId,
      sharedBranchIds: cusSharedBranchIds,
      accountOrigin: cusOrigin,
      ledgerBookRef: isTransfer ? cusLedgerRef.trim() || undefined : editingCus?.ledgerBookRef,
      ledgerBookName: cusLedgerBookName.trim() || undefined,
      ledgerPageNumber: cusLedgerPageNumber.trim() || undefined,
      ledgerTransferDate: isTransfer ? todayIso : editingCus?.ledgerTransferDate,
      isSuspended: cusIsSuspended,
      suspendedReason: cusIsSuspended ? cusSuspendedReason.trim() || 'موقوف بقرار إداري' : undefined,
      currencyCode: cusCurrency || symbol,
      creditLimit: cusCreditLimit.trim() ? Number(cusCreditLimit) : undefined,
      openingBalance: editingCus ? editingCus.openingBalance : openingVal,
      balance: editingCus ? editingCus.balance : openingVal,
      lastPaymentDate: cusLastPay || null,
      nextPaymentDueDate: cusNextDueDate.trim() || null,
      notes: cusNotes.trim() || undefined,
    });
    if (!res.ok && res.error) {
      pushToast('error', res.error);
      return;
    }
    setCusModal(false);
  };

  const openNewSupplier = () => {
    setEditingSup(null);
    setSupCode(computeAutoSupplierCode());
    setSupName('');
    setSupPhone('');
    setSupCity('');
    setSupOrigin('new_account');
    setSupOpening('');
    setSupLedgerRef('');
    setSupModal(true);
  };

  const openEditSupplier = (s: Supplier) => {
    setEditingSup(s);
    setSupCode(s.code);
    setSupName(s.name);
    setSupPhone(s.phone);
    setSupCity(s.city);
    setSupOrigin(s.accountOrigin || (s.openingBalance !== 0 ? 'ledger_transfer' : 'new_account'));
    setSupOpening(String(s.openingBalance));
    setSupLedgerRef(s.ledgerBookRef || '');
    setSupModal(true);
  };

  const handleSaveSupplier = (e: React.FormEvent) => {
    e.preventDefault();
    const isTransfer = supOrigin === 'ledger_transfer';
    const openingVal = isTransfer ? Number(supOpening || 0) : 0;
    const res = saveSupplier({
      id: editingSup?.id,
      code: supCode,
      name: supName,
      phone: supPhone,
      city: supCity,
      accountOrigin: supOrigin,
      ledgerBookRef: isTransfer ? supLedgerRef.trim() || undefined : undefined,
      ledgerTransferDate: isTransfer ? todayIso : undefined,
      openingBalance: editingSup ? editingSup.openingBalance : openingVal,
      balance: editingSup ? editingSup.balance : openingVal,
    });
    if (!res.ok && res.error) {
      pushToast('error', res.error);
      return;
    }
    setSupModal(false);
  };

  if (!currentUser) return null;

  const canCreateInBranch = hasBranchPermission(currentUser, workingBranchId, 'canCreate');
  const canImportExcel =
    canCreateInBranch && hasBranchPermission(currentUser, workingBranchId, 'canImportExcel');
  const canAddCustomerInBranch =
    canCreateInBranch && hasBranchPermission(currentUser, workingBranchId, 'canAddCustomer');
  const canEditCusName = editingCus
    ? hasBranchPermission(currentUser, editingCus.branchId, 'canEditCustomerName')
    : true;
  const workingBranch = state.branches.find((b) => b.id === workingBranchId) ?? null;
  const printHeader = getBranchPrintHeader(workingBranch, state.settings, DEFAULT_BRAND_LOGO);

  return (
    <div className="space-y-4 w-full max-w-full overflow-x-hidden">
      <AdminBranchScopeBar
        isAdmin={currentUser.role === 'admin'}
        branches={state.branches}
        value={currentUser.role === 'admin' ? activeBranchId : currentUser.branchId}
        onChange={(bid) => setActiveBranchId(bid)}
        sectionLabel="العملاء والموردين"
        onOpenReports={() =>
          jumpToRecord({
            nav: 'reports',
            tab: tab === 'suppliers' ? 'supplier_statement' : 'customer_statement',
            branchId: currentUser.role === 'admin' ? activeBranchId : currentUser.branchId,
          })
        }
        reportsLabel={tab === 'suppliers' ? 'كشف حساب مورد' : 'كشف حساب عميل'}
        className="no-print"
      />
      <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-3 no-print">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg overflow-x-auto w-full sm:w-auto">
          {[
            { id: 'customers', label: `العملاء (${scopedCustomers.length})` },
            { id: 'suppliers', label: `الموردون (${scopedSuppliers.length})` },
            { id: 'regions', label: `المناطق (${scopedRegions.length})` },
            { id: 'groups', label: `المجموعات (${scopedGroups.length})` },
            { id: 'reports', label: 'التقارير' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`px-2.5 sm:px-3.5 py-1 sm:py-1.5 text-[11px] sm:text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap shrink-0 ${
                tab === t.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'customers' && (canAddCustomerInBranch || canImportExcel) && (
          <div className="flex items-center gap-1.5 flex-nowrap w-full sm:w-auto justify-end">
            {canImportExcel && (
              <button
                type="button"
                onClick={() => setExcelImportKind('customers')}
                className="erp-btn inline-flex items-center gap-1 h-8 sm:h-9 px-2.5 sm:px-3 text-[11px] sm:text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                <span className="sm:hidden">استيراد Excel</span>
                <span className="hidden sm:inline">استيراد عملاء Excel</span>
              </button>
            )}
            {canAddCustomerInBranch && (
              <button
                type="button"
                onClick={openNewCustomer}
                className="erp-btn-save inline-flex items-center gap-1 h-8 sm:h-9 px-3 sm:px-4 text-[11px] sm:text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة عميل</span>
              </button>
            )}
          </div>
        )}
        {tab === 'suppliers' && (canCreateInBranch || canImportExcel) && (
          <div className="flex items-center gap-1.5 flex-nowrap w-full sm:w-auto justify-end">
            {canImportExcel && (
              <button
                type="button"
                onClick={() => setExcelImportKind('suppliers')}
                className="erp-btn inline-flex items-center gap-1 h-8 sm:h-9 px-2.5 sm:px-3 text-[11px] sm:text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                <span className="sm:hidden">استيراد Excel</span>
                <span className="hidden sm:inline">استيراد موردين Excel</span>
              </button>
            )}
            {canCreateInBranch && (
              <button
                type="button"
                onClick={openNewSupplier}
                className="erp-btn-save inline-flex items-center gap-1 h-8 sm:h-9 px-3 sm:px-4 text-[11px] sm:text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة مورد</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Customers Tab */}
      {tab === 'customers' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-3 sm:px-5 py-3 sm:py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="min-w-[140px] flex-1 sm:flex-none">
                <AutocompleteSelect
                  id="parties-filter-region"
                  label=""
                  placeholder="كل المناطق..."
                  options={[
                    { id: 'all', label: 'كل المناطق' },
                    ...scopedRegions.map((r) => ({ id: r.id, label: r.name })),
                  ]}
                  value={filterRegion}
                  onChange={(val) => setFilterRegion(val || 'all')}
                />
              </div>
              <div className="min-w-[140px] flex-1 sm:flex-none">
                <AutocompleteSelect
                  id="parties-filter-group"
                  label=""
                  placeholder="كل المجموعات..."
                  options={[
                    { id: 'all', label: 'كل المجموعات' },
                    ...scopedGroups.map((g) => ({ id: g.id, label: g.name })),
                  ]}
                  value={filterGroup}
                  onChange={(val) => setFilterGroup(val || 'all')}
                />
              </div>
              <button
                type="button"
                data-testid="filter-overdue-customers-btn"
                onClick={() => setFilterOverdueOnly((v) => !v)}
                className={`h-9 px-3 text-xs font-semibold rounded-lg border inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  filterOverdueOnly
                    ? 'bg-red-600 text-white border-red-700'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>متأخرون ({overdueCustomersCount})</span>
              </button>
              <button
                type="button"
                data-testid="filter-suspended-customers-btn"
                onClick={() => setFilterSuspendedOnly((v) => !v)}
                className={`h-9 px-3 text-xs font-semibold rounded-lg border inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  filterSuspendedOnly
                    ? 'bg-rose-700 text-white border-rose-800'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                }`}
              >
                <Ban className="w-3.5 h-3.5" />
                <span>العملاء الموقوفون ({suspendedCustomersCount})</span>
              </button>
              {availableLedgerBooks.length > 0 && (
                <div className="min-w-[140px] flex-1 sm:flex-none">
                  <AutocompleteSelect
                    id="parties-filter-ledger-book"
                    label=""
                    placeholder="كل الدفاتر..."
                    options={[
                      { id: 'all', label: 'كل الدفاتر' },
                      ...availableLedgerBooks.map((lb) => ({ id: lb, label: `دفتر: ${lb}` })),
                    ]}
                    value={filterLedgerBook}
                    onChange={(val) => setFilterLedgerBook(val || 'all')}
                  />
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="min-w-[150px] flex-1 sm:flex-none">
                <AutocompleteSelect
                  id="parties-customer-sort"
                  label=""
                  placeholder="الترتيب..."
                  options={[
                    { id: 'name_asc', label: 'ترتيب: الاسم (أ–ي)' },
                    { id: 'balance_desc', label: 'الرصيد: الأعلى مديونية' },
                    { id: 'balance_asc', label: 'الرصيد: الأقل أولاً' },
                    { id: 'newest_movement', label: 'الأحدث حركة' },
                    { id: 'last_payment', label: 'الأقدم سداداً' },
                    { id: 'code_asc', label: 'ترتيب: الرقم التسلسلي' },
                  ]}
                  value={customerSort}
                  onChange={(val) => setCustomerSort((val || 'name_asc') as typeof customerSort)}
                />
              </div>
              <select
                aria-label="تجميع العملاء"
                value={groupByMode}
                onChange={(e) => setGroupByMode(e.target.value as typeof groupByMode)}
                className="h-9 px-2.5 text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
              >
                <option value="group">تجميع: المجموعة</option>
                <option value="region">تجميع: المنطقة</option>
                <option value="branch">تجميع: الفرع</option>
                <option value="none">بدون تجميع</option>
              </select>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث سريع بالاسم أو الهاتف..."
                className="h-9 px-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg flex-1 sm:w-64"
              />
            </div>
          </div>

          {/* Group Subtotals Ribbon */}
          {groupDebtSubtotals.length > 0 && (
            <div
              data-testid="customers-group-subtotals"
              className="px-3 sm:px-5 py-2 bg-slate-50/90 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2 text-[11px]"
            >
              <span className="font-bold text-slate-600 dark:text-slate-300 shrink-0">
                إجمالي المجموعات:
              </span>
              {groupDebtSubtotals.map((g) => (
                <span
                  key={g.label}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold"
                >
                  <span className="text-slate-700 dark:text-slate-200">{g.label}</span>
                  <span className="text-slate-400">({g.count})</span>
                  <span className="font-mono font-bold text-brand-700 dark:text-emerald-400 num">
                    {formatMoney(g.total, symbol)}
                  </span>
                </span>
              ))}
              <span className="mr-auto font-bold text-slate-900 dark:text-white font-mono num">
                الإجمالي ({scopedCustomers.length}): {formatMoney(filteredCustomersTotalDebt, symbol)}
              </span>
            </div>
          )}

          {/* Mobile Card List (Customers — Compact Navy/White ERP Cards with Call/WhatsApp/SMS + 4-Col Balance Strip) */}
          <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800 bg-[#f2f6fb] dark:bg-slate-950/60" data-testid="parties-customers-mobile-cards">
            {pagedCustomers.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">لا يوجد عملاء مطابقون.</div>
            ) : (
              pagedCustomers.map((c, idx) => {
                const grp = state.customerGroups.find((g) => g.id === c.groupId)?.name ?? '—';
                const status = customerStatusById.get(c.id);
                const overdue = Boolean(status?.isOverdue);
                const mv = customerMovementTotalsById.get(c.id) || { debit: 0, credit: 0 };
                const canEditRow = hasBranchPermission(currentUser, c.branchId, 'canEdit');
                const canDeleteRow = hasBranchPermission(currentUser, c.branchId, 'canDelete');
                const regName = state.regions.find((r) => r.id === c.regionId)?.name || 'بدون منطقة';
                const cleanPhone = (c.phone || '').replace(/[^\d+]/g, '');
                const msgCfg = getResolvedMessaging(state.settings);
                const partyMsgBody = formatTemplateMessage(
                  msgCfg.overdueTemplate ||
                    'السيد {customer}، رصيدكم الحالي لدى {company}: {balance}.',
                  {
                    customer: c.name,
                    company: state.settings.companyName,
                    balance: formatMoney(c.balance, symbol),
                    amount: formatMoney(c.balance, symbol),
                    phone: state.settings.phone,
                  }
                );
                const smsHref = cleanPhone ? buildSmsUrl(c.phone, partyMsgBody) : '';
                const waHref = cleanPhone ? buildWhatsAppUrl(c.phone, partyMsgBody) : '';
                const isDebitPositive = Number(c.balance || 0) > 0;
                return (
                  <div key={c.id} className="bg-white dark:bg-slate-900 p-2.5 space-y-2 text-xs">
                    {/* Row 1: Number badge + name + phone + direct icons */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span className="min-w-[26px] h-6 px-1.5 rounded-[5px] bg-[#0f3b6f] text-white font-mono text-[11px] font-bold flex items-center justify-center shrink-0">
                          {(custPage - 1) * PAGE_SIZE + idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-display font-bold text-[13px] text-[#0c2747] dark:text-slate-100 leading-snug">
                              <PartyName name={c.name} />
                            </span>
                            <span className="text-[11px] font-mono font-semibold px-1.5 py-0.5 rounded-[4px] bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                              {c.currencyCode || symbol}
                            </span>
                            {(c.isSuspended || overdue) && (
                              <span className="text-[11px] font-bold text-red-700 dark:text-red-400">
                                {c.isSuspended ? 'موقوف' : 'متأخر'}
                              </span>
                            )}
                          </div>
                          <div className="text-[11.5px] text-slate-600 dark:text-slate-300 num mt-0.5 flex flex-wrap items-center gap-x-1.5">
                            {c.phone && <span dir="ltr" className="font-mono font-medium">{c.phone}</span>}
                            <span>· {regName}</span>
                            <span>· {grp}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {cleanPhone && (
                          <>
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="واتساب مباشر"
                              aria-label={`واتساب ${c.name}`}
                              className="w-7 h-7 rounded-[5px] bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 inline-flex items-center justify-center"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                            </a>
                            <a
                              href={smsHref}
                              title="رسالة SMS"
                              aria-label={`SMS ${c.name}`}
                              className="w-7 h-7 rounded-[5px] bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-400 inline-flex items-center justify-center"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                            </a>
                            <a
                              href={`tel:${cleanPhone}`}
                              title={`اتصال: ${c.phone}`}
                              aria-label={`اتصال ${c.name}`}
                              className="w-7 h-7 rounded-[5px] bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 text-[#1b59a3] dark:text-sky-400 inline-flex items-center justify-center"
                            >
                              <Phone className="w-3.5 h-3.5" />
                            </a>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Row 2: Compact 4-col balance bar (افتتاحي / مدين / دائن / الرصيد) */}
                    <div className="grid grid-cols-4 gap-px bg-slate-200 dark:bg-slate-700 rounded-[5px] overflow-hidden border border-slate-200 dark:border-slate-700 text-center">
                      <div className="py-1.5 px-1 bg-slate-50 dark:bg-slate-800/80">
                        <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400">افتتاحي</div>
                        <div className="font-mono font-bold text-[12px] num text-slate-800 dark:text-slate-100 truncate">
                          {formatMoney(c.openingBalance || 0, '')}
                        </div>
                      </div>
                      <div className="py-1.5 px-1 bg-rose-50/75 dark:bg-rose-950/35">
                        <div className="text-[11px] font-medium text-rose-700 dark:text-rose-400">مدين</div>
                        <div className="font-mono font-bold text-[12px] num text-rose-800 dark:text-rose-300 truncate">
                          {formatMoney(mv.debit, '')}
                        </div>
                      </div>
                      <div className="py-1.5 px-1 bg-emerald-50/75 dark:bg-emerald-950/35">
                        <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">دائن</div>
                        <div className="font-mono font-bold text-[12px] num text-emerald-800 dark:text-emerald-300 truncate">
                          {formatMoney(mv.credit, '')}
                        </div>
                      </div>
                      <div
                        className={`py-1.5 px-1 ${
                          isDebitPositive
                            ? 'bg-red-100/95 dark:bg-red-950/65'
                            : 'bg-emerald-100/95 dark:bg-emerald-950/65'
                        }`}
                      >
                        <div
                          className={`text-[11px] font-bold ${
                            isDebitPositive
                              ? 'text-red-800 dark:text-red-300'
                              : 'text-emerald-800 dark:text-emerald-300'
                          }`}
                        >
                          {isDebitPositive ? 'عليكم' : 'لكم / صافي'}
                        </div>
                        <div
                          className={`font-mono font-extrabold text-[12px] num truncate ${
                            isDebitPositive
                              ? 'text-red-900 dark:text-red-200'
                              : 'text-emerald-900 dark:text-emerald-200'
                          }`}
                        >
                          {formatMoney(Math.abs(c.balance || 0), '')}
                        </div>
                      </div>
                    </div>

                    {/* Row 3: Quick secondary actions */}
                    <div className="flex items-center justify-between gap-1.5 pt-0.5">
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">#{c.code}</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            jumpToRecord({
                              nav: 'reports',
                              tab: 'customer_statement',
                              branchId: c.branchId,
                              recordId: c.id,
                            })
                          }
                          className="erp-btn h-7 px-2.5 text-[#0f3b6f] dark:text-sky-300 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                        >
                          <FileText className="w-3 h-3" />
                          <span>كشف</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setWaCustomer(c)}
                          className="erp-btn h-7 px-2.5 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                        >
                          <span>إشعار</span>
                        </button>
                        {canEditRow && (
                          <button
                            type="button"
                            aria-label={`تعديل ${c.name}`}
                            onClick={() => openEditCustomer(c)}
                            className="erp-btn h-7 w-7 text-slate-700 dark:text-slate-200 hover:text-brand-600 inline-flex items-center justify-center cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDeleteRow && (
                          <button
                            type="button"
                            aria-label={`حذف ${c.name}`}
                            onClick={() => {
                              const res = deleteCustomer(c.id);
                              if (!res.ok && res.error) pushToast('error', res.error);
                            }}
                            className="erp-btn-danger h-7 w-7 inline-flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}

            {/* Pinned Directory Totals Bar on Mobile */}
            {scopedCustomers.length > 0 && (
              <div
                data-testid="parties-pinned-bottom-totals"
                className="sticky bottom-13 z-20 bg-[#0f3b6f] text-white grid grid-cols-4 gap-1 px-2 py-1.5 text-center text-[11px] shadow-lg"
              >
                <div>
                  <div className="text-blue-200">افتتاحي</div>
                  <div className="font-mono font-bold num truncate">{formatMoney(directoryFooterTotals.opening, '')}</div>
                </div>
                <div>
                  <div className="text-rose-200">مدين</div>
                  <div className="font-mono font-bold num truncate">{formatMoney(directoryFooterTotals.debit, '')}</div>
                </div>
                <div>
                  <div className="text-emerald-200">دائن</div>
                  <div className="font-mono font-bold num truncate">{formatMoney(directoryFooterTotals.credit, '')}</div>
                </div>
                <div className="bg-amber-400/20 rounded px-1">
                  <div className="text-amber-200 font-bold">الإجمالي</div>
                  <div className="font-mono font-extrabold num text-amber-300 truncate">{formatMoney(directoryFooterTotals.balance, symbol)}</div>
                </div>
              </div>
            )}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-center py-2.5 px-2 font-medium whitespace-nowrap">
                    رقم العميل
                  </th>
                  <th className="text-right py-2.5 px-2.5 font-medium">العميل</th>
                  <th className="text-right py-2.5 px-2.5 font-medium">المنطقة · المجموعة</th>
                  <th className="text-right py-2.5 px-2.5 font-medium">الاستحقاق والحالة</th>
                  <th className="text-left py-2.5 px-2.5 font-medium">الرصيد (الذمة)</th>
                  <th className="text-center py-2.5 px-2 font-medium">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {pagedCustomers.map((c) => {
                  const grp = state.customerGroups.find((g) => g.id === c.groupId)?.name ?? '—';
                  const days = c.lastPaymentDate ? daysBetween(c.lastPaymentDate, todayIso) : null;
                  const status = customerStatusById.get(c.id);
                  const overdue = Boolean(status?.isOverdue);
                  const openingOnly = status?.statusReason === 'opening_balance_only';
                  const dueDateStr = status?.dueDate ?? c.nextPaymentDueDate ?? null;
                  const overdueDays = status?.overdueDays ?? status?.daysSinceActivity ?? 0;
                  const canEditRow = hasBranchPermission(currentUser, c.branchId, 'canEdit');
                  const canDeleteRow = hasBranchPermission(currentUser, c.branchId, 'canDelete');
                  const statusMetaParts: string[] = [];
                  if (c.isSuspended) statusMetaParts.push('موقوف');
                  if (c.accountOrigin === 'ledger_transfer' || c.openingBalance !== 0) statusMetaParts.push('منقول');
                  if (c.ledgerBookName) {
                    statusMetaParts.push(
                      `دفتر ${c.ledgerBookName}${c.ledgerPageNumber ? ` ص${c.ledgerPageNumber}` : ''}`
                    );
                  }
                  if (overdue) statusMetaParts.push(status?.statusLabel || `متأخر ${overdueDays} يوم`);
                  else if (!openingOnly && c.balance > 0) statusMetaParts.push('منتظم');

                  return (
                    <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2 px-2 text-center font-mono">
                        <div className="font-bold text-slate-800 dark:text-slate-100">{c.code}</div>
                      </td>
                      <td className="py-2 px-2.5 min-w-[130px]">
                        <div className="font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                          <PartyName name={c.name} />
                        </div>
                        <div className="text-[10.5px] text-slate-500 num mt-0.5 flex flex-wrap items-center gap-x-2">
                          {c.phone && <span dir="ltr">{c.phone}</span>}
                          {statusMetaParts.length > 0 && (
                            <span
                              className={
                                c.isSuspended || overdue
                                  ? 'text-red-600 dark:text-red-400 font-semibold'
                                  : 'text-slate-400'
                              }
                            >
                              {statusMetaParts.join(' · ')}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 text-slate-600 dark:text-slate-400">
                        <div className="flex flex-col gap-1">
                          <select
                            aria-label={`منطقة العميل ${c.name}`}
                            value={c.regionId || ''}
                            disabled={!canEditRow}
                            onChange={(e) => quickSetCustomerRegion(c.id, e.target.value)}
                            className="h-7 px-2 text-[11px] bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200 max-w-[160px]"
                          >
                            <option value="">بدون منطقة</option>
                            {state.regions
                              .filter((r) => r.branchId === c.branchId)
                              .map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.name}
                                </option>
                              ))}
                          </select>
                          <span className="text-[11px] text-slate-400">
                            {grp} · {state.branches.find((b) => b.id === c.branchId)?.name || ''}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 num">
                        <div className="space-y-0.5">
                          <div
                            className={
                              overdue
                                ? 'text-red-700 dark:text-red-400 font-semibold'
                                : openingOnly
                                  ? 'text-amber-700 dark:text-amber-300'
                                  : 'text-emerald-700 dark:text-emerald-400 font-medium'
                            }
                          >
                            {status?.statusLabel ||
                              (openingOnly
                                ? 'رصيد افتتاحي فقط'
                                : overdue
                                  ? `متأخر ${overdueDays} يوم`
                                  : 'منتظم')}
                          </div>
                          {dueDateStr && (
                            <div className="text-[10.5px] text-slate-500">
                              الاستحقاق: {dueDateStr}
                            </div>
                          )}
                          <div className="text-[10.5px] text-slate-400">
                            {c.lastPaymentDate
                              ? `آخر سداد: ${c.lastPaymentDate}${days !== null ? ` (${days} يوم)` : ''}`
                              : 'لا يوجد سداد مسجل'}
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-left num font-semibold">
                        {formatMoney(c.balance, symbol)}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            title="كشف حساب العميل"
                            aria-label={`كشف حساب ${c.name}`}
                            onClick={() =>
                              jumpToRecord({
                                nav: 'reports',
                                tab: 'customer_statement',
                                branchId: c.branchId,
                                recordId: c.id,
                              })
                            }
                            className="px-1.5 py-1 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                          >
                            <FileText className="w-3 h-3" />
                            <span>كشف</span>
                          </button>
                          {c.phone && (
                            <a
                              href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}
                              title={`اتصال مباشر: ${c.phone}`}
                              aria-label={`اتصال ${c.name}`}
                              className="p-1.5 text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-950/40 rounded inline-flex items-center justify-center"
                            >
                              <Phone className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            title="تجهيز إشعار رصيد واتساب"
                            aria-label={`إشعار رصيد ${c.name}`}
                            onClick={() => setWaCustomer(c)}
                            className="p-1.5 text-slate-500 hover:text-emerald-600 cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                          </button>
                          {canEditRow &&
                            state.branches.length > 1 &&
                            hasBranchPermission(currentUser, c.branchId, 'canTransferCustomerBranch') && (
                            <button
                              type="button"
                              title="نقل العميل إلى فرع آخر"
                              aria-label={`نقل ${c.name} إلى فرع آخر`}
                              onClick={() => {
                                const firstTarget = state.branches.find((b) => b.id !== c.branchId);
                                if (!firstTarget) return;
                                const firstReg = state.regions.find((r) => r.branchId === firstTarget.id);
                                setTransferCusModal({
                                  customer: c,
                                  toBranchId: firstTarget.id,
                                  toRegionId: firstReg?.id || '',
                                  notes: '',
                                });
                              }}
                              className="p-1.5 text-slate-500 hover:text-indigo-600 cursor-pointer"
                            >
                              <ArrowLeftRight className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canEditRow && (
                            <button
                              type="button"
                              aria-label={`تعديل ${c.name}`}
                              onClick={() => openEditCustomer(c)}
                              className="p-1.5 text-slate-500 hover:text-brand-600 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canDeleteRow && (
                            <button
                              type="button"
                              aria-label={`حذف ${c.name}`}
                              onClick={() => {
                                const res = deleteCustomer(c.id);
                                if (!res.ok && res.error) pushToast('error', res.error);
                              }}
                              className="p-1.5 text-slate-500 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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
          {scopedCustomers.length > PAGE_SIZE && (
            <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs bg-slate-50/70 dark:bg-slate-900/50">
              <span className="text-slate-500 num">
                صفحة {custPage} من {totalCustPages} ({scopedCustomers.length} عميل)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={custPage <= 1}
                  onClick={() => setCustPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                >
                  السابق
                </button>
                <button
                  type="button"
                  disabled={custPage >= totalCustPages}
                  onClick={() => setCustPage((p) => Math.min(totalCustPages, p + 1))}
                  className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                >
                  التالي
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Suppliers Tab */}
      {tab === 'suppliers' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-3 sm:px-5 py-3 sm:py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-[155px] flex-1 sm:flex-none">
              <AutocompleteSelect
                id="parties-supplier-sort"
                label=""
                placeholder="ترتيب الموردين..."
                options={[
                  { id: 'name_asc', label: 'ترتيب: الاسم (أ–ي)' },
                  { id: 'balance_desc', label: 'المستحق: الأعلى أولاً' },
                  { id: 'balance_asc', label: 'المستحق: الأقل أولاً' },
                  { id: 'code_asc', label: 'ترتيب: الرقم التسلسلي' },
                ]}
                value={supplierSort}
                onChange={(val) => setSupplierSort((val || 'name_asc') as typeof supplierSort)}
              />
            </div>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث باسم المورد أو الرقم أو الهاتف..."
              className="h-9 px-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg w-full sm:w-64"
            />
          </div>

          {/* Mobile Card List (Suppliers) */}
          <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800" data-testid="parties-suppliers-mobile-cards">
            {pagedSuppliers.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">لا يوجد موردون مطابقون.</div>
            ) : (
              pagedSuppliers.map((s) => {
                const canEditSup = hasBranchPermission(currentUser, s.branchId, 'canEdit');
                const canDeleteSup = hasBranchPermission(currentUser, s.branchId, 'canDelete');
                return (
                  <div key={s.id} className="p-3 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-bold text-slate-500">{s.code}</span>
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            <PartyName name={s.name} />
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 num mt-0.5">
                          {s.city} {s.phone ? `· ${s.phone}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          title="كشف حساب المورد"
                          aria-label={`كشف حساب ${s.name}`}
                          onClick={() =>
                            jumpToRecord({
                              nav: 'reports',
                              tab: 'supplier_statement',
                              branchId: s.branchId,
                              recordId: s.id,
                            })
                          }
                          className="px-1.5 py-1 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                        >
                          <FileText className="w-3 h-3" />
                          <span>كشف</span>
                        </button>
                        {canEditSup && (
                          <button
                            type="button"
                            aria-label={`تعديل ${s.name}`}
                            onClick={() => openEditSupplier(s)}
                            className="p-1.5 text-slate-500 hover:text-brand-600 border border-slate-200 dark:border-slate-700 rounded cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDeleteSup && (
                          <button
                            type="button"
                            aria-label={`حذف ${s.name}`}
                            onClick={() => {
                              const res = deleteSupplier(s.id);
                              if (!res.ok && res.error) pushToast('error', res.error);
                            }}
                            className="p-1.5 text-slate-500 hover:text-red-600 border border-slate-200 dark:border-slate-700 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 dark:border-slate-800/80 text-[11px] num">
                      <span className="text-slate-400">المستحق له</span>
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {formatMoney(s.balance, symbol)}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-center py-2.5 px-2.5 font-medium w-16">الرقم</th>
                  <th className="text-right py-2.5 px-3 font-medium">المورد</th>
                  <th className="text-right py-2.5 px-3 font-medium">المدينة</th>
                  <th className="text-right py-2.5 px-3 font-medium">الهاتف</th>
                  <th className="text-left py-2.5 px-3 font-medium">المستحق له</th>
                  <th className="text-center py-2.5 px-3 font-medium">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {pagedSuppliers.map((s) => {
                  const canEditSup = hasBranchPermission(currentUser, s.branchId, 'canEdit');
                  const canDeleteSup = hasBranchPermission(currentUser, s.branchId, 'canDelete');
                  return (
                    <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-2.5 text-center font-mono text-slate-500">{s.code}</td>
                      <td className="py-2.5 px-3 font-semibold"><PartyName name={s.name} /></td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">{s.city}</td>
                      <td className="py-2.5 px-3 num text-slate-500">{s.phone}</td>
                      <td className="py-2.5 px-3 text-left num font-semibold">
                        {formatMoney(s.balance, symbol)}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            title="كشف حساب المورد"
                            aria-label={`كشف حساب ${s.name}`}
                            onClick={() =>
                              jumpToRecord({
                                nav: 'reports',
                                tab: 'supplier_statement',
                                branchId: s.branchId,
                                recordId: s.id,
                              })
                            }
                            className="px-1.5 py-1 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                          >
                            <FileText className="w-3 h-3" />
                            <span>كشف</span>
                          </button>
                          {canEditSup && (
                            <button
                              type="button"
                              aria-label={`تعديل ${s.name}`}
                              onClick={() => openEditSupplier(s)}
                              className="p-1.5 text-slate-500 hover:text-brand-600 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canDeleteSup && (
                            <button
                              type="button"
                              aria-label={`حذف ${s.name}`}
                              onClick={() => {
                                const res = deleteSupplier(s.id);
                                if (!res.ok && res.error) pushToast('error', res.error);
                              }}
                              className="p-1.5 text-slate-500 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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
          {scopedSuppliers.length > PAGE_SIZE && (
            <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs bg-slate-50/70 dark:bg-slate-900/50">
              <span className="text-slate-500 num">
                صفحة {supPage} من {totalSupPages} ({scopedSuppliers.length} مورد)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={supPage <= 1}
                  onClick={() => setSupPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                >
                  السابق
                </button>
                <button
                  type="button"
                  disabled={supPage >= totalSupPages}
                  onClick={() => setSupPage((p) => Math.min(totalSupPages, p + 1))}
                  className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                >
                  التالي
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Regions Tab */}
      {tab === 'regions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveRegion({ name: regName, description: regDesc || undefined });
              setRegName('');
              setRegDesc('');
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
          >
            <h2 className="text-sm font-display font-bold">إضافة منطقة جغرافية</h2>
            <input
              type="text"
              value={regName}
              onChange={(e) => setRegName(e.target.value)}
              placeholder="مثال: حي الروضة"
              required
              className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <input
              type="text"
              value={regDesc}
              onChange={(e) => setRegDesc(e.target.value)}
              placeholder="وصف اختياري"
              className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <button
              type="submit"
              className="w-full h-10 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              إضافة المنطقة
            </button>
          </form>
          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-right py-2.5 px-4 font-medium">المنطقة</th>
                  <th className="text-right py-2.5 px-4 font-medium">الوصف</th>
                  <th className="text-left py-2.5 px-4 font-medium">عدد العملاء</th>
                  <th className="text-center py-2.5 px-4 font-medium">حذف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {scopedRegions.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 px-4 font-semibold">{r.name}</td>
                    <td className="py-2.5 px-4 text-slate-500">{r.description || '—'}</td>
                    <td className="py-2.5 px-4 text-left num">
                      {state.customers.filter((c) => c.regionId === r.id).length}
                    </td>
                    <td className="py-2.5 px-4 text-center">
                      {currentUser.role !== 'junior' && (
                        <button
                          type="button"
                          aria-label={`حذف ${r.name}`}
                          onClick={() => {
                            const res = deleteRegion(r.id);
                            if (!res.ok && res.error) pushToast('error', res.error);
                          }}
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Customer Groups Tab */}
      {tab === 'groups' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveCustomerGroup({
                code: cgCode.trim() || nextAutoGroupCode,
                shortPrefix: cgShortPrefix.trim() ? cgShortPrefix.trim().toUpperCase() : undefined,
                name: cgName,
                description: cgDesc || undefined,
                defaultDiscountPercent: cgDefaultDiscount.trim()
                  ? Number(cgDefaultDiscount)
                  : undefined,
                defaultCreditLimit: cgDefaultCredit.trim() ? Number(cgDefaultCredit) : undefined,
              });
              setCgCode('');
              setCgShortPrefix('');
              setCgName('');
              setCgDesc('');
              setCgDefaultDiscount('');
              setCgDefaultCredit('');
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-display font-bold">إضافة مجموعة تصنيف عملاء</h2>
              <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                التالي: {nextAutoGroupCode}
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              يُستخدم رمز المجموعة تلقائياً داخل الترقيم الذكي لأكواد العملاء التابعين لها.
            </p>
            <div className={numberingCfg.presetId === 'simple_sequential' ? '' : 'grid grid-cols-2 gap-2'}>
              <div>
                <label className="block font-medium mb-1">رقم المجموعة</label>
                <input
                  type="text"
                  dir="ltr"
                  value={cgCode}
                  onChange={(e) => setCgCode(e.target.value)}
                  placeholder={nextAutoGroupCode}
                  className="w-full h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              {numberingCfg.presetId !== 'simple_sequential' && (
                <div>
                  <label className="block font-medium mb-1">مقطع مختصر (اختياري)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={cgShortPrefix}
                    onChange={(e) => setCgShortPrefix(e.target.value)}
                    placeholder="مثال: G1"
                    className="w-full h-9 px-3 font-mono uppercase bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              )}
            </div>
            <div>
              <label className="block font-medium mb-1">اسم المجموعة *</label>
              <input
                type="text"
                value={cgName}
                onChange={(e) => setCgName(e.target.value)}
                placeholder="مثال: عملاء الجملة، المزارع الكبرى، أوفياء..."
                required
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium mb-1">خصم افتراضي (%)</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  value={cgDefaultDiscount}
                  onChange={(e) => setCgDefaultDiscount(e.target.value)}
                  placeholder="0"
                  className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">سقف ائتماني ({symbol})</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={cgDefaultCredit}
                  onChange={(e) => setCgDefaultCredit(e.target.value)}
                  placeholder="غير محدد"
                  className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
            <input
              type="text"
              value={cgDesc}
              onChange={(e) => setCgDesc(e.target.value)}
              placeholder="وصف اختياري"
              className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <button
              type="submit"
              className="erp-btn-save w-full h-10 font-bold cursor-pointer"
            >
              إضافة المجموعة بالترقيم الذكي
            </button>
          </form>
          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium">رمز الترقيم</th>
                    <th className="text-right py-2.5 px-4 font-medium">المجموعة</th>
                    <th className="text-right py-2.5 px-4 font-medium">مثال كود العميل</th>
                    <th className="text-left py-2.5 px-4 font-medium">خصم / سقف</th>
                    <th className="text-left py-2.5 px-4 font-medium">العملاء</th>
                    <th className="text-center py-2.5 px-4 font-medium">حذف</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {scopedGroups.map((g, idx) => {
                    const br = state.branches.find((b) => b.id === g.branchId) ?? null;
                    const brIdx = Math.max(1, state.branches.findIndex((b) => b.id === g.branchId) + 1);
                    const sampleCustCode = generateNextSmartCode({
                      docKey: 'customer',
                      config: numberingCfg,
                      existingCodes: state.customers
                        .filter((c) => (numberingCfg.customer.includeBranchCode ? true : c.branchId === g.branchId))
                        .map((c) => c.code),
                      branch: br,
                      branchIndex: brIdx,
                      group: g,
                      groupIndex: idx + 1,
                      dateIso: todayIso,
                    });
                    return (
                      <tr key={g.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 px-4 font-mono text-[11px] font-bold text-brand-700 dark:text-emerald-400">
                          {g.code || String(idx + 1)}
                          {g.shortPrefix && (
                            <span className="mr-1.5 text-[11px] px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300">
                              {g.shortPrefix}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-semibold">{g.name}</div>
                          <div className="text-[11px] text-slate-400">
                            {g.description || br?.name || '—'}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500">
                          {sampleCustCode}
                        </td>
                        <td className="py-2.5 px-4 text-left num text-[11px] text-slate-600 dark:text-slate-300">
                          {g.defaultDiscountPercent ? `${g.defaultDiscountPercent}%` : '—'}
                          {g.defaultCreditLimit
                            ? ` · ${formatMoney(g.defaultCreditLimit, symbol)}`
                            : ''}
                        </td>
                        <td className="py-2.5 px-4 text-left num font-semibold">
                          {state.customers.filter((c) => c.groupId === g.id).length}
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          {currentUser.role !== 'junior' && (
                            <button
                              type="button"
                              aria-label={`حذف ${g.name}`}
                              onClick={() => {
                                const res = deleteCustomerGroup(g.id);
                                if (!res.ok && res.error) pushToast('error', res.error);
                              }}
                              className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Party Reports Tab */}
      {tab === 'reports' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => setReportPartyType('customers')}
                  className={`px-3 py-1 rounded font-semibold cursor-pointer ${
                    reportPartyType === 'customers' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-500'
                  }`}
                >
                  تقرير العملاء
                </button>
                <button
                  type="button"
                  onClick={() => setReportPartyType('suppliers')}
                  className={`px-3 py-1 rounded font-semibold cursor-pointer ${
                    reportPartyType === 'suppliers' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-500'
                  }`}
                >
                  تقرير الموردين
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
                {[
                  { id: 'summary', label: 'ملخص إجمالي للفرع' },
                  { id: 'detailed', label: 'كشف تفصيلي' },
                  ...(reportPartyType === 'customers'
                    ? [
                        { id: 'by_book', label: 'حسب الدفاتر' },
                        { id: 'stopped', label: 'المتوقفون والموقوفون' },
                      ]
                    : []),
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setReportMode(m.id as typeof reportMode)}
                    className={`px-3 py-1 rounded font-semibold cursor-pointer whitespace-nowrap ${
                      reportMode === m.id ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-500'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="erp-btn h-8 px-3 inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة التقرير</span>
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="hidden print:flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-3">
                <img
                  src={printHeader.logoUrl}
                  alt={printHeader.companyName}
                  className="w-11 h-11 rounded object-contain border border-slate-200 bg-white p-0.5"
                />
                <div>
                  <h2 className="text-sm font-display font-bold">
                    {printHeader.branchName ? `${printHeader.companyName} — ${printHeader.branchName}` : printHeader.companyName}
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    {reportPartyType === 'customers' ? 'تقرير أرصدة العملاء' : 'تقرير مستحقات الموردين'} ·{' '}
                    {reportMode === 'summary'
                      ? 'ملخص إجمالي للفرع'
                      : reportMode === 'by_book'
                        ? 'كشف العملاء حسب الدفاتر'
                        : reportMode === 'stopped'
                          ? 'العملاء المتوقفون والموقوفون'
                          : 'كشف تفصيلي'}{' '}
                    · {todayIso}
                  </p>
                </div>
              </div>
            </div>

            {reportPartyType === 'customers' ? (
              reportMode === 'summary' ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <div className="text-slate-500">إجمالي العملاء</div>
                      <div className="text-lg font-bold num mt-1">{scopedCustomers.length}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                      <div className="text-emerald-700 dark:text-emerald-300">إجمالي المديونيات الفعلية</div>
                      <div className="text-lg font-bold num mt-1">
                        {formatMoney(
                          scopedCustomers.reduce((s, c) => s + Math.max(0, c.balance), 0),
                          symbol
                        )}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900">
                      <div className="text-red-700 dark:text-red-300">عملاء متأخرون (بعد السحبيات)</div>
                      <div className="text-lg font-bold num mt-1">{overdueCustomersCount}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900">
                      <div className="text-amber-700 dark:text-amber-300">إجمالي الأرصدة المرحّلة</div>
                      <div className="text-lg font-bold num mt-1">
                        {formatMoney(
                          scopedCustomers.reduce((s, c) => s + Math.max(0, c.openingBalance), 0),
                          symbol
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="py-2.5 px-3 text-center w-14">الرقم</th>
                          <th className="py-2.5 px-3 text-right">العميل</th>
                          <th className="py-2.5 px-3 text-left">رصيد سابق</th>
                          <th className="py-2.5 px-3 text-left">مسحوبات الفترة</th>
                          <th className="py-2.5 px-3 text-left">مسدد</th>
                          <th className="py-2.5 px-3 text-left">الرصيد الفعلي</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {branchCustomerSummaryRows.map((row) => (
                          <tr key={row.customer.id}>
                            <td className="py-2 px-3 text-center font-mono text-slate-500">{row.customer.code}</td>
                            <td className="py-2 px-3 font-semibold">{row.customer.name}</td>
                            <td className="py-2 px-3 text-left num">{formatMoney(row.openingBalance, symbol)}</td>
                            <td className="py-2 px-3 text-left num">{formatMoney(row.periodWithdrawals, symbol)}</td>
                            <td className="py-2 px-3 text-left num text-emerald-700 dark:text-emerald-400">
                              {formatMoney(row.periodPaid, symbol)}
                            </td>
                            <td className="py-2 px-3 text-left num font-bold">
                              {formatMoney(row.actualBalance, symbol)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-slate-50 dark:bg-slate-800/70 font-bold">
                        <tr>
                          <td colSpan={2} className="py-2.5 px-3">إجمالي الفرع</td>
                          <td className="py-2.5 px-3 text-left num">
                            {formatMoney(branchCustomerSummaryRows.reduce((s, r) => s + r.openingBalance, 0), symbol)}
                          </td>
                          <td className="py-2.5 px-3 text-left num">
                            {formatMoney(branchCustomerSummaryRows.reduce((s, r) => s + r.periodWithdrawals, 0), symbol)}
                          </td>
                          <td className="py-2.5 px-3 text-left num text-emerald-700 dark:text-emerald-400">
                            {formatMoney(branchCustomerSummaryRows.reduce((s, r) => s + r.periodPaid, 0), symbol)}
                          </td>
                          <td className="py-2.5 px-3 text-left num text-brand-700 dark:text-emerald-400">
                            {formatMoney(branchCustomerSummaryRows.reduce((s, r) => s + r.actualBalance, 0), symbol)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              ) : reportMode === 'by_book' ? (
                <div className="space-y-4">
                  {ledgerBookGroups.map((grp) => (
                    <div key={grp.bookName} className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                      <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between text-xs font-bold">
                        <span className="inline-flex items-center gap-1.5">
                          <BookOpenCheck className="w-4 h-4 text-sky-600" />
                          <span>{grp.bookName} ({grp.customers.length} عميل)</span>
                        </span>
                        <span className="num text-brand-700 dark:text-emerald-400">
                          الإجمالي: {formatMoney(grp.totalBalance, symbol)}
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-white dark:bg-slate-900 text-slate-500 border-b border-slate-100 dark:border-slate-800">
                            <tr>
                              <th className="py-2 px-3 text-center w-14">الرقم</th>
                              <th className="py-2 px-3 text-right">العميل</th>
                              <th className="py-2 px-3 text-center">رقم الصفحة</th>
                              <th className="py-2 px-3 text-right">الهاتف</th>
                              <th className="py-2 px-3 text-left">الرصيد</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {grp.customers.map((c) => (
                              <tr key={c.id}>
                                <td className="py-2 px-3 text-center font-mono text-slate-500">{c.code}</td>
                                <td className="py-2 px-3 font-semibold">{c.name}</td>
                                <td className="py-2 px-3 text-center num">{c.ledgerPageNumber || '—'}</td>
                                <td className="py-2 px-3 num text-slate-500">{c.phone || '—'}</td>
                                <td className="py-2 px-3 text-left num font-bold">{formatMoney(c.balance, symbol)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </div>
              ) : reportMode === 'stopped' ? (
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60">
                      <tr>
                        <th className="py-2 px-3 text-center w-14">الرقم</th>
                        <th className="py-2 px-3 text-right">العميل</th>
                        <th className="py-2 px-3 text-right">حالة التوقف / السبب</th>
                        <th className="py-2 px-3 text-center">آخر سداد</th>
                        <th className="py-2 px-3 text-left">الرصيد المستحق</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {stoppedCustomersList.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-slate-400">
                            لا يوجد عملاء متوقفون أو موقوفون حالياً.
                          </td>
                        </tr>
                      ) : (
                        stoppedCustomersList.map((c) => {
                          const st = customerStatusById.get(c.id);
                          return (
                            <tr key={c.id}>
                              <td className="py-2 px-3 text-center font-mono text-slate-500">{c.code}</td>
                              <td className="py-2 px-3 font-semibold">{c.name}</td>
                              <td className="py-2 px-3 text-rose-700 dark:text-rose-400">
                                {c.isSuspended
                                  ? `موقوف إدارياً: ${c.suspendedReason || 'قرار إداري'}`
                                  : `متوقف عن السداد (${st?.daysSinceActivity || 0} يوم)`}
                              </td>
                              <td className="py-2 px-3 text-center num text-slate-500">{c.lastPaymentDate || '—'}</td>
                              <td className="py-2 px-3 text-left num font-bold">{formatMoney(c.balance, symbol)}</td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60">
                      <tr>
                        <th className="py-2 px-3 text-center w-14">الرقم</th>
                        <th className="py-2 px-3 text-right">العميل</th>
                        <th className="py-2 px-3 text-right">المنطقة</th>
                        <th className="py-2 px-3 text-left">الافتتاحي</th>
                        <th className="py-2 px-3 text-left">الحالي</th>
                        <th className="py-2 px-3 text-center">تاريخ الاستحقاق</th>
                        <th className="py-2 px-3 text-center">حالة السداد</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {scopedCustomers.map((c) => {
                        const st = customerStatusById.get(c.id);
                        return (
                          <tr key={c.id}>
                            <td className="py-2 px-3 text-center font-mono">{c.code}</td>
                            <td className="py-2 px-3 font-semibold">{c.name}</td>
                            <td className="py-2 px-3">
                              {state.regions.find((r) => r.id === c.regionId)?.name || '—'}
                            </td>
                            <td className="py-2 px-3 text-left num">
                              {formatMoney(c.openingBalance, symbol)}
                            </td>
                            <td className="py-2 px-3 text-left num font-bold">
                              {formatMoney(c.balance, symbol)}
                            </td>
                            <td className="py-2 px-3 text-center num text-slate-500">
                              {st?.dueDate || c.nextPaymentDueDate || '—'}
                            </td>
                            <td className="py-2 px-3 text-center">
                              {st?.isOverdue
                                ? st.statusLabel || `متأخر (${st.overdueDays} يوم)`
                                : st?.statusReason === 'opening_balance_only'
                                  ? 'رصيد افتتاحي فقط'
                                  : 'منتظم'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
            ) : reportMode === 'summary' ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">إجمالي الموردين</div>
                  <div className="text-lg font-bold num mt-1">{scopedSuppliers.length}</div>
                </div>
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900">
                  <div className="text-amber-700 dark:text-amber-300">إجمالي المستحق للموردين</div>
                  <div className="text-lg font-bold num mt-1">
                    {formatMoney(
                      scopedSuppliers.reduce((s, x) => s + Math.max(0, x.balance), 0),
                      symbol
                    )}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">الأرصدة المرحّلة للموردين</div>
                  <div className="text-lg font-bold num mt-1">
                    {formatMoney(
                      scopedSuppliers.reduce((s, x) => s + Math.max(0, x.openingBalance), 0),
                      symbol
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60">
                    <tr>
                      <th className="py-2 px-3 text-center w-14">الرقم</th>
                      <th className="py-2 px-3 text-right">المورد</th>
                      <th className="py-2 px-3 text-right">المدينة</th>
                      <th className="py-2 px-3 text-left">الافتتاحي</th>
                      <th className="py-2 px-3 text-left">المستحق الحالي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {scopedSuppliers.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2 px-3 text-center font-mono">{s.code}</td>
                        <td className="py-2 px-3 font-semibold">{s.name}</td>
                        <td className="py-2 px-3">{s.city || '—'}</td>
                        <td className="py-2 px-3 text-left num">
                          {formatMoney(s.openingBalance, symbol)}
                        </td>
                        <td className="py-2 px-3 text-left num font-bold">
                          {formatMoney(s.balance, symbol)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Customer Modal */}
      {cusModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50">
          <form
            onSubmit={handleSaveCustomer}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-lg p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-display font-bold">
                {editingCus ? `تعديل عميل: ${editingCus.name}` : 'إضافة عميل جديد'}
              </h3>
              <button type="button" onClick={() => setCusModal(false)} aria-label="إغلاق" className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label htmlFor="cus-name" className="block font-medium mb-1">
                  اسم العميل *
                  {!canEditCusName && (
                    <span className="mr-2 text-[11px] text-amber-700 dark:text-amber-300 font-semibold">
                      (تعديل الاسم مقيد بالصلاحية)
                    </span>
                  )}
                </label>
                <input
                  id="cus-name"
                  type="text"
                  value={cusName}
                  readOnly={!canEditCusName}
                  onChange={(e) => setCusName(e.target.value)}
                  required
                  className={`w-full h-10 px-3 border border-slate-300 dark:border-slate-700 rounded-lg ${
                    canEditCusName
                      ? 'bg-white dark:bg-slate-950'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 cursor-not-allowed'
                  }`}
                />
              </div>
              <div>
                <label htmlFor="cus-phone" className="block font-medium mb-1">رقم الهاتف</label>
                <input
                  id="cus-phone"
                  type="text"
                  value={cusPhone}
                  onChange={(e) => setCusPhone(e.target.value)}
                  className="w-full h-10 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="cus-next-due-date" className="block font-medium mb-1">
                  تاريخ الاستحقاق / السداد القادم
                </label>
                <input
                  id="cus-next-due-date"
                  type="date"
                  value={cusNextDueDate}
                  onChange={(e) => setCusNextDueDate(e.target.value)}
                  className="w-full h-10 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>

              {/* Account Origin Selector — Opening balance ONLY when transferring from ledgers */}
              {!editingCus && (
                <div className="sm:col-span-2 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 space-y-2.5">
                  <div className="font-bold text-slate-800 dark:text-slate-200">
                    طريقة فتح الحساب والرصيد الافتتاحي
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCusOrigin('new_account');
                        setCusOpening('0');
                        setCusLedgerRef('');
                      }}
                      className={`flex items-center gap-2 p-2.5 rounded-lg border text-right cursor-pointer transition-colors ${
                        cusOrigin === 'new_account'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-900 dark:text-emerald-200 font-bold'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <UserPlus className="w-4 h-4 shrink-0" />
                      <div>
                        <div className="text-[11px]">زبون جديد</div>
                        <div className="text-[11px] font-normal opacity-80">بدون رصيد افتتاحي (0.00)</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCusOrigin('ledger_transfer')}
                      className={`flex items-center gap-2 p-2.5 rounded-lg border text-right cursor-pointer transition-colors ${
                        cusOrigin === 'ledger_transfer'
                          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-500 text-amber-900 dark:text-amber-200 font-bold'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <BookOpenCheck className="w-4 h-4 shrink-0" />
                      <div>
                        <div className="text-[11px]">نقل حساب من الدفاتر</div>
                        <div className="text-[11px] font-normal opacity-80">تسجيل برصيد افتتاحي مرحّل</div>
                      </div>
                    </button>
                  </div>

                  {cusOrigin === 'new_account' ? (
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/20 px-2.5 py-1.5 rounded border border-emerald-200 dark:border-emerald-900">
                      سيُفتح حساب هذا العميل برصيد صفري (<strong>0.00 {symbol}</strong>) وتُحتسب ذمته
                      فقط من الفواتير وسندات القبض اللاحقة.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                      <div>
                        <label htmlFor="cus-opening" className="block font-medium mb-1">الرصيد المرحّل *</label>
                        <input
                          id="cus-opening"
                          type="number"
                          step="any"
                          value={cusOpening}
                          onChange={(e) => setCusOpening(e.target.value)}
                          placeholder="موجب=مدين، سالب=دائن"
                          className="w-full h-10 px-2.5 num bg-white dark:bg-slate-900 border border-amber-400 dark:border-amber-700 rounded-lg"
                        />
                      </div>
                      <div>
                        <label htmlFor="cus-currency" className="block font-medium mb-1">العملة</label>
                        <select
                          id="cus-currency"
                          value={cusCurrency}
                          onChange={(e) => setCusCurrency(e.target.value)}
                          className="w-full h-10 px-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                        >
                          <option value={symbol}>{symbol}</option>
                          {state.currencies
                            .filter((c) => c.symbol !== symbol)
                            .map((c) => (
                              <option key={c.id} value={c.code}>
                                {c.code}
                              </option>
                            ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="cus-ledger-ref" className="block font-medium mb-1">مرجع الدفتر / الصفحة</label>
                        <input
                          id="cus-ledger-ref"
                          type="text"
                          value={cusLedgerRef}
                          onChange={(e) => setCusLedgerRef(e.target.value)}
                          placeholder="دفتر 2025 ص 14"
                          className="w-full h-10 px-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              <details className="sm:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3">
                <summary className="cursor-pointer text-xs font-bold text-slate-700 dark:text-slate-200 select-none">
                  خيارات متقدمة (اختياري)
                </summary>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                  <div>
                    <label htmlFor="cus-code" className="block font-medium mb-1">الكود (ترقيم ذكي)</label>
                    <div className="flex gap-1">
                      <input
                        id="cus-code"
                        type="text"
                        dir="ltr"
                        value={cusCode}
                        onChange={(e) => setCusCode(e.target.value)}
                        className="flex-1 h-10 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                      />
                      {!editingCus && (
                        <button
                          type="button"
                          title="إعادة توليد الكود تلقائياً"
                          aria-label="توليد كود العميل تلقائياً"
                          onClick={() => setCusCode(computeAutoCustomerCode(cusGroupId))}
                          className="h-10 px-2.5 border border-slate-300 dark:border-slate-700 rounded-lg hover:border-brand-600 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div>
                    <AutocompleteSelect
                      id="cus-region"
                      label="المنطقة الجغرافية"
                      placeholder="ابحث واختر المنطقة..."
                      options={workingRegions.map((r) => ({ id: r.id, label: r.name }))}
                      value={cusRegionId}
                      onChange={setCusRegionId}
                    />
                  </div>
                  <div>
                    <AutocompleteSelect
                      id="cus-group"
                      label="مجموعة العميل"
                      placeholder="ابحث واختر المجموعة..."
                      options={workingGroups.map((g) => ({
                        id: g.id,
                        label: g.name,
                        rightText: g.code || undefined,
                      }))}
                      value={cusGroupId}
                      onChange={(nextGid) => {
                        setCusGroupId(nextGid);
                        if (!editingCus) {
                          setCusCode(computeAutoCustomerCode(nextGid));
                          const g = workingGroups.find((x) => x.id === nextGid);
                          if (g?.defaultCreditLimit && !cusCreditLimit) {
                            setCusCreditLimit(String(g.defaultCreditLimit));
                          }
                        }
                      }}
                    />
                  </div>
                  <div>
                    <label htmlFor="cus-credit-limit" className="block font-medium mb-1">السقف الائتماني ({symbol})</label>
                    <input
                      id="cus-credit-limit"
                      type="number"
                      min="0"
                      step="any"
                      value={cusCreditLimit}
                      onChange={(e) => setCusCreditLimit(e.target.value)}
                      placeholder="اختياري"
                      className="w-full h-10 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="cus-last-pay" className="block font-medium mb-1">تاريخ آخر سداد</label>
                    <input
                      id="cus-last-pay"
                      type="date"
                      value={cusLastPay}
                      onChange={(e) => setCusLastPay(e.target.value)}
                      className="w-full h-10 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  {state.branches.length > 1 &&
                    hasBranchPermission(currentUser, workingBranchId, 'canTransferCustomerBranch') && (
                      <div className="sm:col-span-2 p-2.5 rounded-lg bg-indigo-50/70 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-900 space-y-1.5">
                        <div className="font-bold text-indigo-900 dark:text-indigo-200">
                          فروع مشتركة مصرح لها بالتعامل مع العميل (مع عزل كشف كل فرع)
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {state.branches
                            .filter((b) => b.id !== (editingCus?.branchId || workingBranchId))
                            .map((b) => {
                              const checked = cusSharedBranchIds.includes(b.id);
                              return (
                                <label
                                  key={b.id}
                                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      setCusSharedBranchIds((prev) =>
                                        e.target.checked
                                          ? Array.from(new Set([...prev, b.id]))
                                          : prev.filter((id) => id !== b.id)
                                      );
                                    }}
                                    className="accent-indigo-600"
                                  />
                                  <span>{b.name}</span>
                                </label>
                              );
                            })}
                        </div>
                      </div>
                    )}
                  <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-2 p-2.5 rounded-lg bg-sky-50/70 dark:bg-sky-950/20 border border-sky-200 dark:border-sky-900">
                    <div>
                      <label htmlFor="cus-ledger-book" className="block font-medium mb-1">
                        اسم / رقم الدفتر (الترتيب بالدفاتر)
                      </label>
                      <input
                        id="cus-ledger-book"
                        type="text"
                        readOnly={!hasBranchPermission(currentUser, workingBranchId, 'canManageLedgerBooks')}
                        value={cusLedgerBookName}
                        onChange={(e) => setCusLedgerBookName(e.target.value)}
                        placeholder="مثال: دفتر الجملة 2026"
                        className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg read-only:opacity-60"
                      />
                    </div>
                    <div>
                      <label htmlFor="cus-ledger-page" className="block font-medium mb-1">
                        رقم الصفحة بالدفتر
                      </label>
                      <input
                        id="cus-ledger-page"
                        type="text"
                        readOnly={!hasBranchPermission(currentUser, workingBranchId, 'canManageLedgerBooks')}
                        value={cusLedgerPageNumber}
                        onChange={(e) => setCusLedgerPageNumber(e.target.value)}
                        placeholder="مثال: ص 14"
                        className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg read-only:opacity-60"
                      />
                    </div>
                  </div>
                  <div className="sm:col-span-2 p-2.5 rounded-lg bg-rose-50/60 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900 space-y-2">
                    <label className="inline-flex items-center gap-2 font-semibold text-rose-800 dark:text-rose-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cusIsSuspended}
                        onChange={(e) => setCusIsSuspended(e.target.checked)}
                        className="accent-rose-600"
                      />
                      <span>إيقاف حساب العميل (يُدرج في كشف العملاء الموقوفين)</span>
                    </label>
                    {cusIsSuspended && (
                      <input
                        type="text"
                        value={cusSuspendedReason}
                        onChange={(e) => setCusSuspendedReason(e.target.value)}
                        placeholder="سبب الإيقاف (مثال: تعثر سداد / خلاف تجاري)..."
                        className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-rose-300 dark:border-rose-800 rounded-lg"
                      />
                    )}
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="cus-notes" className="block font-medium mb-1">ملاحظات</label>
                    <input
                      id="cus-notes"
                      type="text"
                      value={cusNotes}
                      onChange={(e) => setCusNotes(e.target.value)}
                      className="w-full h-10 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </div>
              </details>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setCusModal(false)}
                className="h-10 px-4 text-xs border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="h-10 px-5 text-xs font-semibold bg-brand-600 text-white rounded-lg cursor-pointer"
              >
                حفظ
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Supplier Modal */}
      {supModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50">
          <form
            onSubmit={handleSaveSupplier}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-display font-bold">
                {editingSup ? `تعديل مورد: ${editingSup.name}` : 'إضافة مورد جديد'}
              </h3>
              <button type="button" onClick={() => setSupModal(false)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">اسم المورد *</label>
                <input
                  type="text"
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  required
                  className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">الكود</label>
                  <input
                    type="text"
                    value={supCode}
                    onChange={(e) => setSupCode(e.target.value)}
                    className="w-full h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">المدينة</label>
                  <input
                    type="text"
                    value={supCity}
                    onChange={(e) => setSupCity(e.target.value)}
                    className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">الهاتف</label>
                <input
                  type="text"
                  value={supPhone}
                  onChange={(e) => setSupPhone(e.target.value)}
                  className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              {!editingSup && (
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 space-y-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSupOrigin('new_account');
                        setSupOpening('0');
                        setSupLedgerRef('');
                      }}
                      className={`py-1.5 px-2 rounded border text-[11px] cursor-pointer ${
                        supOrigin === 'new_account'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-900 dark:text-emerald-200 font-bold'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      مورد جديد (0.00)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSupOrigin('ledger_transfer')}
                      className={`py-1.5 px-2 rounded border text-[11px] cursor-pointer ${
                        supOrigin === 'ledger_transfer'
                          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-500 text-amber-900 dark:text-amber-200 font-bold'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      نقل من الدفاتر
                    </button>
                  </div>
                  {supOrigin === 'ledger_transfer' && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block font-medium mb-1">الرصيد الافتتاحي</label>
                        <input
                          type="number"
                          step="any"
                          value={supOpening}
                          onChange={(e) => setSupOpening(e.target.value)}
                          className="w-full h-9 px-2.5 num bg-white dark:bg-slate-900 border border-amber-400 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block font-medium mb-1">مرجع الدفتر</label>
                        <input
                          type="text"
                          value={supLedgerRef}
                          onChange={(e) => setSupLedgerRef(e.target.value)}
                          placeholder="دفتر الموردين ص 5"
                          className="w-full h-9 px-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setSupModal(false)}
                className="px-4 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-5 py-2 text-xs font-semibold bg-brand-600 text-white rounded-lg cursor-pointer"
              >
                حفظ
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Unified Call / WhatsApp / SMS / Promise-to-Pay Modal */}
      {waCustomer && (
        <CustomerFollowUpModal
          customer={{
            id: waCustomer.id,
            name: waCustomer.name,
            phone: waCustomer.phone || '',
            branchId: waCustomer.branchId,
            balance: waCustomer.balance,
            overdueAmount: waCustomer.balance > 0 ? waCustomer.balance : 0,
            responsibleUserId: waCustomer.responsibleUserId,
          }}
          initialMode="message"
          onClose={() => setWaCustomer(null)}
        />
      )}
      {/* Quick Customer Branch Transfer Modal */}
      {transferCusModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = transferCustomer({
                customerId: transferCusModal.customer.id,
                toBranchId: transferCusModal.toBranchId,
                toRegionId: transferCusModal.toRegionId || undefined,
                date: todayIso,
                notes: transferCusModal.notes.trim() || 'نقل من شاشة العملاء',
              });
              if (!res.ok && res.error) {
                pushToast('error', res.error);
                return;
              }
              setTransferCusModal(null);
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-5 space-y-4 shadow-xl text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
              <h3 className="text-sm font-display font-bold flex items-center gap-1.5">
                <ArrowLeftRight className="w-4 h-4 text-indigo-600" />
                <span>نقل العميل إلى فرع آخر: {transferCusModal.customer.name}</span>
              </h3>
              <button type="button" onClick={() => setTransferCusModal(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex justify-between">
              <span className="text-slate-500">الرصيد المنقول:</span>
              <strong className="num font-bold">{formatMoney(transferCusModal.customer.balance, symbol)}</strong>
            </div>
            <div>
              <label className="block font-semibold mb-1">الفرع المستلم *</label>
              <select
                value={transferCusModal.toBranchId}
                onChange={(e) => {
                  const nextBr = e.target.value;
                  const firstReg = state.regions.find((r) => r.branchId === nextBr);
                  setTransferCusModal((p) =>
                    p ? { ...p, toBranchId: nextBr, toRegionId: firstReg?.id || '' } : null
                  );
                }}
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                {state.branches
                  .filter((b) => b.id !== transferCusModal.customer.branchId)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">المنطقة في الفرع الجديد</label>
              <select
                value={transferCusModal.toRegionId}
                onChange={(e) =>
                  setTransferCusModal((p) => (p ? { ...p, toRegionId: e.target.value } : null))
                }
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="">بدون منطقة</option>
                {state.regions
                  .filter((r) => r.branchId === transferCusModal.toBranchId)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">ملاحظات النقل</label>
              <input
                type="text"
                value={transferCusModal.notes}
                onChange={(e) =>
                  setTransferCusModal((p) => (p ? { ...p, notes: e.target.value } : null))
                }
                placeholder="سبب النقل..."
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setTransferCusModal(null)}
                className="h-9 px-4 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="h-9 px-5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg cursor-pointer"
              >
                تأكيد النقل
              </button>
            </div>
          </form>
        </div>
      )}
      <ExcelImportModal
        open={excelImportKind !== null}
        kind={excelImportKind ?? 'customers'}
        onClose={() => setExcelImportKind(null)}
      />
    </div>
  );
}
