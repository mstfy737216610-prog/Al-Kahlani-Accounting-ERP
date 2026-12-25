import type { Branch, Customer, CustomerGroup, InventoryItem, Invoice, JournalEntry, Supplier, Voucher } from '../types/accounting';
import { formatMoney, getItemTotalStock, roundMoney } from './rules';
import { isPostedInvoiceDoc, isPostedVoucherDoc } from './customerAgingEngine';

export type ReportCategoryId =
  | 'sales_purchases'
  | 'customers_debts'
  | 'inventory_items'
  | 'financial_profits'
  | 'branches_audit';

export interface ReportCategoryGroupDef {
  id: ReportCategoryId;
  label: string;
}

export const REPORT_CATEGORY_GROUPS: ReportCategoryGroupDef[] = [
  { id: 'sales_purchases', label: 'مبيعات ومشتريات' },
  { id: 'customers_debts', label: 'عملاء وديون' },
  { id: 'inventory_items', label: 'مخزون وأصناف' },
  { id: 'financial_profits', label: 'مالية وأرباح' },
  { id: 'branches_audit', label: 'فروع ورقابة' },
];

export interface ReportMetaDef {
  id: string;
  label: string;
  category: ReportCategoryId;
  keywords: string;
}

export const UNIFIED_REPORT_CATALOG: ReportMetaDef[] = [
  // 1. مبيعات ومشتريات
  { id: 'daily_movement', label: 'كشف الحركة اليومية النقدية والذمم (شامل وتفاعلي)', category: 'financial_profits', keywords: 'حركة يومية صندوق افتتاحي ختامي مقبوضات مدفوعات آجل ذمم' },
  { id: 'daily_sales', label: 'كشف المبيعات اليومي التفصيلي والمشتريات', category: 'sales_purchases', keywords: 'فواتير مبيعات مشتريات نقد آجل' },
  { id: 'top_items_customers', label: 'الأصناف والعملاء الأكثر حركة وإيراداً', category: 'sales_purchases', keywords: 'اكثر مبيعا اصناف عملاء' },
  // 2. عملاء وديون
  { id: 'customer_statement', label: 'كشف حساب عميل تفصيلي / تجميعي', category: 'customers_debts', keywords: 'كشف حساب مديونية عميل فواتير اصناف' },
  { id: 'supplier_statement', label: 'كشف حساب مورد تفصيلي / تجميعي', category: 'sales_purchases', keywords: 'كشف حساب مورد مشتريات مدفوعات مرتجع' },
  { id: 'group_balances_summary', label: 'كشف أرصدة العملاء والذمم المدينة (حسب المجموعات)', category: 'customers_debts', keywords: 'مجموعات اجمالي مبالغ كل مجموعة منفصلة عملاء اصناف موردين' },
  { id: 'customer_aging', label: 'كشف أعمار الديون وتقييم التحصيل', category: 'customers_debts', keywords: 'اعمار ديون متاخرين تحصيل' },
  { id: 'overdue_customers_range', label: 'كشف العملاء المتأخرين حسب الفترة', category: 'customers_debts', keywords: 'متاخرين مدة ايام ديون' },
  { id: 'region_customers', label: 'كشف عملاء المناطق والموقوفين', category: 'customers_debts', keywords: 'منطقة موقوفين خرائط' },
  // 3. مخزون وأصناف
  { id: 'inventory_valuation', label: 'كشف أرصدة وجرد المخزون والتكلفة', category: 'inventory_items', keywords: 'مخزون جرد قيمة بضاعة' },
  { id: 'single_item_trace', label: 'كشف حركة المخزن التفصيلي (تتبع صنف)', category: 'inventory_items', keywords: 'تتبع صنف حركة وارد صادر' },
  { id: 'expiry_alert', label: 'كشف الأصناف الناقصة وحد إعادة الطلب والصلاحية', category: 'inventory_items', keywords: 'انتهاء صلاحية قريب نفاد نواقص' },
  { id: 'stocktake_variance', label: 'كشف فروقات الجرد الفعلي والمطابقة', category: 'inventory_items', keywords: 'جرد فعلي عجز زيادة مطابقة' },
  // 4. مالية وأرباح
  { id: 'invoices_vouchers_overview', label: 'ملخص الفواتير والسندات والتدفقات النقدية', category: 'financial_profits', keywords: 'فواتير سندات قبض صرف تدفق نقدي' },
  { id: 'income_statement', label: 'كشف الأرباح والخسائر التشغيلية (قائمة الدخل)', category: 'financial_profits', keywords: 'ارباح خسائر دخل صافي ربح' },
  { id: 'cashbox_statement', label: 'كشف حركة الصندوق واليومية النقدية والإقفالات', category: 'financial_profits', keywords: 'صندوق نقدية عجز جرد' },
  { id: 'trial_balance', label: 'ميزان المراجعة', category: 'financial_profits', keywords: 'ميزان مراجعة مدين دائن حسابات' },
  { id: 'balance_sheet', label: 'الميزانية العمومية', category: 'financial_profits', keywords: 'ميزانية اصول خصوم حقوق ملكية' },
  { id: 'payroll_attendance', label: 'كشف الحضور والانصراف والرواتب', category: 'financial_profits', keywords: 'رواتب موظفين حضور غياب تاخير' },
  { id: 'worker_expenses_attendance', label: 'كشف خرجيات عمال والدوام', category: 'financial_profits', keywords: 'خرجيات عمال خرج يومي دوام نصف يوم تاخير غياب زيادة سقف موافقة ادمن' },
  // 5. فروع ورقابة
  { id: 'branch_collection_performance', label: 'تقرير ترتيب تحصيل وأداء الفروع', category: 'branches_audit', keywords: 'ترتيب فروع تحصيل اداء مقارنة' },
  { id: 'transfers', label: 'كشف التحويلات المخزنية والنقدية بين الفروع', category: 'branches_audit', keywords: 'تحويلات نواقص فروع' },
  { id: 'branch_comparison', label: 'مقارنة أداء الفروع التفصيلية', category: 'branches_audit', keywords: 'فروع مبيعات ارباح مصروفات' },
  { id: 'audit_log_report', label: 'تقرير سجل الرقابة والتعديلات الحرجة', category: 'branches_audit', keywords: 'رقابة تدقيق حذف تعديل بصمة' },
];

/**
 * ينشئ نص الملاحظات التفصيلي لكشف حساب العميل بحيث يظهر:
 * رقم الفاتورة + المنتجات + الكميات + الأسعار الفردية بوضوح.
 */
export function buildDetailedInvoiceStatementNote(inv: Invoice, symbol: string): string {
  const prefix = inv.type === 'sale_return' ? 'مرتجع فاتورة' : 'فاتورة';
  const payLabel = inv.paymentMethod === 'cash' ? 'نقداً' : 'آجل';
  const itemsText = (inv.lines || [])
    .map(
      (l) =>
        `${l.itemName} (${l.quantity} ${l.unit} × ${formatMoney(l.unitPrice, symbol)})`
    )
    .join(' ، ');
  const base = `${prefix} رقم ${inv.invoiceNumber} (${payLabel})`;
  const parts = [base];
  if (itemsText) parts.push(itemsText);
  if (inv.discount > 0) parts.push(`خصم: ${formatMoney(inv.discount, symbol)}`);
  if (inv.notes?.trim()) parts.push(inv.notes.trim());
  return parts.join(' — ');
}

export interface CustomerStatementLineItem {
  id: string;
  date: string;
  docNumber: string;
  docKind: 'opening' | 'invoice' | 'return' | 'voucher' | 'journal' | 'cash_invoice';
  branchId: string;
  branchName: string;
  debit: number;
  credit: number;
  balanceAfter: number;
  notes: string;
  isCancelled?: boolean;
}

/**
 * يبني كشف حساب العميل مع احترام عزل الفروع للعملاء المشتركين:
 * - يدرج الرصيد الافتتاحي / المرحّل ما قبل الفترة كأول صف فعلي داخل rows دائماً.
 * - يشمل الفواتير الآجلة والمرتجعات وسندات القبض والصرف للعميل والقيود اليومية اليدوية المرحّلة.
 * - يستبعد المستندات الملغاة/المعكوسة/المسودات من الرصيد التراكمي.
 * - يدعم إظهار الفواتير النقدية للمراجعة التجارية (بمدين ودائن متساويين دون تغيير الرصيد الآجل).
 */
export function buildScopedCustomerStatement(params: {
  customer: Customer;
  invoices: Invoice[];
  vouchers: Voucher[];
  journalEntries?: JournalEntry[];
  branches: Branch[];
  scopeBranchId: string | 'all';
  symbol: string;
  fromDate?: string;
  toDate?: string;
  detailed?: boolean;
  includeCashInvoices?: boolean;
  includeCancelled?: boolean;
}): {
  openingBalance: number;
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
  rows: CustomerStatementLineItem[];
} {
  const {
    customer,
    invoices,
    vouchers,
    journalEntries = [],
    branches,
    scopeBranchId,
    symbol,
    fromDate,
    toDate,
    detailed = true,
    includeCashInvoices = false,
    includeCancelled = false,
  } = params;

  const isGlobalScope = scopeBranchId === 'all';
  const branchName = (bid: string) => branches.find((b) => b.id === bid)?.name || 'فرع';

  interface RawRow {
    id: string;
    date: string;
    createdAt: string;
    docNumber: string;
    docKind: CustomerStatementLineItem['docKind'];
    branchId: string;
    debit: number;
    credit: number;
    notes: string;
    isCancelled?: boolean;
  }

  const rawRows: RawRow[] = [];

  for (const inv of invoices) {
    if (inv.partyId !== customer.id) continue;
    if (!isGlobalScope && inv.branchId !== scopeBranchId) continue;
    const isSale = inv.type === 'sale';
    const isReturn = inv.type === 'sale_return';
    if (!isSale && !isReturn) continue;

    const posted = isPostedInvoiceDoc(inv);
    if (!posted && !includeCancelled) continue;

    if (inv.paymentMethod === 'cash') {
      if (!includeCashInvoices) continue;
      const amt = roundMoney(inv.netTotal);
      rawRows.push({
        id: `inv-cash-${inv.id}`,
        date: inv.date,
        createdAt: inv.createdAt || inv.date,
        docNumber: inv.invoiceNumber,
        docKind: 'cash_invoice',
        branchId: inv.branchId,
        debit: amt,
        credit: amt,
        isCancelled: !posted,
        notes: `${detailed ? buildDetailedInvoiceStatementNote(inv, symbol) : `${isReturn ? 'مرتجع نقدي' : 'فاتورة نقدية'} رقم ${inv.invoiceNumber}`} [نقدي — لا يؤثر على الرصيد الآجل]`,
      });
      continue;
    }

    rawRows.push({
      id: `inv-${inv.id}`,
      date: inv.date,
      createdAt: inv.createdAt || inv.date,
      docNumber: inv.invoiceNumber,
      docKind: isReturn ? 'return' : 'invoice',
      branchId: inv.branchId,
      debit: isSale ? roundMoney(inv.netTotal) : 0,
      credit: isReturn ? roundMoney(inv.netTotal) : 0,
      isCancelled: !posted,
      notes: `${
        detailed
          ? buildDetailedInvoiceStatementNote(inv, symbol)
          : `${isReturn ? 'مرتجع مبيعات' : 'فاتورة مبيعات'} رقم ${inv.invoiceNumber}`
      }${!posted ? ' [ملغاة — مستبعدة من الرصيد]' : ''}`,
    });
  }

  for (const v of vouchers) {
    if (v.partyId !== customer.id) continue;
    if (v.type !== 'receipt_customer' && v.type !== 'payment_customer') continue;
    if (!isGlobalScope && v.branchId !== scopeBranchId) continue;

    const posted = isPostedVoucherDoc(v);
    if (!posted && !includeCancelled) continue;

    const isReceipt = v.type === 'receipt_customer';
    rawRows.push({
      id: `vch-${v.id}`,
      date: v.date,
      createdAt: v.createdAt || v.date,
      docNumber: v.voucherNumber,
      docKind: 'voucher',
      branchId: v.branchId,
      debit: isReceipt ? 0 : roundMoney(v.amount),
      credit: isReceipt ? roundMoney(v.amount) : 0,
      isCancelled: !posted,
      notes: `${
        isReceipt
          ? v.notes?.trim()
            ? `سند قبض رقم ${v.voucherNumber} — ${v.notes.trim()}`
            : `سند قبض نقدي رقم ${v.voucherNumber}`
          : v.notes?.trim()
            ? `سند صرف/رد مبلغ رقم ${v.voucherNumber} — ${v.notes.trim()}`
            : `سند صرف/رد مبلغ للعميل رقم ${v.voucherNumber}`
      }${!posted ? ' [ملغى — مستبعد من الرصيد]' : ''}`,
    });
  }

  // Include posted manual journal entries (debit/credit notes) hitting this customer
  for (const je of journalEntries) {
    if (je.isReversed || je.referenceType !== 'manual') continue;
    if (!isGlobalScope && je.branchId !== scopeBranchId) continue;
    for (const line of je.lines) {
      if (line.partyId !== customer.id) continue;
      const dr = roundMoney(Math.max(0, Number(line.debit) || 0));
      const cr = roundMoney(Math.max(0, Number(line.credit) || 0));
      if (dr === 0 && cr === 0) continue;
      rawRows.push({
        id: `je-${je.id}-${line.id}`,
        date: je.date,
        createdAt: je.createdAt || je.date,
        docNumber: je.entryNumber,
        docKind: 'journal',
        branchId: je.branchId,
        debit: dr,
        credit: cr,
        notes: line.memo?.trim() || je.description || `قيد يومي رقم ${je.entryNumber}`,
      });
    }
  }

  rawRows.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.docNumber.localeCompare(b.docNumber)
  );

  // Opening balance only applies to home branch or global admin consolidated view
  const includeOpening = isGlobalScope || customer.branchId === scopeBranchId;
  let openingBalance = includeOpening ? roundMoney(customer.openingBalance || 0) : 0;

  if (fromDate) {
    for (const r of rawRows) {
      if (r.date < fromDate && !r.isCancelled) {
        openingBalance = roundMoney(openingBalance + r.debit - r.credit);
      }
    }
  }

  let running = openingBalance;
  let totalDebit = 0;
  let totalCredit = 0;
  const rows: CustomerStatementLineItem[] = [];

  // Always insert opening/brought-forward balance row first so non-zero balance customers NEVER see "no movements"
  const openingDateLabel =
    fromDate ||
    customer.ledgerTransferDate ||
    customer.createdAt?.slice(0, 10) ||
    '';
  if (openingBalance !== 0 || rawRows.length === 0) {
    rows.push({
      id: `opening-${customer.id}`,
      date: openingDateLabel,
      docNumber: customer.ledgerBookRef || '—',
      docKind: 'opening',
      branchId: customer.branchId,
      branchName: branchName(customer.branchId),
      debit: openingBalance > 0 ? openingBalance : 0,
      credit: openingBalance < 0 ? Math.abs(openingBalance) : 0,
      balanceAfter: openingBalance,
      notes: fromDate ? 'رصيد مرحّل / افتتاحي ما قبل الفترة' : 'الرصيد الافتتاحي',
    });
  }

  for (const r of rawRows) {
    if (fromDate && r.date < fromDate) continue;
    if (toDate && r.date > toDate) continue;
    if (!r.isCancelled) {
      running = roundMoney(running + r.debit - r.credit);
      totalDebit = roundMoney(totalDebit + r.debit);
      totalCredit = roundMoney(totalCredit + r.credit);
    }
    rows.push({
      id: r.id,
      date: r.date,
      docNumber: r.docNumber,
      docKind: r.docKind,
      branchId: r.branchId,
      branchName: branchName(r.branchId),
      debit: r.debit,
      credit: r.credit,
      balanceAfter: running,
      notes: r.notes,
      isCancelled: r.isCancelled,
    });
  }

  return {
    openingBalance,
    totalDebit,
    totalCredit,
    closingBalance: running,
    rows,
  };
}

export interface CustomerGroupTotalRow {
  groupKey: string;
  groupName: string;
  customerCount: number;
  openingBalance: number;
  creditSales: number;
  returnsTotal: number;
  collectionsTotal: number;
  closingBalance: number;
  sharePercent: number;
  customers: Array<{
    id: string;
    code: string;
    name: string;
    phone: string;
    branchId: string;
    openingBalance: number;
    creditSales: number;
    returnsTotal: number;
    collectionsTotal: number;
    closingBalance: number;
  }>;
}

export function buildCustomerGroupTotalsReport(params: {
  customers: Customer[];
  customerGroups: CustomerGroup[];
  invoices: Invoice[];
  vouchers: Voucher[];
  fromDate?: string;
  toDate?: string;
}): {
  rows: CustomerGroupTotalRow[];
  grandTotals: {
    groupCount: number;
    customerCount: number;
    openingBalance: number;
    creditSales: number;
    returnsTotal: number;
    collectionsTotal: number;
    closingBalance: number;
  };
} {
  const { customers, customerGroups, invoices, vouchers, fromDate, toDate } = params;
  const groupNameById = new Map(customerGroups.map((g) => [g.id, g.name]));
  const invByCustomer = new Map<string, Invoice[]>();
  const vchByCustomer = new Map<string, Voucher[]>();

  for (const inv of invoices) {
    if (!isPostedInvoiceDoc(inv)) continue;
    if (inv.type !== 'sale' && inv.type !== 'sale_return') continue;
    if (fromDate && inv.date < fromDate) continue;
    if (toDate && inv.date > toDate) continue;
    if (!inv.partyId) continue;
    const list = invByCustomer.get(inv.partyId) || [];
    list.push(inv);
    invByCustomer.set(inv.partyId, list);
  }

  for (const v of vouchers) {
    if (!isPostedVoucherDoc(v)) continue;
    if ((v.type !== 'receipt_customer' && v.type !== 'payment_customer') || !v.partyId) continue;
    if (fromDate && v.date < fromDate) continue;
    if (toDate && v.date > toDate) continue;
    const list = vchByCustomer.get(v.partyId) || [];
    list.push(v);
    vchByCustomer.set(v.partyId, list);
  }

  const bucketMap = new Map<string, CustomerGroupTotalRow>();

  for (const c of customers) {
    const rawName = (c.groupId && groupNameById.get(c.groupId)) || 'بدون مجموعة';
    const gKey = rawName.toLowerCase();
    let bucket = bucketMap.get(gKey);
    if (!bucket) {
      bucket = {
        groupKey: gKey,
        groupName: rawName,
        customerCount: 0,
        openingBalance: 0,
        creditSales: 0,
        returnsTotal: 0,
        collectionsTotal: 0,
        closingBalance: 0,
        sharePercent: 0,
        customers: [],
      };
      bucketMap.set(gKey, bucket);
    }

    let creditSales = 0;
    let returnsTotal = 0;
    for (const inv of invByCustomer.get(c.id) || []) {
      if (inv.paymentMethod !== 'credit') continue;
      if (inv.type === 'sale') creditSales = roundMoney(creditSales + inv.netTotal);
      else if (inv.type === 'sale_return') returnsTotal = roundMoney(returnsTotal + inv.netTotal);
    }

    let collectionsTotal = 0;
    for (const v of vchByCustomer.get(c.id) || []) {
      if (v.direction === 'in') collectionsTotal = roundMoney(collectionsTotal + v.amount);
      else if (v.direction === 'out') collectionsTotal = roundMoney(collectionsTotal - v.amount);
    }

    const openingBalance = roundMoney(Number(c.openingBalance) || 0);
    const closingBalance = roundMoney(Number(c.balance) || 0);

    bucket.customerCount += 1;
    bucket.openingBalance = roundMoney(bucket.openingBalance + openingBalance);
    bucket.creditSales = roundMoney(bucket.creditSales + creditSales);
    bucket.returnsTotal = roundMoney(bucket.returnsTotal + returnsTotal);
    bucket.collectionsTotal = roundMoney(bucket.collectionsTotal + collectionsTotal);
    bucket.closingBalance = roundMoney(bucket.closingBalance + closingBalance);
    bucket.customers.push({
      id: c.id,
      code: c.code,
      name: c.name,
      phone: c.phone,
      branchId: c.branchId,
      openingBalance,
      creditSales,
      returnsTotal,
      collectionsTotal,
      closingBalance,
    });
  }

  const rows = Array.from(bucketMap.values()).sort(
    (a, b) => b.closingBalance - a.closingBalance || b.customerCount - a.customerCount
  );

  const positiveClosingSum = rows.reduce((s, r) => s + Math.max(0, r.closingBalance), 0);
  for (const r of rows) {
    r.customers.sort((a, b) => b.closingBalance - a.closingBalance);
    r.sharePercent =
      positiveClosingSum > 0 && r.closingBalance > 0
        ? Math.round((r.closingBalance / positiveClosingSum) * 1000) / 10
        : 0;
  }

  const grandTotals = rows.reduce(
    (acc, r) => ({
      groupCount: acc.groupCount + 1,
      customerCount: acc.customerCount + r.customerCount,
      openingBalance: roundMoney(acc.openingBalance + r.openingBalance),
      creditSales: roundMoney(acc.creditSales + r.creditSales),
      returnsTotal: roundMoney(acc.returnsTotal + r.returnsTotal),
      collectionsTotal: roundMoney(acc.collectionsTotal + r.collectionsTotal),
      closingBalance: roundMoney(acc.closingBalance + r.closingBalance),
    }),
    {
      groupCount: 0,
      customerCount: 0,
      openingBalance: 0,
      creditSales: 0,
      returnsTotal: 0,
      collectionsTotal: 0,
      closingBalance: 0,
    }
  );

  return { rows, grandTotals };
}

export interface ItemGroupTotalRow {
  groupKey: string;
  groupName: string;
  itemCount: number;
  totalQty: number;
  totalCostValue: number;
  totalSellValue: number;
  expectedProfit: number;
  sharePercent: number;
}

export function buildItemGroupTotalsReport(items: InventoryItem[]): {
  rows: ItemGroupTotalRow[];
  grandTotals: {
    groupCount: number;
    itemCount: number;
    totalQty: number;
    totalCostValue: number;
    totalSellValue: number;
    expectedProfit: number;
  };
} {
  const map = new Map<string, ItemGroupTotalRow>();
  for (const it of items) {
    const groupName = (it.itemType || 'عام').trim() || 'عام';
    const key = groupName.toLowerCase();
    const qty = getItemTotalStock(it);
    const costVal = roundMoney(qty * (Number(it.costPrice) || 0));
    const sellVal = roundMoney(qty * (Number(it.sellPrice) || 0));
    const profit = roundMoney(sellVal - costVal);

    const existing = map.get(key);
    if (existing) {
      existing.itemCount += 1;
      existing.totalQty = roundMoney(existing.totalQty + qty);
      existing.totalCostValue = roundMoney(existing.totalCostValue + costVal);
      existing.totalSellValue = roundMoney(existing.totalSellValue + sellVal);
      existing.expectedProfit = roundMoney(existing.expectedProfit + profit);
    } else {
      map.set(key, {
        groupKey: key,
        groupName,
        itemCount: 1,
        totalQty: roundMoney(qty),
        totalCostValue: costVal,
        totalSellValue: sellVal,
        expectedProfit: profit,
        sharePercent: 0,
      });
    }
  }

  const rows = Array.from(map.values()).sort((a, b) => b.totalCostValue - a.totalCostValue);
  const totalCostPositive = rows.reduce((s, r) => s + Math.max(0, r.totalCostValue), 0);
  for (const r of rows) {
    r.sharePercent =
      totalCostPositive > 0 && r.totalCostValue > 0
        ? Math.round((r.totalCostValue / totalCostPositive) * 1000) / 10
        : 0;
  }

  const grandTotals = rows.reduce(
    (acc, r) => ({
      groupCount: acc.groupCount + 1,
      itemCount: acc.itemCount + r.itemCount,
      totalQty: roundMoney(acc.totalQty + r.totalQty),
      totalCostValue: roundMoney(acc.totalCostValue + r.totalCostValue),
      totalSellValue: roundMoney(acc.totalSellValue + r.totalSellValue),
      expectedProfit: roundMoney(acc.expectedProfit + r.expectedProfit),
    }),
    {
      groupCount: 0,
      itemCount: 0,
      totalQty: 0,
      totalCostValue: 0,
      totalSellValue: 0,
      expectedProfit: 0,
    }
  );

  return { rows, grandTotals };
}

export interface SupplierGroupTotalRow {
  groupKey: string;
  groupName: string;
  supplierCount: number;
  openingBalance: number;
  purchasesTotal: number;
  returnsTotal: number;
  paymentsTotal: number;
  closingBalance: number;
  sharePercent: number;
}

export function buildSupplierGroupTotalsReport(params: {
  suppliers: Supplier[];
  invoices: Invoice[];
  vouchers: Voucher[];
  fromDate?: string;
  toDate?: string;
}): {
  rows: SupplierGroupTotalRow[];
  grandTotals: {
    groupCount: number;
    supplierCount: number;
    openingBalance: number;
    purchasesTotal: number;
    returnsTotal: number;
    paymentsTotal: number;
    closingBalance: number;
  };
} {
  const { suppliers, invoices, vouchers, fromDate, toDate } = params;
  const invBySup = new Map<string, Invoice[]>();
  const vchBySup = new Map<string, Voucher[]>();

  for (const inv of invoices) {
    if (!isPostedInvoiceDoc(inv)) continue;
    if (inv.type !== 'purchase' && inv.type !== 'purchase_return') continue;
    if (fromDate && inv.date < fromDate) continue;
    if (toDate && inv.date > toDate) continue;
    if (!inv.partyId) continue;
    const list = invBySup.get(inv.partyId) || [];
    list.push(inv);
    invBySup.set(inv.partyId, list);
  }
  for (const v of vouchers) {
    if (!isPostedVoucherDoc(v)) continue;
    if (v.type !== 'payment_supplier' || !v.partyId) continue;
    if (fromDate && v.date < fromDate) continue;
    if (toDate && v.date > toDate) continue;
    const list = vchBySup.get(v.partyId) || [];
    list.push(v);
    vchBySup.set(v.partyId, list);
  }

  const map = new Map<string, SupplierGroupTotalRow>();
  for (const s of suppliers) {
    const groupName = (s.city || 'بدون منطقة / مدينة').trim() || 'بدون منطقة / مدينة';
    const key = groupName.toLowerCase();
    let bucket = map.get(key);
    if (!bucket) {
      bucket = {
        groupKey: key,
        groupName,
        supplierCount: 0,
        openingBalance: 0,
        purchasesTotal: 0,
        returnsTotal: 0,
        paymentsTotal: 0,
        closingBalance: 0,
        sharePercent: 0,
      };
      map.set(key, bucket);
    }

    let purchasesTotal = 0;
    let returnsTotal = 0;
    for (const inv of invBySup.get(s.id) || []) {
      if (inv.type === 'purchase') purchasesTotal = roundMoney(purchasesTotal + inv.netTotal);
      else if (inv.type === 'purchase_return') returnsTotal = roundMoney(returnsTotal + inv.netTotal);
    }

    let paymentsTotal = 0;
    for (const v of vchBySup.get(s.id) || []) {
      if (v.direction === 'out') paymentsTotal = roundMoney(paymentsTotal + v.amount);
      else if (v.direction === 'in') paymentsTotal = roundMoney(paymentsTotal - v.amount);
    }

    bucket.supplierCount += 1;
    bucket.openingBalance = roundMoney(bucket.openingBalance + (Number(s.openingBalance) || 0));
    bucket.purchasesTotal = roundMoney(bucket.purchasesTotal + purchasesTotal);
    bucket.returnsTotal = roundMoney(bucket.returnsTotal + returnsTotal);
    bucket.paymentsTotal = roundMoney(bucket.paymentsTotal + paymentsTotal);
    bucket.closingBalance = roundMoney(bucket.closingBalance + (Number(s.balance) || 0));
  }

  const rows = Array.from(map.values()).sort((a, b) => b.closingBalance - a.closingBalance);
  const posSum = rows.reduce((s, r) => s + Math.max(0, r.closingBalance), 0);
  for (const r of rows) {
    r.sharePercent =
      posSum > 0 && r.closingBalance > 0
        ? Math.round((r.closingBalance / posSum) * 1000) / 10
        : 0;
  }

  const grandTotals = rows.reduce(
    (acc, r) => ({
      groupCount: acc.groupCount + 1,
      supplierCount: acc.supplierCount + r.supplierCount,
      openingBalance: roundMoney(acc.openingBalance + r.openingBalance),
      purchasesTotal: roundMoney(acc.purchasesTotal + r.purchasesTotal),
      returnsTotal: roundMoney(acc.returnsTotal + r.returnsTotal),
      paymentsTotal: roundMoney(acc.paymentsTotal + r.paymentsTotal),
      closingBalance: roundMoney(acc.closingBalance + r.closingBalance),
    }),
    {
      groupCount: 0,
      supplierCount: 0,
      openingBalance: 0,
      purchasesTotal: 0,
      returnsTotal: 0,
      paymentsTotal: 0,
      closingBalance: 0,
    }
  );

  return { rows, grandTotals };
}

/**
 * يبني كشف حساب مورد تفصيلي/تجميعي مع عزل الفروع والرصيد المرحّل ما قبل الفترة.
 * الرصيد الموجب = مستحق للمورد (دائن للمورد).
 */
export function buildScopedSupplierStatement(params: {
  supplier: Supplier;
  invoices: Invoice[];
  vouchers: Voucher[];
  branches: Branch[];
  scopeBranchId: string | 'all';
  symbol: string;
  fromDate?: string;
  toDate?: string;
  detailed?: boolean;
  includeCashInvoices?: boolean;
}): {
  openingBalance: number;
  totalCredit: number; // مشتريات آجل تزيد المستحق للمورد
  totalDebit: number; // مرتجعات وسدادات تقلل المستحق للمورد
  closingBalance: number;
  rows: CustomerStatementLineItem[];
} {
  const {
    supplier,
    invoices,
    vouchers,
    branches,
    scopeBranchId,
    symbol,
    fromDate,
    toDate,
    detailed = true,
    includeCashInvoices = false,
  } = params;

  const isGlobalScope = scopeBranchId === 'all';
  const branchName = (bid: string) => branches.find((b) => b.id === bid)?.name || 'فرع';

  interface RawRow {
    id: string;
    date: string;
    createdAt: string;
    docNumber: string;
    docKind: CustomerStatementLineItem['docKind'];
    branchId: string;
    debit: number;
    credit: number;
    notes: string;
  }

  const rawRows: RawRow[] = [];

  for (const inv of invoices) {
    if (inv.partyId !== supplier.id) continue;
    if (!isGlobalScope && inv.branchId !== scopeBranchId) continue;
    if (inv.type !== 'purchase' && inv.type !== 'purchase_return') continue;
    if (!isPostedInvoiceDoc(inv)) continue;
    const isPurchase = inv.type === 'purchase';
    const amt = roundMoney(inv.netTotal);

    if (inv.paymentMethod === 'cash') {
      if (!includeCashInvoices) continue;
      rawRows.push({
        id: `sup-cash-${inv.id}`,
        date: inv.date,
        createdAt: inv.createdAt || inv.date,
        docNumber: inv.invoiceNumber,
        docKind: 'cash_invoice',
        branchId: inv.branchId,
        debit: amt,
        credit: amt,
        notes: `${detailed ? buildDetailedInvoiceStatementNote(inv, symbol) : `${isPurchase ? 'شراء نقدي' : 'مرتجع شراء نقدي'} رقم ${inv.invoiceNumber}`} [نقدي — لا يؤثر على الرصيد الآجل]`,
      });
      continue;
    }

    rawRows.push({
      id: `sup-inv-${inv.id}`,
      date: inv.date,
      createdAt: inv.createdAt || inv.date,
      docNumber: inv.invoiceNumber,
      docKind: isPurchase ? 'invoice' : 'return',
      branchId: inv.branchId,
      debit: isPurchase ? 0 : amt,
      credit: isPurchase ? amt : 0,
      notes: detailed
        ? buildDetailedInvoiceStatementNote(inv, symbol)
        : `${isPurchase ? 'فاتورة مشتريات' : 'مرتجع مشتريات'} رقم ${inv.invoiceNumber}`,
    });
  }

  for (const v of vouchers) {
    if (v.partyId !== supplier.id) continue;
    if (v.type !== 'payment_supplier') continue;
    if (!isGlobalScope && v.branchId !== scopeBranchId) continue;
    if (!isPostedVoucherDoc(v)) continue;
    const isOut = v.direction === 'out';
    const amt = roundMoney(v.amount);
    rawRows.push({
      id: `sup-vch-${v.id}`,
      date: v.date,
      createdAt: v.createdAt || v.date,
      docNumber: v.voucherNumber,
      docKind: 'voucher',
      branchId: v.branchId,
      debit: isOut ? amt : 0,
      credit: isOut ? 0 : amt,
      notes: v.notes?.trim()
        ? `${isOut ? 'سند صرف للمورد' : 'سند قبض من المورد'} رقم ${v.voucherNumber} — ${v.notes.trim()}`
        : `${isOut ? 'سند صرف للمورد' : 'سند قبض من المورد'} رقم ${v.voucherNumber}`,
    });
  }

  rawRows.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.docNumber.localeCompare(b.docNumber)
  );

  const includeOpening = isGlobalScope || supplier.branchId === scopeBranchId;
  let openingBalance = includeOpening ? roundMoney(supplier.openingBalance || 0) : 0;

  if (fromDate) {
    for (const r of rawRows) {
      if (r.date < fromDate) {
        openingBalance = roundMoney(openingBalance + r.credit - r.debit);
      }
    }
  }

  let running = openingBalance;
  let totalDebit = 0;
  let totalCredit = 0;
  const rows: CustomerStatementLineItem[] = [];

  if (openingBalance !== 0 || rawRows.length === 0) {
    rows.push({
      id: `sup-opening-${supplier.id}`,
      date: fromDate || supplier.createdAt?.slice(0, 10) || '',
      docNumber: '—',
      docKind: 'opening',
      branchId: supplier.branchId,
      branchName: branchName(supplier.branchId),
      debit: openingBalance < 0 ? Math.abs(openingBalance) : 0,
      credit: openingBalance > 0 ? openingBalance : 0,
      balanceAfter: openingBalance,
      notes: fromDate ? 'رصيد مرحّل / افتتاحي ما قبل الفترة' : 'الرصيد الافتتاحي للمورد',
    });
  }

  for (const r of rawRows) {
    if (fromDate && r.date < fromDate) continue;
    if (toDate && r.date > toDate) continue;
    running = roundMoney(running + r.credit - r.debit);
    totalDebit = roundMoney(totalDebit + r.debit);
    totalCredit = roundMoney(totalCredit + r.credit);
    rows.push({
      id: r.id,
      date: r.date,
      docNumber: r.docNumber,
      docKind: r.docKind,
      branchId: r.branchId,
      branchName: branchName(r.branchId),
      debit: r.debit,
      credit: r.credit,
      balanceAfter: running,
      notes: r.notes,
    });
  }

  return {
    openingBalance,
    totalDebit,
    totalCredit,
    closingBalance: running,
    rows,
  };
}


