import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowUpLeft,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  FileText,
  FolderTree,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Scale,
  Search,
  Trash2,
  Unlock,
  Wallet,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { Account, AccountCategory, JournalLine, JournalReferenceType } from '../types/accounting';
import { formatMoney, roundMoney, scopeByBranch } from '../utils/rules';
import { computeAccountSubtreeBalance, hasPermission } from '../utils/erpHelpers';
import {
  generateNextChildAccountCode,
  isEmployeeLinkingAllowedForParent,
} from '../utils/coaGuardService';
import { computeGeneralLedger, computeYearEndClosingPreview } from '../utils/journalEngine';
import { filterCashboxesForUser } from '../utils/rbacNumbering';
import { matchesSmartQuery } from '../utils/searchUtils';
import { OpeningBalancesPanel } from './OpeningBalancesPanel';
import { AutocompleteSelect } from './ui/AutocompleteSelect';

const CATEGORY_LABELS: Record<AccountCategory, string> = {
  asset: 'الأصول',
  liability: 'الخصوم',
  equity: 'حقوق الملكية',
  revenue: 'الإيرادات',
  expense: 'المصروفات',
};

const CATEGORY_COLORS: Record<AccountCategory, string> = {
  asset: 'text-emerald-700 dark:text-emerald-400',
  liability: 'text-red-700 dark:text-red-400',
  equity: 'text-indigo-700 dark:text-indigo-400',
  revenue: 'text-sky-700 dark:text-sky-400',
  expense: 'text-amber-700 dark:text-amber-400',
};

export function AccountingView() {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    todayIso,
    deepLink,
    clearDeepLink,
    jumpToRecord,
    saveAccount,
    archiveAccount,
    deleteAccount,
    saveCashbox,
    closeOrCountCashbox,
    saveBudget,
    deleteBudget,
    createManualJournalEntry,
    runJournalBackfill,
    executeYearEndClosing,
    updateSettings,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState<'coa' | 'journal' | 'ledger' | 'cashboxes' | 'opening_balances' | 'budgets'>('coa');
  const symbol = state.settings.currencySymbol;
  const currentMonth = todayIso.slice(0, 7);

  // Tree expand state (all root/level-1 nodes expanded by default)
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(['acc-100', 'acc-110', 'acc-101', 'acc-120', 'acc-200', 'acc-210', 'acc-300', 'acc-400', 'acc-500'])
  );
  const [showArchivedAccounts, setShowArchivedAccounts] = useState(false);

  // Chart of accounts form
  const [accCode, setAccCode] = useState('');
  const [accName, setAccName] = useState('');
  const [accCategory, setAccCategory] = useState<AccountCategory>('asset');
  const [accParentId, setAccParentId] = useState<string>('acc-110');
  const [accBalance, setAccBalance] = useState('0');
  const [accGlobal, setAccGlobal] = useState(false);
  const [accLinkEmployee, setAccLinkEmployee] = useState(false);
  const [empJobTitle, setEmpJobTitle] = useState('موظف مبيعات');
  const [empPhone, setEmpPhone] = useState('');
  const [empBaseSalary, setEmpBaseSalary] = useState('');
  const [empDailyAllowance, setEmpDailyAllowance] = useState('');

  // Cashbox form & active ledger/count modal
  const [cbName, setCbName] = useState('');
  const [cbOpening, setCbOpening] = useState('0');
  const [selectedCashboxId, setSelectedCashboxId] = useState<string>('');
  const [countedInput, setCountedInput] = useState('');
  const [closingNotes, setClosingNotes] = useState('');

  // Budget form
  const [bdgAccountId, setBdgAccountId] = useState('acc-501');
  const [bdgYear, setBdgYear] = useState('2026');
  const [bdgPlanned, setBdgPlanned] = useState('');
  const [bdgNotes, setBdgNotes] = useState('');

  // Journal & Ledger states
  const [journalSearch, setJournalSearch] = useState('');
  const [journalFromDate, setJournalFromDate] = useState('2026-01-01');
  const [journalToDate, setJournalToDate] = useState(todayIso);
  const [showReversedJournals, setShowReversedJournals] = useState(false);
  const [expandedJournalIds, setExpandedJournalIds] = useState<Set<string>>(() => new Set());
  const [showManualJournalModal, setShowManualJournalModal] = useState(false);
  const [mjDate, setMjDate] = useState(todayIso);
  const [mjDescription, setMjDescription] = useState('');
  const [mjLines, setMjLines] = useState<Array<{ accountId: string; debit: string; credit: string; memo: string }>>([
    { accountId: 'acc-101', debit: '', credit: '', memo: '' },
    { accountId: 'acc-501', debit: '', credit: '', memo: '' },
  ]);
  const [ledgerAccountId, setLedgerAccountId] = useState('acc-101');
  const [ledgerFromDate, setLedgerFromDate] = useState('2026-01-01');
  const [ledgerToDate, setLedgerToDate] = useState(todayIso);

  // Consolidated Account Statement modal (supports parent/group accounts rolling up all descendants!)
  const [statementAccountId, setStatementAccountId] = useState<string | null>(null);
  const [stmtFromDate, setStmtFromDate] = useState(() => `${todayIso.slice(0, 4)}-01-01`);
  const [stmtToDate, setStmtToDate] = useState(todayIso);

  // Safe Year-End Closing modal (revenue & expense -> acc-302 ONLY)
  const [yearEndModalOpen, setYearEndModalOpen] = useState(false);
  const [yearEndDate, setYearEndDate] = useState(() => `${todayIso.slice(0, 4)}-12-31`);
  const [yearEndNotes, setYearEndNotes] = useState('');
  const yearEndPreview = useMemo(() => {
    if (!yearEndModalOpen) return null;
    return computeYearEndClosingPreview({
      state,
      closingDate: yearEndDate || todayIso,
      branchId: workingBranchId,
    });
  }, [yearEndModalOpen, state, yearEndDate, workingBranchId, todayIso]);

  useEffect(() => {
    if (!statementAccountId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStatementAccountId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [statementAccountId]);

  const canManageAccounts = hasPermission(currentUser, 'canManageAccounts');
  const canManageCashboxes = hasPermission(currentUser, 'canManageCashboxes');
  const canDelete = hasPermission(currentUser, 'canDelete');

  // Deep-link handling (e.g. clicking Cashbox Deficit Alert jumps directly to that branch's cashbox ledger!)
  useEffect(() => {
    if (deepLink?.nav === 'accounting') {
      if (
        deepLink.tab === 'cashboxes' ||
        deepLink.tab === 'opening_balances' ||
        deepLink.tab === 'budgets' ||
        deepLink.tab === 'coa' ||
        deepLink.tab === 'journal' ||
        deepLink.tab === 'ledger'
      ) {
        setTab(deepLink.tab);
      }
      if (deepLink.tab === 'cashboxes' && deepLink.recordId) {
        setSelectedCashboxId(deepLink.recordId);
        const cb = state.cashboxes.find((c) => c.id === deepLink.recordId);
        if (cb) {
          setCountedInput(String(cb.countedBalance ?? cb.balance));
          setClosingNotes(cb.closingNotes || '');
        }
      }
      if (deepLink.tab === 'ledger' && deepLink.recordId) {
        setLedgerAccountId(deepLink.recordId);
      }
      clearDeepLink();
    }
  }, [deepLink, clearDeepLink, state.cashboxes]);

  const scopedAccounts = useMemo(() => {
    if (!currentUser) return [];
    return scopeByBranch(
      state.accounts,
      activeBranchId,
      currentUser.role,
      currentUser.branchId,
      true
    ).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  }, [state.accounts, activeBranchId, currentUser]);

  const scopedCashboxes = useMemo(() => {
    if (!currentUser) return [];
    return filterCashboxesForUser(
      scopeByBranch(state.cashboxes, activeBranchId, currentUser.role, currentUser.branchId),
      currentUser
    );
  }, [state.cashboxes, activeBranchId, currentUser]);

  useEffect(() => {
    if (scopedCashboxes.length > 0 && !scopedCashboxes.some((c) => c.id === selectedCashboxId)) {
      const first = scopedCashboxes[0];
      setSelectedCashboxId(first.id);
      setCountedInput(String(first.countedBalance ?? first.balance));
      setClosingNotes(first.closingNotes || '');
    }
  }, [scopedCashboxes, selectedCashboxId]);

  const activeCashbox = scopedCashboxes.find((c) => c.id === selectedCashboxId) || null;

  // Cashbox ledger movements (vouchers + cash invoices linked to selected cashbox)
  const cashboxMovements = useMemo(() => {
    if (!activeCashbox) return [];
    const rows: Array<{
      id: string;
      date: string;
      docNo: string;
      kindLabel: string;
      partyName: string;
      direction: 'in' | 'out';
      amount: number;
      nav: 'sales' | 'purchases' | 'sales_return' | 'purchases_return' | 'vouchers';
      recordId: string;
      notes?: string;
    }> = [];

    for (const v of state.vouchers) {
      if (v.cashboxId === activeCashbox.id) {
        rows.push({
          id: `v-${v.id}`,
          date: v.date,
          docNo: v.voucherNumber,
          kindLabel: v.direction === 'in' ? 'سند قبض' : 'سند صرف',
          partyName: v.partyName || '—',
          direction: v.direction,
          amount: v.amount,
          nav: 'vouchers',
          recordId: v.id,
          notes: v.notes,
        });
      }
    }
    for (const inv of state.invoices) {
      if (inv.paymentMethod === 'cash' && (inv.cashboxId === activeCashbox.id || (!inv.cashboxId && inv.branchId === activeCashbox.branchId && activeCashbox.isPrimary))) {
        const isIn = inv.type === 'sale' || inv.type === 'purchase_return';
        const nav =
          inv.type === 'sale'
            ? 'sales'
            : inv.type === 'purchase'
            ? 'purchases'
            : inv.type === 'sale_return'
            ? 'sales_return'
            : 'purchases_return';
        rows.push({
          id: `i-${inv.id}`,
          date: inv.date,
          docNo: inv.invoiceNumber,
          kindLabel: inv.type === 'sale' ? 'فاتورة مبيعات نقدية' : inv.type === 'purchase' ? 'فاتورة مشتريات نقدية' : 'مردود نقدي',
          partyName: inv.partyName,
          direction: isIn ? 'in' : 'out',
          amount: inv.netTotal,
          nav,
          recordId: inv.id,
          notes: inv.notes,
        });
      }
    }
    return rows.sort((a, b) => b.date.localeCompare(a.date));
  }, [activeCashbox, state.vouchers, state.invoices]);

  const scopedBudgets = useMemo(() => {
    if (!currentUser) return [];
    return scopeByBranch(state.budgets, activeBranchId, currentUser.role, currentUser.branchId);
  }, [state.budgets, activeBranchId, currentUser]);

  const scopedJournalEntries = useMemo(() => {
    if (!currentUser) return [];
    const list = scopeByBranch(
      state.journalEntries || [],
      activeBranchId,
      currentUser.role,
      currentUser.branchId
    );
    const q = journalSearch.trim();
    return list.filter((e) => {
      if (!showReversedJournals && e.isReversed) return false;
      if (journalFromDate && e.date < journalFromDate) return false;
      if (journalToDate && e.date > journalToDate) return false;
      if (!q) return true;
      return matchesSmartQuery(
        [
          e.entryNumber,
          e.description,
          e.referenceNumber,
          e.createdByName,
          ...e.lines.flatMap((l) => [l.accountCode, l.accountName, l.partyName, l.memo]),
        ],
        q
      );
    });
  }, [
    state.journalEntries,
    activeBranchId,
    currentUser,
    journalSearch,
    journalFromDate,
    journalToDate,
    showReversedJournals,
  ]);

  const selectedLedgerAccount = useMemo(
    () => scopedAccounts.find((a) => a.id === ledgerAccountId) || scopedAccounts[0] || null,
    [scopedAccounts, ledgerAccountId]
  );

  const generalLedgerData = useMemo(() => {
    if (!selectedLedgerAccount || !currentUser) return null;
    const effectiveBranch =
      currentUser.role === 'admin' ? activeBranchId : currentUser.branchId;
    return computeGeneralLedger({
      entries: state.journalEntries || [],
      account: selectedLedgerAccount,
      branchId: effectiveBranch,
      fromDate: ledgerFromDate,
      toDate: ledgerToDate,
    });
  }, [state.journalEntries, selectedLedgerAccount, currentUser, activeBranchId, ledgerFromDate, ledgerToDate]);

  const mjTotals = useMemo(() => {
    let debit = 0;
    let credit = 0;
    for (const row of mjLines) {
      debit = roundMoney(debit + Math.max(0, Number(row.debit) || 0));
      credit = roundMoney(credit + Math.max(0, Number(row.credit) || 0));
    }
    const diff = roundMoney(debit - credit);
    return { debit, credit, diff, isBalanced: debit > 0 && Math.abs(diff) <= 0.01 };
  }, [mjLines]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderTreeRows = (parentId: string | null, depth: number): React.ReactNode[] => {
    const children = scopedAccounts.filter(
      (a) => a.parentId === parentId && (showArchivedAccounts || a.isActive !== false)
    );
    const out: React.ReactNode[] = [];
    for (const acc of children) {
      const subChildren = scopedAccounts.filter(
        (x) => x.parentId === acc.id && (showArchivedAccounts || x.isActive !== false)
      );
      const hasChildren = subChildren.length > 0;
      const isExpanded = expandedIds.has(acc.id);
      const isArchived = acc.isActive === false;
      const rolledBalance = computeAccountSubtreeBalance(acc.id, scopedAccounts);
      const brName = acc.branchId
        ? state.branches.find((b) => b.id === acc.branchId)?.city ?? 'خاص'
        : 'عام (موحد)';

      out.push(
        <tr
          key={acc.id}
          className={
            isArchived
              ? 'bg-slate-50/40 dark:bg-slate-900/40 opacity-60'
              : depth === 0
              ? 'bg-slate-100/90 dark:bg-slate-800/70 font-bold'
              : hasChildren
              ? 'bg-slate-50/60 dark:bg-slate-800/30 font-semibold'
              : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/20'
          }
        >
          <td className="py-1.5 px-3 font-mono text-slate-600 dark:text-slate-300">{acc.code}</td>
          <td className="py-1.5 px-3">
            <div
              className="flex items-center gap-1.5"
              style={{ paddingRight: `${depth * 18}px` }}
            >
              {hasChildren ? (
                <button
                  type="button"
                  onClick={() => toggleExpand(acc.id)}
                  className="p-0.5 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  aria-label={isExpanded ? 'طي' : 'توسيع'}
                >
                  {isExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronLeft className="w-3.5 h-3.5" />
                  )}
                </button>
              ) : (
                <span className="w-4 inline-block text-center text-slate-300 dark:text-slate-700">•</span>
              )}
              <span className={depth === 0 ? CATEGORY_COLORS[acc.category] : ''}>{acc.name}</span>
              {hasChildren && (
                <span className="text-[10px] text-slate-400 font-normal">({subChildren.length})</span>
              )}
              {acc.linkedCashboxId && (
                <span className="text-[9.5px] px-1 py-0.2 rounded bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300">
                  صندوق
                </span>
              )}
              {acc.linkedEmployeeId && (
                <span className="text-[9.5px] px-1 py-0.2 rounded bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                  موظف
                </span>
              )}
              {isArchived && (
                <span className="text-[9.5px] px-1 py-0.2 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">
                  مؤرشف
                </span>
              )}
            </div>
          </td>
          <td className="py-1.5 px-2.5 text-slate-500">{CATEGORY_LABELS[acc.category]}</td>
          <td className="py-1.5 px-2.5 text-slate-500">{brName}</td>
          <td className={`py-1.5 px-3 text-left num ${depth === 0 ? 'font-bold' : 'font-semibold'}`}>
            {formatMoney(rolledBalance, symbol)}
          </td>
          <td className="py-1.5 px-2.5">
            <div className="flex items-center justify-center gap-1">
              <button
                type="button"
                data-testid={`account-statement-btn-${acc.code}`}
                title={hasChildren ? `كشف حساب مجمّع لـ ${acc.name} وجميع حساباته الفرعية` : `كشف حساب ${acc.name}`}
                aria-label={`كشف حساب ${acc.name}`}
                onClick={() => setStatementAccountId(acc.id)}
                className="p-1 text-slate-500 hover:text-sky-700 dark:hover:text-sky-300 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
              </button>
              {canManageAccounts && !isArchived && (
                <button
                  type="button"
                  title={`إضافة حساب فرعي تحت ${acc.name}`}
                  onClick={() => {
                    setAccParentId(acc.id);
                    setAccCategory(acc.category);
                    setAccCode(generateNextChildAccountCode(acc.id, scopedAccounts, acc.code));
                    setAccLinkEmployee(
                      isEmployeeLinkingAllowedForParent(acc.id, acc.category, scopedAccounts)
                    );
                    setExpandedIds((prev) => new Set(prev).add(acc.id));
                  }}
                  className="p-1 text-slate-400 hover:text-brand-600 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              )}
              {!acc.isSystem && canManageAccounts && (
                <button
                  type="button"
                  title={isArchived ? 'إعادة تفعيل الحساب' : 'أرشفة / تعطيل الحساب'}
                  aria-label={`${isArchived ? 'تفعيل' : 'أرشفة'} ${acc.name}`}
                  onClick={() => {
                    const res = archiveAccount(acc.id, isArchived);
                    if (!res.ok && res.error) pushToast('error', res.error);
                  }}
                  className="p-1 text-slate-400 hover:text-amber-600 cursor-pointer"
                >
                  {isArchived ? <ArchiveRestore className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
                </button>
              )}
              {!acc.isSystem &&
                canDelete &&
                acc.balance === 0 &&
                !hasChildren &&
                !acc.linkedCashboxId &&
                !acc.linkedEmployeeId &&
                !acc.linkedCustomerId &&
                !acc.linkedSupplierId &&
                !acc.linkedItemId && (
                <button
                  type="button"
                  aria-label={`حذف ${acc.name}`}
                  onClick={() => {
                    const res = deleteAccount(acc.id);
                    if (!res.ok && res.error) pushToast('error', res.error);
                  }}
                  className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </td>
        </tr>
      );

      if (hasChildren && isExpanded) {
        out.push(...renderTreeRows(acc.id, depth + 1));
      }
    }
    return out;
  };

  const categoryTotals = useMemo(() => {
    const roots: Record<AccountCategory, Account | undefined> = {
      asset: scopedAccounts.find((a) => a.parentId === null && a.category === 'asset'),
      liability: scopedAccounts.find((a) => a.parentId === null && a.category === 'liability'),
      equity: scopedAccounts.find((a) => a.parentId === null && a.category === 'equity'),
      revenue: scopedAccounts.find((a) => a.parentId === null && a.category === 'revenue'),
      expense: scopedAccounts.find((a) => a.parentId === null && a.category === 'expense'),
    };
    return (Object.keys(CATEGORY_LABELS) as AccountCategory[]).map((cat) => ({
      cat,
      label: CATEGORY_LABELS[cat],
      total: roots[cat] ? computeAccountSubtreeBalance(roots[cat]!.id, scopedAccounts) : 0,
    }));
  }, [scopedAccounts]);

  if (!currentUser) return null;

  const deficitCount = scopedCashboxes.filter(
    (c) => typeof c.countedBalance === 'number' && roundMoney(c.countedBalance - c.balance) < 0
  ).length;

  return (
    <div className="space-y-5">
      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg w-fit">
        {[
          { id: 'coa', label: `شجرة الحسابات (${scopedAccounts.length})` },
          { id: 'journal', label: `القيود اليومية (${scopedJournalEntries.length})` },
          { id: 'ledger', label: 'دفتر الأستاذ' },
          {
            id: 'cashboxes',
            label: `سجل الصناديق والجرد (${scopedCashboxes.length})${deficitCount > 0 ? ` · ${deficitCount} عجز` : ''}`,
          },
          { id: 'opening_balances', label: 'الأرصدة الافتتاحية (عملاء وبضائع)' },
          { id: 'budgets', label: `الميزانيات التقديرية (${scopedBudgets.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            data-testid={`accounting-tab-${t.id}`}
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === t.id
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Interactive Hierarchical Chart of Accounts Tree */}
      {tab === 'coa' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {categoryTotals.map((ct) => (
              <div
                key={ct.cat}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5"
              >
                <div className="text-[11px] text-slate-500">{ct.label}</div>
                <div className={`text-base font-display font-bold num mt-1 ${CATEGORY_COLORS[ct.cat]}`}>
                  {formatMoney(ct.total, symbol)}
                </div>
              </div>
            ))}
          </div>

          {(() => {
            const totalAssets = categoryTotals.find((c) => c.cat === 'asset')?.total ?? 0;
            const totalLiabilities = categoryTotals.find((c) => c.cat === 'liability')?.total ?? 0;
            const totalEquity = categoryTotals.find((c) => c.cat === 'equity')?.total ?? 0;
            const totalRevenue = categoryTotals.find((c) => c.cat === 'revenue')?.total ?? 0;
            const totalExpense = categoryTotals.find((c) => c.cat === 'expense')?.total ?? 0;
            const netProfit = roundMoney(totalRevenue - totalExpense);
            const rightSide = roundMoney(totalLiabilities + totalEquity + netProfit);
            const diff = roundMoney(totalAssets - rightSide);
            const isBalanced = Math.abs(diff) < 0.05;
            const cashboxesTotal = roundMoney(scopedCashboxes.reduce((s, c) => s + c.balance, 0));
            const scopedCustTotal = roundMoney(
              scopeByBranch(state.customers, activeBranchId, currentUser.role, currentUser.branchId).reduce(
                (s, c) => s + c.balance,
                0
              )
            );
            const scopedSuppTotal = roundMoney(
              scopeByBranch(state.suppliers, activeBranchId, currentUser.role, currentUser.branchId).reduce(
                (s, x) => s + x.balance,
                0
              )
            );
            return (
              <div
                data-testid="trial-balance-banner"
                className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs ${
                  isBalanced
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-800'
                    : 'bg-amber-50/80 dark:bg-amber-950/25 border-amber-300 dark:border-amber-800'
                }`}
              >
                <div className="flex items-center gap-2">
                  {isBalanced ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  )}
                  <div>
                    <div className="font-bold text-slate-900 dark:text-slate-100">
                      {isBalanced
                        ? 'ميزان المراجعة متوازن محاسبياً (الأصول = الخصوم + حقوق الملكية + صافي الربح)'
                        : `تنبيه توازن محاسبي: فرق قدره ${formatMoney(Math.abs(diff), symbol)} بين الأصول ومصادر التمويل`}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-400 num mt-0.5">
                      صافي الربح الدفتري: {formatMoney(netProfit, symbol)} · النقدية بالصناديق: {formatMoney(cashboxesTotal, symbol)} · ذمم العملاء: {formatMoney(scopedCustTotal, symbol)} · ذمم الموردين: {formatMoney(scopedSuppTotal, symbol)}
                    </div>
                  </div>
                </div>
                <div className="font-mono text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  {formatMoney(totalAssets, symbol)} ⚖ {formatMoney(rightSide, symbol)}
                </div>
              </div>
            );
          })()}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!canManageAccounts) {
                  pushToast('error', 'ليست لديك صلاحية إدارة شجرة الحسابات.');
                  return;
                }
                const parentAcc = scopedAccounts.find((a) => a.id === accParentId);
                const resolvedCategory = parentAcc?.category || accCategory;
                const canLinkEmployee = isEmployeeLinkingAllowedForParent(
                  accParentId,
                  resolvedCategory,
                  scopedAccounts
                );
                const res = saveAccount({
                  code: accCode.trim(),
                  name: accName.trim(),
                  category: resolvedCategory,
                  parentId: accParentId || null,
                  branchId: accGlobal && currentUser.role === 'admin' ? null : workingBranchId,
                  balance: Number(accBalance || 0),
                  linkAsEmployee: canLinkEmployee ? accLinkEmployee : false,
                  employeeJobTitle: empJobTitle.trim(),
                  employeePhone: empPhone.trim(),
                  employeeBaseSalary: Number(empBaseSalary || 0),
                  employeeDailyAllowance: Number(empDailyAllowance || 0),
                });
                if (!res.ok && res.error) {
                  pushToast('error', res.error);
                  return;
                }
                setAccCode('');
                setAccName('');
                setAccBalance('0');
                setEmpPhone('');
                setEmpBaseSalary('');
                setEmpDailyAllowance('');
              }}
              className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5 text-xs"
            >
              <div className="flex items-center gap-2">
                <FolderTree className="w-4 h-4 text-brand-600" />
                <h2 className="text-sm font-display font-bold">إضافة حساب في الشجرة</h2>
              </div>
              <div>
                <AutocompleteSelect
                  id="coa-parent-select"
                  label="الحساب الأب (يتفرع منه)"
                  placeholder="ابحث برمز أو اسم الحساب..."
                  options={scopedAccounts
                    .filter((a) => a.isActive !== false)
                    .map((a) => ({
                      id: a.id,
                      label: `${a.code} — ${a.name}`,
                      sublabel: CATEGORY_LABELS[a.category],
                      keywords: `${a.code} ${a.name}`,
                    }))}
                  value={accParentId}
                  onChange={(pid) => {
                    setAccParentId(pid);
                    const p = scopedAccounts.find((a) => a.id === pid);
                    if (p) {
                      setAccCategory(p.category);
                      setAccCode(generateNextChildAccountCode(p.id, scopedAccounts, p.code));
                      setAccLinkEmployee(
                        isEmployeeLinkingAllowedForParent(p.id, p.category, scopedAccounts)
                      );
                    }
                  }}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium mb-1">رمز الحساب *</label>
                  <input
                    type="text"
                    value={accCode}
                    onChange={(e) => setAccCode(e.target.value)}
                    placeholder="مثال: 110106"
                    required
                    className="w-full h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">رصيد مبدئي</label>
                  <input
                    type="number"
                    step="any"
                    value={accBalance}
                    onChange={(e) => setAccBalance(e.target.value)}
                    className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">اسم الحساب / الموظف *</label>
                <input
                  type="text"
                  value={accName}
                  onChange={(e) => setAccName(e.target.value)}
                  placeholder="مثال: صندوق المبيعات أو اسم الموظف"
                  required
                  className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              {(() => {
                const selectedParent = scopedAccounts.find((a) => a.id === accParentId);
                const resolvedCat = selectedParent?.category || accCategory;
                return isEmployeeLinkingAllowedForParent(accParentId, resolvedCat, scopedAccounts);
              })() && (
                <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-2">
                  <label className="flex items-center gap-2 font-bold text-emerald-900 dark:text-emerald-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={accLinkEmployee}
                      onChange={(e) => setAccLinkEmployee(e.target.checked)}
                      className="accent-emerald-600"
                    />
                    <span>إدراج تلقائياً في شؤون الموظفين والحضور والرواتب</span>
                  </label>
                  {accLinkEmployee && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <div>
                        <label className="block text-[11px] font-medium mb-0.5">المسمى الوظيفي</label>
                        <input
                          type="text"
                          value={empJobTitle}
                          onChange={(e) => setEmpJobTitle(e.target.value)}
                          className="w-full h-8 px-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium mb-0.5">الجوال</label>
                        <input
                          type="text"
                          value={empPhone}
                          onChange={(e) => setEmpPhone(e.target.value)}
                          placeholder="77xxxxxxx"
                          className="w-full h-8 px-2 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium mb-0.5">الراتب الأساسي</label>
                        <input
                          type="number"
                          min="0"
                          value={empBaseSalary}
                          onChange={(e) => setEmpBaseSalary(e.target.value)}
                          placeholder="0"
                          className="w-full h-8 px-2 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium mb-0.5">المصروف اليومي</label>
                        <input
                          type="number"
                          min="0"
                          value={empDailyAllowance}
                          onChange={(e) => setEmpDailyAllowance(e.target.value)}
                          placeholder="0"
                          className="w-full h-8 px-2 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
              {currentUser.role === 'admin' && (
                <label className="flex items-center gap-2 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={accGlobal}
                    onChange={(e) => setAccGlobal(e.target.checked)}
                    className="accent-emerald-600"
                  />
                  <span>حساب عام موحّد (يظهر لجميع الفروع)</span>
                </label>
              )}
              <button
                type="submit"
                disabled={!canManageAccounts}
                className="w-full h-10 bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white font-semibold rounded-lg cursor-pointer"
              >
                إضافة الحساب للشجرة
              </button>
            </form>

            <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  شجرة الدليل المحاسبي الكاملة (الأصول · الصناديق · الخصوم · الإيرادات · المصروفات)
                </span>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1 cursor-pointer text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={showArchivedAccounts}
                      onChange={(e) => setShowArchivedAccounts(e.target.checked)}
                      className="accent-amber-600"
                    />
                    <span>المؤرشف</span>
                  </label>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    onClick={() => setExpandedIds(new Set(scopedAccounts.map((a) => a.id)))}
                    className="text-brand-600 hover:underline cursor-pointer"
                  >
                    توسيع الكل
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    onClick={() => setExpandedIds(new Set())}
                    className="text-slate-500 hover:underline cursor-pointer"
                  >
                    طي الكل
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2.5 px-4 font-medium w-28">رمز الحساب</th>
                      <th className="text-right py-2.5 px-4 font-medium">الحساب</th>
                      <th className="text-right py-2.5 px-3 font-medium">التصنيف</th>
                      <th className="text-right py-2.5 px-3 font-medium">النطاق</th>
                      <th className="text-left py-2.5 px-4 font-medium">الرصيد التجميعي</th>
                      <th className="text-center py-2.5 px-3 font-medium w-20">إجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {renderTreeRows(null, 0)}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Cashboxes, Daily/Monthly Closing, Deficit Alerts & Clickable Ledger */}
      {tab === 'cashboxes' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Cashbox Selector List + New Cashbox */}
            <div className="lg:col-span-4 space-y-4">
              <div className="space-y-2">
                {scopedCashboxes.map((cb) => {
                  const counted = typeof cb.countedBalance === 'number' ? cb.countedBalance : cb.balance;
                  const variance = roundMoney(counted - cb.balance);
                  const isUnclosedDay = cb.lastClosedDate !== todayIso && cb.balance !== 0;
                  const active = cb.id === selectedCashboxId;
                  const brName = state.branches.find((b) => b.id === cb.branchId)?.name;
                  return (
                    <button
                      key={cb.id}
                      type="button"
                      onClick={() => {
                        setSelectedCashboxId(cb.id);
                        setCountedInput(String(counted));
                        setClosingNotes(cb.closingNotes || '');
                      }}
                      className={`w-full text-right p-3.5 rounded-xl border transition-colors cursor-pointer text-xs ${
                        active
                          ? 'bg-brand-50/70 dark:bg-emerald-950/40 border-brand-600 dark:border-emerald-500'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                            <Wallet className="w-3.5 h-3.5 text-brand-600" />
                            <span>{cb.name}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">{brName}</div>
                        </div>
                        <span className="num font-bold text-slate-900 dark:text-slate-100">
                          {formatMoney(cb.balance, symbol)}
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                        {variance < 0 && (
                          <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 font-semibold">
                            <AlertTriangle className="w-3 h-3" />
                            عجز {formatMoney(Math.abs(variance), symbol)}
                          </span>
                        )}
                        {isUnclosedDay ? (
                          <span className="text-amber-700 dark:text-amber-400">
                            غير مصفّر اليوم (آخر إقفال: {cb.lastClosedDate || 'لم يُقفل'})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="w-3 h-3" /> مقفل اليوم
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {canManageCashboxes && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveCashbox({
                      name: cbName,
                      openingBalance: Number(cbOpening || 0),
                      balance: Number(cbOpening || 0),
                      isPrimary: scopedCashboxes.length === 0,
                    });
                    setCbName('');
                    setCbOpening('0');
                  }}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5 text-xs"
                >
                  <h3 className="font-display font-bold text-slate-900 dark:text-slate-100">
                    إضافة صندوق جديد
                  </h3>
                  <input
                    type="text"
                    value={cbName}
                    onChange={(e) => setCbName(e.target.value)}
                    placeholder="اسم الصندوق *"
                    required
                    className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <input
                    type="number"
                    step="any"
                    value={cbOpening}
                    onChange={(e) => setCbOpening(e.target.value)}
                    placeholder="الرصيد الافتتاحي"
                    className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <button
                    type="submit"
                    className="w-full h-9 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold rounded-lg cursor-pointer"
                  >
                    إضافة الصندوق
                  </button>
                </form>
              )}
            </div>

            {/* Selected Cashbox Detail: Count / Close / Zero-out + Ledger Movements */}
            <div className="lg:col-span-8 space-y-4">
              {activeCashbox && (
                <>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h2 className="text-base font-display font-bold text-slate-900 dark:text-slate-100">
                          {activeCashbox.name}
                        </h2>
                        <p className="text-slate-500 mt-0.5">
                          {state.branches.find((b) => b.id === activeCashbox.branchId)?.name} · آخر إقفال يومي:{' '}
                          <strong className="num">{activeCashbox.lastClosedDate || 'لم يُقفل'}</strong> · شهري:{' '}
                          <strong className="num">{activeCashbox.lastClosedMonth || 'لم يُقفل'}</strong>
                        </p>
                      </div>
                      <div className="text-left">
                        <div className="text-[11px] text-slate-500">الرصيد الدفتري</div>
                        <div className="text-xl font-display font-bold num text-brand-700 dark:text-emerald-400">
                          {formatMoney(activeCashbox.balance, symbol)}
                        </div>
                      </div>
                    </div>

                    {(() => {
                      const cVal = Number(countedInput || 0);
                      const diff = roundMoney(cVal - activeCashbox.balance);
                      return (
                        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                              <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                                الجرد الفعلي بالصندوق ({symbol})
                              </label>
                              <input
                                type="number"
                                step="any"
                                value={countedInput}
                                onChange={(e) => setCountedInput(e.target.value)}
                                className="w-full h-9 px-3 num bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg font-semibold"
                              />
                            </div>
                            <div>
                              <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                                الفرق (عجز / فائض)
                              </label>
                              <div
                                className={`h-9 px-3 rounded-lg border flex items-center num font-bold ${
                                  diff < 0
                                    ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-400'
                                    : diff > 0
                                    ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-900 text-sky-700 dark:text-sky-400'
                                    : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {diff < 0
                                  ? `عجز: ${formatMoney(Math.abs(diff), symbol)}`
                                  : diff > 0
                                  ? `فائض: ${formatMoney(diff, symbol)}`
                                  : 'مطابق تماماً (0)'}
                              </div>
                            </div>
                            <div>
                              <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                                ملاحظات الجرد / الإقفال
                              </label>
                              <input
                                type="text"
                                value={closingNotes}
                                onChange={(e) => setClosingNotes(e.target.value)}
                                placeholder="سبب الفرق أو ملاحظة التسليم..."
                                className="w-full h-9 px-3 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                              />
                            </div>
                          </div>

                          {canManageCashboxes && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() =>
                                  closeOrCountCashbox(activeCashbox.id, {
                                    countedBalance: cVal,
                                    notes: closingNotes,
                                  })
                                }
                                className="h-9 px-3.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 rounded-lg font-semibold cursor-pointer"
                              >
                                حفظ الجرد الفعلي
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  closeOrCountCashbox(activeCashbox.id, {
                                    countedBalance: cVal,
                                    closeDaily: true,
                                    notes: closingNotes,
                                  })
                                }
                                className="h-9 px-3.5 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-semibold cursor-pointer"
                              >
                                اعتماد إقفال اليوم ({todayIso})
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  closeOrCountCashbox(activeCashbox.id, {
                                    countedBalance: cVal,
                                    closeDaily: true,
                                    closeMonthly: true,
                                    notes: closingNotes,
                                  })
                                }
                                className="h-9 px-3.5 bg-slate-800 hover:bg-slate-900 text-white rounded-lg font-semibold cursor-pointer"
                              >
                                إقفال الشهر ({currentMonth})
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  {/* Cashbox Ledger Movements with corner jump to Invoice/Voucher */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                      <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                        حركات سجل الصندوق ({cashboxMovements.length})
                      </h3>
                      <span className="text-slate-400">اضغط على السهم في الركن للانتقال المباشر للمستند</span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                          <tr>
                            <th className="text-right py-2.5 px-4 font-medium">التاريخ</th>
                            <th className="text-right py-2.5 px-3 font-medium">رقم المستند</th>
                            <th className="text-right py-2.5 px-3 font-medium">النوع والطرف</th>
                            <th className="text-left py-2.5 px-3 font-medium">وارد (+)</th>
                            <th className="text-left py-2.5 px-3 font-medium">صادر (-)</th>
                            <th className="text-center py-2.5 px-3 font-medium w-20">فتح</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {cashboxMovements.map((m) => (
                            <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                              <td className="py-2.5 px-4 num text-slate-500">{m.date}</td>
                              <td className="py-2.5 px-3 font-mono font-semibold">{m.docNo}</td>
                              <td className="py-2.5 px-3">
                                <div className="font-medium text-slate-900 dark:text-slate-100">
                                  {m.kindLabel}
                                </div>
                                <div className="text-[11px] text-slate-500">{m.partyName}</div>
                              </td>
                              <td className="py-2.5 px-3 text-left num font-semibold text-emerald-700 dark:text-emerald-400">
                                {m.direction === 'in' ? formatMoney(m.amount, symbol) : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-left num font-semibold text-red-700 dark:text-red-400">
                                {m.direction === 'out' ? formatMoney(m.amount, symbol) : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <button
                                  type="button"
                                  onClick={() =>
                                    jumpToRecord({
                                      nav: m.nav,
                                      branchId: activeCashbox.branchId,
                                      recordId: m.recordId,
                                    })
                                  }
                                  className="inline-flex items-center gap-0.5 px-2 py-1 text-[11px] font-semibold text-brand-700 dark:text-emerald-400 hover:bg-brand-50 dark:hover:bg-emerald-950/40 rounded cursor-pointer"
                                  title="الانتقال المباشر للمستند"
                                >
                                  <span>فتح</span>
                                  <ArrowUpLeft className="w-3 h-3" />
                                </button>
                              </td>
                            </tr>
                          ))}
                          {cashboxMovements.length === 0 && (
                            <tr>
                              <td colSpan={6} className="py-8 text-center text-slate-400">
                                لا توجد حركات مسجلة على هذا الصندوق بعد.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab: Journal Entries (Double-Entry Ledger) */}
      {tab === 'journal' && (
        <div className="space-y-4" data-testid="journal-entries-panel">
          {currentUser.role === 'admin' && (
            <div className="bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-200">
                <Lock className="w-4 h-4 shrink-0" />
                <span>إقفال الفترات المحاسبية ومنع التعديل التاريخي</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-[11px]">
                  <span>إقفال عام حتى:</span>
                  <input
                    type="date"
                    aria-label="تاريخ الإقفال العام"
                    value={state.settings.lockedUntilDate || ''}
                    onChange={(e) => {
                      updateSettings({ lockedUntilDate: e.target.value || undefined });
                      pushToast(
                        'info',
                        e.target.value
                          ? `تم قفل جميع العمليات المحاسبية حتى تاريخ ${e.target.value}.`
                          : 'تم فتح القفل العام للفترات.'
                      );
                    }}
                    className="h-8 px-2 num bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded"
                  />
                </label>
                <label className="flex items-center gap-1.5 text-[11px]">
                  <span>إقفال الفرع الحالي حتى:</span>
                  <input
                    type="date"
                    aria-label="تاريخ إقفال الفرع الحالي"
                    value={state.settings.branchLockedDates?.[workingBranchId] || ''}
                    onChange={(e) => {
                      const nextMap = { ...(state.settings.branchLockedDates || {}) };
                      if (e.target.value) nextMap[workingBranchId] = e.target.value;
                      else delete nextMap[workingBranchId];
                      updateSettings({ branchLockedDates: nextMap });
                      pushToast(
                        'info',
                        e.target.value
                          ? `تم إقفال فرع العمل حتى ${e.target.value}.`
                          : 'تم فك إقفال فرع العمل.'
                      );
                    }}
                    className="h-8 px-2 num bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded"
                  />
                </label>
                {(state.settings.lockedUntilDate ||
                  state.settings.branchLockedDates?.[workingBranchId]) && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextMap = { ...(state.settings.branchLockedDates || {}) };
                      delete nextMap[workingBranchId];
                      updateSettings({ lockedUntilDate: undefined, branchLockedDates: nextMap });
                      pushToast('success', 'تم فك قفل الفترات المحاسبية.');
                    }}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded border border-amber-400 bg-white dark:bg-slate-900 text-amber-800 dark:text-amber-200 font-semibold cursor-pointer"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    <span>فك الإقفال</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="open-year-end-closing-btn"
                  onClick={() => setYearEndModalOpen(true)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-slate-900 text-white dark:bg-sky-600 font-bold text-[11px] hover:opacity-90 cursor-pointer"
                >
                  <Scale className="w-3.5 h-3.5" />
                  <span>إقفال السنة المالية</span>
                </button>
              </div>
            </div>
          )}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3 text-xs">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">بحث في القيود</label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2.5" />
                  <input
                    type="search"
                    value={journalSearch}
                    onChange={(e) => setJournalSearch(e.target.value)}
                    placeholder="رقم القيد، الحساب، البيان، المرجع..."
                    className="h-9 pr-8 pl-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg w-64"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">من تاريخ</label>
                <input
                  type="date"
                  value={journalFromDate}
                  onChange={(e) => setJournalFromDate(e.target.value)}
                  className="h-9 px-2.5 num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">إلى تاريخ</label>
                <input
                  type="date"
                  value={journalToDate}
                  onChange={(e) => setJournalToDate(e.target.value)}
                  className="h-9 px-2.5 num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <label className="flex items-center gap-1.5 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showReversedJournals}
                  onChange={(e) => setShowReversedJournals(e.target.checked)}
                  className="accent-brand-600"
                />
                <span>إظهار القيود المعكوسة</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="run-journal-backfill-btn"
                onClick={() => {
                  runJournalBackfill();
                }}
                className="erp-btn inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 text-brand-600" />
                <span>فحص ومزامنة الترحيل</span>
              </button>
              {canManageAccounts && (
                <button
                  type="button"
                  data-testid="new-manual-journal-btn"
                  onClick={() => {
                    setMjDate(todayIso);
                    setMjDescription('');
                    setMjLines([
                      { accountId: scopedAccounts[0]?.id || 'acc-101', debit: '', credit: '', memo: '' },
                      { accountId: scopedAccounts[1]?.id || 'acc-501', debit: '', credit: '', memo: '' },
                    ]);
                    setShowManualJournalModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>قيد يومي جديد</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
              <div className="text-slate-500">عدد القيود المعروضة</div>
              <div className="text-base font-bold num mt-1">{scopedJournalEntries.length}</div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
              <div className="text-slate-500">إجمالي الجانب المدين (النشط)</div>
              <div className="text-base font-bold num text-emerald-700 dark:text-emerald-400 mt-1">
                {formatMoney(
                  scopedJournalEntries
                    .filter((e) => !e.isReversed)
                    .reduce((s, e) => s + e.totalDebit, 0),
                  symbol
                )}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
              <div className="text-slate-500">إجمالي الجانب الدائن (النشط)</div>
              <div className="text-base font-bold num text-sky-700 dark:text-sky-400 mt-1">
                {formatMoney(
                  scopedJournalEntries
                    .filter((e) => !e.isReversed)
                    .reduce((s, e) => s + e.totalCredit, 0),
                  symbol
                )}
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            {scopedJournalEntries.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl py-10 text-center text-xs text-slate-400">
                لا توجد قيود يومية مطابقة. يمكنك الضغط على «ترحيل القيود التاريخية» أو إنشاء قيد جديد.
              </div>
            ) : (
              scopedJournalEntries.slice(0, 120).map((entry) => {
                const refLabels: Record<JournalReferenceType, string> = {
                  manual: 'قيد يدوي',
                  invoice: 'فاتورة',
                  voucher: 'سند',
                  cash_transfer: 'تحويل نقدي',
                  opening_balance: 'رصيد افتتاحي',
                  payroll: 'رواتب',
                  stocktake: 'جرد مخزني',
                };
                const isOpen = expandedJournalIds.has(entry.id) || scopedJournalEntries.length <= 15;
                return (
                  <div
                    key={entry.id}
                    className={`bg-white dark:bg-slate-900 border rounded-xl overflow-hidden text-xs ${
                      entry.isReversed
                        ? 'border-red-200 dark:border-red-900/50 opacity-70'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedJournalIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(entry.id)) next.delete(entry.id);
                          else next.add(entry.id);
                          return next;
                        })
                      }
                      className="w-full px-4 py-3 bg-slate-50/70 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-2 text-right cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {entry.entryNumber}
                        </span>
                        <span className="num text-slate-500">{entry.date}</span>
                        <span className="px-2 py-0.5 rounded bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 text-[10px] font-semibold">
                          {refLabels[entry.referenceType] || entry.referenceType}
                        </span>
                        {entry.referenceNumber && (
                          <span className="font-mono text-[11px] text-slate-500">
                            #{entry.referenceNumber}
                          </span>
                        )}
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {entry.description}
                        </span>
                        {entry.isReversed && (
                          <span className="px-2 py-0.5 rounded bg-red-100 text-red-700 text-[10px] font-bold">
                            معكوس / مُلغى
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 num">
                        <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                          مدين: {formatMoney(entry.totalDebit, symbol)}
                        </span>
                        <span className="text-sky-700 dark:text-sky-400 font-bold">
                          دائن: {formatMoney(entry.totalCredit, symbol)}
                        </span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                          {entry.isBalanced ? 'متوازن' : 'غير متوازن'}
                        </span>
                      </div>
                    </button>
                    {isOpen && (
                      <div className="overflow-x-auto border-t border-slate-100 dark:border-slate-800">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50/40 dark:bg-slate-950/40 text-slate-500">
                            <tr>
                              <th className="text-right py-2 px-4 font-medium w-24">الرمز</th>
                              <th className="text-right py-2 px-4 font-medium">الحساب</th>
                              <th className="text-right py-2 px-3 font-medium">الطرف</th>
                              <th className="text-right py-2 px-3 font-medium">البيان</th>
                              <th className="text-left py-2 px-4 font-medium">مدين</th>
                              <th className="text-left py-2 px-4 font-medium">دائن</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {entry.lines.map((line) => (
                              <tr key={line.id}>
                                <td className="py-2 px-4 font-mono text-slate-500">{line.accountCode}</td>
                                <td className="py-2 px-4 font-semibold">{line.accountName}</td>
                                <td className="py-2 px-3 text-slate-500">{line.partyName || '—'}</td>
                                <td className="py-2 px-3 text-slate-500">{line.memo || '—'}</td>
                                <td className="py-2 px-4 text-left num font-semibold text-emerald-700 dark:text-emerald-400">
                                  {line.debit > 0 ? formatMoney(line.debit, symbol) : '—'}
                                </td>
                                <td className="py-2 px-4 text-left num font-semibold text-sky-700 dark:text-sky-400">
                                  {line.credit > 0 ? formatMoney(line.credit, symbol) : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {showManualJournalModal && (
            <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto p-5 space-y-4 text-xs">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                  <h3 className="text-sm font-display font-bold flex items-center gap-2">
                    <Scale className="w-4 h-4 text-brand-600" />
                    <span>إنشاء قيد يومي مزدوج جديد</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowManualJournalModal(false)}
                    className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium mb-1">التاريخ *</label>
                    <input
                      type="date"
                      value={mjDate}
                      onChange={(e) => setMjDate(e.target.value)}
                      className="w-full h-9 px-3 num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-medium mb-1">البيان العام للقيد *</label>
                    <input
                      type="text"
                      value={mjDescription}
                      onChange={(e) => setMjDescription(e.target.value)}
                      placeholder="مثال: إثبات قيد تسوية مصروفات..."
                      className="w-full h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold">أسطر القيد (مدين / دائن)</span>
                    <button
                      type="button"
                      onClick={() =>
                        setMjLines((prev) => [
                          ...prev,
                          { accountId: scopedAccounts[0]?.id || 'acc-101', debit: '', credit: '', memo: '' },
                        ])
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>إضافة سطر</span>
                    </button>
                  </div>

                  {mjLines.map((row, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-12 gap-2 items-center p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                    >
                      <div className="col-span-12 sm:col-span-4">
                        <AutocompleteSelect
                          id={`mj-acc-${idx}`}
                          label=""
                          placeholder="ابحث باسم أو رمز الحساب..."
                          options={scopedAccounts.map((a) => ({
                            id: a.id,
                            label: `${a.code} — ${a.name}`,
                            rightText: CATEGORY_LABELS[a.category],
                          }))}
                          value={row.accountId}
                          onChange={(val) =>
                            setMjLines((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, accountId: val } : r))
                            )
                          }
                        />
                      </div>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        placeholder="مدين"
                        value={row.debit}
                        onChange={(e) =>
                          setMjLines((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, debit: e.target.value, credit: e.target.value ? '' : r.credit } : r
                            )
                          )
                        }
                        className="col-span-5 sm:col-span-2 h-9 px-2 num bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                      />
                      <input
                        type="number"
                        min="0"
                        step="any"
                        placeholder="دائن"
                        value={row.credit}
                        onChange={(e) =>
                          setMjLines((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, credit: e.target.value, debit: e.target.value ? '' : r.debit } : r
                            )
                          )
                        }
                        className="col-span-5 sm:col-span-2 h-9 px-2 num bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                      />
                      <input
                        type="text"
                        placeholder="ملاحظة السطر"
                        value={row.memo}
                        onChange={(e) =>
                          setMjLines((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, memo: e.target.value } : r))
                          )
                        }
                        className="col-span-10 sm:col-span-3 h-9 px-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                      />
                      <div className="col-span-2 sm:col-span-1 flex justify-center">
                        {mjLines.length > 2 && (
                          <button
                            type="button"
                            onClick={() => setMjLines((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                            aria-label="حذف السطر"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div
                  className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                    mjTotals.isBalanced
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
                      : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800'
                  }`}
                >
                  <div className="flex flex-wrap gap-4 num font-bold">
                    <span>إجمالي المدين: {formatMoney(mjTotals.debit, symbol)}</span>
                    <span>إجمالي الدائن: {formatMoney(mjTotals.credit, symbol)}</span>
                    <span>الفرق: {formatMoney(Math.abs(mjTotals.diff), symbol)}</span>
                  </div>
                  <span className="font-bold">
                    {mjTotals.isBalanced ? 'القيد متوازن وجاهز للترحيل' : 'يجب أن يتساوى المدين والدائن'}
                  </span>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowManualJournalModal(false)}
                    className="h-9 px-4 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    data-testid="submit-manual-journal-btn"
                    onClick={() => {
                      const lines: Array<Omit<JournalLine, 'id'>> = mjLines
                        .map((r) => {
                          const acc = scopedAccounts.find((a) => a.id === r.accountId);
                          return {
                            accountId: r.accountId,
                            accountCode: acc?.code || r.accountId,
                            accountName: acc?.name || r.accountId,
                            debit: roundMoney(Math.max(0, Number(r.debit) || 0)),
                            credit: roundMoney(Math.max(0, Number(r.credit) || 0)),
                            memo: r.memo.trim() || undefined,
                          };
                        })
                        .filter((l) => l.debit > 0 || l.credit > 0);
                      const res = createManualJournalEntry({
                        branchId: workingBranchId,
                        date: mjDate,
                        description: mjDescription.trim(),
                        lines,
                      });
                      if (!res.ok) {
                        pushToast('error', res.error || 'تعذر حفظ القيد اليومي');
                        return;
                      }
                      pushToast('success', `تم ترحيل القيد ${res.entry?.entryNumber} بنجاح.`);
                      setShowManualJournalModal(false);
                    }}
                    className="h-9 px-5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-semibold cursor-pointer"
                  >
                    ترحيل القيد اليومي
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab: General Ledger */}
      {tab === 'ledger' && (
        <div className="space-y-4" data-testid="general-ledger-panel">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-end gap-3 text-xs">
            <div className="min-w-[260px] flex-1">
              <AutocompleteSelect
                id="ledger-account-select"
                label="اختر الحساب"
                placeholder="ابحث باسم أو رمز الحساب..."
                options={scopedAccounts.map((a) => ({
                  id: a.id,
                  label: `${a.code} — ${a.name}`,
                  rightText: CATEGORY_LABELS[a.category],
                }))}
                value={selectedLedgerAccount?.id || ''}
                onChange={(val) => setLedgerAccountId(val)}
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">من تاريخ</label>
              <input
                type="date"
                value={ledgerFromDate}
                onChange={(e) => setLedgerFromDate(e.target.value)}
                className="h-9 px-2.5 num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">إلى تاريخ</label>
              <input
                type="date"
                value={ledgerToDate}
                onChange={(e) => setLedgerToDate(e.target.value)}
                className="h-9 px-2.5 num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
          </div>

          {selectedLedgerAccount && generalLedgerData && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                  <div className="text-slate-500">الرصيد الافتتاحي قبل الفترة</div>
                  <div className="text-base font-bold num mt-1">
                    {formatMoney(generalLedgerData.openingBalance, symbol)}
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                  <div className="text-slate-500">إجمالي مدين الفترة</div>
                  <div className="text-base font-bold num text-emerald-700 dark:text-emerald-400 mt-1">
                    {formatMoney(generalLedgerData.totalDebit, symbol)}
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                  <div className="text-slate-500">إجمالي دائن الفترة</div>
                  <div className="text-base font-bold num text-sky-700 dark:text-sky-400 mt-1">
                    {formatMoney(generalLedgerData.totalCredit, symbol)}
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                  <div className="text-slate-500">الرصيد الختامي للحساب</div>
                  <div className="text-base font-bold num text-brand-700 dark:text-emerald-400 mt-1">
                    {formatMoney(generalLedgerData.closingBalance, symbol)}
                  </div>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                  <div className="font-bold flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-brand-600" />
                    <span>
                      حركة حساب الأستاذ: {selectedLedgerAccount.code} — {selectedLedgerAccount.name}
                    </span>
                  </div>
                  <span className="text-slate-500 num">{generalLedgerData.rows.length} حركة</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="text-right py-2.5 px-4 font-medium">التاريخ</th>
                        <th className="text-right py-2.5 px-3 font-medium">رقم القيد</th>
                        <th className="text-right py-2.5 px-3 font-medium">المرجع</th>
                        <th className="text-right py-2.5 px-3 font-medium">البيان / الطرف</th>
                        <th className="text-left py-2.5 px-4 font-medium">مدين</th>
                        <th className="text-left py-2.5 px-4 font-medium">دائن</th>
                        <th className="text-left py-2.5 px-4 font-medium">الرصيد التراكمي</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {generalLedgerData.rows.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-slate-400">
                            لا توجد حركات دفتر أستاذ لهذا الحساب في الفترة المحددة.
                          </td>
                        </tr>
                      ) : (
                        generalLedgerData.rows.map((r, idx) => (
                          <tr key={`${r.entryId}-${idx}`}>
                            <td className="py-2.5 px-4 num text-slate-500">{r.date}</td>
                            <td className="py-2.5 px-3 font-mono font-semibold">{r.entryNumber}</td>
                            <td className="py-2.5 px-3 font-mono text-slate-500">{r.referenceNumber || '—'}</td>
                            <td className="py-2.5 px-3">
                              <div className="font-semibold">{r.description}</div>
                              {(r.partyName || r.memo) && (
                                <div className="text-[11px] text-slate-500">
                                  {[r.partyName, r.memo].filter(Boolean).join(' · ')}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-left num text-emerald-700 dark:text-emerald-400 font-semibold">
                              {r.debit > 0 ? formatMoney(r.debit, symbol) : '—'}
                            </td>
                            <td className="py-2.5 px-4 text-left num text-sky-700 dark:text-sky-400 font-semibold">
                              {r.credit > 0 ? formatMoney(r.credit, symbol) : '—'}
                            </td>
                            <td className="py-2.5 px-4 text-left num font-bold">
                              {formatMoney(r.runningBalance, symbol)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Tab 3: Opening Balances (Customers & Products) */}
      {tab === 'opening_balances' && <OpeningBalancesPanel />}

      {/* Tab 4: Budgets (Planned vs Actual) */}
      {tab === 'budgets' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveBudget({
                branchId: workingBranchId,
                accountId: bdgAccountId,
                fiscalYear: Number(bdgYear || 2026),
                plannedAmount: Number(bdgPlanned || 0),
                notes: bdgNotes.trim() || undefined,
              });
              setBdgPlanned('');
              setBdgNotes('');
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
          >
            <h2 className="text-sm font-display font-bold">إضافة ميزانية تقديرية</h2>
            <div>
              <AutocompleteSelect
                id="budget-account-select"
                label="الحساب"
                placeholder="ابحث باسم أو رمز الحساب..."
                options={scopedAccounts
                  .filter((a) => a.parentId !== null)
                  .map((a) => ({
                    id: a.id,
                    label: `${a.code} — ${a.name}`,
                    rightText: CATEGORY_LABELS[a.category],
                  }))}
                value={bdgAccountId}
                onChange={(val) => setBdgAccountId(val)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium mb-1">السنة المالية</label>
                <input
                  type="number"
                  value={bdgYear}
                  onChange={(e) => setBdgYear(e.target.value)}
                  className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">المخطط ({symbol}) *</label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={bdgPlanned}
                  onChange={(e) => setBdgPlanned(e.target.value)}
                  required
                  className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
            <input
              type="text"
              value={bdgNotes}
              onChange={(e) => setBdgNotes(e.target.value)}
              placeholder="ملاحظات اختيارية"
              className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <button
              type="submit"
              className="w-full h-10 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
            >
              حفظ الميزانية
            </button>
          </form>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-right py-2.5 px-3 font-medium">الحساب · الفرع</th>
                  <th className="text-right py-2.5 px-3 font-medium">السنة</th>
                  <th className="text-left py-2.5 px-3 font-medium">المخطط</th>
                  <th className="text-left py-2.5 px-3 font-medium">الفعلي (GL)</th>
                  <th className="text-left py-2.5 px-3 font-medium">الفارق</th>
                  <th className="text-left py-2.5 px-3 font-medium">نسبة التنفيذ</th>
                  <th className="text-center py-2.5 px-3 font-medium">حذف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {scopedBudgets.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      لا توجد ميزانيات تقديرية مسجلة لهذا النطاق بعد.
                    </td>
                  </tr>
                ) : (
                  scopedBudgets.map((b) => {
                    const acc = state.accounts.find((a) => a.id === b.accountId);
                    const br = state.branches.find((x) => x.id === b.branchId);
                    const yearPrefix = String(b.fiscalYear);
                    const isDebitNormal =
                      !acc || acc.category === 'expense' || acc.category === 'asset';
                    const actual = (state.journalEntries || [])
                      .filter(
                        (je) =>
                          !je.isReversed &&
                          (b.branchId === 'all' || je.branchId === b.branchId) &&
                          (je.date || '').startsWith(yearPrefix)
                      )
                      .reduce((sum, je) => {
                        const lineDelta = (je.lines || [])
                          .filter((ln) => ln.accountId === b.accountId)
                          .reduce(
                            (ls, ln) =>
                              ls +
                              (isDebitNormal
                                ? (Number(ln.debit) || 0) - (Number(ln.credit) || 0)
                                : (Number(ln.credit) || 0) - (Number(ln.debit) || 0)),
                            0
                          );
                        return sum + lineDelta;
                      }, 0);
                    const variance = b.plannedAmount - actual;
                    const pct =
                      b.plannedAmount > 0 ? Math.round((actual / b.plannedAmount) * 100) : 0;
                    const isOver = isDebitNormal ? variance < 0 : variance > 0;
                    return (
                      <tr key={b.id} data-testid={`budget-row-${b.id}`}>
                        <td className="py-3 px-3">
                          <div className="font-semibold">{acc?.name ?? b.accountId}</div>
                          <div className="text-[11px] text-slate-500">{br?.name || 'الفرع الرئيسي'}</div>
                        </td>
                        <td className="py-3 px-3 num">{b.fiscalYear}</td>
                        <td className="py-3 px-3 text-left num">{formatMoney(b.plannedAmount, symbol)}</td>
                        <td className="py-3 px-3 text-left num font-semibold">
                          {formatMoney(actual, symbol)}
                        </td>
                        <td
                          className={`py-3 px-3 text-left num font-bold ${
                            isOver
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {variance > 0 ? '+' : ''}
                          {formatMoney(variance, symbol)}
                        </td>
                        <td className="py-3 px-3 text-left num">
                          <span
                            className={
                              pct > 100
                                ? 'text-red-700 dark:text-red-400 font-bold'
                                : pct > 90
                                  ? 'text-amber-700 dark:text-amber-400 font-semibold'
                                  : 'text-emerald-700 dark:text-emerald-400 font-semibold'
                            }
                          >
                            {pct}%
                          </span>
                        </td>
                        <td className="py-3 px-3 text-center">
                          {canDelete && (
                            <button
                              type="button"
                              aria-label="حذف الميزانية"
                              onClick={() => deleteBudget(b.id)}
                              className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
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

      {/* Consolidated Account Statement Modal (works for BOTH leaf and parent/group accounts including Expenses!) */}
      {statementAccountId && (() => {
        const targetAcc = scopedAccounts.find((a) => a.id === statementAccountId)
          || state.accounts.find((a) => a.id === statementAccountId);
        if (!targetAcc) return null;

        const subtreeIds = new Set<string>([targetAcc.id]);
        const stack = [targetAcc.id];
        while (stack.length > 0) {
          const cur = stack.pop()!;
          for (const candidate of state.accounts) {
            if (candidate.parentId === cur && !subtreeIds.has(candidate.id)) {
              subtreeIds.add(candidate.id);
              stack.push(candidate.id);
            }
          }
        }
        const subAccountCount = subtreeIds.size - 1;
        const isDebitNormal = targetAcc.category === 'asset' || targetAcc.category === 'expense';
        const accById = new Map(state.accounts.map((a) => [a.id, a]));

        const relevantEntries = (state.journalEntries || [])
          .filter((je) => {
            if (je.isReversed) return false;
            if (activeBranchId !== 'all' && je.branchId !== activeBranchId) return false;
            if (currentUser.role !== 'admin' && je.branchId !== currentUser.branchId) return false;
            return true;
          })
          .sort((a, b) => {
            const dc = a.date.localeCompare(b.date);
            if (dc !== 0) return dc;
            return (a.createdAt || '').localeCompare(b.createdAt || '');
          });

        let openingBal = 0;
        let totalDebit = 0;
        let totalCredit = 0;
        let running = 0;
        const rows: Array<{
          key: string;
          date: string;
          entryNumber: string;
          subAccountLabel: string;
          description: string;
          debit: number;
          credit: number;
          balance: number;
        }> = [];

        for (const je of relevantEntries) {
          for (let idx = 0; idx < je.lines.length; idx += 1) {
            const ln = je.lines[idx];
            if (!subtreeIds.has(ln.accountId)) continue;
            const d = roundMoney(Number(ln.debit) || 0);
            const c = roundMoney(Number(ln.credit) || 0);
            const delta = isDebitNormal ? d - c : c - d;
            if (stmtFromDate && je.date < stmtFromDate) {
              openingBal = roundMoney(openingBal + delta);
              continue;
            }
            if (stmtToDate && je.date > stmtToDate) continue;
            if (rows.length === 0) running = openingBal;
            totalDebit = roundMoney(totalDebit + d);
            totalCredit = roundMoney(totalCredit + c);
            running = roundMoney(running + delta);
            const subAcc = accById.get(ln.accountId);
            rows.push({
              key: `${je.id}-${idx}`,
              date: je.date,
              entryNumber: je.referenceNumber || je.entryNumber,
              subAccountLabel: subAcc ? `${subAcc.code} — ${subAcc.name}` : ln.accountName || ln.accountId,
              description: ln.memo || je.description || '—',
              debit: d,
              credit: c,
              balance: running,
            });
          }
        }
        const closingBal = rows.length > 0 ? running : openingBal;

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`كشف حساب ${targetAcc.name}`}
            data-testid="account-statement-modal"
            className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-slate-950/55"
            onClick={(e) => {
              if (e.target === e.currentTarget) setStatementAccountId(null);
            }}
          >
            <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
              <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <h2 className="text-sm font-display font-bold truncate">
                    كشف حساب: {targetAcc.code} — {targetAcc.name}
                    {subAccountCount > 0 ? ` (مجمّع · يشمل ${subAccountCount} حساب فرعي)` : ''}
                  </h2>
                  <p className="text-[11px] text-slate-300">
                    التصنيف: {CATEGORY_LABELS[targetAcc.category]} · يعرض جميع القيود والحركات المرحلة للحساب وفروعه
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 no-print">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>طباعة</span>
                  </button>
                  <button
                    type="button"
                    aria-label="إغلاق كشف الحساب"
                    onClick={() => setStatementAccountId(null)}
                    className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="px-5 py-3 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0 no-print">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <label className="flex items-center gap-1.5">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">من:</span>
                    <input
                      type="date"
                      value={stmtFromDate}
                      onChange={(e) => setStmtFromDate(e.target.value)}
                      className="h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 num"
                    />
                  </label>
                  <label className="flex items-center gap-1.5">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">إلى:</span>
                    <input
                      type="date"
                      value={stmtToDate}
                      onChange={(e) => setStmtToDate(e.target.value)}
                      className="h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 num"
                    />
                  </label>
                </div>
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 num">
                  رصيد سابق: {formatMoney(openingBal, symbol)} · عدد الحركات: {rows.length}
                </div>
              </div>

              <div className="flex-1 overflow-auto">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                    <tr>
                      <th className="text-right py-2.5 px-3 font-medium">التاريخ</th>
                      <th className="text-right py-2.5 px-3 font-medium">المرجع</th>
                      <th className="text-right py-2.5 px-3 font-medium">الحساب الفرعي</th>
                      <th className="text-right py-2.5 px-3 font-medium">البيان</th>
                      <th className="text-left py-2.5 px-3 font-medium">مدين</th>
                      <th className="text-left py-2.5 px-3 font-medium">دائن</th>
                      <th className="text-left py-2.5 px-3 font-medium">الرصيد التراكمي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {rows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-slate-400">
                          لا توجد حركات مرحلة لهذا الحساب أو فروعه خلال الفترة المحددة.
                        </td>
                      </tr>
                    ) : (
                      rows.map((r) => (
                        <tr key={r.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-2 px-3 num whitespace-nowrap">{r.date}</td>
                          <td className="py-2 px-3 font-mono whitespace-nowrap">{r.entryNumber}</td>
                          <td className="py-2 px-3 font-medium text-sky-800 dark:text-sky-300">{r.subAccountLabel}</td>
                          <td className="py-2 px-3">{r.description}</td>
                          <td className="py-2 px-3 text-left num font-semibold">
                            {r.debit > 0 ? formatMoney(r.debit, symbol) : '—'}
                          </td>
                          <td className="py-2 px-3 text-left num font-semibold">
                            {r.credit > 0 ? formatMoney(r.credit, symbol) : '—'}
                          </td>
                          <td className="py-2 px-3 text-left num font-bold">{formatMoney(r.balance, symbol)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  <tfoot className="bg-slate-100 dark:bg-slate-800/90 border-t border-slate-300 dark:border-slate-700 font-bold text-xs">
                    <tr>
                      <td colSpan={4} className="py-2.5 px-3 text-right">
                        الإجمالي وصافي الرصيد الختامي ({targetAcc.name})
                      </td>
                      <td className="py-2.5 px-3 text-left num">{formatMoney(totalDebit, symbol)}</td>
                      <td className="py-2.5 px-3 text-left num">{formatMoney(totalCredit, symbol)}</td>
                      <td className="py-2.5 px-3 text-left num text-sky-800 dark:text-sky-300">
                        {formatMoney(closingBal, symbol)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Safe Year-End Closing Modal */}
      {yearEndModalOpen && yearEndPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          data-testid="year-end-closing-modal"
          onClick={() => setYearEndModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Scale className="w-4 h-4 text-sky-600" />
                  <span>إقفال السنة المالية الآمن (ترحيل الأرباح/الخسائر المحتجزة)</span>
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  يقفل هذا الإجراء حسابات الإيرادات والمصروفات فقط في حساب{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {yearEndPreview.retainedEarningsAccountName}
                  </strong>
                  .
                </p>
              </div>
              <button
                type="button"
                onClick={() => setYearEndModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <div className="space-y-1">
                <div className="font-bold">ضمان عدم المساس بحسابات الميزانية والأطراف:</div>
                <p className="leading-relaxed">
                  تبقى أرصدة{' '}
                  <strong>{yearEndPreview.untouchedGuarantee.customersCount}</strong> عميل،{' '}
                  <strong>{yearEndPreview.untouchedGuarantee.suppliersCount}</strong> مورد،{' '}
                  <strong>{yearEndPreview.untouchedGuarantee.cashboxesCount}</strong> صندوق،
                  إضافةً إلى المخزون والبنوك والأصول والالتزامات ورأس المال{' '}
                  <strong>كما هي 100% دون أي تصفير.</strong>
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="block space-y-1">
                <span className="font-bold text-slate-700 dark:text-slate-200">تاريخ الإقفال</span>
                <input
                  type="date"
                  value={yearEndDate}
                  onChange={(e) => setYearEndDate(e.target.value)}
                  className="h-9 w-full px-3 num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-bold text-slate-700 dark:text-slate-200">بيان القيد (اختياري)</span>
                <input
                  type="text"
                  value={yearEndNotes}
                  onChange={(e) => setYearEndNotes(e.target.value)}
                  placeholder={`إقفال السنة المالية ${yearEndDate.slice(0, 4)}`}
                  className="h-9 w-full px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-slate-50 dark:bg-slate-950/50">
                <div className="text-[11px] text-slate-500">إجمالي الإيرادات المقفلَة</div>
                <div className="text-sm font-extrabold num text-sky-700 dark:text-sky-400 mt-1">
                  {formatMoney(yearEndPreview.totalRevenue, symbol)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-slate-50 dark:bg-slate-950/50">
                <div className="text-[11px] text-slate-500">إجمالي المصروفات المقفلَة</div>
                <div className="text-sm font-extrabold num text-amber-700 dark:text-amber-400 mt-1">
                  {formatMoney(yearEndPreview.totalExpense, symbol)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-slate-50 dark:bg-slate-950/50">
                <div className="text-[11px] text-slate-500">الصافي المرحّل للأرباح المبقاة</div>
                <div
                  className={`text-sm font-extrabold num mt-1 ${
                    yearEndPreview.netIncome >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {formatMoney(yearEndPreview.netIncome, symbol)}
                </div>
              </div>
            </div>

            <div className="text-[11px] text-slate-500">
              عدد حسابات الإيرادات: <strong className="num">{yearEndPreview.revenueRows.length}</strong>{' '}
              | عدد حسابات المصروفات: <strong className="num">{yearEndPreview.expenseRows.length}</strong>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800 pt-3">
              <button
                type="button"
                onClick={() => setYearEndModalOpen(false)}
                className="h-9 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={yearEndPreview.revenueRows.length === 0 && yearEndPreview.expenseRows.length === 0}
                onClick={() => {
                  const res = executeYearEndClosing({
                    closingDate: yearEndDate,
                    branchId: workingBranchId,
                    notes: yearEndNotes,
                  });
                  if (res.ok) {
                    setYearEndModalOpen(false);
                    setYearEndNotes('');
                  } else {
                    pushToast('warning', res.error || 'تعذر تنفيذ قيد الإقفال.');
                  }
                }}
                className="h-9 px-5 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
              >
                تنفيذ قيد الإقفال وحماية الأرصدة
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
