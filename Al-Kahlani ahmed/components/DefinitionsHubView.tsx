import React, { useMemo, useState } from 'react';
import {
  Banknote,
  Building2,
  Check,
  Edit3,
  Link2,
  Plus,
  Search,
  Trash2,
  Users,
  Wallet,
  Warehouse as WarehouseIcon,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { Cashbox, Warehouse } from '../types/accounting';
import { formatMoney } from '../utils/rules';
import { hasPermission } from '../utils/erpHelpers';

type DefTab = 'cashboxes' | 'warehouses' | 'branches' | 'users' | 'currencies';

const KIND_LABELS: Record<'cash' | 'bank' | 'wallet', string> = {
  cash: 'نقدي',
  bank: 'بنكي',
  wallet: 'محفظة إلكترونية',
};

const ROLE_LABELS: Record<string, string> = {
  admin: 'مدير عام',
  trusted: 'موظف موثوق',
  junior: 'موظف محدود',
};

export interface DefinitionsHubViewProps {
  compact?: boolean;
}

export function DefinitionsHubView({ compact = false }: DefinitionsHubViewProps) {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    saveCashbox,
    saveWarehouse,
    deleteWarehouse,
    setBranchDefaults,
    updateUserResourceLinks,
    saveCurrency,
    deleteCurrency,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState<DefTab>('cashboxes');
  const [search, setSearch] = useState('');
  const [curCode, setCurCode] = useState('');
  const [curName, setCurName] = useState('');
  const [curSymbol, setCurSymbol] = useState('');
  const [curRate, setCurRate] = useState('1');
  const [curIsBase, setCurIsBase] = useState(false);

  // Cashbox modal / form state
  const [cbModalOpen, setCbModalOpen] = useState(false);
  const [editingCb, setEditingCb] = useState<Cashbox | null>(null);
  const [cbName, setCbName] = useState('');
  const [cbBranchId, setCbBranchId] = useState('');
  const [cbKind, setCbKind] = useState<'cash' | 'bank' | 'wallet'>('cash');
  const [cbCurrency, setCbCurrency] = useState('');
  const [cbOpening, setCbOpening] = useState('0');
  const [cbPrimary, setCbPrimary] = useState(false);
  const [cbAssignedUsers, setCbAssignedUsers] = useState<string[]>([]);

  // Warehouse modal / form state
  const [whModalOpen, setWhModalOpen] = useState(false);
  const [editingWh, setEditingWh] = useState<Warehouse | null>(null);
  const [whName, setWhName] = useState('');
  const [whBranchId, setWhBranchId] = useState('');
  const [whLocation, setWhLocation] = useState('');
  const [whPrimary, setWhPrimary] = useState(false);
  const [whAssignedUsers, setWhAssignedUsers] = useState<string[]>([]);

  // Branch defaults local edits
  const [branchDrafts, setBranchDrafts] = useState<
    Record<string, { defaultCashboxId: string; defaultWarehouseId: string }>
  >({});

  // User linking local edits
  const [userDrafts, setUserDrafts] = useState<
    Record<
      string,
      {
        allowedCashboxIds: string[];
        allowedWarehouseIds: string[];
        defaultCashboxId: string;
        defaultWarehouseId: string;
      }
    >
  >({});

  const symbol = state.settings.currencySymbol;
  const isAdmin = currentUser?.role === 'admin';
  const canManageCashboxes = isAdmin || hasPermission(currentUser, 'canManageCashboxes');
  const canManageWarehouses = isAdmin || hasPermission(currentUser, 'canManageWarehouses');

  const branchMap = useMemo(
    () => new Map(state.branches.map((b) => [b.id, b])),
    [state.branches]
  );
  const accountMap = useMemo(
    () => new Map(state.accounts.map((a) => [a.id, a])),
    [state.accounts]
  );

  const visibleBranches = useMemo(() => {
    if (isAdmin) return state.branches;
    return state.branches.filter((b) => b.id === workingBranchId);
  }, [state.branches, isAdmin, workingBranchId]);

  const cashboxesList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.cashboxes
      .filter((cb) => {
        if (activeBranchId !== 'all' && cb.branchId !== activeBranchId) return false;
        if (!q) return true;
        const brName = branchMap.get(cb.branchId)?.name || '';
        return cb.name.toLowerCase().includes(q) || brName.toLowerCase().includes(q);
      })
      .sort((a, b) => a.branchId.localeCompare(b.branchId) || a.name.localeCompare(b.name));
  }, [state.cashboxes, activeBranchId, search, branchMap]);

  const warehousesList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.warehouses
      .filter((wh) => {
        if (activeBranchId !== 'all' && wh.branchId !== activeBranchId) return false;
        if (!q) return true;
        const brName = branchMap.get(wh.branchId)?.name || '';
        return (
          wh.name.toLowerCase().includes(q) ||
          (wh.location || '').toLowerCase().includes(q) ||
          brName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.branchId.localeCompare(b.branchId) || a.name.localeCompare(b.name));
  }, [state.warehouses, activeBranchId, search, branchMap]);

  const usersList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.users.filter((u) => {
      if (!q) return true;
      return u.fullName.toLowerCase().includes(q) || u.username.toLowerCase().includes(q);
    });
  }, [state.users, search]);

  const openNewCashbox = () => {
    setEditingCb(null);
    setCbName('');
    setCbBranchId(workingBranchId || state.branches[0]?.id || '');
    setCbKind('cash');
    setCbCurrency(symbol || 'YER');
    setCbOpening('0');
    setCbPrimary(false);
    setCbAssignedUsers([]);
    setCbModalOpen(true);
  };

  const openEditCashbox = (cb: Cashbox) => {
    setEditingCb(cb);
    setCbName(cb.name);
    setCbBranchId(cb.branchId);
    setCbKind(cb.kind || 'cash');
    setCbCurrency(cb.currency || symbol || 'YER');
    setCbOpening(String(cb.openingBalance ?? 0));
    setCbPrimary(Boolean(cb.isPrimary));
    setCbAssignedUsers(Array.isArray(cb.assignedUserIds) ? [...cb.assignedUserIds] : []);
    setCbModalOpen(true);
  };

  const handleSaveCashbox = (e: React.FormEvent) => {
    e.preventDefault();
    const res = saveCashbox({
      id: editingCb?.id,
      branchId: cbBranchId || workingBranchId,
      name: cbName.trim(),
      kind: cbKind,
      currency: cbCurrency.trim() || symbol,
      openingBalance: Number(cbOpening) || 0,
      balance: editingCb ? editingCb.balance : Number(cbOpening) || 0,
      isPrimary: cbPrimary,
      assignedUserIds: cbAssignedUsers,
    });
    if (!res.ok) {
      pushToast('error', res.error || 'تعذر حفظ الصندوق.');
      return;
    }
    setCbModalOpen(false);
  };

  const openNewWarehouse = () => {
    setEditingWh(null);
    setWhName('');
    setWhBranchId(workingBranchId || state.branches[0]?.id || '');
    setWhLocation('');
    setWhPrimary(false);
    setWhAssignedUsers([]);
    setWhModalOpen(true);
  };

  const openEditWarehouse = (wh: Warehouse) => {
    setEditingWh(wh);
    setWhName(wh.name);
    setWhBranchId(wh.branchId);
    setWhLocation(wh.location || '');
    setWhPrimary(Boolean(wh.isPrimary));
    setWhAssignedUsers(Array.isArray(wh.assignedUserIds) ? [...wh.assignedUserIds] : []);
    setWhModalOpen(true);
  };

  const handleSaveWarehouse = (e: React.FormEvent) => {
    e.preventDefault();
    const res = saveWarehouse({
      id: editingWh?.id,
      branchId: whBranchId || workingBranchId,
      name: whName.trim(),
      location: whLocation.trim(),
      isPrimary: whPrimary,
      assignedUserIds: whAssignedUsers,
    });
    if (!res.ok) {
      pushToast('error', res.error || 'تعذر حفظ المخزن.');
      return;
    }
    setWhModalOpen(false);
  };

  const handleDeleteWarehouse = (wh: Warehouse) => {
    const res = deleteWarehouse(wh.id);
    if (!res.ok) pushToast('error', res.error || 'تعذر حذف المخزن.');
  };

  const toggleId = (arr: string[], id: string) =>
    arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id];

  const getBranchDraft = (brId: string) => {
    const br = branchMap.get(brId);
    return (
      branchDrafts[brId] || {
        defaultCashboxId: br?.defaultCashboxId || '',
        defaultWarehouseId: br?.defaultWarehouseId || '',
      }
    );
  };

  const getUserDraft = (userId: string) => {
    const u = state.users.find((x) => x.id === userId);
    return (
      userDrafts[userId] || {
        allowedCashboxIds: Array.isArray(u?.allowedCashboxIds) ? [...u.allowedCashboxIds] : [],
        allowedWarehouseIds: Array.isArray(u?.allowedWarehouseIds) ? [...u.allowedWarehouseIds] : [],
        defaultCashboxId: u?.defaultCashboxId || '',
        defaultWarehouseId: u?.defaultWarehouseId || '',
      }
    );
  };

  const totalCashBalance = useMemo(
    () => cashboxesList.reduce((sum, c) => sum + (Number(c.balance) || 0), 0),
    [cashboxesList]
  );

  const tabs: Array<{ id: DefTab; label: string; icon: React.ComponentType<{ className?: string }>; count: number }> = [
    { id: 'cashboxes', label: 'الصناديق', icon: Wallet, count: cashboxesList.length },
    { id: 'warehouses', label: 'المخازن', icon: WarehouseIcon, count: warehousesList.length },
    { id: 'branches', label: 'ربط الفروع', icon: Building2, count: visibleBranches.length },
    { id: 'users', label: 'ربط المستخدمين', icon: Users, count: usersList.length },
    { id: 'currencies', label: 'العملات وأسعار الصرف', icon: Banknote, count: state.currencies.length },
  ];

  const currencyChoices = useMemo(() => {
    const list = new Set<string>([symbol || 'YER', 'YER', 'SAR', 'USD']);
    state.currencies?.forEach((c) => {
      if (c.code) list.add(c.code);
    });
    return Array.from(list);
  }, [symbol, state.currencies]);

  return (
    <div className="space-y-4">
      {/* Calm Header Summary Strip */}
      <div className={`grid gap-3 ${compact ? 'grid-cols-2' : 'grid-cols-2 lg:grid-cols-4'}`}>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">إجمالي الصناديق</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
            {cashboxesList.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {formatMoney(totalCashBalance, symbol)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">إجمالي المخازن</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
            {warehousesList.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">مرتبطة بالفروع</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">الفروع المعرفة</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
            {visibleBranches.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">صندوق ومخزن افتراضي لكل فرع</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">المستخدمون</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
            {state.users.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">تحكم كامل بالصناديق والمخازن</p>
        </div>
      </div>

      {/* Tab Bar + Action Row */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5 lg:pb-0">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-semibold whitespace-nowrap transition-colors min-h-[40px] cursor-pointer ${
                  active
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{t.label}</span>
                <span className={`text-xs tabular-nums ${active ? 'text-blue-100' : 'text-slate-400'}`}>
                  ({t.count})
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {tab !== 'branches' && (
            <div className="relative flex-1 lg:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث بالاسم أو الفرع..."
                className="w-full pr-9 pl-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 min-h-[40px]"
              />
            </div>
          )}
          {tab === 'cashboxes' && canManageCashboxes && (
            <button
              type="button"
              onClick={openNewCashbox}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold whitespace-nowrap min-h-[40px] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>صندوق جديد</span>
            </button>
          )}
          {tab === 'warehouses' && canManageWarehouses && (
            <button
              type="button"
              onClick={openNewWarehouse}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold whitespace-nowrap min-h-[40px] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>مخزن جديد</span>
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: CASHBOXES */}
      {tab === 'cashboxes' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {cashboxesList.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              لا توجد صناديق مطابقة. أضف أول صندوق وقم بربطه بالفرع والمستخدمين.
            </div>
          ) : compact ? (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {cashboxesList.map((cb) => {
                const br = branchMap.get(cb.branchId);
                const acc = cb.accountId ? accountMap.get(cb.accountId) : null;
                const assignedCount = cb.assignedUserIds?.length || 0;
                return (
                  <div key={cb.id} className="p-4 flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug break-words">
                          {cb.name}
                          {cb.isPrimary && (
                            <span className="mr-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 whitespace-nowrap">
                              · رئيسي
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                          {br?.name || 'غير محدد'} · {KIND_LABELS[cb.kind || 'cash']}
                          {acc ? ` · حساب ${acc.code}` : ''}
                        </p>
                      </div>
                      <p className="text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap shrink-0">
                        {formatMoney(cb.balance, cb.currency || symbol)}
                      </p>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {assignedCount > 0 ? `مخصص لـ ${assignedCount} مستخدم` : 'متاح لكل مستخدمي الفرع'}
                      </span>
                      {canManageCashboxes && (
                        <button
                          type="button"
                          onClick={() => openEditCashbox(cb)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 min-h-[36px] cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          تعديل وربط
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4">اسم الصندوق</th>
                    <th className="py-3 px-4">الفرع</th>
                    <th className="py-3 px-4">النوع</th>
                    <th className="py-3 px-4">حساب الشجرة</th>
                    <th className="py-3 px-4">المستخدمون المسموح لهم</th>
                    <th className="py-3 px-4">الرصيد الحالي</th>
                    <th className="py-3 px-4 text-left">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {cashboxesList.map((cb) => {
                    const br = branchMap.get(cb.branchId);
                    const acc = cb.accountId ? accountMap.get(cb.accountId) : null;
                    const assignedCount = cb.assignedUserIds?.length || 0;
                    return (
                      <tr key={cb.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-slate-100">
                          {cb.name}
                          {cb.isPrimary && (
                            <span className="mr-2 text-xs font-medium text-blue-700 dark:text-blue-400">
                              (أساسي)
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{br?.name || '—'}</td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{KIND_LABELS[cb.kind || 'cash']}</td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 tabular-nums">
                          {acc ? acc.code : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                          {assignedCount > 0 ? `${assignedCount} مستخدم محدد` : 'جميع مستخدمي الفرع'}
                        </td>
                        <td className="py-2.5 px-4 font-bold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                          {formatMoney(cb.balance, cb.currency || symbol)}
                        </td>
                        <td className="py-2.5 px-4 text-left">
                          {canManageCashboxes && (
                            <button
                              type="button"
                              onClick={() => openEditCashbox(cb)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer whitespace-nowrap"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              تعديل وربط
                            </button>
                          )}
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

      {/* TAB 2: WAREHOUSES */}
      {tab === 'warehouses' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {warehousesList.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              لا توجد مخازن مطابقة. أضف أول مخزن وقم بربطه بالفرع والمستخدمين.
            </div>
          ) : compact ? (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {warehousesList.map((wh) => {
                const br = branchMap.get(wh.branchId);
                const itemCount = state.items.filter((i) => (i.stockByWarehouse[wh.id] || 0) > 0).length;
                const assignedCount = wh.assignedUserIds?.length || 0;
                return (
                  <div key={wh.id} className="p-4 flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug break-words">
                          {wh.name}
                          {wh.isPrimary && (
                            <span className="mr-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 whitespace-nowrap">
                              · رئيسي
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                          {br?.name || 'غير محدد'}
                          {wh.location ? ` · ${wh.location}` : ''}
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap shrink-0">
                        {itemCount} صنف
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {assignedCount > 0 ? `مخصص لـ ${assignedCount} مستخدم` : 'متاح لكل مستخدمي الفرع'}
                      </span>
                      {canManageWarehouses && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditWarehouse(wh)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 min-h-[36px] cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            تعديل
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteWarehouse(wh)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 min-h-[36px] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4">اسم المخزن</th>
                    <th className="py-3 px-4">الفرع</th>
                    <th className="py-3 px-4">الموقع</th>
                    <th className="py-3 px-4">الأصناف المتوفرة</th>
                    <th className="py-3 px-4">المستخدمون المسموح لهم</th>
                    <th className="py-3 px-4 text-left">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {warehousesList.map((wh) => {
                    const br = branchMap.get(wh.branchId);
                    const itemCount = state.items.filter((i) => (i.stockByWarehouse[wh.id] || 0) > 0).length;
                    const assignedCount = wh.assignedUserIds?.length || 0;
                    return (
                      <tr key={wh.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-slate-100">
                          {wh.name}
                          {wh.isPrimary && (
                            <span className="mr-2 text-xs font-medium text-blue-700 dark:text-blue-400">
                              (أساسي)
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{br?.name || '—'}</td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{wh.location || '—'}</td>
                        <td className="py-2.5 px-4 font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                          {itemCount}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                          {assignedCount > 0 ? `${assignedCount} مستخدم محدد` : 'جميع مستخدمي الفرع'}
                        </td>
                        <td className="py-2.5 px-4 text-left">
                          {canManageWarehouses && (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditWarehouse(wh)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer whitespace-nowrap"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                تعديل وربط
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteWarehouse(wh)}
                                className="inline-flex items-center gap-1 p-1.5 rounded-lg text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                title="حذف المخزن"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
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

      {/* TAB 3: BRANCH DEFAULTS */}
      {tab === 'branches' && (
        <div className="grid gap-3 md:grid-cols-2">
          {visibleBranches.map((br) => {
            const brCbs = state.cashboxes.filter((c) => c.branchId === br.id);
            const brWhs = state.warehouses.filter((w) => w.branchId === br.id);
            const draft = getBranchDraft(br.id);
            return (
              <div
                key={br.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{br.name}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      رمز الفرع: {br.code} · {br.city || '—'}
                    </p>
                  </div>
                  <Link2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      الصندوق الافتراضي
                    </span>
                    <select
                      value={draft.defaultCashboxId}
                      onChange={(e) =>
                        setBranchDrafts((prev) => ({
                          ...prev,
                          [br.id]: { ...draft, defaultCashboxId: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 min-h-[40px]"
                    >
                      <option value="">تلقائي (الأساسي)</option>
                      {brCbs.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      المخزن الافتراضي
                    </span>
                    <select
                      value={draft.defaultWarehouseId}
                      onChange={(e) =>
                        setBranchDrafts((prev) => ({
                          ...prev,
                          [br.id]: { ...draft, defaultWarehouseId: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 min-h-[40px]"
                    >
                      <option value="">تلقائي (الأساسي)</option>
                      {brWhs.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {canManageCashboxes && (
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        const res = setBranchDefaults(br.id, {
                          defaultCashboxId: draft.defaultCashboxId || undefined,
                          defaultWarehouseId: draft.defaultWarehouseId || undefined,
                        });
                        if (!res.ok) pushToast('error', res.error || 'تعذر حفظ الربط.');
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold min-h-[38px] cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      حفظ افتراضيات الفرع
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 4: USER RESOURCE LINKING */}
      {tab === 'users' && (
        <div className="space-y-3">
          {!isAdmin && (
            <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-3 text-xs text-amber-800 dark:text-amber-300">
              عرض الصلاحيات فقط — تعديل ربط المستخدمين بالصناديق والمخازن متاح للمدير العام.
            </div>
          )}
          <div className="grid gap-3 lg:grid-cols-2">
            {usersList.map((u) => {
              const br = branchMap.get(u.branchId);
              const draft = getUserDraft(u.id);
              const uCashboxes = state.cashboxes;
              const uWarehouses = state.warehouses;
              const isUserAdmin = u.role === 'admin';
              return (
                <div
                  key={u.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{u.fullName}</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {ROLE_LABELS[u.role] || u.role} · {br?.name || 'كل الفروع'} · @{u.username}
                      </p>
                    </div>
                    {isUserAdmin && (
                      <span className="text-xs font-medium text-blue-700 dark:text-blue-400 whitespace-nowrap">
                        صلاحية كاملة
                      </span>
                    )}
                  </div>

                  {isUserAdmin ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      المدير العام يصل تلقائياً إلى جميع الصناديق والمخازن في كافة الفروع.
                    </p>
                  ) : (
                    <>
                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          الصناديق المسموح بها (اتركها فارغة = الكل)
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {uCashboxes.map((cb) => {
                            const checked = draft.allowedCashboxIds.includes(cb.id);
                            return (
                              <label
                                key={cb.id}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border cursor-pointer min-h-[34px] ${
                                  checked
                                    ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-300 dark:border-blue-700 text-blue-800 dark:text-blue-200 font-semibold'
                                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  disabled={!isAdmin}
                                  checked={checked}
                                  onChange={() =>
                                    setUserDrafts((prev) => ({
                                      ...prev,
                                      [u.id]: {
                                        ...draft,
                                        allowedCashboxIds: toggleId(draft.allowedCashboxIds, cb.id),
                                      },
                                    }))
                                  }
                                  className="accent-blue-700"
                                />
                                <span>{cb.name}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          المخازن المسموح بها (اتركها فارغة = الكل)
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {uWarehouses.map((wh) => {
                            const checked = draft.allowedWarehouseIds.includes(wh.id);
                            return (
                              <label
                                key={wh.id}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border cursor-pointer min-h-[34px] ${
                                  checked
                                    ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-300 dark:border-blue-700 text-blue-800 dark:text-blue-200 font-semibold'
                                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  disabled={!isAdmin}
                                  checked={checked}
                                  onChange={() =>
                                    setUserDrafts((prev) => ({
                                      ...prev,
                                      [u.id]: {
                                        ...draft,
                                        allowedWarehouseIds: toggleId(draft.allowedWarehouseIds, wh.id),
                                      },
                                    }))
                                  }
                                  className="accent-blue-700"
                                />
                                <span>{wh.name}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>

                      <div className="grid gap-2 sm:grid-cols-2 pt-1">
                        <label className="block space-y-1">
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            الصندوق الافتراضي للمستخدم
                          </span>
                          <select
                            disabled={!isAdmin}
                            value={draft.defaultCashboxId}
                            onChange={(e) =>
                              setUserDrafts((prev) => ({
                                ...prev,
                                [u.id]: { ...draft, defaultCashboxId: e.target.value },
                              }))
                            }
                            className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 min-h-[36px]"
                          >
                            <option value="">حسب افتراضي الفرع</option>
                            {uCashboxes.map((cb) => (
                              <option key={cb.id} value={cb.id}>
                                {cb.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            المخزن الافتراضي للمستخدم
                          </span>
                          <select
                            disabled={!isAdmin}
                            value={draft.defaultWarehouseId}
                            onChange={(e) =>
                              setUserDrafts((prev) => ({
                                ...prev,
                                [u.id]: { ...draft, defaultWarehouseId: e.target.value },
                              }))
                            }
                            className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 min-h-[36px]"
                          >
                            <option value="">حسب افتراضي الفرع</option>
                            {uWarehouses.map((wh) => (
                              <option key={wh.id} value={wh.id}>
                                {wh.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      {isAdmin && (
                        <div className="flex justify-end pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              const res = updateUserResourceLinks(u.id, draft);
                              if (!res.ok) pushToast('error', res.error || 'تعذر حفظ الربط.');
                            }}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold min-h-[38px] cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            حفظ ربط المستخدم
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* CURRENCIES DEFINITIONS TAB */}
      {tab === 'currencies' && (
        <div
          data-testid="definitions-currencies-panel"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
        >
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">
                تعريف العملات وأسعار الصرف
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                أضف العملات الأجنبية وحدّد سعر صرف كل عملة مقابل العملة الأساسية للنظام (تُستخدم فوراً في الفواتير والسندات والتقارير).
              </p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const code = curCode.trim().toUpperCase();
                const name = curName.trim();
                const sym = curSymbol.trim() || code;
                const rate = Number(curRate);
                if (!code || !name || !Number.isFinite(rate) || rate <= 0) {
                  pushToast('error', 'أدخل رمز العملة واسمها وسعر صرف موجب صحيح.');
                  return;
                }
                const res = saveCurrency({
                  code,
                  name,
                  symbol: sym,
                  rateToBase: curIsBase ? 1 : rate,
                  isBase: curIsBase,
                });
                if (res.ok) {
                  pushToast('success', `تم حفظ العملة (${code}) بنجاح.`);
                  setCurCode('');
                  setCurName('');
                  setCurSymbol('');
                  setCurRate('1');
                  setCurIsBase(false);
                } else {
                  pushToast('error', res.error || 'تعذر حفظ العملة.');
                }
              }}
              className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end"
            >
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  رمز العملة
                </label>
                <input
                  type="text"
                  dir="ltr"
                  placeholder="USD"
                  value={curCode}
                  onChange={(e) => setCurCode(e.target.value.toUpperCase())}
                  className="w-full h-9 px-2.5 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="col-span-1 sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  اسم العملة
                </label>
                <input
                  type="text"
                  placeholder="دولار أمريكي"
                  value={curName}
                  onChange={(e) => setCurName(e.target.value)}
                  className="w-full h-9 px-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  الاختصار
                </label>
                <input
                  type="text"
                  placeholder="$"
                  value={curSymbol}
                  onChange={(e) => setCurSymbol(e.target.value)}
                  className="w-full h-9 px-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  سعر الصرف
                </label>
                <input
                  type="number"
                  min="0.0001"
                  step="any"
                  dir="ltr"
                  disabled={curIsBase}
                  value={curIsBase ? '1' : curRate}
                  onChange={(e) => setCurRate(e.target.value)}
                  className="w-full h-9 px-2.5 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg disabled:opacity-60"
                />
              </div>
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-[#0c2747] hover:bg-[#1b59a3] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة / تحديث</span>
              </button>
              <label className="col-span-2 sm:col-span-6 inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={curIsBase}
                  onChange={(e) => setCurIsBase(e.target.checked)}
                  className="accent-blue-700"
                />
                <span>تعيين كعملة أساسية للنظام (سعر الصرف = 1)</span>
              </label>
            </form>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 text-right font-bold">الرمز</th>
                  <th className="py-2.5 px-4 text-right font-bold">اسم العملة</th>
                  <th className="py-2.5 px-4 text-center font-bold">الاختصار</th>
                  <th className="py-2.5 px-4 text-left font-bold">سعر الصرف مقابل الأساسية</th>
                  <th className="py-2.5 px-4 text-center font-bold">الحالة</th>
                  <th className="py-2.5 px-4 text-center font-bold">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {state.currencies.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      لا توجد عملات مضافة بعد — أضف العملة الأساسية والعملات الأجنبية من النموذج أعلاه.
                    </td>
                  </tr>
                ) : (
                  state.currencies
                    .filter((c) => {
                      const q = search.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        c.code.toLowerCase().includes(q) ||
                        c.name.toLowerCase().includes(q) ||
                        c.symbol.toLowerCase().includes(q)
                      );
                    })
                    .map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-4 font-mono font-bold text-slate-900 dark:text-slate-100">
                          {c.code}
                        </td>
                        <td className="py-2.5 px-4 font-semibold text-slate-800 dark:text-slate-200">
                          {c.name}
                        </td>
                        <td className="py-2.5 px-4 text-center font-bold">{c.symbol}</td>
                        <td className="py-2.5 px-4 text-left">
                          {c.isBase ? (
                            <span className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                              1.00 (أساسية)
                            </span>
                          ) : (
                            <input
                              type="number"
                              min="0.0001"
                              step="any"
                              dir="ltr"
                              defaultValue={c.rateToBase}
                              onBlur={(e) => {
                                const next = Number(e.target.value);
                                if (Number.isFinite(next) && next > 0 && next !== c.rateToBase) {
                                  const r = saveCurrency({ ...c, rateToBase: next });
                                  if (r.ok) pushToast('success', `تم تحديث سعر صرف ${c.code} إلى ${next}.`);
                                }
                              }}
                              className="w-28 h-8 px-2 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                            />
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-center text-xs font-semibold">
                          {c.isBase ? (
                            <span className="text-emerald-700 dark:text-emerald-400">عملة أساسية</span>
                          ) : (
                            <span className="text-slate-500 dark:text-slate-400">عملة أجنبية</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          {!c.isBase && (
                            <button
                              type="button"
                              onClick={() => {
                                const res = deleteCurrency(c.id);
                                if (res.ok) pushToast('success', `تم حذف العملة (${c.code}).`);
                                else pushToast('error', res.error || 'لا يمكن حذف العملة.');
                              }}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                              title="حذف العملة"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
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

      {/* CASHBOX MODAL */}
      {cbModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSaveCashbox}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[90vh] overflow-y-auto p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {editingCb ? 'تعديل الصندوق وربطه' : 'إضافة صندوق جديد'}
              </h3>
              <button
                type="button"
                onClick={() => setCbModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">اسم الصندوق</span>
                <input
                  required
                  type="text"
                  value={cbName}
                  onChange={(e) => setCbName(e.target.value)}
                  placeholder="مثال: صندوق المبيعات الرئيسية"
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 min-h-[42px]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">الفرع</span>
                <select
                  value={cbBranchId}
                  onChange={(e) => setCbBranchId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 min-h-[42px]"
                >
                  {state.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">النوع</span>
                <select
                  value={cbKind}
                  onChange={(e) => setCbKind(e.target.value as 'cash' | 'bank' | 'wallet')}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 min-h-[42px]"
                >
                  <option value="cash">نقدي</option>
                  <option value="bank">بنكي</option>
                  <option value="wallet">محفظة إلكترونية</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">العملة</span>
                <select
                  value={cbCurrency}
                  onChange={(e) => setCbCurrency(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 min-h-[42px]"
                >
                  {currencyChoices.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">الرصيد الافتتاحي</span>
                <input
                  type="number"
                  step="any"
                  value={cbOpening}
                  onChange={(e) => setCbOpening(e.target.value)}
                  disabled={Boolean(editingCb)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 tabular-nums min-h-[42px] disabled:opacity-60"
                />
              </label>
            </div>

            <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={cbPrimary}
                onChange={(e) => setCbPrimary(e.target.checked)}
                className="accent-blue-700 w-4 h-4"
              />
              <span>تعيين كصندوق رئيسي للفرع</span>
            </label>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                المستخدمون المسموح لهم (اترك الكل غير محدد ليظهر لجميع مستخدمي الفرع)
              </p>
              <div className="flex flex-wrap gap-2">
                {state.users
                  .filter((u) => u.role !== 'admin')
                  .map((u) => {
                    const checked = cbAssignedUsers.includes(u.id);
                    return (
                      <label
                        key={u.id}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border cursor-pointer min-h-[36px] ${
                          checked
                            ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-300 dark:border-blue-700 text-blue-800 dark:text-blue-200 font-semibold'
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => setCbAssignedUsers(toggleId(cbAssignedUsers, u.id))}
                          className="accent-blue-700"
                        />
                        <span>{u.fullName}</span>
                      </label>
                    );
                  })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setCbModalOpen(false)}
                className="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[42px] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold min-h-[42px] cursor-pointer"
              >
                حفظ الصندوق
              </button>
            </div>
          </form>
        </div>
      )}

      {/* WAREHOUSE MODAL */}
      {whModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSaveWarehouse}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[90vh] overflow-y-auto p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {editingWh ? 'تعديل المخزن وربطه' : 'إضافة مخزن جديد'}
              </h3>
              <button
                type="button"
                onClick={() => setWhModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">اسم المخزن</span>
                <input
                  required
                  type="text"
                  value={whName}
                  onChange={(e) => setWhName(e.target.value)}
                  placeholder="مثال: المخزن الرئيسي"
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 min-h-[42px]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">الفرع</span>
                <select
                  value={whBranchId}
                  onChange={(e) => setWhBranchId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 min-h-[42px]"
                >
                  {state.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">الموقع / العنوان</span>
                <input
                  type="text"
                  value={whLocation}
                  onChange={(e) => setWhLocation(e.target.value)}
                  placeholder="مثال: الدور الأرضي"
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 min-h-[42px]"
                />
              </label>
            </div>

            <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={whPrimary}
                onChange={(e) => setWhPrimary(e.target.checked)}
                className="accent-blue-700 w-4 h-4"
              />
              <span>تعيين كمخزن رئيسي للفرع</span>
            </label>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                المستخدمون المسموح لهم (اترك الكل غير محدد ليظهر لجميع مستخدمي الفرع)
              </p>
              <div className="flex flex-wrap gap-2">
                {state.users
                  .filter((u) => u.role !== 'admin')
                  .map((u) => {
                    const checked = whAssignedUsers.includes(u.id);
                    return (
                      <label
                        key={u.id}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border cursor-pointer min-h-[36px] ${
                          checked
                            ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-300 dark:border-blue-700 text-blue-800 dark:text-blue-200 font-semibold'
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => setWhAssignedUsers(toggleId(whAssignedUsers, u.id))}
                          className="accent-blue-700"
                        />
                        <span>{u.fullName}</span>
                      </label>
                    );
                  })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setWhModalOpen(false)}
                className="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[42px] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold min-h-[42px] cursor-pointer"
              >
                حفظ المخزن
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
