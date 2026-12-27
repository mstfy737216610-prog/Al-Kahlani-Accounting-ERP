import React, { useMemo, useState } from 'react';
import { Phone, Plus, Search, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatMoney } from '../utils/rules';

export function MobilePartiesView() {
  const { state, activeBranchId, workingBranchId, saveCustomer, saveSupplier, pushToast } = useStore();
  const [tab, setTab] = useState<'customers' | 'suppliers'>('customers');
  const [query, setQuery] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');

  const symbol = state.settings.currencySymbol;

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const source = tab === 'customers' ? state.customers : state.suppliers;
    return source
      .filter((p) => {
        if (activeBranchId !== 'all' && p.branchId !== activeBranchId) return false;
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          (p.phone || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 80);
  }, [tab, state.customers, state.suppliers, activeBranchId, query]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (tab === 'customers') {
      const defaultRegionId = state.regions.find((r) => r.branchId === workingBranchId)?.id || state.regions[0]?.id || 'reg-main';
      const defaultGroupId = state.customerGroups.find((g) => g.branchId === workingBranchId)?.id || state.customerGroups[0]?.id || 'grp-main';
      const res = saveCustomer({
        code: `C-${String(state.customers.length + 1).padStart(4, '0')}`,
        name: name.trim(),
        phone: phone.trim(),
        regionId: defaultRegionId,
        groupId: defaultGroupId,
        openingBalance: 0,
        balance: 0,
        lastPaymentDate: null,
        notes: address.trim() || undefined,
      });
      if (!res.ok) {
        pushToast('error', res.error || 'تعذر حفظ العميل.');
        return;
      }
    } else {
      const res = saveSupplier({
        code: `S-${String(state.suppliers.length + 1).padStart(4, '0')}`,
        name: name.trim(),
        phone: phone.trim(),
        city: address.trim() || 'غير محدد',
        openingBalance: 0,
        balance: 0,
      });
      if (!res.ok) {
        pushToast('error', res.error || 'تعذر حفظ المورد.');
        return;
      }
    }
    setName('');
    setPhone('');
    setAddress('');
    setAddOpen(false);
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-1">
        <button
          type="button"
          onClick={() => setTab('customers')}
          className={`h-10 rounded-lg text-xs font-bold cursor-pointer ${
            tab === 'customers' ? 'bg-blue-700 text-white' : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          العملاء
        </button>
        <button
          type="button"
          onClick={() => setTab('suppliers')}
          className={`h-10 rounded-lg text-xs font-bold cursor-pointer ${
            tab === 'suppliers' ? 'bg-blue-700 text-white' : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          الموردون
        </button>
      </div>

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tab === 'customers' ? 'ابحث عن عميل...' : 'ابحث عن مورد...'}
            className="w-full pr-9 pl-3 h-11 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl"
          />
        </div>
        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="h-11 px-3.5 rounded-xl bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          إضافة
        </button>
      </div>

      {list.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center text-xs text-slate-500">
          لا توجد سجلات مطابقة.
        </div>
      ) : (
        <div className="space-y-2">
          {list.map((p) => (
            <div
              key={p.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  {p.name}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 flex items-center gap-1">
                  {p.phone ? (
                    <>
                      <Phone className="w-3 h-3" />
                      {p.phone}
                    </>
                  ) : (
                    'بدون هاتف'
                  )}
                </p>
              </div>
              <div className="text-left shrink-0">
                <p
                  className={`text-xs font-bold tabular-nums whitespace-nowrap ${
                    (p.balance || 0) > 0
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {formatMoney(p.balance || 0, symbol)}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      {addOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-end">
          <form
            onSubmit={handleSave}
            className="w-full bg-white dark:bg-slate-900 rounded-t-2xl border-t border-slate-200 dark:border-slate-800 p-4 space-y-3"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <p className="text-sm font-bold">
                {tab === 'customers' ? 'إضافة عميل جديد' : 'إضافة مورد جديد'}
              </p>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="w-9 h-9 inline-flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <input
              required
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="الاسم الكامل"
              className="w-full h-11 px-3 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="رقم الهاتف"
              className="w-full h-11 px-3 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg tabular-nums"
            />
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="العنوان (اختياري)"
              className="w-full h-11 px-3 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
            <button
              type="submit"
              className="w-full h-12 rounded-xl bg-blue-700 text-white text-sm font-bold cursor-pointer"
            >
              حفظ {tab === 'customers' ? 'العميل' : 'المورد'}
            </button>
            <p className="hidden">{workingBranchId}</p>
          </form>
        </div>
      )}
    </div>
  );
}
