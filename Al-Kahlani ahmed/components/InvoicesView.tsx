import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Eye,
  FileText,
  MessageCircle,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldAlert,
  Star,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import {
  buildSmsUrl,
  buildVisualBlockMessage,
  buildWhatsAppUrl,
  formatTemplateMessage,
  getBranchPrintHeader,
  getResolvedMessaging,
  hasPermission,
} from '../utils/erpHelpers';
import {
  filterCashboxesForUser,
  filterWarehousesForUser,
  generateNextSmartCode,
  getResolvedNumbering,
  hasBranchPermission,
  resolveDefaultCashboxId,
  resolveDefaultWarehouseId,
} from '../utils/rbacNumbering';
import { detectInvoiceAnomalyWarnings } from '../utils/alertsOversightEngine';
import type {
  EligibilityResult,
  InventoryItem,
  Invoice,
  InvoiceLine,
  InvoiceType,
  PaymentMethod,
  ViewMode,
} from '../types/accounting';
import {
  calculateInvoiceTotals,
  daysBetween,
  evaluateSpecialItemEligibility,
  formatMoney,
  getInvoiceTypeLabel,
  getItemWarehouseStock,
  roundMoney,
  scopeByBranch,
} from '../utils/rules';
import { buildGlobalCatalogItemsForBranch } from '../utils/masterCatalogService';
import { AutocompleteSelect, type AutocompleteOption } from './ui/AutocompleteSelect';
import { AdminBranchScopeBar } from './ui/AdminBranchScopeBar';
import { SmartDateRangeBar } from './ui/SmartDateRangeBar';
import {
  formatEnglishDateTime,
  groupRecordsByDay,
  isDateInRange,
  resolveDateRangePreset,
  type DateRangePreset,
} from '../utils/dateFilterHelpers';
import { computeUnitPriceFromBase } from '../utils/inventoryUnitsService';

interface InvoicesViewProps {
  invoiceType: InvoiceType;
}

interface PendingOverride {
  item: InventoryItem;
  qty: number;
  unitPrice: number;
  result: EligibilityResult;
}

export function InvoicesView({ invoiceType }: InvoicesViewProps) {
  const {
    state,
    currentUser,
    activeBranchId,
    setActiveBranchId,
    setActiveNav,
    jumpToRecord,
    workingBranchId,
    todayIso,
    deepLink,
    clearDeepLink,
    createInvoice,
    updateInvoice,
    deleteInvoice,
    createVoucher,
    logCustomerMessage,
    updateSettings,
    pushToast,
  } = useStore();

  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editWarehouseId, setEditWarehouseId] = useState('');
  const [editPaymentMethod, setEditPaymentMethod] = useState<PaymentMethod>('credit');
  const [editCashboxId, setEditCashboxId] = useState('');
  const [editLines, setEditLines] = useState<InvoiceLine[]>([]);
  const [editAddItemId, setEditAddItemId] = useState('');
  const [editAddUnitName, setEditAddUnitName] = useState('');
  const [editAddQty, setEditAddQty] = useState('1');
  const [editAddPrice, setEditAddPrice] = useState('');
  const [editDiscount, setEditDiscount] = useState('0');
  const [editNotes, setEditNotes] = useState('');
  const [editReason, setEditReason] = useState('');

  const [quickReceiptInvoice, setQuickReceiptInvoice] = useState<Invoice | null>(null);
  const [qrAmount, setQrAmount] = useState('');
  const [qrCashboxId, setQrCashboxId] = useState('');
  const [qrNotes, setQrNotes] = useState('');
  const [qrError, setQrError] = useState('');

  const [viewMode, setViewMode] = useState<ViewMode>('form');
  const [date, setDate] = useState(todayIso);
  const [warehouseId, setWarehouseId] = useState('');
  const [partyId, setPartyId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('credit');
  const [cashboxId, setCashboxId] = useState('');
  const [selectedItemId, setSelectedItemId] = useState('');
  const [selectedUnitName, setSelectedUnitName] = useState('');
  const [qtyInput, setQtyInput] = useState('');
  const [bonusInput, setBonusInput] = useState('');
  const [priceInput, setPriceInput] = useState('');
  const [lines, setLines] = useState<InvoiceLine[]>([]);
  const [discountInput, setDiscountInput] = useState('');
  const [quickReceiptInput, setQuickReceiptInput] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [ruleBanner, setRuleBanner] = useState<EligibilityResult | null>(null);
  const [pendingOverride, setPendingOverride] = useState<PendingOverride | null>(null);
  const [overrideNote, setOverrideNote] = useState('');
  const [searchList, setSearchList] = useState('');
  const [datePreset, setDatePreset] = useState<DateRangePreset>('today');
  const [fromDate, setFromDate] = useState(() => resolveDateRangePreset('today', todayIso).fromDate);
  const [toDate, setToDate] = useState(() => resolveDateRangePreset('today', todayIso).toDate);
  const [previewInvoice, setPreviewInvoice] = useState<Invoice | null>(null);
  const [previewPaper, setPreviewPaper] = useState<
    'a4' | 'a4_half_top' | 'a4_duplicate' | 'a5' | 'thermal80' | 'thermal58'
  >(() => state.settings.defaultPrintPaper || 'a4');
  const [inspectedInvoice, setInspectedInvoice] = useState<Invoice | null>(null);
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const [navRecordIdx, setNavRecordIdx] = useState<number>(-1);
  // Mobile-first ERP modals
  const [addItemModalOpen, setAddItemModalOpen] = useState(false);
  const [hideModalAfterSave, setHideModalAfterSave] = useState(false);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [favoritesModalOpen, setFavoritesModalOpen] = useState(false);
  const [lineOptionsTarget, setLineOptionsTarget] = useState<InvoiceLine | null>(null);
  const [lineEditQty, setLineEditQty] = useState('');
  const [lineEditPrice, setLineEditPrice] = useState('');
  const discountInputRef = React.useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!addItemModalOpen && !favoritesModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (addItemModalOpen) setAddItemModalOpen(false);
        if (favoritesModalOpen) setFavoritesModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [addItemModalOpen, favoritesModalOpen]);

  const isCustomerDoc = invoiceType === 'sale' || invoiceType === 'sale_return';
  const isSale = invoiceType === 'sale';
  const symbol = state.settings.currencySymbol;
  const logoSrc = state.settings.companyLogoDataUrl || DEFAULT_BRAND_LOGO;

  // Auto-open invoice preview when jumped to from Daily Logs / Audit Logs / Cashbox Ledger corner link
  useEffect(() => {
    const expectedNav =
      invoiceType === 'sale'
        ? 'sales'
        : invoiceType === 'purchase'
        ? 'purchases'
        : invoiceType === 'sale_return'
        ? 'sales_return'
        : 'purchases_return';
    if (deepLink?.nav === expectedNav && deepLink.recordId) {
      const targetInv = state.invoices.find((i) => i.id === deepLink.recordId);
      if (targetInv) {
        setViewMode('datasheet');
        setPreviewInvoice(targetInv);
      }
      clearDeepLink();
    }
  }, [deepLink, clearDeepLink, invoiceType, state.invoices]);

  const sendInvoiceMessage = (inv: Invoice, channel: 'whatsapp' | 'sms') => {
    const cust = state.customers.find((c) => c.id === inv.partyId);
    const phone = cust?.phone || '';
    if (!phone) {
      pushToast('warning', 'لا يوجد رقم هاتف مسجل لهذا العميل.');
      return;
    }
    const msgCfg = getResolvedMessaging(state.settings);
    const useCustom = Boolean(msgCfg.useCustomTemplates);
    const body = useCustom || !msgCfg.invoiceBlocks
      ? formatTemplateMessage(msgCfg.invoiceTemplate, {
          customer: inv.partyName,
          docNo: inv.invoiceNumber,
          amount: formatMoney(inv.netTotal, symbol),
          balance: formatMoney(cust?.balance ?? inv.netTotal, symbol),
          company: state.settings.companyName,
          phone: state.settings.phone,
          date: inv.date,
        })
      : buildVisualBlockMessage({
          blocks: msgCfg.invoiceBlocks,
          kind: 'invoice',
          headerTitle: 'فاتورة',
          values: {
            customerName: inv.partyName,
            amount: formatMoney(inv.netTotal, symbol),
            newBalance: formatMoney(cust?.balance ?? inv.netTotal, symbol),
            docNo: inv.invoiceNumber,
            date: inv.date,
            company: state.settings.companyName,
            phone: state.settings.phone,
          },
        });
    logCustomerMessage({
      customerId: inv.partyId,
      customerName: inv.partyName,
      phone,
      channel,
      mode: msgCfg.mode,
      body,
    });
    const href = channel === 'whatsapp' ? buildWhatsAppUrl(phone, body) : buildSmsUrl(phone, body);
    const a = document.createElement('a');
    a.href = href;
    if (channel === 'whatsapp') {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    a.click();
    pushToast('info', `تم تجهيز رسالة ${channel === 'whatsapp' ? 'واتساب' : 'SMS'} للعميل ${inv.partyName}.`);
  };

  const workingBranch = state.branches.find((b) => b.id === workingBranchId);

  const branchWarehouses = useMemo(
    () =>
      filterWarehousesForUser(
        state.warehouses.filter((w) => w.branchId === workingBranchId),
        currentUser
      ),
    [state.warehouses, workingBranchId, currentUser]
  );
  const branchCashboxes = useMemo(
    () =>
      filterCashboxesForUser(
        state.cashboxes.filter((cb) => cb.branchId === workingBranchId),
        currentUser
      ),
    [state.cashboxes, workingBranchId, currentUser]
  );
  const branchCustomers = useMemo(
    () => state.customers.filter((c) => c.branchId === workingBranchId),
    [state.customers, workingBranchId]
  );
  const branchSuppliers = useMemo(
    () => state.suppliers.filter((s) => s.branchId === workingBranchId),
    [state.suppliers, workingBranchId]
  );
  const branchItems = useMemo(() => {
    if (state.settings.showGlobalItemCatalogInBranches === false) {
      return state.items.filter((i) => i.branchId === workingBranchId);
    }
    const whIds = new Set(state.warehouses.filter((w) => w.branchId === workingBranchId).map((w) => w.id));
    return buildGlobalCatalogItemsForBranch({
      items: state.items,
      masterItems: state.masterItems,
      branchId: workingBranchId,
      branchWarehouseIds: whIds,
      role: currentUser?.role,
    });
  }, [
    state.items,
    state.masterItems,
    state.warehouses,
    state.settings.showGlobalItemCatalogInBranches,
    workingBranchId,
    currentUser?.role,
  ]);

  // Reset form defaults when switching branch or invoice type
  useEffect(() => {
    setWarehouseId(resolveDefaultWarehouseId(state.warehouses, workingBranch, currentUser));
    setCashboxId(resolveDefaultCashboxId(state.cashboxes, workingBranch, currentUser));
    setPartyId('');
    setSelectedItemId('');
    setPriceInput('');
    setQtyInput('');
    setBonusInput('');
    setLines([]);
    setDiscountInput('');
    setQuickReceiptInput('');
    setNotes('');
    setFormError('');
    setRuleBanner(null);
  }, [workingBranchId, invoiceType, branchWarehouses.length, branchCashboxes.length]);

  const selectedCustomer = useMemo(
    () =>
      isCustomerDoc && partyId && partyId !== 'cash_customer'
        ? branchCustomers.find((c) => c.id === partyId) ?? null
        : null,
    [isCustomerDoc, partyId, branchCustomers]
  );

  const selectedSupplier = useMemo(
    () => (!isCustomerDoc && partyId ? branchSuppliers.find((s) => s.id === partyId) ?? null : null),
    [isCustomerDoc, partyId, branchSuppliers]
  );

  const selectedItem = useMemo(
    () => branchItems.find((i) => i.id === selectedItemId) ?? null,
    [branchItems, selectedItemId]
  );

  // Auto-fill unit & price when selecting an item
  useEffect(() => {
    if (!selectedItem) {
      setSelectedUnitName('');
      setPriceInput('');
      return;
    }
    setSelectedUnitName(selectedItem.unit);
    const defaultPrice = isCustomerDoc ? selectedItem.sellPrice : selectedItem.costPrice;
    setPriceInput(String(defaultPrice));
  }, [selectedItemId, isCustomerDoc]);

  // Clear stale special-item error banner when customer changes
  useEffect(() => {
    setRuleBanner(null);
    setFormError('');
  }, [partyId]);

  const partyOptions: AutocompleteOption[] = useMemo(() => {
    if (isCustomerDoc) {
      const opts: AutocompleteOption[] = [];
      if (!state.settings.hideCashCustomerOption && isSale) {
        opts.push({
          id: 'cash_customer',
          label: 'عميل نقدي مباشر',
          sublabel: 'بيع فوري بدون فتح حساب ذمة',
          rightText: 'نقدي',
          rightTone: 'neutral',
          keywords: 'نقدي مباشر cash',
        });
      }
      for (const c of branchCustomers) {
        const reg = state.regions.find((r) => r.id === c.regionId)?.name ?? '';
        const grp = state.customerGroups.find((g) => g.id === c.groupId)?.name ?? '';
        const days = c.lastPaymentDate ? daysBetween(c.lastPaymentDate, date) : null;
        opts.push({
          id: c.id,
          label: c.name,
          sublabel: `${reg || 'بدون منطقة'}${grp ? ` · ${grp}` : ''}${
            days !== null ? ` · آخر سداد قبل ${days} يوم` : ' · لا يوجد سداد'
          }`,
          rightText: formatMoney(c.balance, symbol),
          rightTone: c.balance > 1000 ? 'warning' : 'neutral',
          keywords: `${c.code} ${c.phone} ${reg}`,
        });
      }
      return opts;
    }
    return branchSuppliers.map((s) => ({
      id: s.id,
      label: s.name,
      sublabel: `${s.city || 'بدون مدينة'} · ${s.phone || 'بدون هاتف'}`,
      rightText: formatMoney(s.balance, symbol),
      rightTone: 'neutral',
      keywords: `${s.code} ${s.phone} ${s.city}`,
    }));
  }, [
    isCustomerDoc,
    isSale,
    branchCustomers,
    branchSuppliers,
    state.regions,
    state.customerGroups,
    state.settings.hideCashCustomerOption,
    date,
    symbol,
  ]);

  const itemOptions: AutocompleteOption[] = useMemo(() => {
    return branchItems
      .filter((i) => {
        if (state.settings.showZeroStockItems) return true;
        if (!isSale && invoiceType !== 'purchase_return') return true;
        return getItemWarehouseStock(i, warehouseId) > 0;
      })
      .map((i) => {
        const avail = getItemWarehouseStock(i, warehouseId);
        const sg = i.specialGroupId
          ? state.specialGroups.find((g) => g.id === i.specialGroupId)
          : null;
        return {
          id: i.id,
          label: i.name,
          sublabel: `${i.code} · ${i.itemType} · ${i.unit}${
            sg ? ` · مميز (${sg.name})` : ''
          }`,
          rightText: `المتاح: ${avail} · ${formatMoney(
            isCustomerDoc ? i.sellPrice : i.costPrice,
            symbol
          )}`,
          rightTone: sg ? 'warning' : avail <= i.reorderLevel ? 'danger' : 'success',
          keywords: `${i.code} ${i.activeIngredient ?? ''} ${i.itemType}`,
        };
      });
  }, [
    branchItems,
    warehouseId,
    state.specialGroups,
    state.settings.showZeroStockItems,
    isSale,
    invoiceType,
    isCustomerDoc,
    symbol,
  ]);

  // Live customer eligibility summary across branch special groups
  const customerEligibilitySummary = useMemo(() => {
    if (!isSale || !selectedCustomer || !currentUser) return [];
    const groups = state.specialGroups.filter((g) => g.branchId === workingBranchId);
    return groups.map((g) => {
      const dummyItem: InventoryItem = {
        id: 'check',
        code: '',
        branchId: workingBranchId,
        name: '',
        unit: 'عبوة',
        itemType: 'حشري',
        costPrice: 0,
        sellPrice: 0,
        reorderLevel: 0,
        specialGroupId: g.id,
        stockByWarehouse: {},
        createdAt: '',
      };
      return {
        group: g,
        result: evaluateSpecialItemEligibility({
          item: dummyItem,
          specialGroup: g,
          customer: selectedCustomer,
          userRole: currentUser.role,
          referenceDate: date,
          currency: symbol,
        }),
      };
    });
  }, [isSale, selectedCustomer, currentUser, state.specialGroups, workingBranchId, date, symbol]);

  const totals = useMemo(
    () => calculateInvoiceTotals(lines, Number(discountInput || 0)),
    [lines, discountInput]
  );

  const commitLine = (
    item: InventoryItem,
    qty: number,
    unitPrice: number,
    overrideApplied = false,
    overrideReason?: string
  ) => {
    const sg = item.specialGroupId
      ? state.specialGroups.find((g) => g.id === item.specialGroupId)
      : null;
    const effUnitName = (selectedUnitName || item.unit).trim() || item.unit;
    const matchedExtra = (item.extraUnits || []).find((u) => u.unitName === effUnitName);
    const effPackFactor =
      effUnitName === item.unit
        ? 1
        : matchedExtra && matchedExtra.packFactor > 0
          ? matchedExtra.packFactor
          : 1;
    const addBaseQty = roundMoney(qty * effPackFactor);

    setLines((prev) => {
      const existing = prev.find(
        (l) =>
          l.itemId === item.id &&
          (l.unitName || l.unit) === effUnitName &&
          l.unitPrice === unitPrice
      );
      if (existing) {
        const nextQty = roundMoney(existing.quantity + qty);
        const nextBaseQty = roundMoney(nextQty * effPackFactor);
        return prev.map((l) =>
          l.id === existing.id
            ? {
                ...l,
                quantity: nextQty,
                unitName: effUnitName,
                packFactor: effPackFactor,
                quantityInBaseUnit: nextBaseQty,
                lineTotal: roundMoney(nextQty * l.unitPrice),
                overrideApplied: l.overrideApplied || overrideApplied,
                overrideReason: overrideReason || l.overrideReason,
              }
            : l
        );
      }
      return [
        ...prev,
        {
          id: `ln-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          itemId: item.id,
          itemName: item.name,
          unit: item.unit,
          unitName: effUnitName,
          packFactor: effPackFactor,
          quantityInBaseUnit: addBaseQty,
          quantity: qty,
          unitPrice,
          costPrice: item.costPrice,
          lineTotal: roundMoney(qty * unitPrice),
          isSpecial: Boolean(sg),
          specialGroupId: item.specialGroupId,
          specialGroupName: sg?.name,
          overrideApplied,
          overrideReason,
        },
      ];
    });
    setSelectedItemId('');
    setSelectedUnitName('');
    setQtyInput('');
    setBonusInput('');
    setPriceInput('');
    setBarcodeInput('');
    setFormError('');
    if (addItemModalOpen && hideModalAfterSave) {
      setAddItemModalOpen(false);
    }
  };

  const handleBarcodeSubmit = (rawCode: string) => {
    const code = rawCode.trim().toLowerCase();
    if (!code) return;
    const matched = branchItems.find(
      (it) =>
        (it.barcode || '').toLowerCase() === code ||
        it.code.toLowerCase() === code ||
        (it.extraUnits || []).some((u) => (u.barcode || '').toLowerCase() === code)
    );
    if (!matched) {
      pushToast('warning', `لم يتم العثور على صنف بالباركود: ${rawCode}`);
      return;
    }
    const extraMatch = (matched.extraUnits || []).find(
      (u) => (u.barcode || '').toLowerCase() === code
    );
    setSelectedItemId(matched.id);
    if (extraMatch) {
      setSelectedUnitName(extraMatch.unitName);
      setPriceInput(
        String(
          computeUnitPriceFromBase(matched, extraMatch.unitName, isCustomerDoc ? 'sell' : 'cost')
        )
      );
    } else {
      setSelectedUnitName(matched.unit);
      setPriceInput(String(isCustomerDoc ? matched.sellPrice : matched.costPrice));
    }
    setBarcodeInput('');
    setAddItemModalOpen(true);
  };

  const handleAddLine = () => {
    setFormError('');
    setRuleBanner(null);
    if (!currentUser) return;
    if (!selectedItem) {
      setFormError('يرجى اختيار الصنف أولاً.');
      return;
    }
    const qty = Number(qtyInput);
    const unitPrice = Number(priceInput);
    if (!qty || qty <= 0) {
      setFormError('يرجى إدخال كمية صحيحة أكبر من صفر.');
      return;
    }
    if (Number.isNaN(unitPrice) || unitPrice < 0) {
      setFormError('يرجى إدخال سعر صحيح.');
      return;
    }

    const effUnitName = (selectedUnitName || selectedItem.unit).trim() || selectedItem.unit;
    const matchedExtra = (selectedItem.extraUnits || []).find((u) => u.unitName === effUnitName);
    const effPackFactor =
      effUnitName === selectedItem.unit
        ? 1
        : matchedExtra && matchedExtra.packFactor > 0
          ? matchedExtra.packFactor
          : 1;
    const reqBaseQty = roundMoney(qty * effPackFactor);

    if (isSale || invoiceType === 'purchase_return') {
      const avail = getItemWarehouseStock(selectedItem, warehouseId);
      const alreadyInCartBase = lines
        .filter((l) => l.itemId === selectedItem.id)
        .reduce(
          (s, l) => s + (l.quantityInBaseUnit && l.quantityInBaseUnit > 0 ? l.quantityInBaseUnit : l.quantity),
          0
        );
      if (reqBaseQty + alreadyInCartBase > avail) {
        setFormError(
          `الكمية المطلوبة (${reqBaseQty + alreadyInCartBase} ${selectedItem.unit}) تتجاوز الرصيد المتوفر في المخزن (${avail} ${selectedItem.unit}).`
        );
        return;
      }
    }

    // Section 6 Smart Special-Item Check on sales
    if (isSale && selectedItem.specialGroupId) {
      if (!partyId) {
        setFormError('يرجى اختيار العميل أولاً للتحقق من أهليته لشراء الأصناف المميزة.');
        return;
      }
      const sg = state.specialGroups.find((g) => g.id === selectedItem.specialGroupId) ?? null;
      const result = evaluateSpecialItemEligibility({
        item: selectedItem,
        specialGroup: sg,
        customer: selectedCustomer,
        userRole: currentUser.role,
        referenceDate: date,
        currency: symbol,
      });

      if (result.decision === 'block') {
        setRuleBanner(result);
        return;
      }
      if (result.decision === 'warn_override') {
        setPendingOverride({ item: selectedItem, qty, unitPrice, result });
        setOverrideNote('');
        return;
      }
      if (result.decision === 'allow_admin_notice') {
        setRuleBanner(result);
        commitLine(selectedItem, qty, unitPrice, true, 'سماح مباشر من مدير النظام');
        return;
      }
    }

    commitLine(selectedItem, qty, unitPrice);
  };

  const handleConfirmOverride = () => {
    if (!pendingOverride) return;
    commitLine(
      pendingOverride.item,
      pendingOverride.qty,
      pendingOverride.unitPrice,
      true,
      overrideNote.trim() || 'تجاوز تحذير بصلاحية موظف موثوق'
    );
    pushToast('warning', `تم تجاوز التحذير وإضافة "${pendingOverride.item.name}" وتسجيل ذلك للتدقيق.`);
    setPendingOverride(null);
    setOverrideNote('');
  };

  const handleNewInvoice = () => {
    setPartyId('');
    setSelectedItemId('');
    setSelectedUnitName('');
    setQtyInput('');
    setBonusInput('');
    setPriceInput('');
    setLines([]);
    setDiscountInput('');
    setQuickReceiptInput('');
    setNotes('');
    setFormError('');
    setRuleBanner(null);
  };

  const anomalyCheck = useMemo(() => {
    if (!currentUser || lines.length === 0 || !partyId) {
      return { warnings: [] as string[], requiresAdminApproval: false };
    }
    const allowBelowCost =
      currentUser.role === 'admin' ||
      hasBranchPermission(currentUser, workingBranchId, 'canEditInvoicePrices');
    return detectInvoiceAnomalyWarnings({
      candidate: {
        branchId: workingBranchId,
        type: invoiceType,
        partyId,
        subtotal: totals.subtotal,
        discount: Number(discountInput || 0),
        netTotal: totals.netTotal,
        lines,
      },
      existingInvoices: state.invoices,
      allowBelowCost,
    });
  }, [
    currentUser,
    workingBranchId,
    invoiceType,
    partyId,
    totals.subtotal,
    totals.netTotal,
    discountInput,
    lines,
    state.invoices,
  ]);

  const handleSaveInvoice = (explicitPrint = false) => {
    setFormError('');
    const partyName =
      partyId === 'cash_customer'
        ? 'عميل نقدي مباشر'
        : isCustomerDoc
        ? selectedCustomer?.name ?? ''
        : selectedSupplier?.name ?? '';

    const effectivePayment: PaymentMethod = partyId === 'cash_customer' ? 'cash' : paymentMethod;
    const inlineQuickReceipt =
      isSale && effectivePayment === 'credit' && partyId !== 'cash_customer'
        ? Math.max(0, Number(quickReceiptInput || 0))
        : 0;

    const res = createInvoice({
      type: invoiceType,
      warehouseId,
      date,
      partyId,
      partyName,
      regionId: selectedCustomer?.regionId,
      paymentMethod: effectivePayment,
      cashboxId: effectivePayment === 'cash' ? cashboxId : undefined,
      lines,
      discount: Number(discountInput || 0),
      quickReceiptAmount: inlineQuickReceipt > 0 ? inlineQuickReceipt : undefined,
      notes,
    });

    if (!res.ok) {
      setFormError(res.error || 'تعذّر حفظ الفاتورة.');
      return;
    }
    if (res.invoice) {
      const shouldPrint = Boolean(explicitPrint || state.settings.autoPrintAfterSave);
      if (shouldPrint) {
        setPreviewPaper(state.settings.defaultPrintPaper || 'a4');
        setPreviewInvoice(res.invoice);
        setTimeout(() => window.print(), 250);
      } else {
        pushToast('success', `تم حفظ الفاتورة رقم ${res.invoice.invoiceNumber} بنجاح.`);
      }
    }
    handleNewInvoice();
  };

  const handleSaveAndPrint = () => {
    handleSaveInvoice(true);
  };

  const scopedInvoices = useMemo(() => {
    if (!currentUser) return [];
    const list = scopeByBranch(
      state.invoices.filter((i) => i.type === invoiceType),
      activeBranchId,
      currentUser.role,
      currentUser.branchId
    ).filter((i) => isDateInRange(i.date, fromDate, toDate));
    const q = searchList.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (i) =>
        i.invoiceNumber.toLowerCase().includes(q) ||
        i.partyName.toLowerCase().includes(q) ||
        i.date.includes(q)
    );
  }, [state.invoices, invoiceType, activeBranchId, currentUser, searchList, fromDate, toDate]);

  const groupedScopedInvoices = useMemo(
    () => groupRecordsByDay(scopedInvoices, (inv) => inv.date),
    [scopedInvoices]
  );

  const scopedAllTypeInvoices = useMemo(() => {
    if (!currentUser) return [];
    return scopeByBranch(
      state.invoices.filter((i) => i.type === invoiceType),
      activeBranchId,
      currentUser.role,
      currentUser.branchId
    );
  }, [state.invoices, invoiceType, activeBranchId, currentUser]);

  const invoiceKpis = useMemo(() => {
    let totalNet = 0;
    let cashTotal = 0;
    let creditTotal = 0;
    let cashCount = 0;
    let creditCount = 0;
    for (const inv of scopedAllTypeInvoices) {
      totalNet += inv.netTotal;
      if (inv.paymentMethod === 'cash') {
        cashTotal += inv.netTotal;
        cashCount += 1;
      } else {
        creditTotal += inv.netTotal;
        creditCount += 1;
      }
    }
    return {
      count: scopedAllTypeInvoices.length,
      totalNet: roundMoney(totalNet),
      cashTotal: roundMoney(cashTotal),
      creditTotal: roundMoney(creditTotal),
      cashCount,
      creditCount,
    };
  }, [scopedAllTypeInvoices]);

  const estimatedSaleCost = useMemo(() => {
    if (!isSale || lines.length === 0) return 0;
    let total = 0;
    for (const ln of lines) {
      const it = branchItems.find((x) => x.id === ln.itemId);
      total += (it?.costPrice ?? 0) * ln.quantity;
    }
    return roundMoney(total);
  }, [isSale, lines, branchItems]);

  // Classic Desktop ERP Function-Key Shortcuts: F2 New, F5 Save, F7 Search/List
  useEffect(() => {
    if (!currentUser) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        setViewMode('form');
        setNavRecordIdx(-1);
        setSelectedLineId(null);
        handleNewInvoice();
      } else if (e.key === 'F5' && viewMode === 'form') {
        e.preventDefault();
        handleSaveInvoice();
      } else if (e.key === 'F7') {
        e.preventDefault();
        setViewMode((prev) => (prev === 'form' ? 'datasheet' : 'form'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!currentUser) return null;

  const totalQtySum = lines.reduce((s, l) => s + l.quantity, 0);
  const selectedCashboxObj = branchCashboxes.find((cb) => cb.id === cashboxId);
  const partyDelta =
    invoiceType === 'sale' || invoiceType === 'purchase' ? totals.netTotal : -totals.netTotal;
  const cashboxDelta =
    invoiceType === 'sale' || invoiceType === 'purchase_return' ? totals.netTotal : -totals.netTotal;
  const estimatedProfit = roundMoney(totals.netTotal - estimatedSaleCost);
  const liveLinePreviewTotal = roundMoney(
    (Number(qtyInput) > 0 ? Number(qtyInput) : 0) * (Number(priceInput) > 0 ? Number(priceInput) : 0)
  );
  const selectedItemStock = selectedItem ? getItemWarehouseStock(selectedItem, warehouseId) : 0;
  const discountPct =
    totals.subtotal > 0 ? roundMoney((Number(discountInput || 0) / totals.subtotal) * 100) : 0;

  const openEditModal = (inv: Invoice) => {
    setEditingInvoice(inv);
    setEditDate(inv.date);
    setEditWarehouseId(inv.warehouseId);
    setEditPaymentMethod(inv.paymentMethod);
    const invBranchCbs = state.cashboxes.filter((cb) => cb.branchId === inv.branchId);
    setEditCashboxId(inv.cashboxId || invBranchCbs.find((c) => c.isPrimary)?.id || invBranchCbs[0]?.id || '');
    setEditLines(inv.lines.map((l) => ({ ...l })));
    setEditAddItemId('');
    setEditAddUnitName('');
    setEditAddQty('1');
    setEditAddPrice('');
    setEditDiscount(String(inv.discount || 0));
    setEditNotes(inv.notes || '');
    setEditReason('');
  };

  const openQuickReceipt = (inv: Invoice) => {
    const invBranchCbs = state.cashboxes.filter((cb) => cb.branchId === inv.branchId);
    const primaryCb = invBranchCbs.find((c) => c.isPrimary) || invBranchCbs[0];
    setQuickReceiptInvoice(inv);
    setQrAmount(String(inv.netTotal));
    setQrCashboxId(primaryCb?.id || '');
    setQrNotes(`سند قبض سريع عن فاتورة مبيعات رقم ${inv.invoiceNumber}`);
    setQrError('');
  };

  const openInvoiceByIndex = (idx: number) => {
    if (scopedAllTypeInvoices.length === 0) return;
    const clamped = Math.max(0, Math.min(scopedAllTypeInvoices.length - 1, idx));
    setNavRecordIdx(clamped);
    setInspectedInvoice(scopedAllTypeInvoices[clamped]);
  };

  const docAccentBadge =
    invoiceType === 'sale'
      ? 'bg-emerald-700 text-white'
      : invoiceType === 'purchase'
        ? 'bg-[#1b59a3] text-white'
        : invoiceType === 'sale_return'
          ? 'bg-amber-600 text-white'
          : 'bg-purple-700 text-white';

  const workingBranchIndex = Math.max(
    1,
    state.branches.findIndex((b) => b.id === workingBranchId) + 1
  );
  const numberingCfg = getResolvedNumbering(state.settings);
  const nextDocHint = generateNextSmartCode({
    docKey: invoiceType,
    config: numberingCfg,
    existingCodes: state.invoices
      .filter(
        (i) =>
          i.type === invoiceType &&
          (numberingCfg[invoiceType]?.includeBranchCode ? true : i.branchId === workingBranchId)
      )
      .map((i) => i.invoiceNumber),
    branch: workingBranch ?? null,
    branchIndex: workingBranchIndex,
    dateIso: date,
  });

  return (
    <div className="space-y-2.5 w-full max-w-full overflow-x-hidden">
      {/* Compact Rounded Card Shell (mobile-first, matches attached layout across sales/purchases/returns) */}
      <div className="space-y-2.5 no-print">
        <AdminBranchScopeBar
          isAdmin={currentUser.role === 'admin'}
          branches={state.branches}
          value={currentUser.role === 'admin' ? activeBranchId : currentUser.branchId}
          onChange={(bid) => setActiveBranchId(bid)}
          sectionLabel={getInvoiceTypeLabel(invoiceType)}
          onOpenReports={() =>
            jumpToRecord({
              nav: 'reports',
              tab:
                invoiceType === 'purchase' || invoiceType === 'purchase_return'
                  ? 'supplier_statement'
                  : 'daily_sales',
              branchId: currentUser.role === 'admin' ? activeBranchId : currentUser.branchId,
            })
          }
          reportsLabel={
            invoiceType === 'purchase' || invoiceType === 'purchase_return'
              ? 'كشف المشتريات والموردين'
              : 'كشف المبيعات'
          }
        />
        {/* ROW 1: Compact Action Toolbar Card + Record Navigator */}
        <div
          data-testid="invoices-kpi-grid"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 shadow-xs space-y-1.5"
        >
          <div className="flex items-center gap-1 overflow-x-auto flex-nowrap sm:flex-wrap pb-0.5 sm:pb-0">
            <span
              className={`px-2 py-0.5 text-[10.5px] sm:text-[11px] font-display font-extrabold rounded-md inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${docAccentBadge}`}
            >
              <FileText className="w-3 h-3" />
              {getInvoiceTypeLabel(invoiceType)}
            </span>

            <button
              type="button"
              onClick={() => {
                setViewMode('form');
                setNavRecordIdx(-1);
                setInspectedInvoice(null);
                setSelectedLineId(null);
                handleNewInvoice();
              }}
              className="h-7 px-2 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 text-slate-800 dark:text-slate-100 inline-flex items-center gap-1 text-[10.5px] font-bold cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3 h-3 text-emerald-700 dark:text-emerald-400" />
              <span className="sm:hidden">جديد</span>
              <span className="hidden sm:inline">F2 جديد</span>
            </button>

            <button
              type="button"
              onClick={() => handleSaveInvoice(false)}
              disabled={viewMode !== 'form'}
              className="erp-btn-save h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <Save className="w-3 h-3" />
              <span>حفظ</span>
            </button>

            <button
              type="button"
              data-testid="invoice-save-and-print-btn"
              onClick={handleSaveAndPrint}
              disabled={viewMode !== 'form'}
              className="h-7 px-2 rounded-[5px] bg-amber-500 hover:bg-amber-600 text-slate-950 border border-amber-600/40 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <Printer className="w-3 h-3" />
              <span className="sm:hidden">طباعة</span>
              <span className="hidden sm:inline">حفظ وطباعة</span>
            </button>

            <button
              type="button"
              data-testid="invoice-auto-print-toggle"
              onClick={() =>
                updateSettings({ autoPrintAfterSave: !state.settings.autoPrintAfterSave })
              }
              title="تفعيل أو إلغاء فتح الطباعة الفورية بعد الحفظ"
              className={`h-7 px-2 rounded-[5px] border inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                state.settings.autoPrintAfterSave
                  ? 'bg-[#eef4fb] dark:bg-sky-950/60 border-[#1b59a3] text-[#0f3b6f] dark:text-sky-300'
                  : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400'
              }`}
            >
              <span className="sm:hidden">
                تلقائي: {state.settings.autoPrintAfterSave ? 'نعم' : 'لا'}
              </span>
              <span className="hidden sm:inline">
                طباعة تلقائية: {state.settings.autoPrintAfterSave ? 'مفعّلة' : 'مغلقة'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setViewMode('form');
                setTimeout(() => discountInputRef.current?.focus(), 60);
              }}
              className="h-7 px-2 rounded-[5px] border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 text-slate-800 dark:text-slate-100 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>خصم</span>
            </button>

            <button
              type="button"
              onClick={() => setViewMode(viewMode === 'form' ? 'datasheet' : 'form')}
              className="h-7 px-2 rounded-[5px] border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 text-slate-800 dark:text-slate-100 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
            >
              {viewMode === 'form' ? (
                <>
                  <Search className="w-3 h-3 text-[#1b59a3] dark:text-sky-400" />
                  <span className="sm:hidden">السجل ({scopedInvoices.length})</span>
                  <span className="hidden sm:inline">F7 بحث / السجل ({scopedInvoices.length})</span>
                </>
              ) : (
                <>
                  <FileText className="w-3 h-3 text-emerald-700 dark:text-emerald-400" />
                  <span>العودة للفاتورة</span>
                </>
              )}
            </button>

            {viewMode === 'form' && (
              <button
                type="button"
                disabled={!selectedLineId}
                onClick={() => {
                  if (!selectedLineId) return;
                  setLines((prev) => prev.filter((x) => x.id !== selectedLineId));
                  setSelectedLineId(null);
                }}
                className="h-7 px-2 rounded-md border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 inline-flex items-center gap-1 text-[10.5px] sm:text-[11px] font-bold cursor-pointer disabled:opacity-45 whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3 h-3" />
                <span>حذف بند</span>
              </button>
            )}

            {scopedAllTypeInvoices.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const target =
                    inspectedInvoice ||
                    scopedAllTypeInvoices[navRecordIdx >= 0 ? navRecordIdx : 0];
                  if (target) setPreviewInvoice(target);
                }}
                className="h-7 px-2 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 text-slate-800 dark:text-slate-100 inline-flex items-center gap-1 text-[10.5px] sm:text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                <Printer className="w-3 h-3 text-slate-700 dark:text-slate-300" />
                <span>{inspectedInvoice ? `طباعة ${inspectedInvoice.invoiceNumber}` : 'طباعة آخر سند'}</span>
              </button>
            )}
          </div>

          {/* Inline Record Navigator |< < [ 0 / 0 ] > >| */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 font-semibold">
              <span>
                الإجمالي:{' '}
                <strong className="font-mono tabular-nums text-slate-900 dark:text-sky-300">
                  {formatMoney(invoiceKpis.totalNet, symbol)}
                </strong>
              </span>
              <span className="hidden sm:inline text-slate-300">|</span>
              <span className="hidden sm:inline">
                نقدي:{' '}
                <strong className="font-mono tabular-nums">
                  {formatMoney(invoiceKpis.cashTotal, symbol)}
                </strong>
              </span>
              <span className="hidden sm:inline text-slate-300">|</span>
              <span className="hidden sm:inline">
                آجل:{' '}
                <strong className="font-mono tabular-nums">
                  {formatMoney(invoiceKpis.creditTotal, symbol)}
                </strong>
              </span>
            </div>

            <div className="inline-flex items-center gap-1" dir="ltr">
              <button
                type="button"
                title="الأول"
                disabled={scopedAllTypeInvoices.length === 0}
                onClick={() => openInvoiceByIndex(0)}
                className="h-6 w-6 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 inline-flex items-center justify-center cursor-pointer disabled:opacity-40"
              >
                <ChevronsLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="السابق"
                disabled={scopedAllTypeInvoices.length === 0}
                onClick={() =>
                  openInvoiceByIndex(navRecordIdx > 0 ? navRecordIdx - 1 : 0)
                }
                className="h-6 w-6 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 inline-flex items-center justify-center cursor-pointer disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="h-6 px-2.5 inline-flex items-center bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[11px] font-mono font-bold text-slate-800 dark:text-slate-100 rounded-md">
                {scopedAllTypeInvoices.length === 0
                  ? '0 / 0'
                  : `${navRecordIdx >= 0 ? navRecordIdx + 1 : scopedAllTypeInvoices.length} / ${scopedAllTypeInvoices.length}`}
              </span>
              <button
                type="button"
                title="التالي"
                disabled={scopedAllTypeInvoices.length === 0}
                onClick={() =>
                  openInvoiceByIndex(
                    navRecordIdx >= 0 ? navRecordIdx + 1 : scopedAllTypeInvoices.length - 1
                  )
                }
                className="h-6 w-6 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 inline-flex items-center justify-center cursor-pointer disabled:opacity-40"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="الأخير"
                disabled={scopedAllTypeInvoices.length === 0}
                onClick={() => openInvoiceByIndex(scopedAllTypeInvoices.length - 1)}
                className="h-6 w-6 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 inline-flex items-center justify-center cursor-pointer disabled:opacity-40"
              >
                <ChevronsRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {viewMode === 'form' ? (
          <>
            {inspectedInvoice && (
              <div
                data-testid="inspected-invoice-banner"
                className="px-3 py-2 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-300 dark:border-amber-800 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2 text-amber-950 dark:text-amber-200">
                  <span className="font-bold">معاينة السند رقم:</span>
                  <span className="font-mono font-bold px-1.5 py-0.5 bg-white dark:bg-slate-900 border border-amber-300 rounded">
                    {inspectedInvoice.invoiceNumber}
                  </span>
                  <span>·</span>
                  <span className="font-semibold">{inspectedInvoice.partyName}</span>
                  <span>·</span>
                  <span className="font-mono">{inspectedInvoice.date}</span>
                  <span>·</span>
                  <span className="font-mono font-bold">
                    {formatMoney(inspectedInvoice.netTotal, symbol)}
                  </span>
                  <span className="text-[11px] text-amber-800 dark:text-amber-300">
                    ({inspectedInvoice.lines.length} صنف)
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {inspectedInvoice.type === 'sale' &&
                    inspectedInvoice.paymentMethod === 'credit' &&
                    inspectedInvoice.partyId !== 'cash_customer' &&
                    hasBranchPermission(currentUser, inspectedInvoice.branchId, 'canCreate') && (
                      <button
                        type="button"
                        data-testid="quick-receipt-inspected-btn"
                        onClick={() => openQuickReceipt(inspectedInvoice)}
                        className="h-7 px-2.5 rounded-[3px] bg-emerald-700 hover:bg-emerald-800 text-white inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                      >
                        <Wallet className="w-3 h-3" />
                        <span>سند قبض سريع / واصل</span>
                      </button>
                    )}
                  {hasBranchPermission(currentUser, inspectedInvoice.branchId, 'canEdit') && (
                    <button
                      type="button"
                      onClick={() => openEditModal(inspectedInvoice)}
                      className="erp-btn h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                    >
                      <Pencil className="w-3 h-3 text-amber-700" />
                      <span>تعديل هذا السند</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPreviewInvoice(inspectedInvoice)}
                    className="erp-btn h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                  >
                    <Printer className="w-3 h-3" />
                    <span>طباعة السند</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInspectedInvoice(null);
                      setNavRecordIdx(-1);
                    }}
                    className="h-7 px-2 text-[11px] text-slate-600 dark:text-slate-300 hover:text-red-600 cursor-pointer"
                  >
                    إغلاق المعاينة
                  </button>
                </div>
              </div>
            )}
            {/* CARD 1: بيانات الفاتورة */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 shadow-xs space-y-2 text-xs">
              <div className="text-[11px] font-display font-extrabold text-slate-800 dark:text-slate-100">
                بيانات الفاتورة
              </div>

              <div className="grid grid-cols-2 md:grid-cols-12 gap-2 items-center">
                <div className="col-span-1 md:col-span-3 flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0">
                    رقم الفاتورة:
                  </span>
                  <input
                    type="text"
                    readOnly
                    value={nextDocHint}
                    aria-label="رقم الفاتورة"
                    className="h-8 px-2 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-center text-xs font-mono font-bold text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="col-span-1 md:col-span-3 flex items-center gap-1.5">
                  <label
                    htmlFor="invoice-date"
                    className="text-[11px] font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0"
                  >
                    التاريخ:
                  </label>
                  <input
                    id="invoice-date"
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="h-8 px-2 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-mono tabular-nums"
                  />
                </div>

                <div className="col-span-2 md:col-span-6 flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0">
                    {isCustomerDoc ? 'اسم العميل' : 'اسم المورد'}{' '}
                    <span className="text-red-600">*</span>
                  </span>
                  <div className="flex-1 min-w-0">
                    <AutocompleteSelect
                      id="invoice-party"
                      label=""
                      placeholder={
                        isCustomerDoc ? 'اختر أو ابحث باسم العميل...' : 'اختر أو ابحث باسم المورد...'
                      }
                      options={partyOptions}
                      value={partyId}
                      onChange={(id) => {
                        setPartyId(id);
                        if (id === 'cash_customer') setPaymentMethod('cash');
                      }}
                      required
                    />
                  </div>
                  <button
                    type="button"
                    title={isCustomerDoc ? 'إضافة عميل جديد' : 'إضافة مورد جديد'}
                    aria-label={isCustomerDoc ? 'إضافة عميل جديد' : 'إضافة مورد جديد'}
                    onClick={() => setActiveNav('parties')}
                    className="h-8 w-8 rounded-lg border border-[#1b59a3]/40 bg-[#eef4fb] dark:bg-slate-800 text-[#0f3b6f] dark:text-sky-300 inline-flex items-center justify-center shrink-0 cursor-pointer hover:bg-[#dce8f8]"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div
                data-testid="invoice-meta-compact-row"
                className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800"
              >
                <div className="flex items-center gap-1 h-7 px-2 max-w-[146px] min-w-0 rounded-[5px] border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px]">
                  <span className="font-bold text-slate-500 dark:text-slate-400 shrink-0">المستخدم:</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {currentUser.fullName}
                  </span>
                </div>

                <div className="flex items-center gap-1 h-7 px-2 max-w-[146px] min-w-0 rounded-[5px] border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px]">
                  <span className="font-bold text-slate-500 dark:text-slate-400 shrink-0">الفرع:</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {workingBranch?.name}
                  </span>
                </div>

                <div className="flex items-center gap-1 h-7 max-w-[148px] min-w-0">
                  <label
                    htmlFor="invoice-warehouse"
                    className="text-[11px] font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0"
                  >
                    المخزن:
                  </label>
                  <select
                    id="invoice-warehouse"
                    value={warehouseId}
                    onChange={(e) => setWarehouseId(e.target.value)}
                    className="h-7 px-1.5 w-full min-w-[84px] max-w-[104px] rounded-[5px] border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-semibold"
                  >
                    {branchWarehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center h-7 px-2 max-w-[130px] rounded-[5px] bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0">
                  {paymentMethod === 'cash' ? 'نقدي' : 'آجل على الذمة'}
                </div>
              </div>

              {paymentMethod === 'cash' ? (
                <div className="flex items-center gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <label
                    htmlFor="invoice-cashbox"
                    className="text-[11px] font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0"
                  >
                    الصندوق النقدي:
                  </label>
                  <select
                    id="invoice-cashbox"
                    value={cashboxId}
                    onChange={(e) => setCashboxId(e.target.value)}
                    className="h-8 px-2 flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
                  >
                    {branchCashboxes.map((cb) => (
                      <option key={cb.id} value={cb.id}>
                        {cb.name} ({formatMoney(cb.balance, symbol)})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                (selectedCustomer || selectedSupplier) && (() => {
                  const party = selectedCustomer || selectedSupplier!;
                  const quickPaid = isSale ? Math.max(0, Number(quickReceiptInput || 0)) : 0;
                  const debtAfter = roundMoney(party.balance + partyDelta - quickPaid);
                  const deltaDisplay = roundMoney(partyDelta - quickPaid);
                  return (
                    <div
                      data-testid="invoice-live-debt-bar"
                      className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5"
                    >
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10.5px]">
                        <div className="rounded-md bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 px-2 py-1">
                          <div className="text-[9.5px] text-slate-500 dark:text-slate-400">
                            {isCustomerDoc ? 'الدين قبل الفاتورة' : 'الرصيد السابق'}
                          </div>
                          <div className="font-mono font-bold text-slate-900 dark:text-white num" data-testid="invoice-debt-before">
                            {formatMoney(party.balance, symbol)}
                          </div>
                        </div>
                        <div className="rounded-md bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/60 px-2 py-1">
                          <div className="text-[9.5px] text-amber-800 dark:text-amber-300">
                            قيمة الفاتورة
                          </div>
                          <div className="font-mono font-bold text-amber-900 dark:text-amber-200 num" data-testid="invoice-debt-delta">
                            {partyDelta >= 0 ? '+' : ''}{formatMoney(partyDelta, symbol)}
                          </div>
                        </div>
                        <div className="rounded-md bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/60 px-2 py-1">
                          <div className="text-[9.5px] text-emerald-800 dark:text-emerald-300">
                            واصل فوري
                          </div>
                          <div className="font-mono font-bold text-emerald-800 dark:text-emerald-200 num">
                            {quickPaid > 0 ? `-${formatMoney(quickPaid, symbol)}` : formatMoney(0, symbol)}
                          </div>
                        </div>
                        <div
                          className={`rounded-md border px-2 py-1 ${
                            deltaDisplay > 0
                              ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-300 dark:border-sky-700'
                              : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <div className="text-[9.5px] text-[#154682] dark:text-sky-300 font-semibold">
                            {isCustomerDoc ? 'الدين بعد الفاتورة' : 'الرصيد بعد الفاتورة'}
                          </div>
                          <div
                            className="font-mono font-extrabold text-[#154682] dark:text-sky-200 num"
                            data-testid="invoice-debt-after"
                          >
                            {formatMoney(debtAfter, symbol)}
                          </div>
                        </div>
                      </div>
                      {isSale && selectedCustomer && (
                        <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-slate-600 dark:text-slate-300">
                          <span>
                            آخر سداد:{' '}
                            <strong className="font-mono text-slate-800 dark:text-slate-100">
                              {selectedCustomer.lastPaymentDate
                                ? `قبل ${daysBetween(selectedCustomer.lastPaymentDate, date)} يوم`
                                : 'لا يوجد'}
                            </strong>
                          </span>
                          {customerEligibilitySummary.slice(0, 2).map(({ group, result }) => (
                            <span
                              key={group.id}
                              className={`inline-flex items-center gap-1 font-bold ${
                                result.eligible
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-red-700 dark:text-red-400'
                              }`}
                            >
                              {result.eligible ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : (
                                <ShieldAlert className="w-3.5 h-3.5" />
                              )}
                              {group.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()
              )}
            </div>

            {/* CARD 2: إضافة صنف (Unit ALWAYS prominently BEFORE Quantity so price & total calculate accurately!) */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2 shadow-xs space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-1.5 flex-nowrap">
                <div className="flex items-center gap-1 shrink-0">
                  <span className="hidden sm:inline text-[11px] font-display font-extrabold text-slate-800 dark:text-slate-100 ml-1">
                    إضافة صنف
                  </span>
                  <button
                    type="button"
                    data-testid="open-add-item-modal-btn"
                    onClick={() => setAddItemModalOpen(true)}
                    className="h-7 px-2 rounded-md bg-[#0f3b6f] hover:bg-[#154b8c] text-white text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span className="sm:hidden">صنف</span>
                    <span className="hidden sm:inline">نافذة إضافة صنف</span>
                  </button>
                  <button
                    type="button"
                    data-testid="open-favorites-modal-btn"
                    onClick={() => setFavoritesModalOpen(true)}
                    className="h-7 px-2 rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Star className="w-3 h-3" />
                    <span>المفضلة</span>
                  </button>
                </div>
                <div className="flex items-center gap-1.5 flex-1 sm:flex-none min-w-0 justify-end">
                  <input
                    type="text"
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleBarcodeSubmit(barcodeInput);
                      }
                    }}
                    placeholder="قارئ الباركود / الكود..."
                    aria-label="باركود الصنف"
                    className="h-7 px-2 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px] font-mono flex-1 min-w-0 sm:w-44"
                  />
                  {selectedItem && (
                    <div className="hidden md:block text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold whitespace-nowrap">
                      المتاح:{' '}
                      <strong className="font-mono">
                        {(() => {
                          const effName = selectedUnitName || selectedItem.unit;
                          const ex = (selectedItem.extraUnits || []).find((u) => u.unitName === effName);
                          const pf = effName === selectedItem.unit ? 1 : ex && ex.packFactor > 0 ? ex.packFactor : 1;
                          return pf > 1
                            ? `${roundMoney(selectedItemStock / pf)} ${effName}`
                            : `${selectedItemStock} ${selectedItem.unit}`;
                        })()}
                      </strong>
                    </div>
                  )}
                </div>
              </div>

              {/* Row 1: Item Selector */}
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0">
                  الصنف <span className="text-red-600">*</span>
                </span>
                <div className="flex-1 min-w-0">
                  <AutocompleteSelect
                    id="invoice-item-select"
                    label=""
                    placeholder="ابحث باسم المبيد أو الكود..."
                    options={itemOptions}
                    value={selectedItemId}
                    onChange={(id) => {
                      setSelectedItemId(id);
                      setRuleBanner(null);
                      setFormError('');
                    }}
                  />
                </div>
              </div>

              {/* Row 2: UNIT (FIRST!) -> QUANTITY -> PRICE -> TOTAL -> Compact Add Button */}
              <div className="grid grid-cols-2 sm:grid-cols-12 gap-1.5 items-center">
                <div className="col-span-1 sm:col-span-3 flex items-center gap-1">
                  <label
                    htmlFor="invoice-item-unit"
                    className="text-[10.5px] font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0"
                  >
                    الوحدة <span className="text-red-600">*</span>
                  </label>
                  <select
                    id="invoice-item-unit"
                    data-testid="invoice-unit-select"
                    disabled={!selectedItem}
                    value={selectedItem ? selectedUnitName || selectedItem.unit : ''}
                    onChange={(e) => {
                      if (!selectedItem) return;
                      const nextUnit = e.target.value;
                      setSelectedUnitName(nextUnit);
                      const nextPrice = computeUnitPriceFromBase(
                        selectedItem,
                        nextUnit,
                        isCustomerDoc ? 'sell' : 'cost'
                      );
                      setPriceInput(String(nextPrice));
                    }}
                    className="h-8 px-1.5 w-full rounded-md border border-emerald-500/80 dark:border-emerald-500/60 bg-emerald-50/40 dark:bg-emerald-950/30 text-[11px] font-bold text-slate-900 dark:text-slate-100 disabled:opacity-70 disabled:border-slate-300 disabled:bg-slate-100 dark:disabled:border-slate-700 dark:disabled:bg-slate-800/70 dark:disabled:text-slate-400"
                  >
                    {!selectedItem ? (
                      <option value="">اختر الصنف أولاً</option>
                    ) : (
                      <>
                        <option value={selectedItem.unit}>{selectedItem.unit} (أساسية)</option>
                        {(selectedItem.extraUnits || []).map((u) => (
                          <option key={u.id || u.unitName} value={u.unitName}>
                            {u.unitName} (×{u.packFactor} {selectedItem.unit})
                          </option>
                        ))}
                      </>
                    )}
                  </select>
                </div>
                {selectedItem && (() => {
                  const activeUnitName = selectedUnitName || selectedItem.unit;
                  const extra = (selectedItem.extraUnits || []).find((u) => u.unitName === activeUnitName);
                  const factor = extra && extra.packFactor > 0 ? extra.packFactor : 1;
                  const stockInUnit = selectedItemStock / factor;
                  const formattedStock = Number.isInteger(stockInUnit) ? stockInUnit : Number(stockInUnit.toFixed(2));
                  return (
                    <div
                      data-testid="invoice-unit-stock-hint"
                      className="col-span-2 sm:col-span-12 text-[10.5px] text-emerald-800 dark:text-emerald-300 flex flex-wrap items-center gap-2 px-1"
                    >
                      <span className="font-semibold">
                        الوحدة المختارة: {activeUnitName}
                        {extra ? ` (1 ${activeUnitName} = ${factor} ${selectedItem.unit})` : ' (أساسية)'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums font-bold">
                        المتاح بالمخزن: {formattedStock} {activeUnitName}
                      </span>
                    </div>
                  );
                })()}

                <div className="col-span-1 sm:col-span-2 flex items-center gap-1">
                  <label
                    htmlFor="invoice-item-qty"
                    className="text-[10.5px] font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0"
                  >
                    الكمية
                  </label>
                  <input
                    id="invoice-item-qty"
                    type="number"
                    min="0.01"
                    step="any"
                    value={qtyInput}
                    placeholder="الكمية"
                    onChange={(e) => setQtyInput(e.target.value)}
                    className="h-8 px-1.5 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-center font-mono font-bold text-xs placeholder:text-slate-400 placeholder:font-normal"
                  />
                </div>

                <div className="col-span-1 sm:col-span-2 flex items-center gap-1">
                  <label
                    htmlFor="invoice-item-price"
                    className="text-[10.5px] font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0"
                  >
                    السعر
                  </label>
                  <input
                    id="invoice-item-price"
                    type="number"
                    min="0"
                    step="any"
                    value={priceInput}
                    onChange={(e) => setPriceInput(e.target.value)}
                    placeholder="السعر"
                    className="h-8 px-1.5 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-center font-mono font-bold text-xs placeholder:text-slate-400 placeholder:font-normal"
                  />
                </div>

                <div className="col-span-2 sm:col-span-5 flex items-center gap-1.5">
                  <div className="flex items-center gap-1 flex-1 min-w-0">
                    <span className="text-[10.5px] font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0">
                      الإجمالي
                    </span>
                    <input
                      type="text"
                      readOnly
                      aria-label="إجمالي البند"
                      value={liveLinePreviewTotal > 0 ? liveLinePreviewTotal.toLocaleString('en-US') : '0'}
                      className="h-8 px-1.5 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-center font-mono font-bold text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAddLine}
                    className="h-8 px-3.5 sm:px-5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center justify-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة</span>
                  </button>
                </div>
              </div>

              {ruleBanner && (
                <div
                  role="alert"
                  className={`rounded-lg border px-3 py-2 text-xs space-y-1 ${
                    ruleBanner.decision === 'block'
                      ? 'bg-red-50 dark:bg-red-950/50 border-red-400 text-red-900 dark:text-red-200'
                      : 'bg-amber-50 dark:bg-amber-950/50 border-amber-400 text-amber-950 dark:text-amber-200'
                  }`}
                >
                  <div className="font-bold flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>{ruleBanner.message}</span>
                  </div>
                  {ruleBanner.reasons.length > 0 && (
                    <ul className="list-disc pr-5 space-y-0.5">
                      {ruleBanner.reasons.map((r, idx) => (
                        <li key={idx}>{r}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {formError && (
                <div
                  role="alert"
                  className="text-xs font-bold text-red-800 dark:text-red-200 bg-red-50 dark:bg-red-950/50 border border-red-400 rounded-lg px-3 py-1.5"
                >
                  {formError}
                </div>
              )}
            </div>

            {/* CARD 3: جدول الأصناف */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-xs overflow-hidden">
              <div className="px-2.5 py-1.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <span className="text-[11px] font-display font-extrabold text-slate-800 dark:text-slate-100">
                  جدول الأصناف
                </span>
                <span className="text-[10.5px] font-mono text-slate-500">
                  {lines.length} صنف
                </span>
              </div>
              <div className={`overflow-x-auto max-h-[320px] overflow-y-auto ${lines.length > 0 ? 'min-h-[120px]' : ''}`}>
                <table className="w-full text-[11px]">
                  <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                    <tr>
                      <th className="text-center py-1.5 px-1.5 w-8">م</th>
                      <th className="text-center py-1.5 px-2 w-20">الكود</th>
                      <th className="text-right py-1.5 px-2">اسم الصنف</th>
                      <th className="text-center py-1.5 px-1.5 w-20">الوحدة</th>
                      <th className="text-center py-1.5 px-1.5 w-14">الكمية</th>
                      <th className="text-left py-1.5 px-2 w-20">السعر</th>
                      <th className="text-left py-1.5 px-2 w-24">الإجمالي</th>
                      <th className="text-center py-1.5 px-1 w-9">حذف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {lines.map((ln, idx) => {
                      const isSelected = selectedLineId === ln.id;
                      const matchedItem = branchItems.find((x) => x.id === ln.itemId);
                        return (
                          <tr
                            key={ln.id}
                            onClick={() => {
                              setSelectedLineId(ln.id);
                              setLineOptionsTarget(ln);
                              setLineEditQty(String(ln.quantity));
                              setLineEditPrice(String(ln.unitPrice));
                            }}
                            className={`cursor-pointer transition-colors ${isSelected ? 'bg-[#fff3b0] dark:bg-amber-950/50 ring-1 ring-inset ring-amber-400' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}`}
                          >
                            <td className="py-1.5 px-1.5 text-center font-mono font-bold text-slate-500">
                              {idx + 1}
                            </td>
                            <td className="py-1.5 px-2 text-center font-mono text-[10.5px]">
                              {matchedItem?.code || '—'}
                            </td>
                            <td className="py-1.5 px-2 font-semibold">
                              {ln.itemName}
                              {ln.isSpecial && (
                                <span className="text-amber-700 dark:text-amber-400 font-normal mr-1.5">
                                  ({ln.specialGroupName})
                                </span>
                              )}
                              {ln.overrideApplied && (
                                <span className="text-red-700 dark:text-red-400 font-normal mr-1.5">
                                  · تجاوز
                                </span>
                              )}
                            </td>
                            <td className="py-1.5 px-1.5 text-center">
                              <div className="font-bold">{ln.unitName || ln.unit}</div>
                              {ln.packFactor && ln.packFactor > 1 && (
                                <div className="text-[10px] text-slate-500 font-mono">
                                  ({ln.quantityInBaseUnit || roundMoney(ln.quantity * ln.packFactor)} {ln.unit})
                                </div>
                              )}
                            </td>
                            <td className="py-1.5 px-1.5 text-center font-mono font-bold tabular-nums">
                              {ln.quantity}
                            </td>
                            <td className="py-1.5 px-2 text-left font-mono tabular-nums">
                              {formatMoney(ln.unitPrice, symbol)}
                            </td>
                            <td className="py-1.5 px-2 text-left font-mono font-bold tabular-nums">
                              {formatMoney(ln.lineTotal, symbol)}
                            </td>
                            <td className="py-1.5 px-1 text-center">
                              <button
                                type="button"
                                aria-label={`حذف ${ln.itemName}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setLines((prev) => prev.filter((x) => x.id !== ln.id));
                                  if (selectedLineId === ln.id) setSelectedLineId(null);
                                }}
                                className="p-1 text-red-600 hover:text-red-800 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                  {lines.length > 0 && (
                    <tfoot className="bg-slate-100 dark:bg-slate-800 font-bold text-slate-900 dark:text-slate-100 border-t border-slate-200 dark:border-slate-700">
                      <tr>
                        <td colSpan={4} className="py-1.5 px-2 text-right text-[10.5px]">
                          مجموع الجدول ({lines.length} صنف)
                        </td>
                        <td className="py-1.5 px-1.5 text-center font-mono tabular-nums">
                          {totalQtySum}
                        </td>
                        <td className="py-1.5 px-2" />
                        <td className="py-1.5 px-2 text-left font-mono tabular-nums">
                          {formatMoney(totals.subtotal, symbol)}
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
              {lines.length === 0 && (
                <div className="px-3 py-5 text-center text-[11px] text-slate-400 dark:text-slate-500 border-t border-slate-100 dark:border-slate-800">
                  لا توجد أصناف مضافة — اختر الصنف والوحدة ثم اضغط &ldquo;إضافة&rdquo;
                </div>
              )}
            </div>

            {/* CARD 4: ملخص الفاتورة */}
            <div
              data-testid="invoice-financial-summary"
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 shadow-xs space-y-2 text-xs"
            >
              <div className="text-[11px] font-display font-extrabold text-slate-800 dark:text-slate-100">
                ملخص الفاتورة
              </div>

              <div className="grid grid-cols-2 md:grid-cols-12 gap-2 items-center">
                <div className="col-span-1 md:col-span-3 flex items-center gap-1.5">
                  <label
                    htmlFor="invoice-payment-mode"
                    className="text-[11px] font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0"
                  >
                    الدفع:
                  </label>
                  <select
                    id="invoice-payment-mode"
                    value={paymentMethod}
                    disabled={partyId === 'cash_customer'}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                    className="h-8 px-2 w-full text-xs font-extrabold rounded-lg bg-[#fff8c5] dark:bg-amber-900/50 border border-amber-300 dark:border-amber-700 text-slate-900 dark:text-amber-100 cursor-pointer"
                  >
                    <option value="credit">آجل (ذمة)</option>
                    <option value="cash">نقدي (صندوق)</option>
                  </select>
                </div>

                <div className="col-span-1 md:col-span-3 flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0">
                    الإجمالي:
                  </span>
                  <input
                    type="text"
                    readOnly
                    value={formatMoney(totals.subtotal, symbol)}
                    aria-label="الإجمالي قبل الخصم"
                    className="h-8 px-2 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-left font-mono font-bold text-xs"
                  />
                </div>

                <div className="col-span-1 md:col-span-3 flex items-center gap-1.5">
                  <label
                    htmlFor="invoice-discount"
                    className="text-[11px] font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0"
                  >
                    الخصم:
                  </label>
                  <input
                    ref={discountInputRef}
                    id="invoice-discount"
                    type="number"
                    min="0"
                    step="any"
                    placeholder="الخصم"
                    value={discountInput}
                    onChange={(e) => setDiscountInput(e.target.value)}
                    className="h-8 px-2 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-left font-mono font-bold text-xs placeholder:text-slate-400 placeholder:font-normal"
                  />
                </div>

                <div className="col-span-1 md:col-span-3 flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0">
                    نسبة %:
                  </span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.1"
                    aria-label="نسبة الخصم"
                    value={discountPct}
                    onChange={(e) => {
                      const pct = Math.max(0, Math.min(100, Number(e.target.value || 0)));
                      setDiscountInput(String(roundMoney((totals.subtotal * pct) / 100)));
                    }}
                    className="h-8 px-2 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-left font-mono text-xs"
                  />
                </div>
              </div>

              {/* Highlighted Net Total Bar (matching screenshot amber bar) */}
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#fff8c5] dark:bg-amber-950/40 border border-amber-300/80 dark:border-amber-700">
                <span className="text-xs font-display font-extrabold text-slate-900 dark:text-amber-100">
                  صافي الفاتورة:
                </span>
                <span className="text-base font-mono font-extrabold text-slate-900 dark:text-amber-200">
                  {formatMoney(totals.netTotal, symbol)}
                </span>
              </div>

              {/* Compact Summary Debt Strip when on credit */}
              {paymentMethod === 'credit' && (selectedCustomer || selectedSupplier) && (() => {
                const party = selectedCustomer || selectedSupplier!;
                const quickPaid = isSale ? Math.max(0, Number(quickReceiptInput || 0)) : 0;
                const after = roundMoney(party.balance + partyDelta - quickPaid);
                return (
                  <div
                    data-testid="invoice-summary-debt-strip"
                    className="grid grid-cols-3 gap-1.5 px-2.5 py-2 rounded-lg bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/70 text-[11px]"
                  >
                    <div className="text-center">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        {isCustomerDoc ? 'الدين السابق' : 'الرصيد السابق'}
                      </div>
                      <div className="font-mono font-bold text-slate-800 dark:text-slate-100 num">
                        {formatMoney(party.balance, symbol)}
                      </div>
                    </div>
                    <div className="text-center border-x border-sky-200/80 dark:border-sky-800/60 px-1">
                      <div className="text-[10px] text-emerald-700 dark:text-emerald-300">
                        {quickPaid > 0 ? 'صافي الإضافة (بعد الواصل)' : 'صافي الفاتورة'}
                      </div>
                      <div className="font-mono font-bold text-emerald-800 dark:text-emerald-200 num">
                        {partyDelta - quickPaid >= 0 ? '+' : ''}
                        {formatMoney(roundMoney(partyDelta - quickPaid), symbol)}
                      </div>
                    </div>
                    <div className="text-center">
                      <div className="text-[10px] font-bold text-[#154682] dark:text-sky-300">
                        {isCustomerDoc ? 'الدين بعد الفاتورة' : 'الرصيد بعد الفاتورة'}
                      </div>
                      <div className="font-mono font-extrabold text-[#154682] dark:text-sky-200 num">
                        {formatMoney(after, symbol)}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Live Anomaly Warnings before Save */}
              {anomalyCheck.warnings.length > 0 && (
                <div
                  data-testid="invoice-anomaly-warnings"
                  className={`rounded-lg border px-2.5 py-1.5 text-[11px] flex flex-wrap items-center gap-2 ${
                    anomalyCheck.requiresAdminApproval
                      ? 'bg-red-50 dark:bg-red-950/40 border-red-400 text-red-900 dark:text-red-200 font-bold'
                      : 'bg-amber-50 dark:bg-amber-950/40 border-amber-400 text-amber-950 dark:text-amber-200 font-semibold'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{anomalyCheck.warnings.join(' · ')}</span>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                <div className={isSale && paymentMethod === 'credit' && partyId !== 'cash_customer' ? 'md:col-span-7 flex items-center gap-1.5' : 'md:col-span-12 flex items-center gap-1.5'}>
                  <label
                    htmlFor="invoice-notes"
                    className="text-[11px] font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0"
                  >
                    ملاحظات:
                  </label>
                  <input
                    id="invoice-notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="بيان أو ملاحظة..."
                    className="h-8 px-2.5 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>

                {isSale && paymentMethod === 'credit' && partyId !== 'cash_customer' && (
                  <div className="md:col-span-5 flex items-center gap-1.5">
                    <label
                      htmlFor="inline-quick-receipt"
                      className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 whitespace-nowrap shrink-0"
                    >
                      واصل فوري:
                    </label>
                    <input
                      id="inline-quick-receipt"
                      data-testid="inline-quick-receipt-input"
                      type="number"
                      min="0"
                      step="any"
                      value={quickReceiptInput}
                      onChange={(e) => setQuickReceiptInput(e.target.value)}
                      placeholder="سند قبض سريع (0)"
                      className="h-8 px-2.5 w-full rounded-lg border border-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/30 text-center font-mono font-bold text-xs"
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                  <span className="font-semibold">
                    الأصناف: <strong className="font-mono">{lines.length}</strong> ({totalQtySum})
                  </span>
                  {paymentMethod === 'credit' && (selectedCustomer || selectedSupplier) ? (() => {
                    const party = selectedCustomer || selectedSupplier!;
                    const quickPaid = isSale ? Math.max(0, Number(quickReceiptInput || 0)) : 0;
                    const after = roundMoney(party.balance + partyDelta - quickPaid);
                    return (
                      <span className="inline-flex items-center gap-1 font-mono bg-slate-50 dark:bg-slate-800 px-2 py-0.5 border border-slate-200 dark:border-slate-700 rounded-md">
                        <span>الرصيد:</span>
                        <span>{formatMoney(party.balance, symbol)}</span>
                        <ArrowLeft className="w-3 h-3" />
                        <strong className="text-[#1b59a3] dark:text-sky-300">
                          {formatMoney(after, symbol)}
                        </strong>
                      </span>
                    );
                  })() : paymentMethod === 'cash' && selectedCashboxObj ? (
                    <span className="inline-flex items-center gap-1 font-mono bg-slate-50 dark:bg-slate-800 px-2 py-0.5 border border-slate-200 dark:border-slate-700 rounded-md">
                      <span>الصندوق:</span>
                      <span>{formatMoney(selectedCashboxObj.balance, symbol)}</span>
                      <ArrowLeft className="w-3 h-3" />
                      <strong className="text-emerald-700 dark:text-emerald-300">
                        {formatMoney(roundMoney(selectedCashboxObj.balance + cashboxDelta), symbol)}
                      </strong>
                    </span>
                  ) : null}
                  {isSale && lines.length > 0 && state.settings.showCostInSalesList && (
                    <span className="font-mono text-emerald-700 dark:text-emerald-300 font-bold">
                      ربح: {formatMoney(estimatedProfit, symbol)}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 w-full sm:w-auto justify-end">
                  <button
                    type="button"
                    onClick={() => handleSaveInvoice(false)}
                    className="erp-btn-save h-8 px-4 inline-flex items-center justify-center gap-1 text-xs cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>حفظ الفاتورة</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveAndPrint}
                    className="h-8 px-3 rounded-md bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold inline-flex items-center justify-center gap-1 text-xs cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>حفظ وطباعة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedLineId(null);
                      handleNewInvoice();
                    }}
                    className="h-8 px-3 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-slate-800 dark:text-slate-100 inline-flex items-center gap-1 text-xs font-bold cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>جديد</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Pinned Mobile Totals Bar */}
            <div
              data-testid="invoice-pinned-bottom-totals"
              className="lg:hidden sticky bottom-13 z-20 -mx-2 px-2.5 py-1.5 bg-[#0f3b6f] text-white border-t border-white/20 shadow-lg grid grid-cols-4 gap-1 text-center text-[10px]"
            >
              <div>
                <div className="text-blue-200">الإجمالي</div>
                <div className="font-mono font-bold num truncate">{formatMoney(totals.subtotal, symbol)}</div>
              </div>
              <div>
                <div className="text-blue-200">القطع</div>
                <div className="font-mono font-bold num">{totalQtySum}</div>
              </div>
              <div>
                <div className="text-amber-200">الخصم</div>
                <div className="font-mono font-bold num truncate">{formatMoney(Number(discountInput || 0), symbol)}</div>
              </div>
              <div className="bg-amber-400/20 rounded px-1">
                <div className="text-amber-200 font-bold">الصافي</div>
                <div className="font-mono font-extrabold num text-amber-300 truncate">{formatMoney(totals.netTotal, symbol)}</div>
              </div>
            </div>
          </>
        ) : (
          /* Datasheet View (عرض البيانات) inside the same crisp desktop window frame */
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden shadow-sm">
            <div className="erp-form-band px-3 py-2 border-b space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-display font-extrabold text-[#0c2645] dark:text-slate-100">
                  سجل {getInvoiceTypeLabel(invoiceType)} ({scopedInvoices.length})
                </h2>
                <input
                  type="search"
                  value={searchList}
                  onChange={(e) => setSearchList(e.target.value)}
                  placeholder="بحث برقم الفاتورة أو الاسم أو التاريخ..."
                  aria-label="بحث في الفواتير"
                  className="erp-input h-7 px-2.5 text-xs w-full sm:w-64"
                />
              </div>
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
            <div className="overflow-x-auto min-h-[380px]">
              <table className="w-full text-xs">
                <thead>
                  <tr>
                    <th className="text-right py-2 px-3">رقم الفاتورة</th>
                    <th className="text-center py-2 px-3">التاريخ</th>
                    <th className="text-right py-2 px-3">
                      {isCustomerDoc ? 'العميل' : 'المورد'}
                    </th>
                    <th className="text-center py-2 px-3">الدفع</th>
                    <th className="text-right py-2 px-3">المستخدم</th>
                    <th className="text-center py-2 px-3">حالة المزامنة</th>
                    {state.settings.showCostInSalesList && isSale && (
                      <th className="text-left py-2 px-3">التكلفة</th>
                    )}
                    <th className="text-left py-2 px-3">الصافي</th>
                    <th className="text-center py-2 px-3">إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                {scopedInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-400">
                      لا توجد مستندات مطابقة.
                    </td>
                  </tr>
                ) : (
                  groupedScopedInvoices.map((bucket) => {
                    const dayTotal = roundMoney(
                      bucket.items.reduce((s, inv) => s + (inv.netTotal || 0), 0)
                    );
                    const dayCash = roundMoney(
                      bucket.items
                        .filter((inv) => inv.paymentMethod === 'cash')
                        .reduce((s, inv) => s + (inv.netTotal || 0), 0)
                    );
                    const dayCredit = roundMoney(
                      bucket.items
                        .filter((inv) => inv.paymentMethod !== 'cash')
                        .reduce((s, inv) => s + (inv.netTotal || 0), 0)
                    );
                    return (
                      <React.Fragment key={bucket.date}>
                        <tr className="bg-slate-100/90 dark:bg-slate-800/80 border-y border-slate-200 dark:border-slate-700 text-[10.5px]">
                          <td colSpan={9} className="py-1.5 px-3 font-bold text-slate-700 dark:text-slate-200">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono">{bucket.date} · ({bucket.count} مستند)</span>
                              <div className="flex flex-wrap items-center gap-3 font-mono">
                                <span className="text-emerald-700 dark:text-emerald-400">نقدي: {formatMoney(dayCash, symbol)}</span>
                                <span className="text-amber-700 dark:text-amber-400">آجل: {formatMoney(dayCredit, symbol)}</span>
                                <span className="text-slate-900 dark:text-white">إجمالي اليوم: {formatMoney(dayTotal, symbol)}</span>
                              </div>
                            </div>
                          </td>
                        </tr>
                        {bucket.items.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-1.5 px-3 font-mono text-slate-800 dark:text-slate-200">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-1.5 px-3 num text-slate-600 dark:text-slate-400">
                        {inv.date}
                      </td>
                      <td className="py-1.5 px-3 font-medium text-slate-900 dark:text-slate-100">
                        {inv.partyName}
                      </td>
                      <td className="py-1.5 px-3 text-slate-600 dark:text-slate-400">
                        {inv.paymentMethod === 'cash' ? 'نقدي' : 'آجل'}
                      </td>
                      <td className="py-1.5 px-3 text-slate-600 dark:text-slate-400">
                        {inv.createdByName}
                      </td>
                      <td className="py-1.5 px-3 text-center whitespace-nowrap">
                        {inv.frozenForReview ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-red-600 text-white">
                            مجمّدة للمراجعة
                          </span>
                        ) : inv.isModifiedAfterSync ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                            عُدّلت بعد الرفع
                          </span>
                        ) : inv.isSynced ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                            متزامنة v{inv.version || 1}
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            محلي
                          </span>
                        )}
                      </td>
                      {state.settings.showCostInSalesList && isSale && (
                        <td className="py-1.5 px-3 text-left num text-slate-500">
                          {formatMoney(inv.totalCost, symbol)}
                        </td>
                      )}
                      <td className="py-1.5 px-3 text-left num font-semibold text-slate-900 dark:text-slate-100">
                        {formatMoney(inv.netTotal, symbol)}
                      </td>
                      <td className="py-1.5 px-3">
                        <div className="flex items-center justify-center gap-1.5">
                          {isSale &&
                            inv.paymentMethod === 'credit' &&
                            inv.partyId !== 'cash_customer' &&
                            hasBranchPermission(currentUser, inv.branchId, 'canCreate') && (
                              <button
                                type="button"
                                data-testid={`quick-receipt-row-${inv.id}`}
                                title="تحصيل دفعة — سند قبض سريع / واصل"
                                onClick={() => openQuickReceipt(inv)}
                                className="px-2 py-1 rounded bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Wallet className="w-3.5 h-3.5" />
                                <span>سند قبض سريع / واصل</span>
                              </button>
                            )}
                          <button
                            type="button"
                            aria-label={`معاينة وطباعة ${inv.invoiceNumber}`}
                            onClick={() => setPreviewInvoice(inv)}
                            className="p-1.5 text-slate-500 hover:text-brand-600 dark:hover:text-emerald-400 rounded cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {hasBranchPermission(currentUser, inv.branchId, 'canEdit') && (
                            <button
                              type="button"
                              aria-label={`تعديل ${inv.invoiceNumber}`}
                              onClick={() => openEditModal(inv)}
                              className="p-1.5 text-slate-500 hover:text-amber-600 rounded cursor-pointer"
                              title={inv.isSynced ? 'تعديل فاتورة متزامنة (سيُسجّل تنبيه للمدير العام)' : 'تعديل الفاتورة'}
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                          )}
                          {hasBranchPermission(currentUser, inv.branchId, 'canDelete') && (
                            <button
                              type="button"
                              aria-label={`حذف ${inv.invoiceNumber}`}
                              onClick={() => {
                                const res = deleteInvoice(inv.id);
                                if (!res.ok && res.error) pushToast('error', res.error);
                              }}
                              className="p-1.5 text-slate-500 hover:text-red-600 rounded cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                        ))}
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

      {/* Edit Invoice Modal (full line items, warehouse, date, payment method + RBAC enforcement) */}
      {editingInvoice && (() => {
        const canEditPrices = hasBranchPermission(
          currentUser,
          editingInvoice.branchId,
          'canEditInvoicePrices'
        );
        const canDeleteLines = hasBranchPermission(
          currentUser,
          editingInvoice.branchId,
          'canDeleteInvoiceLines'
        );
        const editBranchWarehouses = state.warehouses.filter(
          (w) => w.branchId === editingInvoice.branchId
        );
        const editBranchCashboxes = state.cashboxes.filter(
          (c) => c.branchId === editingInvoice.branchId
        );
        const editBranchItems = state.items.filter(
          (i) => i.branchId === editingInvoice.branchId
        );
        const editTotals = calculateInvoiceTotals(editLines, Number(editDiscount || 0));

        const handleAddEditModalLine = () => {
          const item = editBranchItems.find((i) => i.id === editAddItemId);
          if (!item) return;
          const effUnitName = (editAddUnitName || item.unit).trim() || item.unit;
          const matchedExtra = (item.extraUnits || []).find((u) => u.unitName === effUnitName);
          const effPackFactor =
            effUnitName === item.unit
              ? 1
              : matchedExtra && matchedExtra.packFactor > 0
                ? matchedExtra.packFactor
                : 1;
          const qty = Math.max(0.0001, Number(editAddQty) || 1);
          const isCust = editingInvoice.type === 'sale' || editingInvoice.type === 'sale_return';
          const defaultPrice =
            effUnitName === item.unit
              ? isCust
                ? item.sellPrice
                : item.costPrice
              : isCust && matchedExtra && matchedExtra.sellPrice > 0
                ? matchedExtra.sellPrice
                : roundMoney((isCust ? item.sellPrice : item.costPrice) * effPackFactor);
          const unitPrice =
            editAddPrice.trim() !== '' && canEditPrices
              ? Math.max(0, Number(editAddPrice) || 0)
              : defaultPrice;
          const sg = item.specialGroupId
            ? state.specialGroups.find((g) => g.id === item.specialGroupId)
            : null;
          setEditLines((prev) => [
            ...prev,
            {
              id: `eln-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              itemId: item.id,
              itemName: item.name,
              unit: item.unit,
              unitName: effUnitName,
              packFactor: effPackFactor,
              quantityInBaseUnit: roundMoney(qty * effPackFactor),
              quantity: qty,
              unitPrice,
              costPrice: item.costPrice,
              lineTotal: roundMoney(qty * unitPrice),
              isSpecial: Boolean(sg),
              specialGroupId: item.specialGroupId,
              specialGroupName: sg?.name,
            },
          ]);
          setEditAddItemId('');
          setEditAddUnitName('');
          setEditAddQty('1');
          setEditAddPrice('');
        };

        return (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 no-print"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const disc = Math.max(0, Number(editDiscount) || 0);
                const res = updateInvoice({
                  id: editingInvoice.id,
                  date: editDate,
                  warehouseId: editWarehouseId,
                  paymentMethod: editPaymentMethod,
                  cashboxId: editPaymentMethod === 'cash' ? editCashboxId : undefined,
                  lines: editLines,
                  discount: disc,
                  notes: editNotes,
                  reason: editReason,
                });
                if (!res.ok && res.error) {
                  pushToast('error', res.error);
                  return;
                }
                if (res.invoice && inspectedInvoice?.id === res.invoice.id) {
                  setInspectedInvoice(res.invoice);
                }
                setEditingInvoice(null);
              }}
              className="w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
                    تعديل الفاتورة الكامل <span className="font-mono">{editingInvoice.invoiceNumber}</span>
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {editingInvoice.partyName} · {getInvoiceTypeLabel(editingInvoice.type)}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="إغلاق نافذة التعديل"
                  onClick={() => setEditingInvoice(null)}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {editingInvoice.isSynced && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 leading-relaxed">
                  ⚠️ <strong>تنبيه رقابي:</strong> هذه الفاتورة مرفوعة ومتزامنة مسبقاً. أي تعديل عليها سيُوسَم بـ
                  «عُدّلت بعد الرفع» ويُرسل إشعاراً أمنياً أحمر للمدير العام مع مقارنة (قبل ← بعد) واسمك ووقت التعديل.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    التاريخ
                  </label>
                  <input
                    type="date"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="w-full h-9 px-2.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    المخزن
                  </label>
                  <select
                    value={editWarehouseId}
                    onChange={(e) => setEditWarehouseId(e.target.value)}
                    className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    {editBranchWarehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    طريقة الدفع
                  </label>
                  <select
                    value={editPaymentMethod}
                    disabled={editingInvoice.partyId === 'cash_customer'}
                    onChange={(e) => setEditPaymentMethod(e.target.value as PaymentMethod)}
                    className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="credit">آجل (ذمة)</option>
                    <option value="cash">نقدي (صندوق)</option>
                  </select>
                </div>
                {editPaymentMethod === 'cash' ? (
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      الصندوق
                    </label>
                    <select
                      value={editCashboxId}
                      onChange={(e) => setEditCashboxId(e.target.value)}
                      className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      {editBranchCashboxes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="flex items-end">
                    <div className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center text-[11px] text-slate-500">
                      تعديل آجل على حساب الطرف
                    </div>
                  </div>
                )}
              </div>

              {/* Editable Lines Table */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/70">
                      <tr>
                        <th className="py-2 px-2.5 text-right">الصنف</th>
                        <th className="py-2 px-2.5 text-center">الوحدة</th>
                        <th className="py-2 px-2.5 text-center w-24">الكمية</th>
                        <th className="py-2 px-2.5 text-center w-28">السعر</th>
                        <th className="py-2 px-2.5 text-left w-28">الإجمالي</th>
                        <th className="py-2 px-2 text-center w-12">حذف</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {editLines.map((ln) => (
                        <tr key={ln.id}>
                          <td className="py-2 px-2.5 font-semibold">{ln.itemName}</td>
                          <td className="py-2 px-2.5 text-center">
                            {(() => {
                              const rowItem = editBranchItems.find((x) => x.id === ln.itemId);
                              if (!rowItem || !(rowItem.extraUnits || []).length) {
                                return <span className="font-semibold">{ln.unitName || ln.unit}</span>;
                              }
                              return (
                                <select
                                  aria-label={`وحدة ${ln.itemName}`}
                                  value={ln.unitName || ln.unit}
                                  onChange={(e) => {
                                    const nextUnit = e.target.value;
                                    const ex = (rowItem.extraUnits || []).find((u) => u.unitName === nextUnit);
                                    const nextPf = nextUnit === rowItem.unit ? 1 : ex && ex.packFactor > 0 ? ex.packFactor : 1;
                                    const isCust = editingInvoice.type === 'sale' || editingInvoice.type === 'sale_return';
                                    const nextPrice =
                                      nextUnit === rowItem.unit
                                        ? isCust ? rowItem.sellPrice : rowItem.costPrice
                                        : isCust && ex && ex.sellPrice > 0
                                          ? ex.sellPrice
                                          : roundMoney((isCust ? rowItem.sellPrice : rowItem.costPrice) * nextPf);
                                    setEditLines((prev) =>
                                      prev.map((x) =>
                                        x.id === ln.id
                                          ? {
                                              ...x,
                                              unitName: nextUnit,
                                              packFactor: nextPf,
                                              quantityInBaseUnit: roundMoney(x.quantity * nextPf),
                                              unitPrice: nextPrice,
                                              lineTotal: roundMoney(x.quantity * nextPrice),
                                            }
                                          : x
                                      )
                                    );
                                  }}
                                  className="h-7 px-1.5 text-[11px] font-bold bg-white dark:bg-slate-950 border border-emerald-400 rounded"
                                >
                                  <option value={rowItem.unit}>{rowItem.unit}</option>
                                  {(rowItem.extraUnits || []).map((u) => (
                                    <option key={u.id || u.unitName} value={u.unitName}>
                                      {u.unitName} (×{u.packFactor})
                                    </option>
                                  ))}
                                </select>
                              );
                            })()}
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <input
                              type="number"
                              min="0.01"
                              step="any"
                              aria-label={`كمية ${ln.itemName}`}
                              value={ln.quantity}
                              onChange={(e) => {
                                const q = Math.max(0.01, Number(e.target.value) || 0);
                                setEditLines((prev) =>
                                  prev.map((x) =>
                                    x.id === ln.id
                                      ? {
                                          ...x,
                                          quantity: q,
                                          quantityInBaseUnit: roundMoney(q * (x.packFactor && x.packFactor > 0 ? x.packFactor : 1)),
                                          lineTotal: roundMoney(q * x.unitPrice),
                                        }
                                      : x
                                  )
                                );
                              }}
                              className="w-full h-8 px-2 text-center font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                            />
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              disabled={!canEditPrices}
                              title={
                                canEditPrices
                                  ? 'تعديل سعر الصنف'
                                  : 'ليس لديك صلاحية تعديل أسعار الفواتير'
                              }
                              aria-label={`سعر ${ln.itemName}`}
                              value={ln.unitPrice}
                              onChange={(e) => {
                                const p = Math.max(0, Number(e.target.value) || 0);
                                setEditLines((prev) =>
                                  prev.map((x) =>
                                    x.id === ln.id
                                      ? { ...x, unitPrice: p, lineTotal: roundMoney(x.quantity * p) }
                                      : x
                                  )
                                );
                              }}
                              className="w-full h-8 px-2 text-center font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded disabled:opacity-60 disabled:bg-slate-100 dark:disabled:bg-slate-800"
                            />
                          </td>
                          <td className="py-2 px-2.5 text-left font-mono font-bold">
                            {formatMoney(roundMoney(ln.quantity * ln.unitPrice), symbol)}
                          </td>
                          <td className="py-2 px-2 text-center">
                            <button
                              type="button"
                              disabled={editLines.length <= 1 || !canDeleteLines}
                              title={
                                !canDeleteLines
                                  ? 'ليست لديك صلاحية حذف أصناف من الفاتورة'
                                  : editLines.length <= 1
                                    ? 'يجب إبقاء صنف واحد على الأقل'
                                    : 'حذف البند'
                              }
                              aria-label={`حذف بند ${ln.itemName}`}
                              onClick={() =>
                                setEditLines((prev) => prev.filter((x) => x.id !== ln.id))
                              }
                              className="p-1 text-red-600 hover:text-red-800 disabled:opacity-35 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Add new line inside modal — Unit BEFORE Quantity */}
                <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-12 gap-2 items-center">
                  <div className="col-span-2 sm:col-span-4">
                    <select
                      aria-label="إضافة صنف جديد للفاتورة"
                      value={editAddItemId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setEditAddItemId(id);
                        const it = editBranchItems.find((x) => x.id === id);
                        if (it) {
                          setEditAddUnitName(it.unit);
                          setEditAddPrice(
                            String(isCustomerDoc ? it.sellPrice : it.costPrice)
                          );
                        } else {
                          setEditAddUnitName('');
                          setEditAddPrice('');
                        }
                      }}
                      className="w-full h-8 px-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-xs"
                    >
                      <option value="">+ إضافة صنف آخر للفاتورة...</option>
                      {editBranchItems.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.code} · {it.name} ({it.unit}) — المتاح:{' '}
                          {getItemWarehouseStock(it, editWarehouseId)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-1 sm:col-span-2">
                    <select
                      aria-label="وحدة الصنف المضاف"
                      disabled={!editAddItemId}
                      value={(() => {
                        const it = editBranchItems.find((x) => x.id === editAddItemId);
                        return it ? editAddUnitName || it.unit : '';
                      })()}
                      onChange={(e) => {
                        const it = editBranchItems.find((x) => x.id === editAddItemId);
                        if (!it) return;
                        const nextUnit = e.target.value;
                        setEditAddUnitName(nextUnit);
                        const ex = (it.extraUnits || []).find((u) => u.unitName === nextUnit);
                        const nextPrice =
                          nextUnit === it.unit
                            ? isCustomerDoc ? it.sellPrice : it.costPrice
                            : isCustomerDoc && ex && ex.sellPrice > 0
                              ? ex.sellPrice
                              : roundMoney((isCustomerDoc ? it.sellPrice : it.costPrice) * (ex?.packFactor || 1));
                        setEditAddPrice(String(nextPrice));
                      }}
                      className="w-full h-8 px-1.5 bg-emerald-50/50 dark:bg-emerald-950/30 border border-emerald-400 rounded text-[11px] font-bold disabled:opacity-50 disabled:border-slate-300"
                    >
                      {(() => {
                        const it = editBranchItems.find((x) => x.id === editAddItemId);
                        if (!it) return <option value="">الوحدة</option>;
                        return (
                          <>
                            <option value={it.unit}>{it.unit}</option>
                            {(it.extraUnits || []).map((u) => (
                              <option key={u.id || u.unitName} value={u.unitName}>
                                {u.unitName} (×{u.packFactor})
                              </option>
                            ))}
                          </>
                        );
                      })()}
                    </select>
                  </div>
                  <div className="col-span-1 sm:col-span-2">
                    <input
                      type="number"
                      min="0.01"
                      step="any"
                      value={editAddQty}
                      onChange={(e) => setEditAddQty(e.target.value)}
                      placeholder="الكمية"
                      className="w-full h-8 px-2 text-center font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded"
                    />
                  </div>
                  <div className="col-span-1 sm:col-span-2">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      disabled={!canEditPrices}
                      value={editAddPrice}
                      onChange={(e) => setEditAddPrice(e.target.value)}
                      placeholder="السعر"
                      className="w-full h-8 px-2 text-center font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded disabled:opacity-60"
                    />
                  </div>
                  <div className="col-span-1 sm:col-span-2">
                    <button
                      type="button"
                      disabled={!editAddItemId}
                      onClick={handleAddEditModalLine}
                      className="w-full h-8 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>أضف</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <div className="text-slate-500 mb-1">الإجمالي قبل الخصم</div>
                  <div className="h-9 px-3 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center font-mono font-bold">
                    {formatMoney(editTotals.subtotal, symbol)}
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    الخصم الجديد
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    dir="ltr"
                    value={editDiscount}
                    onChange={(e) => setEditDiscount(e.target.value)}
                    className="w-full h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <div className="text-slate-500 mb-1">الصافي بعد التعديل</div>
                  <div className="h-9 px-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 flex items-center font-mono font-extrabold text-brand-700 dark:text-emerald-400">
                    {formatMoney(editTotals.netTotal, symbol)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    الملاحظات
                  </label>
                  <input
                    type="text"
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    سبب التعديل {editingInvoice.isSynced ? '*' : '(اختياري)'}
                  </label>
                  <input
                    type="text"
                    required={Boolean(editingInvoice.isSynced)}
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    placeholder="مثال: تعديل كمية أو حذف صنف أو تصحيح خصم"
                    className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingInvoice(null)}
                  className="h-9 px-4 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className={`h-9 px-4 rounded-lg text-white font-bold cursor-pointer ${
                    editingInvoice.isSynced ? 'bg-red-600 hover:bg-red-700' : 'bg-brand-600 hover:bg-brand-700'
                  }`}
                >
                  {editingInvoice.isSynced ? 'حفظ التعديل وتوثيقه للمدير' : 'حفظ التعديلات وتحديث الأرصدة'}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Trusted User Override Confirmation Modal (Section 6.2) */}
      {pendingOverride && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="override-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 no-print"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-6 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <h3
                  id="override-title"
                  className="text-sm font-display font-bold text-slate-900 dark:text-slate-100"
                >
                  تحذير بيع صنف مميز (صلاحية موظف موثوق)
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  {pendingOverride.result.message}
                </p>
              </div>
            </div>

            <ul className="text-xs text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-lg p-3 list-disc pr-6 space-y-1">
              {pendingOverride.result.reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>

            <div>
              <label
                htmlFor="override-reason-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                سبب التجاوز (يُسجّل في سجل التدقيق)
              </label>
              <input
                id="override-reason-input"
                type="text"
                value={overrideNote}
                onChange={(e) => setOverrideNote(e.target.value)}
                placeholder="مثال: تعهد العميل بالسداد نهاية الأسبوع"
                className="w-full h-9 px-3 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingOverride(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmOverride}
                className="px-4 py-2 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-lg cursor-pointer"
              >
                تجاوز التحذير وإكمال البيع
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Payment Receipt Modal (سند قبض سريع / واصل لفاتورة مبيعات آجلة) */}
      {quickReceiptInvoice && (() => {
        const qrCust = state.customers.find((c) => c.id === quickReceiptInvoice.partyId);
        const qrBranchCbs = state.cashboxes.filter(
          (cb) => cb.branchId === quickReceiptInvoice.branchId
        );
        const parsedQr = Number(qrAmount) > 0 ? Number(qrAmount) : 0;
        const projectedBal = qrCust ? roundMoney(qrCust.balance - parsedQr) : 0;
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="quick-receipt-title"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 no-print"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setQrError('');
                if (!parsedQr || parsedQr <= 0) {
                  setQrError('يرجى إدخال مبلغ صحيح أكبر من صفر.');
                  return;
                }
                const res = createVoucher({
                  type: 'receipt_customer',
                  date: todayIso,
                  cashboxId: qrCashboxId,
                  accountId: 'acc-102',
                  partyId: quickReceiptInvoice.partyId,
                  partyName: quickReceiptInvoice.partyName,
                  amount: parsedQr,
                  reference: quickReceiptInvoice.invoiceNumber,
                  notes:
                    qrNotes.trim() ||
                    `سند قبض سريع عن فاتورة مبيعات رقم ${quickReceiptInvoice.invoiceNumber}`,
                });
                if (!res.ok) {
                  setQrError(res.error || 'تعذّر تسجيل سند القبض.');
                  return;
                }
                pushToast(
                  'success',
                  `تم إنشاء سند القبض السريع (${res.voucher?.voucherNumber || ''}) للعميل ${quickReceiptInvoice.partyName}.`
                );
                setQuickReceiptInvoice(null);
              }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-5 shadow-xl space-y-3.5 text-xs"
            >
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-emerald-600" />
                  <h3 id="quick-receipt-title" className="text-sm font-display font-bold">
                    سند قبض سريع / واصل مالي
                  </h3>
                </div>
                <button
                  type="button"
                  aria-label="إغلاق سند القبض السريع"
                  onClick={() => setQuickReceiptInvoice(null)}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">العميل:</span>
                  <strong className="text-slate-900 dark:text-slate-100">
                    {quickReceiptInvoice.partyName}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">رقم الفاتورة:</span>
                  <span className="font-mono font-bold">{quickReceiptInvoice.invoiceNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">قيمة الفاتورة:</span>
                  <span className="font-mono font-bold">
                    {formatMoney(quickReceiptInvoice.netTotal, symbol)}
                  </span>
                </div>
                {qrCust && (
                  <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-slate-800">
                    <span className="text-slate-500">رصيد العميل (قبل ← بعد):</span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      {formatMoney(qrCust.balance, symbol)} ← {formatMoney(projectedBal, symbol)}
                    </span>
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold">المبلغ المستلم ({symbol}) *</label>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setQrAmount(String(quickReceiptInvoice.netTotal))}
                      className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold cursor-pointer"
                    >
                      كامل الفاتورة
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setQrAmount(String(roundMoney(quickReceiptInvoice.netTotal / 2)))
                      }
                      className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-bold cursor-pointer"
                    >
                      50%
                    </button>
                  </div>
                </div>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  required
                  data-testid="quick-receipt-amount-input"
                  value={qrAmount}
                  onChange={(e) => setQrAmount(e.target.value)}
                  className="w-full h-9 px-3 text-center font-mono text-sm font-bold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">الصندوق المستلِم</label>
                <select
                  value={qrCashboxId}
                  onChange={(e) => setQrCashboxId(e.target.value)}
                  className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {qrBranchCbs.map((cb) => (
                    <option key={cb.id} value={cb.id}>
                      {cb.name} ({formatMoney(cb.balance, symbol)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold mb-1">البيان</label>
                <input
                  type="text"
                  value={qrNotes}
                  onChange={(e) => setQrNotes(e.target.value)}
                  className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>

              {qrError && (
                <div className="p-2 rounded bg-red-50 text-red-700 border border-red-300 font-semibold">
                  {qrError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setQuickReceiptInvoice(null)}
                  className="h-9 px-4 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  data-testid="quick-receipt-submit-btn"
                  className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer"
                >
                  حفظ سند القبض وتحديث الذمة
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Printable Invoice Preview Modal */}
      {previewInvoice && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50"
        >
          <div
            className={`bg-white text-slate-900 border border-slate-200 rounded-xl w-full max-h-[90vh] overflow-y-auto shadow-2xl ${
              previewPaper === 'thermal58'
                ? 'max-w-[260px]'
                : previewPaper === 'thermal80'
                  ? 'max-w-[340px]'
                  : previewPaper === 'a5'
                    ? 'max-w-lg'
                    : 'max-w-2xl'
            } ${
              state.settings.printFontScale === 'sm'
                ? 'text-[11px]'
                : state.settings.printFontScale === 'lg'
                  ? 'text-[14px]'
                  : 'text-xs'
            }`}
          >
            <div className="px-3 sm:px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 no-print">
              <span className="text-xs font-semibold text-slate-600">
                معاينة وطباعة الفاتورة — {previewInvoice.invoiceNumber}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  aria-label="مقاس الورق"
                  value={previewPaper}
                  onChange={(e) =>
                    setPreviewPaper(
                      e.target.value as
                        | 'a4'
                        | 'a4_half_top'
                        | 'a4_duplicate'
                        | 'a5'
                        | 'thermal80'
                        | 'thermal58'
                    )
                  }
                  className="h-7 px-1.5 rounded-md border border-slate-300 bg-slate-50 text-[11px] font-semibold cursor-pointer"
                >
                  <option value="a4">A4 كامل</option>
                  <option value="a4_half_top">نصف A4 علوي</option>
                  <option value="a4_duplicate">نسختان A4 (أصل + صورة)</option>
                  <option value="a5">A5</option>
                  <option value="thermal80">حراري 80mm</option>
                  <option value="thermal58">حراري 58mm</option>
                </select>
                {previewInvoice.type === 'sale' &&
                  previewInvoice.paymentMethod === 'credit' &&
                  previewInvoice.partyId !== 'cash_customer' &&
                  hasBranchPermission(currentUser, previewInvoice.branchId, 'canCreate') && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = previewInvoice;
                        setPreviewInvoice(null);
                        openQuickReceipt(target);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg cursor-pointer"
                    >
                      <Wallet className="w-3.5 h-3.5" />
                      <span>سند قبض سريع / واصل</span>
                    </button>
                  )}
                {isCustomerDoc && hasPermission(currentUser, 'canSendMessages') && (
                  <>
                    <button
                      type="button"
                      onClick={() => sendInvoiceMessage(previewInvoice, 'whatsapp')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>واتساب</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => sendInvoiceMessage(previewInvoice, 'sms')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 rounded-lg cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>SMS</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-brand-600 hover:bg-brand-700 text-white rounded-lg cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة</span>
                </button>
                <button
                  type="button"
                  aria-label="إغلاق المعاينة"
                  onClick={() => setPreviewInvoice(null)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-5">
              {/* Official Certified Invoice Header with Brand Logo */}
              <div className="flex items-start justify-between gap-4 border-b-2 border-emerald-700 pb-4">
                {(() => {
                  const invBranch = state.branches.find((b) => b.id === previewInvoice.branchId);
                  const header = getBranchPrintHeader(invBranch, state.settings, logoSrc);
                  const brLogo = header.logoUrl;
                  const brPhone = header.phone;
                  const brPhone2 = invBranch?.phoneSecondary || state.settings.phoneSecondary;
                  const brAddr = header.address;
                  const brEmail = invBranch?.email || state.settings.companyEmail;
                  const brTax = invBranch?.taxNumber || state.settings.taxNumber;
                  return (
                    <div className="flex items-start gap-3.5">
                      {state.settings.showLogoOnInvoice !== false && (
                        <img
                          src={brLogo}
                          alt={header.companyName}
                          className="w-16 h-16 rounded-xl object-contain border border-slate-200 p-1 bg-white shrink-0"
                        />
                      )}
                      <div>
                        <h2 className="text-lg font-display font-bold text-slate-900">
                          {state.settings.companyName}
                        </h2>
                        {state.settings.companyNameEn && (
                          <p dir="ltr" className="text-[11px] font-mono text-slate-500 text-right">
                            {state.settings.companyNameEn}
                          </p>
                        )}
                        <p className="text-xs font-semibold text-emerald-800 mt-1">
                          {invBranch?.name}
                          {brAddr ? <span className="font-normal text-slate-600">{` · ${brAddr}`}</span> : ''}
                        </p>
                        {invBranch?.headerSubtitle && (
                          <p className="text-[10.5px] text-slate-500">{invBranch.headerSubtitle}</p>
                        )}
                        <p className="text-[11px] text-slate-600 mt-0.5 num">
                          هاتف: <span dir="ltr">{brPhone}</span>
                          {brPhone2 ? (
                            <>
                              {' / '}
                              <span dir="ltr">{brPhone2}</span>
                            </>
                          ) : ''}
                          {brEmail ? ` · ${brEmail}` : ''}
                        </p>
                        {brTax && (
                          <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
                            الرقم الضريبي: {brTax}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })()}
                <div className="text-left shrink-0 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
                  <div className="text-sm font-display font-bold text-emerald-800">
                    {getInvoiceTypeLabel(previewInvoice.type)}
                  </div>
                  <div className="text-xs font-mono font-bold text-slate-900 mt-1">
                    {previewInvoice.invoiceNumber}
                  </div>
                  <div className="text-xs num text-slate-500 mt-0.5">{previewInvoice.date}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-slate-500">الطرف: </span>
                  <strong className="text-slate-900">{previewInvoice.partyName}</strong>
                </div>
                <div className="text-left">
                  <span className="text-slate-500">طريقة الدفع: </span>
                  <strong>{previewInvoice.paymentMethod === 'cash' ? 'نقدي' : 'آجل'}</strong>
                </div>
                <div>
                  <span className="text-slate-500">الفرع: </span>
                  <span>
                    {state.branches.find((b) => b.id === previewInvoice.branchId)?.name || '—'}
                  </span>
                </div>
                <div className="text-left">
                  <span className="text-slate-500">المحرر: </span>
                  <span>{previewInvoice.createdByName}</span>
                </div>
              </div>

              <table className="w-full text-xs border border-slate-200">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="text-right py-2 px-3 border-b border-slate-200">#</th>
                    <th className="text-right py-2 px-3 border-b border-slate-200">الصنف</th>
                    <th className="text-right py-2 px-3 border-b border-slate-200">الوحدة</th>
                    <th className="text-left py-2 px-3 border-b border-slate-200">الكمية</th>
                    <th className="text-left py-2 px-3 border-b border-slate-200">السعر</th>
                    <th className="text-left py-2 px-3 border-b border-slate-200">الإجمالي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {previewInvoice.lines.map((ln, idx) => (
                    <tr key={ln.id}>
                      <td className="py-2 px-3 num">{idx + 1}</td>
                      <td className="py-2 px-3 font-medium">
                        {ln.itemName}
                        {ln.isSpecial ? ` (مميز)` : ''}
                      </td>
                      <td className="py-2 px-3">{ln.unit}</td>
                      <td className="py-2 px-3 text-left num">{ln.quantity}</td>
                      <td className="py-2 px-3 text-left num">
                        {formatMoney(ln.unitPrice, symbol)}
                      </td>
                      <td className="py-2 px-3 text-left num font-semibold">
                        {formatMoney(ln.lineTotal, symbol)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="flex justify-end">
                <div className="w-64 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">الإجمالي:</span>
                    <span className="num">{formatMoney(previewInvoice.subtotal, symbol)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">الخصم:</span>
                    <span className="num">{formatMoney(previewInvoice.discount, symbol)}</span>
                  </div>
                  <div className="flex justify-between pt-1.5 border-t border-slate-300 text-sm font-bold">
                    <span>الصافي:</span>
                    <span className="num">{formatMoney(previewInvoice.netTotal, symbol)}</span>
                  </div>
                </div>
              </div>

              {/* Official Signatures & Stamp */}
              <div className="grid grid-cols-3 gap-4 pt-6 text-center text-[11px] text-slate-500">
                <div className="border-t border-dashed border-slate-300 pt-2">توقيع المستلم / العميل</div>
                <div className="border-t border-dashed border-slate-300 pt-2">ختم المؤسسة المعتمد</div>
                <div className="border-t border-dashed border-slate-300 pt-2">المحاسب / {previewInvoice.createdByName}</div>
              </div>

              {state.settings.invoiceFooterNote && (
                <p className="text-[11px] text-slate-500 border-t border-slate-200 pt-3">
                  {state.settings.invoiceFooterNote}
                </p>
              )}
              <div className="border-t border-slate-200 pt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400 num">
                <span>
                  {state.branches.find((b) => b.id === previewInvoice.branchId)?.name || ''} · طُبع بواسطة: {currentUser?.fullName || previewInvoice.createdByName}
                </span>
                <span>
                  تاريخ الطباعة: <span dir="ltr" className="font-mono">{formatEnglishDateTime()}</span> · صفحة 1
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Clean Mobile-First Add Item Modal */}
      {addItemModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="إضافة صنف للفاتورة"
          data-testid="invoice-add-item-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-slate-950/55 no-print"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAddItemModalOpen(false);
          }}
        >
          <div className="bg-white dark:bg-slate-900 border border-[#7d9ec4] dark:border-slate-700 rounded-xl w-full max-w-md overflow-hidden shadow-2xl">
            <div className="px-3 py-2 bg-[#0f3b6f] text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h3 className="text-xs font-display font-bold truncate">إضافة صنف</h3>
                <label className="inline-flex items-center gap-1 text-[10.5px] text-blue-100 cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={hideModalAfterSave}
                    onChange={(e) => setHideModalAfterSave(e.target.checked)}
                    className="accent-amber-400"
                  />
                  <span>إخفاء بعد الحفظ</span>
                </label>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setAddItemModalOpen(false);
                    setActiveNav('inventory');
                  }}
                  className="h-7 px-2 rounded bg-white/15 hover:bg-white/25 text-[10.5px] font-bold cursor-pointer"
                >
                  صنف جديد
                </button>
                <button
                  type="button"
                  aria-label="إغلاق نافذة إضافة صنف"
                  onClick={() => setAddItemModalOpen(false)}
                  className="p-1 rounded hover:bg-white/15 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-3 space-y-2.5 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                  البحث عن الصنف أو الاسم
                </label>
                <AutocompleteSelect
                  id="modal-item-select"
                  label=""
                  placeholder="ابحث باسم الصنف أو الكود..."
                  options={itemOptions}
                  value={selectedItemId}
                  onChange={(id) => {
                    setSelectedItemId(id);
                    setRuleBanner(null);
                    setFormError('');
                  }}
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                    قارئ الباركود
                  </label>
                  <input
                    type="text"
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleBarcodeSubmit(barcodeInput);
                      }
                    }}
                    placeholder="امسح أو اكتب الكود"
                    className="erp-input w-full h-8 px-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                    الوحدة
                  </label>
                  <select
                    disabled={!selectedItem}
                    value={selectedItem ? selectedUnitName || selectedItem.unit : ''}
                    onChange={(e) => {
                      if (!selectedItem) return;
                      const nextUnit = e.target.value;
                      setSelectedUnitName(nextUnit);
                      const nextPrice = computeUnitPriceFromBase(
                        selectedItem,
                        nextUnit,
                        isCustomerDoc ? 'sell' : 'cost'
                      );
                      setPriceInput(String(nextPrice));
                    }}
                    className="erp-input w-full h-8 px-2 text-xs font-bold disabled:opacity-50"
                  >
                    {!selectedItem ? (
                      <option value="">اختر صنفاً</option>
                    ) : (
                      <>
                        <option value={selectedItem.unit}>{selectedItem.unit} (أساسية)</option>
                        {(selectedItem.extraUnits || []).map((u) => (
                          <option key={u.id || u.unitName} value={u.unitName}>
                            {u.unitName} (×{u.packFactor} {selectedItem.unit})
                          </option>
                        ))}
                      </>
                    )}
                  </select>
                </div>
              </div>

              {/* 4-column Reference Info Strip */}
              <div className="grid grid-cols-4 gap-1 p-2 rounded-lg bg-[#edf4fc] dark:bg-slate-800/80 border border-[#cfe0f4] dark:border-slate-700 text-center text-[10.5px]">
                <div>
                  <div className="text-[9.5px] text-slate-500">الوحدة</div>
                  <div className="font-bold text-[#0f3b6f] dark:text-sky-300 truncate">
                    {selectedItem ? selectedUnitName || selectedItem.unit : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[9.5px] text-slate-500">الرصيد ({selectedItem ? selectedUnitName || selectedItem.unit : '—'})</div>
                  <div className="font-mono font-bold num tabular-nums text-emerald-700 dark:text-emerald-400">
                    {selectedItem
                      ? (() => {
                          const extra = (selectedItem.extraUnits || []).find(
                            (u) => u.unitName === (selectedUnitName || selectedItem.unit)
                          );
                          const f = extra && extra.packFactor > 0 ? extra.packFactor : 1;
                          const converted = selectedItemStock / f;
                          return Number.isInteger(converted) ? converted : converted.toFixed(2);
                        })()
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[9.5px] text-slate-500">التكلفة</div>
                  <div className="font-mono font-bold num tabular-nums text-slate-700 dark:text-slate-200">
                    {selectedItem && (currentUser.role === 'admin' || currentUser.canViewCostPrice !== false)
                      ? formatMoney(
                          computeUnitPriceFromBase(
                            selectedItem,
                            selectedUnitName || selectedItem.unit,
                            'cost'
                          ),
                          ''
                        )
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[9.5px] text-slate-500">سعر البيع</div>
                  <div className="font-mono font-bold num text-[#1b59a3] dark:text-sky-300">
                    {selectedItem
                      ? formatMoney(
                          computeUnitPriceFromBase(
                            selectedItem,
                            selectedUnitName || selectedItem.unit,
                            'sell'
                          ),
                          ''
                        )
                      : '—'}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                    الكمية
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    value={qtyInput}
                    onChange={(e) => setQtyInput(e.target.value)}
                    placeholder="أدخل الكمية"
                    className="erp-input w-full h-9 px-2 text-center font-mono font-bold text-xs placeholder:text-slate-400 placeholder:font-normal"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                    بونص (مجاني)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={bonusInput}
                    onChange={(e) => setBonusInput(e.target.value)}
                    placeholder="اختياري"
                    className="erp-input w-full h-9 px-2 text-center font-mono font-bold text-xs placeholder:text-slate-400 placeholder:font-normal"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                    السعر
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={priceInput}
                    onChange={(e) => setPriceInput(e.target.value)}
                    placeholder="السعر"
                    className="erp-input w-full h-9 px-2 text-center font-mono font-bold text-xs placeholder:text-slate-400 placeholder:font-normal"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#fff8c5] dark:bg-amber-950/40 border border-amber-300">
                <span className="text-[11px] font-bold text-slate-800 dark:text-amber-100">
                  الإجمالي الفوري:
                </span>
                <span className="text-sm font-mono font-extrabold num text-slate-900 dark:text-amber-200">
                  {formatMoney(liveLinePreviewTotal, symbol)}
                </span>
              </div>

              {formError && (
                <div className="p-2 rounded bg-red-50 border border-red-300 text-red-800 text-[11px] font-bold">
                  {formError}
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  data-testid="modal-save-item-line-btn"
                  onClick={handleAddLine}
                  className="flex-1 h-9 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>حفظ وإضافة للفاتورة</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAddItemModalOpen(false)}
                  className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
                >
                  إغلاق
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Favorites / Quick Items Picker Modal */}
      {favoritesModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="الأصناف المفضلة والسريعة"
          className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-slate-950/55 no-print"
          onClick={(e) => {
            if (e.target === e.currentTarget) setFavoritesModalOpen(false);
          }}
        >
          <div className="bg-white dark:bg-slate-900 border border-[#7d9ec4] dark:border-slate-700 rounded-xl w-full max-w-md max-h-[78vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-3 py-2 bg-[#0f3b6f] text-white flex items-center justify-between">
              <span className="text-xs font-display font-bold inline-flex items-center gap-1.5">
                <Star className="w-3.5 h-3.5 text-amber-300" />
                <span>الأصناف المفضلة / المتوفرة</span>
              </span>
              <button
                type="button"
                aria-label="إغلاق المفضلة"
                onClick={() => setFavoritesModalOpen(false)}
                className="p-1 rounded hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-2 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {branchItems.filter((it) => !it.isArchived).slice(0, 30).map((it) => {
                const avail = getItemWarehouseStock(it, warehouseId);
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => {
                      setSelectedItemId(it.id);
                      setSelectedUnitName(it.unit);
                      setPriceInput(String(isCustomerDoc ? it.sellPrice : it.costPrice));
                      setFavoritesModalOpen(false);
                      setAddItemModalOpen(true);
                    }}
                    className="w-full py-2 px-2 flex items-center justify-between gap-2 text-right hover:bg-sky-50/70 dark:hover:bg-slate-800/70 rounded cursor-pointer text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-slate-100 truncate">{it.name}</div>
                      <div className="text-[10.5px] text-slate-500 font-mono">
                        {it.code} · {it.unit} · المتاح: {avail}
                      </div>
                    </div>
                    <span className="font-mono font-bold text-[#1b59a3] dark:text-sky-300 shrink-0">
                      {formatMoney(isCustomerDoc ? it.sellPrice : it.costPrice, symbol)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Line Tap Action Popup (Edit Qty/Price / Delete / Cancel) */}
      {lineOptionsTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="خيارات البند"
          className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-slate-950/50 no-print"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLineOptionsTarget(null);
          }}
        >
          <div className="bg-white dark:bg-slate-900 border border-[#7d9ec4] dark:border-slate-700 rounded-xl w-full max-w-xs overflow-hidden shadow-2xl text-xs">
            <div className="px-3 py-2 bg-[#0f3b6f] text-white flex items-center justify-between">
              <span className="font-bold truncate">خيارات البند: {lineOptionsTarget.itemName}</span>
              <button
                type="button"
                aria-label="إغلاق"
                onClick={() => setLineOptionsTarget(null)}
                className="p-1 rounded hover:bg-white/15 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="p-3 space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">الكمية</label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    value={lineEditQty}
                    onChange={(e) => setLineEditQty(e.target.value)}
                    className="erp-input w-full h-8 px-2 text-center font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">السعر</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={lineEditPrice}
                    onChange={(e) => setLineEditPrice(e.target.value)}
                    className="erp-input w-full h-8 px-2 text-center font-mono font-bold"
                  />
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const nextQty = Number(lineEditQty);
                    const nextPrice = Number(lineEditPrice);
                    if (!nextQty || nextQty <= 0 || Number.isNaN(nextPrice) || nextPrice < 0) return;
                    setLines((prev) =>
                      prev.map((l) =>
                        l.id === lineOptionsTarget.id
                          ? {
                              ...l,
                              quantity: nextQty,
                              quantityInBaseUnit: roundMoney(nextQty * (l.packFactor || 1)),
                              unitPrice: nextPrice,
                              lineTotal: roundMoney(nextQty * nextPrice),
                            }
                          : l
                      )
                    );
                    setLineOptionsTarget(null);
                  }}
                  className="flex-1 h-8 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                >
                  تعديل
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLines((prev) => prev.filter((l) => l.id !== lineOptionsTarget.id));
                    if (selectedLineId === lineOptionsTarget.id) setSelectedLineId(null);
                    setLineOptionsTarget(null);
                  }}
                  className="h-8 px-3 rounded-md bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer"
                >
                  حذف
                </button>
                <button
                  type="button"
                  onClick={() => setLineOptionsTarget(null)}
                  className="h-8 px-2.5 rounded-md border border-slate-300 dark:border-slate-700 font-bold cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
