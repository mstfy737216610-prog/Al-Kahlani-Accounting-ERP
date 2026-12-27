import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Filter, FolderPlus, Search, ShieldCheck, Upload, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatMoney } from '../utils/rules';
import {
  annotateCustomerImportRows,
  annotateItemImportRows,
  annotateSupplierImportRows,
  decodeCsvBytes,
  detectExcelHeaderRowIndex,
  isSummaryOrTotalImportRow,
  parseExcelDateToIso,
  parseExcelNumber,
  pickExcelCol,
  pickExcelColRaw,
  type RawCustomerImportRow,
  type RawItemImportRow,
  type RawSupplierImportRow,
} from '../utils/excelImportEngine';
import { normalizeArabicText, triggerBinaryFileDownload } from '../utils/erpHelpers';

export type ExcelImportKind = 'customers' | 'suppliers' | 'items';

type PreviewFilterMode = 'all' | 'unique' | 'duplicates';

const KNOWN_HEADERS_BY_KIND: Record<ExcelImportKind, string[]> = {
  customers: ['الكود', 'اسم العميل', 'الاسم', 'الهاتف', 'الجوال', 'المنطقة', 'المجموعة', 'الرصيد الافتتاحي', 'الرصيد', 'ملاحظات', 'name', 'phone', 'balance'],
  suppliers: ['الكود', 'اسم المورد', 'الاسم', 'الهاتف', 'الجوال', 'المدينة', 'الرصيد الافتتاحي', 'الرصيد', 'ملاحظات', 'name', 'phone', 'balance'],
  items: ['الكود', 'الباركود', 'اسم الصنف', 'الصنف', 'المجموعة', 'الوحدة', 'الوحدة الكبرى', 'معامل التحويل', 'سعر التكلفة', 'سعر البيع', 'الكمية الافتتاحية', 'الكمية', 'حد الطلب', 'تاريخ الانتهاء', 'name', 'unit', 'price', 'cost', 'qty'],
};

const MAX_EXCEL_FILE_BYTES = 10 * 1024 * 1024; // 10 MB safety limit
const MAX_EXCEL_ROWS = 5000;

function sanitizeParsedRow(row: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = Object.create(null);
  for (const [k, v] of Object.entries(row || {})) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    clean[k] = v;
  }
  return clean;
}

function sanitizeCsvCell(val: string | number): string {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

function downloadTemplate(
  kind: ExcelImportKind,
  onNotify?: (kind: 'success' | 'info', msg: string) => void
) {
  let headers: string[] = [];
  let sample: (string | number)[] = [];
  let filename = '';

  if (kind === 'customers') {
    headers = ['الكود', 'اسم العميل', 'الهاتف', 'المنطقة', 'المجموعة', 'الرصيد الافتتاحي', 'ملاحظات'];
    sample = ['', 'سالم محمد الصالحي', '777123456', 'صنعاء', 'تجار الجملة', 150000, 'رصيد مرحّل أول المدة'];
    filename = 'نموذج-استيراد-العملاء-ارصدة-افتتاحية';
  } else if (kind === 'suppliers') {
    headers = ['الكود', 'اسم المورد', 'الهاتف', 'المدينة', 'الرصيد الافتتاحي', 'ملاحظات'];
    sample = ['', 'شركة اليمن للمبيدات الزراعية', '771000222', 'صنعاء', 420000, 'رصيد افتتاحي دائن'];
    filename = 'نموذج-استيراد-الموردين-ارصدة-افتتاحية';
  } else {
    headers = [
      'الكود',
      'الباركود',
      'اسم الصنف',
      'المجموعة',
      'الوحدة',
      'الوحدة الكبرى',
      'معامل التحويل',
      'سعر الوحدة الكبرى',
      'باركود الوحدة الكبرى',
      'المادة الفعالة',
      'سعر التكلفة',
      'سعر البيع',
      'أدنى سعر',
      'أعلى سعر',
      'الكمية الافتتاحية',
      'حد الطلب',
      'تاريخ الانتهاء',
    ];
    sample = [
      '',
      '628100001001',
      'مبيد سوبر فوس 1 لتر',
      'مبيدات حشرية',
      'لتر',
      'كرتون',
      12,
      66000,
      '628100001012',
      'كلوربيريفوس',
      4500,
      5800,
      5200,
      6500,
      50,
      10,
      '2028-06-30',
    ];
    filename = 'نموذج-استيراد-الاصناف-بضاعة-اول-المدة';
  }

  const ws = XLSX.utils.aoa_to_sheet([headers, sample]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'البيانات');
  const xlsxOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer | Uint8Array;
  const bytes = xlsxOut instanceof Uint8Array ? xlsxOut : new Uint8Array(xlsxOut);
  const fullName = `${filename}.xlsx`;
  const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  triggerBinaryFileDownload(fullName, bytes, mime);
  const hasAndroid = Boolean(
    (window as unknown as { AlKahlaniAndroid?: { saveBase64File?: unknown } }).AlKahlaniAndroid?.saveBase64File
  );
  onNotify?.(
    'success',
    hasAndroid
      ? `تم حفظ نموذج Excel في التنزيلات/AlKahlani/${fullName}`
      : `تم تحميل نموذج Excel الجاهز: ${fullName}`
  );
}

interface ExcelImportModalProps {
  open: boolean;
  kind: ExcelImportKind;
  onClose: () => void;
}

export function ExcelImportModal({ open, kind, onClose }: ExcelImportModalProps) {
  const {
    state,
    workingBranchId,
    importExcelCustomers,
    importExcelSuppliers,
    importExcelItems,
    pushToast,
  } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [cusRows, setCusRows] = useState<RawCustomerImportRow[]>([]);
  const [supRows, setSupRows] = useState<RawSupplierImportRow[]>([]);
  const [itemRows, setItemRows] = useState<RawItemImportRow[]>([]);
  const [preventDuplicates, setPreventDuplicates] = useState(true);
  const [excludedRowNums, setExcludedRowNums] = useState<Set<number>>(new Set());
  const [previewFilter, setPreviewFilter] = useState<PreviewFilterMode>('all');
  const [previewSearch, setPreviewSearch] = useState('');
  const workbookRef = useRef<XLSX.WorkBook | null>(null);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState<string>('');
  const [detectedHeaderRow, setDetectedHeaderRow] = useState<number>(1);
  const [warehouseId, setWarehouseId] = useState<string>(() => {
    const whs = state.warehouses.filter((w) => w.branchId === workingBranchId);
    return whs[0]?.id ?? state.warehouses[0]?.id ?? '';
  });

  const branchWarehouses = useMemo(
    () => state.warehouses.filter((w) => w.branchId === workingBranchId),
    [state.warehouses, workingBranchId]
  );

  // Keep selected warehouse aligned when switching branches
  useEffect(() => {
    if (branchWarehouses.length > 0 && !branchWarehouses.some((w) => w.id === warehouseId)) {
      setWarehouseId(branchWarehouses[0].id);
    }
  }, [branchWarehouses, warehouseId]);

  // Clear stale preview data whenever modal reopens or import kind changes
  useEffect(() => {
    if (!open) return;
    workbookRef.current = null;
    setSheetNames([]);
    setSelectedSheet('');
    setDetectedHeaderRow(1);
    setFileName('');
    setErrorMsg('');
    setCusRows([]);
    setSupRows([]);
    setItemRows([]);
    setExcludedRowNums(new Set());
    setPreviewFilter('all');
    setPreviewSearch('');
  }, [open, kind]);

  const customerAnnotation = useMemo(() => {
    if (kind !== 'customers' || cusRows.length === 0) return null;
    return annotateCustomerImportRows({
      rows: cusRows,
      existingCustomers: state.customers,
      existingGroups: state.customerGroups,
      existingRegions: state.regions,
      branchId: workingBranchId,
    });
  }, [kind, cusRows, state.customers, state.customerGroups, state.regions, workingBranchId]);

  const supplierAnnotation = useMemo(() => {
    if (kind !== 'suppliers' || supRows.length === 0) return null;
    return annotateSupplierImportRows({
      rows: supRows,
      existingSuppliers: state.suppliers,
      branchId: workingBranchId,
    });
  }, [kind, supRows, state.suppliers, workingBranchId]);

  const itemAnnotation = useMemo(() => {
    if (kind !== 'items' || itemRows.length === 0) return null;
    return annotateItemImportRows({
      rows: itemRows,
      existingItems: state.items,
      existingItemGroups: state.settings.customItemGroups ?? [],
      existingUnits: state.settings.customUnits ?? [],
      branchId: workingBranchId,
    });
  }, [kind, itemRows, state.items, state.settings.customItemGroups, state.settings.customUnits, workingBranchId]);

  const activeCustomerNewGroups = useMemo(() => {
    if (!customerAnnotation) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const r of customerAnnotation.rows) {
      if (preventDuplicates && r.duplicateStatus !== 'unique') continue;
      if (!r.willCreateGroup) continue;
      const k = normalizeArabicText(r.groupName);
      if (k && !seen.has(k)) {
        seen.add(k);
        out.push(r.groupName.trim());
      }
    }
    return out;
  }, [customerAnnotation, preventDuplicates]);

  const activeCustomerNewRegions = useMemo(() => {
    if (!customerAnnotation) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const r of customerAnnotation.rows) {
      if (preventDuplicates && r.duplicateStatus !== 'unique') continue;
      if (!r.willCreateRegion) continue;
      const k = normalizeArabicText(r.regionName);
      if (k && !seen.has(k)) {
        seen.add(k);
        out.push(r.regionName.trim());
      }
    }
    return out;
  }, [customerAnnotation, preventDuplicates]);

  const activeItemNewGroups = useMemo(() => {
    if (!itemAnnotation) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const r of itemAnnotation.rows) {
      if (preventDuplicates && r.duplicateStatus !== 'unique') continue;
      if (!r.willCreateGroup) continue;
      const k = normalizeArabicText(r.itemType);
      if (k && !seen.has(k)) {
        seen.add(k);
        out.push(r.itemType.trim());
      }
    }
    return out;
  }, [itemAnnotation, preventDuplicates]);

  const activeItemNewUnits = useMemo(() => {
    if (!itemAnnotation) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const r of itemAnnotation.rows) {
      if (preventDuplicates && r.duplicateStatus !== 'unique') continue;
      if (!r.willCreateUnit) continue;
      const k = normalizeArabicText(r.unit);
      if (k && !seen.has(k)) {
        seen.add(k);
        out.push(r.unit.trim());
      }
    }
    return out;
  }, [itemAnnotation, preventDuplicates]);

  if (!open) return null;

  const activeBranchName = state.branches.find((b) => b.id === workingBranchId)?.name ?? 'الفرع الحالي';
  const symbol = state.settings.currencySymbol;

  const title =
    kind === 'customers'
      ? 'استيراد العملاء والأرصدة الافتتاحية من Excel'
      : kind === 'suppliers'
        ? 'استيراد الموردين والأرصدة الافتتاحية من Excel'
        : 'استيراد الأصناف (بضاعة أول المدة) من Excel';

  const parseWorksheet = (wb: XLSX.WorkBook, sheetName: string, displayFileName: string) => {
    setErrorMsg('');
    setCusRows([]);
    setSupRows([]);
    setItemRows([]);
    setPreviewFilter('all');
    setPreviewSearch('');

    const sheet = wb.Sheets[sheetName];
    if (!sheet) {
      setErrorMsg('تعذّر العثور على ورقة البيانات المحددة.');
      return;
    }

    // Read raw 2D matrix first to auto-detect header row (handles title rows above the table)
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true });
    const headerRowIdx = detectExcelHeaderRowIndex(matrix, KNOWN_HEADERS_BY_KIND[kind]);
    setDetectedHeaderRow(headerRowIdx + 1);

    const rawJson = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: '',
      range: headerRowIdx,
      raw: true,
    });
    if (rawJson.length === 0) {
      setErrorMsg('ورقة الإكسل فارغة — تأكد من وجود صف عناوين وصفوف بيانات.');
      return;
    }
    if (rawJson.length > MAX_EXCEL_ROWS) {
      setErrorMsg(`عدد الصفوف (${rawJson.length.toLocaleString('en-US')}) يتجاوز الحد الآمن (${MAX_EXCEL_ROWS.toLocaleString('en-US')} صف). قسّم الملف إلى دفعات أصغر.`);
      return;
    }
    const json = rawJson.map(sanitizeParsedRow);

    let skippedSummaryRows = 0;

    if (kind === 'customers') {
      const parsed: RawCustomerImportRow[] = [];
      json.forEach((row, idx) => {
        const name = pickExcelCol(row, ['اسم العميل', 'الاسم', 'العميل', 'الحساب', 'name', 'customer']);
        if (!name) return;
        const explicitCode = pickExcelCol(row, ['الكود', 'كود العميل', 'الرمز', 'رقم العميل', 'code']);
        const phone = pickExcelCol(row, ['الهاتف', 'الجوال', 'رقم الجوال', 'رقم الهاتف', 'تلفون', 'phone', 'mobile']);
        if (isSummaryOrTotalImportRow({ name, explicitCode, phone, requireIdentity: true })) {
          skippedSummaryRows++;
          return;
        }
        parsed.push({
          explicitCode: explicitCode || undefined,
          name,
          phone,
          regionName: pickExcelCol(row, ['المنطقة', 'المدينة', 'المحافظة', 'region', 'area']),
          groupName: pickExcelCol(row, ['المجموعة', 'مجموعة العملاء', 'التصنيف', 'الفئة', 'group', 'category']),
          openingBalance: parseExcelNumber(
            pickExcelColRaw(row, ['الرصيد الافتتاحي', 'الرصيد', 'مدين', 'اول المدة', 'أول المدة', 'balance', 'opening'])
          ),
          notes:
            pickExcelCol(row, ['ملاحظات', 'البيان', 'notes']) ||
            `مستورد من ${displayFileName} (صف ${headerRowIdx + idx + 2})`,
        });
      });
      if (parsed.length === 0) {
        setErrorMsg('لم يتم العثور على صفوف عملاء صالحة في الملف (تم تجاهل الصفوف الفارغة أو صفوف المجاميع).');
        return;
      }
      if (skippedSummaryRows > 0) {
        pushToast('info', `تم استبعاد ${skippedSummaryRows} صف مجاميع/عناوين مكررة تلقائياً قبل المعاينة.`);
      }
      setCusRows(parsed);
    } else if (kind === 'suppliers') {
      const parsed: RawSupplierImportRow[] = [];
      json.forEach((row, idx) => {
        const name = pickExcelCol(row, ['اسم المورد', 'الاسم', 'المورد', 'الشركة', 'name', 'supplier']);
        if (!name) return;
        const explicitCode = pickExcelCol(row, ['الكود', 'كود المورد', 'الرمز', 'code']);
        const phone = pickExcelCol(row, ['الهاتف', 'الجوال', 'رقم الجوال', 'رقم الهاتف', 'phone', 'mobile']);
        if (isSummaryOrTotalImportRow({ name, explicitCode, phone, requireIdentity: true })) {
          skippedSummaryRows++;
          return;
        }
        parsed.push({
          explicitCode: explicitCode || undefined,
          name,
          phone,
          city: pickExcelCol(row, ['المدينة', 'المحافظة', 'المنطقة', 'city']) || 'صنعاء',
          openingBalance: parseExcelNumber(
            pickExcelColRaw(row, ['الرصيد الافتتاحي', 'الرصيد', 'دائن', 'اول المدة', 'أول المدة', 'balance', 'opening'])
          ),
          notes:
            pickExcelCol(row, ['ملاحظات', 'البيان', 'notes']) ||
            `مستورد من ${displayFileName} (صف ${headerRowIdx + idx + 2})`,
        });
      });
      if (parsed.length === 0) {
        setErrorMsg('لم يتم العثور على صفوف موردين صالحة في الملف (تم تجاهل صفوف المجاميع).');
        return;
      }
      if (skippedSummaryRows > 0) {
        pushToast('info', `تم استبعاد ${skippedSummaryRows} صف مجاميع/عناوين مكررة تلقائياً قبل المعاينة.`);
      }
      setSupRows(parsed);
    } else {
      const parsed: RawItemImportRow[] = [];
      json.forEach((row) => {
        const name = pickExcelCol(row, ['اسم الصنف', 'الصنف', 'الاسم', 'البضاعة', 'name', 'item', 'product']);
        if (!name) return;
        const explicitCode = pickExcelCol(row, ['الكود', 'رقم الصنف', 'كود الصنف', 'code']);
        if (isSummaryOrTotalImportRow({ name, explicitCode })) {
          skippedSummaryRows++;
          return;
        }
        const minRaw = pickExcelColRaw(row, ['أدنى سعر', 'ادنى سعر', 'الحد الادنى للسعر', 'min_price', 'min price']);
        const maxRaw = pickExcelColRaw(row, ['أعلى سعر', 'اعلى سعر', 'الحد الاعلى للسعر', 'max_price', 'max price']);
        const reorderRaw = pickExcelColRaw(row, ['حد الطلب', 'حد إعادة الطلب', 'الحد الادنى', 'reorder']);
        const hasReorder = String(reorderRaw ?? '').trim() !== '';
        const secUnitName = pickExcelCol(row, ['الوحدة الكبرى', 'الوحدة الثانية', 'وحدة التعبئة', 'وحدة الجملة', 'secondary unit', 'pack unit']);
        const secFactorRaw = pickExcelColRaw(row, ['معامل التحويل', 'التعبئة', 'عدد الوحدات', 'شد الكرتون', 'pack factor', 'factor']);
        const secSellRaw = pickExcelColRaw(row, ['سعر الوحدة الكبرى', 'سعر الكرتون', 'سعر الجملة للوحدة', 'secondary price', 'pack price']);
        const secBarcode = pickExcelCol(row, ['باركود الوحدة الكبرى', 'باركود الكرتون', 'secondary barcode', 'pack barcode']);

        const parsedCost = Math.max(0, parseExcelNumber(pickExcelColRaw(row, ['سعر التكلفة', 'التكلفة', 'سعر الشراء', 'الشراء', 'cost'])));
        const parsedSell = Math.max(0, parseExcelNumber(pickExcelColRaw(row, ['سعر البيع', 'البيع', 'السعر', 'price', 'sell'])));

        parsed.push({
          explicitCode: explicitCode || undefined,
          barcode: pickExcelCol(row, ['الباركود', 'باركود', 'barcode']),
          name,
          itemType:
            pickExcelCol(row, ['المجموعة', 'النوع', 'القسم', 'الفئة', 'group', 'category', 'type']) ||
            (state.settings.customItemGroups?.[0] ?? 'عام'),
          unit:
            pickExcelCol(row, ['الوحدة', 'الوحدة الأساسية', 'وحدة', 'unit']) ||
            (state.settings.customUnits?.[0] ?? 'وحدة'),
          activeIngredient: pickExcelCol(row, ['المادة الفعالة', 'التركيب', 'ingredient']) || undefined,
          costPrice: parsedCost,
          sellPrice: parsedSell || parsedCost,
          minSellPrice: String(minRaw ?? '').trim() !== '' ? Math.max(0, parseExcelNumber(minRaw)) : undefined,
          maxSellPrice: String(maxRaw ?? '').trim() !== '' ? Math.max(0, parseExcelNumber(maxRaw)) : undefined,
          openingQty: Math.max(
            0,
            parseExcelNumber(pickExcelColRaw(row, ['الكمية الافتتاحية', 'الكمية', 'الرصيد', 'اول المدة', 'أول المدة', 'qty', 'quantity', 'stock']))
          ),
          reorderLevel: hasReorder ? Math.max(0, parseExcelNumber(reorderRaw)) : 5,
          expiryDate: parseExcelDateToIso(pickExcelColRaw(row, ['تاريخ الانتهاء', 'الصلاحية', 'الانتهاء', 'expiry'])),
          secondaryUnitName: secUnitName || undefined,
          secondaryPackFactor: secUnitName ? Math.max(0, parseExcelNumber(secFactorRaw)) : undefined,
          secondarySellPrice: secUnitName && String(secSellRaw ?? '').trim() !== '' ? Math.max(0, parseExcelNumber(secSellRaw)) : undefined,
          secondaryBarcode: secBarcode || undefined,
        });
      });
      if (parsed.length === 0) {
        setErrorMsg('لم يتم العثور على صفوف أصناف صالحة في الملف.');
        return;
      }
      if (skippedSummaryRows > 0) {
        pushToast('info', `تم استبعاد ${skippedSummaryRows} صف مجاميع/عناوين مكررة تلقائياً قبل المعاينة.`);
      }
      setItemRows(parsed);
    }
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setFileName(file.name);
    setCusRows([]);
    setSupRows([]);
    setItemRows([]);
    setSheetNames([]);
    setSelectedSheet('');
    setPreviewFilter('all');
    setPreviewSearch('');

    if (file.size > MAX_EXCEL_FILE_BYTES) {
      setErrorMsg('حجم الملف يتجاوز الحد الأقصى المسموح به (10 ميجابايت). يرجى تقليل حجم الملف أو تقسيمه.');
      if (e.target) e.target.value = '';
      return;
    }

    try {
      const buf = await file.arrayBuffer();
      const lower = file.name.toLowerCase();
      // Smart decoding for Arabic CSV exports (UTF-8 BOM or Windows-1256 ANSI)
      const wb = lower.endsWith('.csv')
        ? XLSX.read(decodeCsvBytes(buf), { type: 'string' })
        : XLSX.read(buf, { type: 'array', cellDates: false });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) {
        setErrorMsg('الملف لا يحتوي على أي ورقة بيانات.');
        return;
      }
      workbookRef.current = wb;
      setSheetNames(wb.SheetNames);
      setSelectedSheet(firstSheet);
      parseWorksheet(wb, firstSheet, file.name);
    } catch (err) {
      setErrorMsg(`تعذّرت قراءة الملف: ${err instanceof Error ? err.message : 'صيغة غير مدعومة'}`);
    } finally {
      // Allow re-selecting the same file name in subsequent imports
      if (e.target) e.target.value = '';
    }
  };

  const confirmImport = () => {
    if (kind === 'customers') {
      const activeRows = cusRows.filter((_, idx) => !excludedRowNums.has(idx + 1));
      const res = importExcelCustomers({
        rows: activeRows,
        sourceFileName: fileName || 'Excel',
        preventDuplicates,
      });
      if (!res.ok) {
        pushToast('error', res.error || 'تعذر إكمال استيراد العملاء.');
        return;
      }
      if (res.added === 0) {
        pushToast(
          'warning',
          res.skippedDuplicates > 0
            ? `تم استبعاد جميع السجلات (${res.skippedDuplicates}) لأنها مكررة ومسجلة مسبقاً في النظام.`
            : 'لم يتم العثور على سجلات جديدة للاستيراد.'
        );
        return;
      }
      const grpNote =
        res.createdGroups.length > 0
          ? ` وإضافة ${res.createdGroups.length} مجموعة جديدة للنظام (${res.createdGroups.join('، ')})`
          : '';
      const skipNote = res.skippedDuplicates > 0 ? ` — واستبعاد ${res.skippedDuplicates} حساب مكرر` : '';
      pushToast('success', `تم استيراد ${res.added} عميل في «${activeBranchName}»${grpNote}${skipNote}.`);
      setCusRows([]);
      setFileName('');
      onClose();
      return;
    }

    if (kind === 'suppliers') {
      const activeRows = supRows.filter((_, idx) => !excludedRowNums.has(idx + 1));
      const res = importExcelSuppliers({
        rows: activeRows,
        sourceFileName: fileName || 'Excel',
        preventDuplicates,
      });
      if (!res.ok) {
        pushToast('error', res.error || 'تعذر إكمال استيراد الموردين.');
        return;
      }
      if (res.added === 0) {
        pushToast(
          'warning',
          res.skippedDuplicates > 0
            ? `تم استبعاد جميع الموردين (${res.skippedDuplicates}) لتكرارهم في النظام.`
            : 'لم يتم استيراد أي مورد.'
        );
        return;
      }
      const skipNote = res.skippedDuplicates > 0 ? ` — وتصفية ${res.skippedDuplicates} سجل مكرر` : '';
      pushToast('success', `تم استيراد ${res.added} مورد في «${activeBranchName}»${skipNote}.`);
      setSupRows([]);
      setFileName('');
      onClose();
      return;
    }

    const targetWh = warehouseId || branchWarehouses[0]?.id || '';
    const res = importExcelItems({
      rows: itemRows,
      targetWarehouseId: targetWh,
      sourceFileName: fileName || 'Excel',
      preventDuplicates,
    });
    if (!res.ok) {
      pushToast('error', res.error || 'تعذر إكمال استيراد الأصناف.');
      return;
    }
    if (res.added === 0) {
      pushToast(
        'warning',
        res.skippedDuplicates > 0
          ? `تم استبعاد جميع الأصناف (${res.skippedDuplicates}) لتكرار الاسم أو الباركود أو الكود.`
          : 'لم يتم استيراد أي صنف.'
      );
      return;
    }
    const skipNote = res.skippedDuplicates > 0 ? ` — وتصفية ${res.skippedDuplicates} صنف مكرر` : '';
    pushToast('success', `تم استيراد ${res.added} صنف في «${activeBranchName}»${skipNote}.`);
    setItemRows([]);
    setFileName('');
    onClose();
  };

  const totalCount = kind === 'customers' ? cusRows.length : kind === 'suppliers' ? supRows.length : itemRows.length;
  const uniqueCount =
    kind === 'customers'
      ? (customerAnnotation?.uniqueCount ?? 0)
      : kind === 'suppliers'
        ? (supplierAnnotation?.uniqueCount ?? 0)
        : (itemAnnotation?.uniqueCount ?? 0);
  const dupCount =
    kind === 'customers'
      ? (customerAnnotation ? customerAnnotation.duplicateSystemCount + customerAnnotation.duplicateFileCount : 0)
      : kind === 'suppliers'
        ? (supplierAnnotation ? supplierAnnotation.duplicateSystemCount + supplierAnnotation.duplicateFileCount : 0)
        : (itemAnnotation ? itemAnnotation.duplicateSystemCount + itemAnnotation.duplicateFileCount : 0);

  const effectiveImportCount = preventDuplicates ? uniqueCount : totalCount;
  const searchNorm = normalizeArabicText(previewSearch);

  const filteredCusRows = (customerAnnotation?.rows ?? []).filter((r) => {
    if (previewFilter === 'unique' && r.duplicateStatus !== 'unique') return false;
    if (previewFilter === 'duplicates' && r.duplicateStatus === 'unique') return false;
    if (searchNorm) {
      const hay = normalizeArabicText(`${r.name} ${r.phone} ${r.groupName} ${r.regionName} ${r.explicitCode ?? ''}`);
      if (!hay.includes(searchNorm)) return false;
    }
    return true;
  });

  const filteredSupRows = (supplierAnnotation?.rows ?? []).filter((r) => {
    if (previewFilter === 'unique' && r.duplicateStatus !== 'unique') return false;
    if (previewFilter === 'duplicates' && r.duplicateStatus === 'unique') return false;
    if (searchNorm) {
      const hay = normalizeArabicText(`${r.name} ${r.phone} ${r.city} ${r.explicitCode ?? ''}`);
      if (!hay.includes(searchNorm)) return false;
    }
    return true;
  });

  const filteredItemRows = (itemAnnotation?.rows ?? []).filter((r) => {
    if (previewFilter === 'unique' && r.duplicateStatus !== 'unique') return false;
    if (previewFilter === 'duplicates' && r.duplicateStatus === 'unique') return false;
    if (searchNorm) {
      const hay = normalizeArabicText(`${r.name} ${r.barcode} ${r.itemType} ${r.unit} ${r.explicitCode ?? ''}`);
      if (!hay.includes(searchNorm)) return false;
    }
    return true;
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-slate-950/55 no-print"
    >
      <div className="bg-white dark:bg-slate-900 border-2 border-[#1b59a3] rounded-[3px] w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Title Bar */}
        <div className="erp-titlebar px-3 py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-display font-extrabold text-[#0c2747] dark:text-slate-100">
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            <span>{title}</span>
          </div>
          <button
            type="button"
            aria-label="إغلاق"
            onClick={onClose}
            className="erp-btn p-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-3 sm:p-4 space-y-3 overflow-y-auto flex-1 text-xs">
          <div className="erp-form-band p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="font-bold text-[#0c2747] dark:text-slate-100">
                يدعم ملفات <span className="font-mono">.xlsx</span> و <span className="font-mono">.xls</span> و{' '}
                <span className="font-mono">.csv</span> أوفلاين 100%
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                يتم ربط الحسابات تلقائياً بفرع: <strong>{activeBranchName}</strong>
                {kind === 'customers' && ' مع إنشاء مجموعات العملاء والمناطق غير المسجلة تلقائياً في النظام.'}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => downloadTemplate(kind, (k, m) => pushToast(k, m))}
                className="erp-btn h-8 px-3 inline-flex items-center gap-1.5 font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#1b59a3]" />
                <span>تحميل نموذج جاهز</span>
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="erp-btn-save h-8 px-3 inline-flex items-center gap-1.5 font-bold cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>اختيار ملف Excel</span>
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                onChange={handleFile}
                className="hidden"
              />
            </div>
          </div>

          {kind === 'items' && branchWarehouses.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 bg-[#f1f6fc] dark:bg-slate-800/70 p-2 border border-[#b5cce6] dark:border-slate-700 rounded-[2px]">
              <label className="font-bold text-[#103665] dark:text-slate-200">
                المخزن المستلم لبضاعة أول المدة:
              </label>
              <select
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                className="erp-input h-8 px-2 text-xs min-w-[180px]"
              >
                {branchWarehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Deduplication Protection Control */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-300 dark:border-emerald-800 px-3 py-2 rounded-[2px]">
            <label className="inline-flex items-center gap-2 cursor-pointer font-bold text-emerald-900 dark:text-emerald-200">
              <input
                type="checkbox"
                checked={preventDuplicates}
                onChange={(e) => setPreventDuplicates(e.target.checked)}
                className="w-4 h-4 accent-emerald-700"
              />
              <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>فلتر منع تكرار الأسماء فقط (الهاتف المشترك يظهر كتحذير قابل للتجاوز، وتصادم الكود يولّد كوداً جديداً تلقائياً)</span>
            </label>
            {totalCount > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                <span className="px-2 py-0.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-[2px]">
                  الإجمالي: <span className="font-mono">{totalCount}</span>
                </span>
                <span className="px-2 py-0.5 bg-emerald-100 dark:bg-emerald-900/60 text-emerald-900 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700 rounded-[2px]">
                  جديد: <span className="font-mono">{uniqueCount}</span>
                </span>
                {dupCount > 0 && (
                  <span className="px-2 py-0.5 bg-amber-100 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700 rounded-[2px]">
                    مكرر مستبعد: <span className="font-mono">{dupCount}</span>
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Auto-created Customer Groups / Regions banner */}
          {kind === 'customers' &&
            (activeCustomerNewGroups.length > 0 || activeCustomerNewRegions.length > 0) && (
              <div className="bg-sky-50 dark:bg-sky-950/30 border border-sky-300 dark:border-sky-800 p-2.5 rounded-[2px] space-y-1.5">
                {activeCustomerNewGroups.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="inline-flex items-center gap-1 font-extrabold text-sky-900 dark:text-sky-200">
                      <FolderPlus className="w-3.5 h-3.5 text-sky-700" />
                      مجموعات عملاء جديدة ستُضاف تلقائياً للنظام ({activeCustomerNewGroups.length}):
                    </span>
                    {activeCustomerNewGroups.map((gName) => (
                      <span
                        key={gName}
                        className="px-2 py-0.5 bg-white dark:bg-slate-800 border border-sky-300 dark:border-sky-700 text-sky-900 dark:text-sky-100 font-bold rounded-[2px]"
                      >
                        + {gName}
                      </span>
                    ))}
                  </div>
                )}
                {activeCustomerNewRegions.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="font-bold text-slate-700 dark:text-slate-300">
                      مناطق جديدة ستُضاف تلقائياً ({activeCustomerNewRegions.length}):
                    </span>
                    {activeCustomerNewRegions.map((rName) => (
                      <span
                        key={rName}
                        className="px-2 py-0.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-semibold rounded-[2px]"
                      >
                        + {rName}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

          {kind === 'items' &&
            (activeItemNewGroups.length > 0 || activeItemNewUnits.length > 0) && (
              <div className="bg-sky-50 dark:bg-sky-950/30 border border-sky-300 dark:border-sky-800 p-2.5 rounded-[2px] flex flex-wrap items-center gap-2 text-[11px]">
                {activeItemNewGroups.length > 0 && (
                  <span className="font-bold text-sky-900 dark:text-sky-200">
                    مجموعات أصناف جديدة: {activeItemNewGroups.join('، ')}
                  </span>
                )}
                {activeItemNewUnits.length > 0 && (
                  <span className="font-bold text-slate-700 dark:text-slate-300">
                    · وحدات جديدة: {activeItemNewUnits.join('، ')}
                  </span>
                )}
              </div>
            )}

          {fileName && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-[#154682] dark:text-sky-300 bg-sky-50/60 dark:bg-slate-800/50 px-2.5 py-1.5 border border-sky-200 dark:border-slate-700 rounded-[2px]">
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  الملف المختار: <span className="font-mono">{fileName}</span>
                </span>
                <span>·</span>
                <span>
                  سيُستورد فعلياً: <strong className="font-mono">{effectiveImportCount}</strong> من أصل{' '}
                  <strong className="font-mono">{totalCount}</strong>
                </span>
                {detectedHeaderRow > 1 && (
                  <span className="px-1.5 py-0.5 rounded-[2px] bg-white dark:bg-slate-900 border border-sky-300 text-[10px]">
                    صف العناوين المكتشف: {detectedHeaderRow}
                  </span>
                )}
                {(() => {
                  const totalVal =
                    kind === 'customers'
                      ? (customerAnnotation?.rows ?? [])
                          .filter((r) => !preventDuplicates || r.duplicateStatus === 'unique')
                          .reduce((acc, r) => acc + (r.openingBalance || 0), 0)
                      : kind === 'suppliers'
                        ? (supplierAnnotation?.rows ?? [])
                            .filter((r) => !preventDuplicates || r.duplicateStatus === 'unique')
                            .reduce((acc, r) => acc + (r.openingBalance || 0), 0)
                        : (itemAnnotation?.rows ?? [])
                            .filter((r) => !preventDuplicates || r.duplicateStatus === 'unique')
                            .reduce((acc, r) => acc + (r.openingQty || 0) * (r.costPrice || 0), 0);
                  if (!totalVal) return null;
                  return (
                    <span className="px-1.5 py-0.5 rounded-[2px] bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 border border-emerald-300 font-mono font-bold">
                      {kind === 'items' ? 'قيمة البضاعة:' : 'إجمالي الأرصدة:'} {formatMoney(totalVal, symbol)}
                    </span>
                  );
                })()}
              </div>
              {sheetNames.length > 1 && (
                <div className="flex items-center gap-1.5">
                  <label className="text-[10px] font-bold">ورقة العمل:</label>
                  <select
                    value={selectedSheet}
                    onChange={(e) => {
                      const nextSheet = e.target.value;
                      setSelectedSheet(nextSheet);
                      if (workbookRef.current) {
                        parseWorksheet(workbookRef.current, nextSheet, fileName);
                      }
                    }}
                    className="erp-input h-6 px-1.5 text-[10px]"
                  >
                    {sheetNames.map((sn) => (
                      <option key={sn} value={sn}>
                        {sn}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {errorMsg && (
            <div role="alert" className="p-2.5 bg-red-50 dark:bg-red-950/40 border border-red-400 text-red-800 dark:text-red-200 font-semibold rounded-[2px]">
              {errorMsg}
            </div>
          )}

          {totalCount > 0 ? (
            <div className="space-y-2">
              {/* Filter Tabs & Search inside Preview */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5 text-slate-500" />
                  <button
                    type="button"
                    onClick={() => setPreviewFilter('all')}
                    className={`px-2.5 py-1 text-[11px] font-bold border rounded-[2px] cursor-pointer ${
                      previewFilter === 'all'
                        ? 'bg-[#1b59a3] text-white border-[#1b59a3]'
                        : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    الكل ({totalCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewFilter('unique')}
                    className={`px-2.5 py-1 text-[11px] font-bold border rounded-[2px] cursor-pointer ${
                      previewFilter === 'unique'
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-emerald-800 dark:text-emerald-300'
                    }`}
                  >
                    الجديدة فقط ({uniqueCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewFilter('duplicates')}
                    className={`px-2.5 py-1 text-[11px] font-bold border rounded-[2px] cursor-pointer ${
                      previewFilter === 'duplicates'
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    المكررة فقط ({dupCount})
                  </button>
                </div>
                <div className="relative flex-1 min-w-[190px] max-w-xs">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2" />
                  <input
                    type="search"
                    value={previewSearch}
                    onChange={(e) => setPreviewSearch(e.target.value)}
                    placeholder="فلترة الجدول بالاسم / الهاتف / المجموعة..."
                    aria-label="فلترة جدول المعاينة"
                    className="erp-input w-full h-7 pr-8 pl-2 text-[11px]"
                  />
                </div>
              </div>

              <div className="border border-[#7a9cc4] dark:border-slate-700 overflow-x-auto max-h-[340px] overflow-y-auto bg-white dark:bg-slate-950">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 z-10">
                    {kind === 'customers' ? (
                      <tr>
                        <th className="py-1.5 px-2 text-center w-10">م</th>
                        <th className="py-1.5 px-2 text-center">الكود</th>
                        <th className="py-1.5 px-2 text-right">اسم العميل</th>
                        <th className="py-1.5 px-2 text-center">الهاتف</th>
                        <th className="py-1.5 px-2 text-center">المنطقة</th>
                        <th className="py-1.5 px-2 text-center">المجموعة</th>
                        <th className="py-1.5 px-2 text-left">الرصيد الافتتاحي</th>
                        <th className="py-1.5 px-2 text-center">الفلتر</th>
                      </tr>
                    ) : kind === 'suppliers' ? (
                      <tr>
                        <th className="py-1.5 px-2 text-center w-10">م</th>
                        <th className="py-1.5 px-2 text-center">الكود</th>
                        <th className="py-1.5 px-2 text-right">اسم المورد</th>
                        <th className="py-1.5 px-2 text-center">الهاتف</th>
                        <th className="py-1.5 px-2 text-center">المدينة</th>
                        <th className="py-1.5 px-2 text-left">الرصيد الافتتاحي</th>
                        <th className="py-1.5 px-2 text-center">الفلتر</th>
                      </tr>
                    ) : (
                      <tr>
                        <th className="py-1.5 px-2 text-center w-10">م</th>
                        <th className="py-1.5 px-2 text-center">الكود</th>
                        <th className="py-1.5 px-2 text-right">اسم الصنف</th>
                        <th className="py-1.5 px-2 text-center">المجموعة</th>
                        <th className="py-1.5 px-2 text-center">الوحدة</th>
                        <th className="py-1.5 px-2 text-left">التكلفة</th>
                        <th className="py-1.5 px-2 text-left">البيع</th>
                        <th className="py-1.5 px-2 text-center">الكمية</th>
                        <th className="py-1.5 px-2 text-center">الفلتر</th>
                      </tr>
                    )}
                  </thead>
                  <tbody>
                    {kind === 'customers' &&
                      filteredCusRows.slice(0, 150).map((r) => {
                        const isDup = r.duplicateStatus !== 'unique';
                        const isExcluded = excludedRowNums.has(r.rowNumber);
                        const hasWarning = !isDup && Boolean(r.warningMessage);
                        return (
                          <tr
                            key={r.rowNumber}
                            className={
                              isDup
                                ? 'bg-amber-50/75 dark:bg-amber-950/20 text-slate-600 dark:text-slate-400'
                                : isExcluded
                                  ? 'bg-slate-100 dark:bg-slate-900 opacity-50 line-through'
                                  : hasWarning
                                    ? 'bg-yellow-50/60 dark:bg-yellow-950/15'
                                    : ''
                            }
                          >
                            <td className="py-1 px-2 text-center font-mono">{r.rowNumber}</td>
                            <td className="py-1 px-2 text-center font-mono">
                              {r.codeWarning ? (
                                <span title={r.warningMessage} className="text-amber-700 dark:text-amber-400 font-bold">
                                  تلقائي*
                                </span>
                              ) : (
                                r.explicitCode || 'تلقائي'
                              )}
                            </td>
                            <td className="py-1 px-2 font-semibold">
                              <div>{r.name}</div>
                              {hasWarning && (
                                <div className="text-[10px] text-amber-800 dark:text-amber-300 font-normal mt-0.5">
                                  ⚠ {r.warningMessage}
                                </div>
                              )}
                            </td>
                            <td className="py-1 px-2 text-center font-mono">{r.phone || '—'}</td>
                            <td className="py-1 px-2 text-center">
                              {r.regionName || 'افتراضي'}
                              {r.willCreateRegion && (
                                <span className="mr-1 px-1 py-0.5 text-[9px] bg-sky-100 text-sky-800 rounded-[2px] font-bold">
                                  جديد
                                </span>
                              )}
                            </td>
                            <td className="py-1 px-2 text-center">
                              {r.groupName || 'افتراضي'}
                              {r.willCreateGroup && (
                                <span className="mr-1 px-1 py-0.5 text-[9px] bg-sky-100 text-sky-800 rounded-[2px] font-bold">
                                  + جديدة
                                </span>
                              )}
                            </td>
                            <td className="py-1 px-2 text-left font-mono font-bold">
                              {formatMoney(r.openingBalance, symbol)}
                            </td>
                            <td className="py-1 px-2 text-center">
                              {isDup ? (
                                <span
                                  title={r.duplicateReason}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold bg-amber-100 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200 rounded-[2px]"
                                >
                                  <AlertTriangle className="w-3 h-3" />
                                  {preventDuplicates ? 'مكرر اسم (مستبعد)' : 'مكرر اسم'}
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExcludedRowNums((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(r.rowNumber)) next.delete(r.rowNumber);
                                      else next.add(r.rowNumber);
                                      return next;
                                    })
                                  }
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold rounded-[2px] cursor-pointer ${
                                    isExcluded
                                      ? 'bg-slate-200 text-slate-700'
                                      : hasWarning
                                        ? 'bg-yellow-100 text-yellow-900 border border-yellow-300'
                                        : 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-900 dark:text-emerald-200'
                                  }`}
                                >
                                  {isExcluded ? 'مستبعد يدوياً' : hasWarning ? 'جديد (تحذير)' : 'جديد'}
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}

                    {kind === 'suppliers' &&
                      filteredSupRows.slice(0, 150).map((r) => {
                        const isDup = r.duplicateStatus !== 'unique';
                        const isExcluded = excludedRowNums.has(r.rowNumber);
                        const hasWarning = !isDup && Boolean(r.warningMessage);
                        return (
                          <tr
                            key={r.rowNumber}
                            className={
                              isDup
                                ? 'bg-amber-50/75 dark:bg-amber-950/20 text-slate-600 dark:text-slate-400'
                                : isExcluded
                                  ? 'bg-slate-100 dark:bg-slate-900 opacity-50 line-through'
                                  : hasWarning
                                    ? 'bg-yellow-50/60 dark:bg-yellow-950/15'
                                    : ''
                            }
                          >
                            <td className="py-1 px-2 text-center font-mono">{r.rowNumber}</td>
                            <td className="py-1 px-2 text-center font-mono">
                              {r.codeWarning ? (
                                <span title={r.warningMessage} className="text-amber-700 dark:text-amber-400 font-bold">
                                  تلقائي*
                                </span>
                              ) : (
                                r.explicitCode || 'تلقائي'
                              )}
                            </td>
                            <td className="py-1 px-2 font-semibold">
                              <div>{r.name}</div>
                              {hasWarning && (
                                <div className="text-[10px] text-amber-800 dark:text-amber-300 font-normal mt-0.5">
                                  ⚠ {r.warningMessage}
                                </div>
                              )}
                            </td>
                            <td className="py-1 px-2 text-center font-mono">{r.phone || '—'}</td>
                            <td className="py-1 px-2 text-center">{r.city}</td>
                            <td className="py-1 px-2 text-left font-mono font-bold">
                              {formatMoney(r.openingBalance, symbol)}
                            </td>
                            <td className="py-1 px-2 text-center">
                              {isDup ? (
                                <span
                                  title={r.duplicateReason}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold bg-amber-100 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200 rounded-[2px]"
                                >
                                  <AlertTriangle className="w-3 h-3" />
                                  {preventDuplicates ? 'مكرر اسم (مستبعد)' : 'مكرر اسم'}
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExcludedRowNums((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(r.rowNumber)) next.delete(r.rowNumber);
                                      else next.add(r.rowNumber);
                                      return next;
                                    })
                                  }
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold rounded-[2px] cursor-pointer ${
                                    isExcluded
                                      ? 'bg-slate-200 text-slate-700'
                                      : hasWarning
                                        ? 'bg-yellow-100 text-yellow-900 border border-yellow-300'
                                        : 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-900 dark:text-emerald-200'
                                  }`}
                                >
                                  {isExcluded ? 'مستبعد يدوياً' : hasWarning ? 'جديد (تحذير)' : 'جديد'}
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}

                    {kind === 'items' &&
                      filteredItemRows.slice(0, 150).map((r) => {
                        const isDup = r.duplicateStatus !== 'unique';
                        return (
                          <tr
                            key={r.rowNumber}
                            className={isDup ? 'bg-amber-50/75 dark:bg-amber-950/20 text-slate-600 dark:text-slate-400' : ''}
                          >
                            <td className="py-1 px-2 text-center font-mono">{r.rowNumber}</td>
                            <td className="py-1 px-2 text-center font-mono">{r.explicitCode || 'تلقائي'}</td>
                            <td className="py-1 px-2 font-semibold">{r.name}</td>
                            <td className="py-1 px-2 text-center">
                              {r.itemType}
                              {r.willCreateGroup && (
                                <span className="mr-1 px-1 py-0.5 text-[9px] bg-sky-100 text-sky-800 rounded-[2px] font-bold">
                                  جديد
                                </span>
                              )}
                            </td>
                            <td className="py-1 px-2 text-center">
                              <div>{r.unit}</div>
                              {r.secondaryUnitName && r.secondaryPackFactor && r.secondaryPackFactor > 1 && (
                                <div className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold">
                                  + {r.secondaryUnitName} (×{r.secondaryPackFactor})
                                </div>
                              )}
                            </td>
                            <td className="py-1 px-2 text-left font-mono">{formatMoney(r.costPrice, symbol)}</td>
                            <td className="py-1 px-2 text-left font-mono">{formatMoney(r.sellPrice, symbol)}</td>
                            <td className="py-1 px-2 text-center font-mono font-bold">{r.openingQty}</td>
                            <td className="py-1 px-2 text-center">
                              {isDup ? (
                                <span
                                  title={r.duplicateReason}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold bg-amber-100 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200 rounded-[2px]"
                                >
                                  <AlertTriangle className="w-3 h-3" />
                                  {preventDuplicates ? 'مكرر (مستبعد)' : 'مكرر'}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold bg-emerald-100 dark:bg-emerald-900/50 text-emerald-900 dark:text-emerald-200 rounded-[2px]">
                                  جديد
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
              {(() => {
                const shownTotal =
                  kind === 'customers'
                    ? filteredCusRows.length
                    : kind === 'suppliers'
                      ? filteredSupRows.length
                      : filteredItemRows.length;
                if (shownTotal <= 150) return null;
                return (
                  <div className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-center rounded-[2px]">
                    يُعرض أول 150 صفاً فقط للمعاينة السريعة من أصل {shownTotal} صف — عند الضغط على «تأكيد الاستيراد» سيتم استيراد جميع الصفوف المطابقة.
                  </div>
                );
              })()}
            </div>
          ) : (
            <div className="border border-dashed border-[#84a5cc] dark:border-slate-700 p-8 text-center text-slate-500 space-y-2 bg-[#f8fbff] dark:bg-slate-950/40">
              <FileSpreadsheet className="w-8 h-8 mx-auto text-[#1b59a3]/70" />
              <div className="font-semibold">اضغط «اختيار ملف Excel» لمعاينة البيانات قبل حفظها</div>
              <div className="text-[11px]">
                أو حمّل النموذج الجاهز لمعرفة أسماء الأعمدة المدعومة (يتعرف النظام تلقائياً على الأعمدة العربية والإنجليزية).
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="erp-footer-band px-3 py-2 flex items-center justify-between gap-2 text-xs">
          <button type="button" onClick={onClose} className="erp-btn h-8 px-4 font-bold cursor-pointer">
            إلغاء
          </button>
          <button
            type="button"
            disabled={effectiveImportCount === 0}
            onClick={confirmImport}
            className="erp-btn-save h-8 px-4 inline-flex items-center gap-1.5 font-bold cursor-pointer disabled:opacity-45"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>
              تأكيد الاستيراد ({effectiveImportCount}
              {preventDuplicates && dupCount > 0 ? ` · استبعاد ${dupCount} مكرر` : ''})
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
