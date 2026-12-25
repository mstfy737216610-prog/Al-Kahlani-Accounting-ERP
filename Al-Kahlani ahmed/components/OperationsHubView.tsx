import React, { useMemo, useState } from 'react';
import { Banknote, FileText, Printer, Trash2 } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatMoney, roundMoney, scopeByBranch } from '../utils/rules';
import {
  computeMonthlyAttendanceSummary,
  getResolvedWorkSchedule,
} from '../utils/attendanceExpenseStocktake';
import { hasBranchPermission } from '../utils/rbacNumbering';
import { AttendancePanel } from './AttendancePanel';
import { AdminBranchScopeBar } from './ui/AdminBranchScopeBar';

type OpsTab = 'attendance' | 'payroll' | 'reports';

export function OperationsHubView() {
  const {
    state,
    currentUser,
    activeBranchId,
    setActiveBranchId,
    workingBranchId,
    todayIso,
    setActiveNav,
    jumpToRecord,
    saveEmployee,
    deleteEmployee,
    postMonthlyPayroll,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState<OpsTab>('attendance');
  const [reportMode, setReportMode] = useState<'summary' | 'detailed'>('summary');
  const symbol = state.settings.currencySymbol;

  // Payroll form
  const [empCode, setEmpCode] = useState('');
  const [empName, setEmpName] = useState('');
  const [empTitle, setEmpTitle] = useState('');
  const [empPhone, setEmpPhone] = useState('');
  const [empBase, setEmpBase] = useState('');
  const [empAllow, setEmpAllow] = useState('0');
  const [empDailyAllow, setEmpDailyAllow] = useState('3000');
  const [empDeduct, setEmpDeduct] = useState('0');
  const [payMonth, setPayMonth] = useState(todayIso.slice(0, 7));
  const [applyAttendanceToPayroll, setApplyAttendanceToPayroll] = useState(true);

  const scopedEmployees = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.employees, activeBranchId, currentUser.role, currentUser.branchId)
        : [],
    [state.employees, activeBranchId, currentUser]
  );

  const branchPrimaryCashbox = useMemo(() => {
    const branchBoxes = state.cashboxes.filter((cb) => cb.branchId === workingBranchId);
    return branchBoxes.find((cb) => cb.isPrimary) ?? branchBoxes[0];
  }, [state.cashboxes, workingBranchId]);

  const canManageHr = currentUser
    ? hasBranchPermission(currentUser, workingBranchId, 'canManageAttendance')
    : false;

  const scopedQuotesCount = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.quotes, activeBranchId, currentUser.role, currentUser.branchId).length
        : 0,
    [state.quotes, activeBranchId, currentUser]
  );

  const attendanceSummaryList = useMemo(() => {
    const penaltyRate = state.settings.hourlyDelayPenalty ?? 500;
    return scopedEmployees.map((e) => {
      const br = state.branches.find((b) => b.id === e.branchId) ?? null;
      const sched = getResolvedWorkSchedule(state.settings, br, e);
      const sum = computeMonthlyAttendanceSummary({
        employee: e,
        monthIso: payMonth,
        records: state.attendanceRecords || [],
        holidays: state.holidays || [],
        schedule: sched,
        todayIso,
        hourlyDelayPenalty: penaltyRate,
        employeeVouchers: state.vouchers,
      });
      return { employee: e, summary: sum };
    });
  }, [scopedEmployees, state.branches, state.settings, state.attendanceRecords, state.holidays, state.vouchers, payMonth, todayIso]);

  const attendanceSummaryMap = useMemo(() => {
    const map: Record<string, (typeof attendanceSummaryList)[number]['summary']> = {};
    for (const item of attendanceSummaryList) {
      map[item.employee.id] = item.summary;
    }
    return map;
  }, [attendanceSummaryList]);

  const totalPayrollNet = scopedEmployees
    .filter((e) => e.isActive)
    .reduce((s, e) => {
      const sum = attendanceSummaryMap[e.id];
      const net = applyAttendanceToPayroll && sum
        ? Math.max(0, sum.netPayableBalance)
        : Math.max(0, roundMoney(e.baseSalary + e.allowances - e.deductions));
      return s + net;
    }, 0);

  if (!currentUser) return null;

  return (
    <div className="space-y-4">
      <AdminBranchScopeBar
        isAdmin={currentUser.role === 'admin'}
        branches={state.branches}
        value={currentUser.role === 'admin' ? activeBranchId : currentUser.branchId}
        onChange={(bid) => setActiveBranchId(bid)}
        sectionLabel="الموظفون والدوام والرواتب"
        onOpenReports={() =>
          jumpToRecord({
            nav: 'reports',
            tab: 'worker_expenses_attendance',
            branchId: currentUser.role === 'admin' ? activeBranchId : currentUser.branchId,
          })
        }
        reportsLabel="كشف العمال والرواتب"
        className="no-print"
      />
      {/* Sub-navigation strictly for Employees, Attendance, Holidays & Payroll */}
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg overflow-x-auto w-fit max-w-full">
          {[
            { id: 'attendance', label: 'الدوام والحضور والعُطل' },
            { id: 'payroll', label: `الموظفون والرواتب (${scopedEmployees.length})` },
            { id: 'reports', label: 'تقرير الدوام والرواتب والمصروفات' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as OpsTab)}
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

        <button
          type="button"
          onClick={() => setActiveNav('quotes')}
          className="erp-btn h-8 px-3 inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
        >
          <FileText className="w-3.5 h-3.5 text-cyan-700 dark:text-cyan-400" />
          <span>شاشة عروض الأسعار المستقلة ({scopedQuotesCount})</span>
        </button>
      </div>

      {/* 2. Payroll System (نظام الرواتب) */}
      {tab === 'payroll' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <div className="font-semibold text-sm">ترحيل مسير الرواتب الشهري (قيد جماعي)</div>
              <div className="text-slate-500 mt-0.5 num">
                إجمالي صافي الرواتب النشطة: {formatMoney(totalPayrollNet, symbol)} — تُسجّل كسندات
                صرف رواتب تلقائياً من صندوق الفرع ({branchPrimaryCashbox?.name || 'صندوق الفرع'}).
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={applyAttendanceToPayroll}
                  onChange={(e) => setApplyAttendanceToPayroll(e.target.checked)}
                  className="accent-emerald-600"
                />
                <span>تطبيق فارق ساعات الدوام تلقائياً (خصم / إضافي)</span>
              </label>
              <input
                type="month"
                value={payMonth}
                onChange={(e) => setPayMonth(e.target.value)}
                className="h-9 px-3 num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              {canManageHr && (
                <button
                  type="button"
                  onClick={() => {
                    const res = postMonthlyPayroll(payMonth, {
                      applyAttendanceAdjustments: applyAttendanceToPayroll,
                    });
                    if (!res.ok && res.error) pushToast('warning', res.error);
                  }}
                  className="inline-flex items-center gap-1.5 h-9 px-4 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Banknote className="w-4 h-4" />
                  <span>ترحيل رواتب {payMonth}</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const branchEmps = state.employees.filter((e) => e.branchId === workingBranchId);
                const maxEmpNum = branchEmps.reduce((mx, e) => {
                  const n = parseInt(String(e.employeeNumber || e.code || '').replace(/[^\d]/g, ''), 10);
                  return Number.isFinite(n) && n > mx ? n : mx;
                }, 0);
                const nextCleanCode = String(maxEmpNum + 1);
                const res = saveEmployee({
                  code: empCode.trim() || nextCleanCode,
                  fullName: empName,
                  jobTitle: empTitle || 'موظف',
                  phone: empPhone,
                  baseSalary: Number(empBase) || 0,
                  allowances: Number(empAllow) || 0,
                  deductions: Number(empDeduct) || 0,
                  dailyExpenseAllowance: Math.max(0, Number(empDailyAllow) || 0),
                  isActive: true,
                });
                if (!res.ok && res.error) {
                  pushToast('error', res.error);
                  return;
                }
                setEmpCode('');
                setEmpName('');
                setEmpTitle('');
                setEmpPhone('');
                setEmpBase('');
                setEmpAllow('0');
                setEmpDailyAllow('3000');
                setEmpDeduct('0');
              }}
              className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
            >
              <h2 className="text-sm font-display font-bold">إضافة موظف للمسير</h2>
              <input
                type="text"
                required
                value={empName}
                onChange={(e) => setEmpName(e.target.value)}
                placeholder="الاسم الكامل *"
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={empCode}
                  onChange={(e) => setEmpCode(e.target.value)}
                  placeholder="الرقم الوظيفي (تلقائي)"
                  className="h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <input
                  type="text"
                  value={empPhone}
                  onChange={(e) => setEmpPhone(e.target.value)}
                  placeholder="الجوال"
                  className="h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <input
                type="text"
                value={empTitle}
                onChange={(e) => setEmpTitle(e.target.value)}
                placeholder="المسمى الوظيفي"
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-0.5">الراتب الأساسي *</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={empBase}
                    onChange={(e) => setEmpBase(e.target.value)}
                    className="w-full h-9 px-2 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-0.5">المصروف اليومي (أيام الحضور)</label>
                  <input
                    type="number"
                    min="0"
                    data-testid="employee-daily-allowance-input"
                    value={empDailyAllow}
                    onChange={(e) => setEmpDailyAllow(e.target.value)}
                    placeholder="3000 - 3500"
                    className="w-full h-9 px-2 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-0.5">البدلات الثابتة</label>
                  <input
                    type="number"
                    min="0"
                    value={empAllow}
                    onChange={(e) => setEmpAllow(e.target.value)}
                    className="w-full h-9 px-2 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-0.5">الخصميات</label>
                  <input
                    type="number"
                    min="0"
                    value={empDeduct}
                    onChange={(e) => setEmpDeduct(e.target.value)}
                    className="w-full h-9 px-2 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full h-10 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
              >
                إضافة الموظف
              </button>
            </form>

            <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-3 font-medium">الموظف · الوظيفة</th>
                    <th className="text-left py-2.5 px-3 font-medium">الأساسي + البدلات</th>
                    <th className="text-left py-2.5 px-3 font-medium">سقف الخرج (منفصل)</th>
                    <th className="text-left py-2.5 px-3 font-medium">خصومات الدوام والتجاوز</th>
                    <th className="text-left py-2.5 px-3 font-medium">السلف المسحوبة</th>
                    <th className="text-left py-2.5 px-3 font-medium">صافي المستحق</th>
                    <th className="text-right py-2.5 px-3 font-medium">آخر صرف</th>
                    <th className="text-center py-2.5 px-3 font-medium">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {scopedEmployees.map((e) => {
                    const sum = attendanceSummaryMap[e.id];
                    const totalAttDeduct = sum
                      ? roundMoney(
                          e.deductions +
                            sum.absenceDeductionAmount +
                            sum.halfDayDeductionAmount +
                            sum.delayPenaltyAmount +
                            sum.excessDailyExpenseDeduction
                        )
                      : e.deductions;
                    const net =
                      applyAttendanceToPayroll && sum
                        ? Math.max(0, sum.netPayableBalance)
                        : Math.max(0, roundMoney(e.baseSalary + e.allowances - e.deductions));
                    return (
                      <tr
                        key={e.id}
                        className={sum?.exceedsPayableCap ? 'bg-red-50/70 dark:bg-red-950/20' : ''}
                      >
                        <td className="py-3 px-3">
                          <div className="font-semibold flex items-center gap-1.5">
                            <span>{e.fullName}</span>
                            {sum?.exceedsPayableCap && (
                              <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[9px] font-bold">
                                تجاوز السقف
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {e.employeeNumber || e.code} · {e.jobTitle}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-left num">
                          <div>{formatMoney(e.baseSalary + e.allowances, symbol)}</div>
                          {e.allowances > 0 && (
                            <div className="text-[10px] text-emerald-700 dark:text-emerald-400">
                              بدلات: +{formatMoney(e.allowances, symbol)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-left num">
                          {sum && sum.dailyExpenseAllowance > 0 ? (
                            <div>
                              <div className="font-semibold text-slate-600 dark:text-slate-300">
                                {formatMoney(sum.earnedDailyAllowance, symbol)}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                منفصل عن الراتب ({sum.presentDays} يوم{sum.halfDays > 0 ? ` + ${sum.halfDays} نصف` : ''})
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-left num text-red-700 dark:text-red-400">
                          {totalAttDeduct > 0 ? (
                            <div>
                              <div>-{formatMoney(totalAttDeduct, symbol)}</div>
                              {sum && (sum.delayPenaltyAmount > 0 || sum.halfDayDeductionAmount > 0 || sum.absenceDeductionAmount > 0 || sum.excessDailyExpenseDeduction > 0) && (
                                <div className="text-[10px] text-slate-500">
                                  {sum.delayPenaltyAmount > 0 ? `تأخير ${sum.delayPenaltyAmount} ` : ''}
                                  {sum.halfDayDeductionAmount > 0 ? `نصف يوم ${sum.halfDayDeductionAmount} ` : ''}
                                  {sum.absenceDeductionAmount > 0 ? `غياب ${sum.absenceDeductionAmount} ` : ''}
                                  {sum.excessDailyExpenseDeduction > 0 ? `زيادة مرفوضة/معلقة ${sum.excessDailyExpenseDeduction}` : ''}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-left num text-slate-600 dark:text-slate-300">
                          {sum && sum.withdrawnThisMonth > 0
                            ? formatMoney(sum.withdrawnThisMonth, symbol)
                            : '—'}
                        </td>
                        <td className="py-3 px-3 text-left num font-bold">
                          {formatMoney(net, symbol)}
                        </td>
                        <td className="py-3 px-3 num text-slate-500">
                          {e.lastPaidMonth === payMonth ? (
                            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                              مدفوع ({e.lastPaidMonth})
                            </span>
                          ) : (
                            e.lastPaidMonth || 'لم يُصرف'
                          )}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              title="كشف الموظف والدوام والخرجيات"
                              aria-label={`كشف ${e.fullName}`}
                              onClick={() =>
                                jumpToRecord({
                                  nav: 'reports',
                                  tab: 'worker_expenses_attendance',
                                  branchId: e.branchId,
                                  recordId: e.id,
                                })
                              }
                              className="p-1 text-slate-500 hover:text-[#1b59a3] dark:hover:text-sky-400 cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`حذف ${e.fullName}`}
                              onClick={() => deleteEmployee(e.id)}
                              className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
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

      {/* 2b. Attendance, Permissions & Holidays */}
      {tab === 'attendance' && <AttendancePanel />}

      {/* 3. HR Summary & Detailed Attendance/Payroll Reports */}
      {tab === 'reports' && (
        <div className="space-y-4 text-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setReportMode('summary')}
                  className={`px-3 py-1 rounded-md font-bold cursor-pointer ${
                    reportMode === 'summary'
                      ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-emerald-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  تقرير إجمالي للرواتب والدوام
                </button>
                <button
                  type="button"
                  onClick={() => setReportMode('detailed')}
                  className={`px-3 py-1 rounded-md font-bold cursor-pointer ${
                    reportMode === 'detailed'
                      ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-emerald-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  كشف تفصيلي بالدوام لكل موظف
                </button>
              </div>
              <input
                type="month"
                value={payMonth}
                onChange={(e) => setPayMonth(e.target.value)}
                className="h-9 px-3 num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 h-9 px-4 bg-brand-600 text-white font-semibold rounded-lg cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة تقرير الموظفين</span>
            </button>
          </div>

          {reportMode === 'summary' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="text-slate-500">إجمالي الموظفين</div>
                <div className="text-2xl font-bold num mt-1">{scopedEmployees.length}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="text-slate-500">إجمالي الرواتب الصافية</div>
                <div className="text-2xl font-bold num text-brand-700 dark:text-emerald-400 mt-1">
                  {formatMoney(totalPayrollNet, symbol)}
                </div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="text-slate-500">مجموع أيام الحضور ({payMonth})</div>
                <div className="text-2xl font-bold num mt-1">
                  {attendanceSummaryList.reduce((s, r) => s + r.summary.presentDays, 0)}
                </div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="text-slate-500">مجموع أيام الغياب</div>
                <div className="text-2xl font-bold num text-rose-700 dark:text-rose-400 mt-1">
                  {attendanceSummaryList.reduce((s, r) => s + r.summary.absentDays, 0)}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {attendanceSummaryList.some((x) => x.summary.exceedsPayableCap) && (
                <div
                  role="alert"
                  className="px-4 py-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 text-red-900 dark:text-red-200 font-semibold"
                >
                  تنبيه للمدير: يوجد موظف أو أكثر تجاوزت سلفه وزيادات الخرج غير المعتمدة إجمالي الراتب الأساسي والبدلات الثابتة لهذا الشهر.
                </div>
              )}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2.5 px-3 font-medium">الاسم</th>
                      <th className="text-center py-2.5 px-2 font-medium">أيام الحضور</th>
                      <th className="text-center py-2.5 px-2 font-medium">أيام الغياب</th>
                      <th className="text-center py-2.5 px-2 font-medium">ساعات التأخير</th>
                      <th className="text-left py-2.5 px-3 font-medium">الخصومات</th>
                      <th className="text-left py-2.5 px-3 font-medium">صافي المستحق</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {attendanceSummaryList.map(({ employee, summary }) => {
                      const net = applyAttendanceToPayroll
                        ? Math.max(0, summary.netPayableBalance)
                        : Math.max(0, roundMoney(employee.baseSalary + employee.allowances - employee.deductions));
                      const attPenalties = roundMoney(
                        employee.deductions +
                          summary.delayPenaltyAmount +
                          summary.absenceDeductionAmount +
                          summary.excessDailyExpenseDeduction
                      );
                      const delayHours = Math.round((summary.lateMinutes / 60) * 100) / 100;
                      return (
                        <tr
                          key={employee.id}
                          className={summary.exceedsPayableCap ? 'bg-red-50/70 dark:bg-red-950/20' : ''}
                        >
                          <td className="py-2.5 px-3 font-semibold">
                            <span>{employee.fullName}</span>
                            {summary.exceedsPayableCap && (
                              <span className="mr-1.5 px-1.5 py-0.5 rounded bg-red-600 text-white text-[9px] font-bold">
                                تجاوز السقف
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-2 text-center num font-bold text-emerald-700 dark:text-emerald-400">
                            {summary.presentDays}
                          </td>
                          <td className="py-2.5 px-2 text-center num font-bold text-rose-700 dark:text-rose-400">
                            {summary.absentDays}
                          </td>
                          <td className="py-2.5 px-2 text-center num">
                            {summary.lateMinutes > 0 ? `${delayHours} س` : '0'}
                          </td>
                          <td className="py-2.5 px-3 text-left num text-rose-700 dark:text-rose-400">
                            {attPenalties > 0 ? `-${formatMoney(attPenalties, symbol)}` : '0'}
                          </td>
                          <td className="py-2.5 px-3 text-left num font-bold">{formatMoney(net, symbol)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
