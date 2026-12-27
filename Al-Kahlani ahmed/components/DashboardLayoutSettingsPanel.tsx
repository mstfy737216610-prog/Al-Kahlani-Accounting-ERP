import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronsUp,
  Eye,
  Lock,
  Pin,
  Plus,
  RotateCcw,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type {
  CustomDashboardButton,
  NavSection,
  UserDashboardLayout,
  UserRole,
} from '../types/accounting';
import {
  ALL_DASHBOARD_SECTIONS,
  DEFAULT_DESKTOP_PINNED_SECTIONS,
  canUserAccessNavSection,
  getDashboardSectionMeta,
  makeVirtualRoleUser,
  moveItemInOrder,
  resolveUserDashboardLayout,
  toggleSectionInOrder,
} from '../utils/dashboardLayout';
import { hasPermission } from '../utils/erpHelpers';

const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'مدير النظام',
  branch_manager: 'مدير فرع',
  trusted: 'مستخدم موثوق',
  junior: 'مستخدم / بائع',
};

const COLOR_STYLES: Record<
  NonNullable<CustomDashboardButton['color']>,
  { label: string; cls: string }
> = {
  navy: {
    label: 'كحلي',
    cls: 'border-brand-300 bg-brand-50 text-brand-900 dark:border-sky-800 dark:bg-slate-800 dark:text-sky-200',
  },
  emerald: {
    label: 'زمردي',
    cls: 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200',
  },
  blue: {
    label: 'أزرق',
    cls: 'border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-800 dark:bg-sky-950/30 dark:text-sky-200',
  },
  amber: {
    label: 'كهرماني',
    cls: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200',
  },
  rose: {
    label: 'قرمزي',
    cls: 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-200',
  },
  slate: {
    label: 'رمادي',
    cls: 'border-slate-300 bg-slate-100 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100',
  },
};

export function DashboardLayoutSettingsPanel() {
  const { state, currentUser, updateSettings, pushToast } = useStore();
  const canManageAll =
    currentUser?.role === 'admin' || hasPermission(currentUser, 'canManageSettings');

  const [targetKey, setTargetKey] = useState<string>(() =>
    currentUser ? `user:${currentUser.id}` : 'role:admin'
  );
  const [newLabel, setNewLabel] = useState('');
  const [newNav, setNewNav] = useState<NavSection>('reports');
  const [newTab, setNewTab] = useState<string>('');
  const [newColor, setNewColor] = useState<NonNullable<CustomDashboardButton['color']>>('navy');

  const resolvedTarget = useMemo(() => {
    if (!currentUser) return null;
    if (!canManageAll) {
      return {
        kind: 'user' as const,
        userId: currentUser.id,
        role: currentUser.role,
        label: currentUser.fullName,
        virtualUser: currentUser,
      };
    }
    if (targetKey.startsWith('role:')) {
      const role = targetKey.slice(5) as UserRole;
      return {
        kind: 'role' as const,
        role,
        label: `قالب دور: ${ROLE_LABELS[role] || role}`,
        virtualUser: { id: '', ...makeVirtualRoleUser(role) },
      };
    }
    const uid = targetKey.startsWith('user:') ? targetKey.slice(5) : currentUser.id;
    const found = state.users.find((u) => u.id === uid) || currentUser;
    return {
      kind: 'user' as const,
      userId: found.id,
      role: found.role,
      label: found.fullName,
      virtualUser: found,
    };
  }, [canManageAll, currentUser, state.users, targetKey]);

  const effectiveLayout = useMemo(() => {
    if (!resolvedTarget) {
      return { pinnedSections: [] as NavSection[], customButtons: [] as CustomDashboardButton[], source: 'default' as const };
    }
    if (resolvedTarget.kind === 'role') {
      const roleLayout = state.settings.defaultRoleDashboardLayouts?.[resolvedTarget.role];
      const allowedDefaults = DEFAULT_DESKTOP_PINNED_SECTIONS.filter((id) =>
        canUserAccessNavSection(resolvedTarget.virtualUser, id)
      );
      const pinned =
        roleLayout && roleLayout.pinnedSections.length > 0
          ? roleLayout.pinnedSections.filter((id) => canUserAccessNavSection(resolvedTarget.virtualUser, id))
          : allowedDefaults;
      const custom = (roleLayout?.customButtons ?? state.settings.customDashboardButtons ?? []).filter((b) =>
        canUserAccessNavSection(resolvedTarget.virtualUser, b.nav)
      );
      return {
        pinnedSections: pinned,
        customButtons: custom,
        source: roleLayout ? ('role' as const) : ('default' as const),
      };
    }
    return resolveUserDashboardLayout(state.settings, resolvedTarget.virtualUser, 'desktop');
  }, [resolvedTarget, state.settings]);

  const permittedSections = useMemo(() => {
    if (!resolvedTarget) return [];
    return ALL_DASHBOARD_SECTIONS.filter((s) =>
      canUserAccessNavSection(resolvedTarget.virtualUser, s.id)
    );
  }, [resolvedTarget]);

  const lockedSections = useMemo(() => {
    if (!resolvedTarget) return [];
    return ALL_DASHBOARD_SECTIONS.filter(
      (s) => !canUserAccessNavSection(resolvedTarget.virtualUser, s.id)
    );
  }, [resolvedTarget]);

  const groupedUnpinned = useMemo(() => {
    const pinnedSet = new Set(effectiveLayout.pinnedSections);
    const map = new Map<string, typeof permittedSections>();
    for (const sec of permittedSections) {
      if (pinnedSet.has(sec.id)) continue;
      const list = map.get(sec.group) || [];
      list.push(sec);
      map.set(sec.group, list);
    }
    return Array.from(map.entries());
  }, [effectiveLayout.pinnedSections, permittedSections]);

  if (!currentUser || !resolvedTarget) return null;

  const saveLayout = (nextPinned: NavSection[], nextCustom: CustomDashboardButton[]) => {
    const payload: UserDashboardLayout = {
      pinnedSections: nextPinned,
      customButtons: nextCustom,
      updatedAt: new Date().toISOString(),
    };
    if (resolvedTarget.kind === 'role') {
      updateSettings({
        defaultRoleDashboardLayouts: {
          ...(state.settings.defaultRoleDashboardLayouts || {}),
          [resolvedTarget.role]: payload,
        },
      });
    } else {
      updateSettings({
        userDashboardLayouts: {
          ...(state.settings.userDashboardLayouts || {}),
          [resolvedTarget.userId]: payload,
        },
      });
    }
  };

  const handleTogglePin = (id: NavSection) => {
    const next = toggleSectionInOrder(effectiveLayout.pinnedSections, id);
    if (next.length === 0) {
      pushToast('info', 'يجب إبقاء قسم واحد على الأقل مثبّتاً في الواجهة الرئيسية.');
      return;
    }
    saveLayout(next, effectiveLayout.customButtons);
  };

  const handleMoveSection = (index: number, direction: 'up' | 'down' | 'top') => {
    const next = moveItemInOrder(effectiveLayout.pinnedSections, index, direction);
    saveLayout(next, effectiveLayout.customButtons);
  };

  const handleAddCustomButton = () => {
    const label = newLabel.trim();
    if (!label) {
      pushToast('error', 'أدخل اسم زر الاختصار أو التبويب المخصص.');
      return;
    }
    if (!canUserAccessNavSection(resolvedTarget.virtualUser, newNav)) {
      pushToast('error', 'هذا المستخدم لا يملك صلاحية فتح القسم المختار.');
      return;
    }
    const nextBtn: CustomDashboardButton = {
      id: `cb-${Date.now().toString(36)}`,
      label,
      nav: newNav,
      ...(newTab ? { tab: newTab } : {}),
      color: newColor,
    };
    saveLayout(effectiveLayout.pinnedSections, [...effectiveLayout.customButtons, nextBtn]);
    setNewLabel('');
    setNewTab('');
    pushToast('success', `تم تثبيت «${label}» في الواجهة الرئيسية.`);
  };

  const handleMoveCustomButton = (index: number, direction: 'up' | 'down') => {
    const next = moveItemInOrder(effectiveLayout.customButtons, index, direction);
    saveLayout(effectiveLayout.pinnedSections, next);
  };

  const handleDeleteCustomButton = (id: string) => {
    saveLayout(
      effectiveLayout.pinnedSections,
      effectiveLayout.customButtons.filter((b) => b.id !== id)
    );
  };

  const handleResetTarget = () => {
    if (resolvedTarget.kind === 'role') {
      const nextMap = { ...(state.settings.defaultRoleDashboardLayouts || {}) };
      delete nextMap[resolvedTarget.role];
      updateSettings({ defaultRoleDashboardLayouts: nextMap });
    } else {
      const nextMap = { ...(state.settings.userDashboardLayouts || {}) };
      delete nextMap[resolvedTarget.userId];
      updateSettings({ userDashboardLayouts: nextMap });
    }
    pushToast('info', 'تمت استعادة الترتيب الافتراضي للأقسام.');
  };

  const handleApplyRoleToAllUsers = () => {
    if (resolvedTarget.kind !== 'role' || !canManageAll) return;
    const roleUsers = state.users.filter((u) => u.role === resolvedTarget.role);
    const nextUserLayouts = { ...(state.settings.userDashboardLayouts || {}) };
    for (const u of roleUsers) {
      delete nextUserLayouts[u.id];
    }
    saveLayout(effectiveLayout.pinnedSections, effectiveLayout.customButtons);
    updateSettings({
      userDashboardLayouts: nextUserLayouts,
      defaultRoleDashboardLayouts: {
        ...(state.settings.defaultRoleDashboardLayouts || {}),
        [resolvedTarget.role]: {
          pinnedSections: effectiveLayout.pinnedSections,
          customButtons: effectiveLayout.customButtons,
          updatedAt: new Date().toISOString(),
        },
      },
    });
    pushToast(
      'success',
      `تم تعميم الترتيب على قالب «${ROLE_LABELS[resolvedTarget.role]}» (${roleUsers.length} مستخدم).`
    );
  };

  const selectedNavMeta = getDashboardSectionMeta(
    canUserAccessNavSection(resolvedTarget.virtualUser, newNav)
      ? newNav
      : permittedSections[0]?.id || 'settings'
  );

  const sourceBadge =
    effectiveLayout.source === 'user'
      ? 'تخصيص خاص بالمستخدم'
      : effectiveLayout.source === 'role'
        ? 'من قالب الدور الوظيفي'
        : effectiveLayout.source === 'legacy'
          ? 'تخصيص سابق عام'
          : 'الترتيب الافتراضي';

  return (
    <div className="space-y-4 max-w-5xl" data-testid="dashboard-layout-settings-panel">
      {/* Header & User / Role Selector */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-display font-bold flex items-center gap-2 text-slate-900 dark:text-slate-100">
              <Pin className="w-4 h-4 text-brand-600 dark:text-sky-400" />
              <span>تثبيت وترتيب الأقسام والتبويبات في الواجهة الرئيسية</span>
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              يُطبَّق نفس الترتيب مباشرةً على شاشة الحاسوب والهاتف المحمول، مع إخفاء أي قسم لا يملك المستخدم صلاحية فتحه تلقائياً.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
              {sourceBadge}
            </span>
            <button
              type="button"
              onClick={handleResetTarget}
              className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>استعادة الافتراضي</span>
            </button>
          </div>
        </div>

        {canManageAll ? (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
              <label className="font-bold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5 shrink-0">
                {resolvedTarget.kind === 'role' ? (
                  <Users className="w-4 h-4 text-brand-600 dark:text-sky-400" />
                ) : (
                  <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                )}
                <span>تخصيص لـ:</span>
              </label>
              <select
                data-testid="dashboard-layout-target-select"
                value={targetKey}
                onChange={(e) => setTargetKey(e.target.value)}
                className="flex-1 min-w-[200px] max-w-md h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-semibold"
              >
                <optgroup label="مستخدمو النظام">
                  {state.users.map((u) => {
                    const br = state.branches.find((b) => b.id === u.branchId)?.name;
                    return (
                      <option key={u.id} value={`user:${u.id}`}>
                        {u.fullName} — {ROLE_LABELS[u.role] || u.role}
                        {br ? ` (${br})` : ''}
                      </option>
                    );
                  })}
                </optgroup>
                <optgroup label="قوالب الأدوار الافتراضية">
                  {(['admin', 'branch_manager', 'trusted', 'junior'] as UserRole[]).map((role) => (
                    <option key={role} value={`role:${role}`}>
                      قالب دور: {ROLE_LABELS[role]}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>
            {resolvedTarget.kind === 'role' && (
              <button
                type="button"
                onClick={handleApplyRoleToAllUsers}
                className="h-9 px-3 rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-bold text-[11px] cursor-pointer"
              >
                تعميم القالب على جميع مستخدمي هذا الدور
              </button>
            )}
          </div>
        ) : (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-emerald-600" />
            <span>أنت تقوم الآن بتخصيص ترتيب الأقسام المثبّتة لحسابك: {currentUser.fullName}</span>
          </div>
        )}

        {/* Live Preview Strip */}
        <div className="p-3 rounded-xl bg-brand-50/40 dark:bg-slate-950 border border-brand-200/70 dark:border-slate-800 space-y-2">
          <div className="text-[11px] font-bold text-brand-900 dark:text-slate-200 flex items-center gap-1.5">
            <Eye className="w-3.5 h-3.5 text-brand-600 dark:text-sky-400" />
            <span>معاينة الترتيب الفعلي في الرئيسية ({effectiveLayout.pinnedSections.length + effectiveLayout.customButtons.length} عنصر):</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {effectiveLayout.pinnedSections.map((id, idx) => {
              const meta = getDashboardSectionMeta(id);
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-800 dark:text-slate-200"
                >
                  <span className="font-mono text-[10px] font-bold text-brand-700 dark:text-sky-400">
                    {idx + 1}
                  </span>
                  <span>{meta?.shortLabel || id}</span>
                </span>
              );
            })}
            {effectiveLayout.customButtons.map((cb) => (
              <span
                key={cb.id}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                  COLOR_STYLES[cb.color || 'navy'].cls
                }`}
              >
                <span>★</span>
                <span>{cb.label}</span>
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Main 2-Column Ordering & Available Sections */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Column 1: Pinned & Ordered List */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
              الأقسام المُثبّتة بالترتيب ({effectiveLayout.pinnedSections.length})
            </span>
            <span className="text-[10.5px] text-slate-500">الأول يظهر أولاً بالرئيسية</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[460px] overflow-y-auto">
            {effectiveLayout.pinnedSections.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                لا توجد أقسام مثبّتة حالياً. اختر من القائمة المجاورة.
              </p>
            ) : (
              effectiveLayout.pinnedSections.map((id, idx) => {
                const meta = getDashboardSectionMeta(id);
                return (
                  <div
                    key={id}
                    data-testid={`pinned-order-row-${id}`}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-6 h-6 rounded-md bg-brand-50 dark:bg-slate-800 border border-brand-200 dark:border-slate-700 flex items-center justify-center font-mono text-[11px] font-bold text-brand-700 dark:text-sky-300 shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                          {meta?.label || id}
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                          {meta?.group}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveSection(idx, 'top')}
                        title="نقل للمقدمة"
                        aria-label={`نقل ${meta?.label || id} للمقدمة`}
                        className="w-7 h-7 rounded-md border border-slate-200 dark:border-slate-700 flex items-center justify-center disabled:opacity-30 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <ChevronsUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveSection(idx, 'up')}
                        title="تحريك للأعلى"
                        aria-label={`تحريك ${meta?.label || id} للأعلى`}
                        className="w-7 h-7 rounded-md border border-slate-200 dark:border-slate-700 flex items-center justify-center disabled:opacity-30 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === effectiveLayout.pinnedSections.length - 1}
                        onClick={() => handleMoveSection(idx, 'down')}
                        title="تحريك للأسفل"
                        aria-label={`تحريك ${meta?.label || id} للأسفل`}
                        className="w-7 h-7 rounded-md border border-slate-200 dark:border-slate-700 flex items-center justify-center disabled:opacity-30 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTogglePin(id)}
                        title="إلغاء التثبيت"
                        aria-label={`إلغاء تثبيت ${meta?.label || id}`}
                        className="h-7 px-2 rounded-md border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-[10.5px] font-bold hover:bg-rose-100 cursor-pointer"
                      >
                        إزالة
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Column 2: Available Unpinned + Locked by Permission */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
              أقسام متاحة للتثبيت ({permittedSections.length - effectiveLayout.pinnedSections.length})
            </span>
            <button
              type="button"
              onClick={() =>
                saveLayout(
                  permittedSections.map((s) => s.id),
                  effectiveLayout.customButtons
                )
              }
              className="text-[11px] font-bold text-brand-600 dark:text-sky-400 hover:underline cursor-pointer"
            >
              تثبيت الكل المتاح
            </button>
          </div>
          <div className="p-3 space-y-3 max-h-[460px] overflow-y-auto text-xs">
            {groupedUnpinned.length === 0 ? (
              <p className="py-6 text-center text-slate-500">
                جميع الأقسام المتاحة حسب صلاحيات هذا المستخدم مثبّتة بالفعل.
              </p>
            ) : (
              groupedUnpinned.map(([group, items]) => (
                <div key={group} className="space-y-1.5">
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    {group}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {items.map((sec) => (
                      <button
                        key={sec.id}
                        type="button"
                        onClick={() => handleTogglePin(sec.id)}
                        className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-brand-400 hover:bg-brand-50/40 dark:hover:bg-slate-800 text-right cursor-pointer"
                      >
                        <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {sec.label}
                        </span>
                        <span className="inline-flex items-center gap-0.5 text-[10.5px] font-bold text-brand-700 dark:text-sky-400 shrink-0">
                          <Plus className="w-3 h-3" />
                          تثبيت
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}

            {lockedSections.length > 0 && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-amber-600" />
                  <span>محجوبة حسب صلاحيات هذا المستخدم ({lockedSections.length}):</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {lockedSections.map((sec) => (
                    <span
                      key={sec.id}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800/70 text-slate-400 dark:text-slate-500 text-[10.5px] border border-slate-200 dark:border-slate-800"
                    >
                      <Lock className="w-2.5 h-2.5" />
                      {sec.shortLabel}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Custom Quick Buttons & Deep-Linked Sub-Tabs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-3 text-xs">
        <div>
          <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
            تثبيت تبويبات وأزرار اختصار سريعة مخصصة
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            يمكنك تثبيت أي تبويب فرعي مباشرةً كزر في الرئيسية مثل «حركة اليوم» أو «تعريف العملات» أو «شجرة الحسابات».
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          <input
            type="text"
            data-testid="settings-custom-btn-label"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="اسم الزر (مثال: حركة اليوم)"
            className="h-9 px-3 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
          />
          <select
            value={selectedNavMeta?.id || ''}
            onChange={(e) => {
              setNewNav(e.target.value as NavSection);
              setNewTab('');
            }}
            aria-label="القسم الرئيسي"
            className="h-9 px-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
          >
            {permittedSections.map((sec) => (
              <option key={sec.id} value={sec.id}>
                {sec.label}
              </option>
            ))}
          </select>
          <select
            value={newTab}
            onChange={(e) => setNewTab(e.target.value)}
            aria-label="التبويب الفرعي"
            disabled={!selectedNavMeta?.tabs || selectedNavMeta.tabs.length === 0}
            className="h-9 px-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 disabled:opacity-50"
          >
            <option value="">— الصفحة الرئيسية للقسم —</option>
            {(selectedNavMeta?.tabs || []).map((tb) => (
              <option key={tb.id} value={tb.id}>
                {tb.label}
              </option>
            ))}
          </select>
          <select
            value={newColor}
            onChange={(e) => setNewColor(e.target.value as NonNullable<CustomDashboardButton['color']>)}
            aria-label="لون الزر"
            className="h-9 px-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
          >
            {(Object.keys(COLOR_STYLES) as NonNullable<CustomDashboardButton['color']>[]).map((k) => (
              <option key={k} value={k}>
                {COLOR_STYLES[k].label}
              </option>
            ))}
          </select>
          <button
            type="button"
            data-testid="settings-custom-btn-add"
            onClick={handleAddCustomButton}
            className="h-9 px-3 rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة وتثبيت</span>
          </button>
        </div>

        {effectiveLayout.customButtons.length > 0 && (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            {effectiveLayout.customButtons.map((cb, idx) => {
              const secMeta = getDashboardSectionMeta(cb.nav);
              const tabLabel = secMeta?.tabs?.find((t) => t.id === cb.tab)?.label;
              return (
                <div key={cb.id} className="px-3 py-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                        COLOR_STYLES[cb.color || 'navy'].cls
                      }`}
                    >
                      {cb.label}
                    </span>
                    <span className="text-[11px] text-slate-500 truncate">
                      {secMeta?.label || cb.nav}
                      {tabLabel ? ` ← ${tabLabel}` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveCustomButton(idx, 'up')}
                      aria-label={`تحريك ${cb.label} للأعلى`}
                      className="w-7 h-7 rounded-md border border-slate-200 dark:border-slate-700 flex items-center justify-center disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === effectiveLayout.customButtons.length - 1}
                      onClick={() => handleMoveCustomButton(idx, 'down')}
                      aria-label={`تحريك ${cb.label} للأسفل`}
                      className="w-7 h-7 rounded-md border border-slate-200 dark:border-slate-700 flex items-center justify-center disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCustomButton(cb.id)}
                      aria-label={`حذف ${cb.label}`}
                      className="w-7 h-7 rounded-md border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-rose-600 flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
