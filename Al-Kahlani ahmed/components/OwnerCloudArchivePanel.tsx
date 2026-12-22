import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Database,
  FileCheck2,
  HardDriveDownload,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { SYNC_TABLE_LABELS_AR, type SyncableTableName } from '../utils/cloudSyncService';
import {
  ARCHIVABLE_SYNC_TABLES,
  decodeEncryptedCloudArchiveFile,
  encodeEncryptedCloudArchiveFile,
  fetchAdminArchiveLogs,
  fetchCloudStorageStats,
  formatBytesReadable,
  pruneVerifiedCloudArchive,
  pullCloudArchiveBatch,
  type AdminArchiveLogEntry,
  type CloudArchiveEnvelope,
  type CloudStorageStatsReport,
} from '../utils/cloudArchiveOffload';

interface StagedArchiveState {
  tableName: SyncableTableName;
  beforeIso: string;
  tenantId: string;
  fileName: string;
  recordCount: number;
  recordIds: string[];
  checksumSha256: string;
  createdAt: string;
  verifiedOnDevice: boolean;
}

function defaultCutoffDateIso(monthsAgo: number): string {
  const d = new Date();
  d.setMonth(d.getMonth() - monthsAgo);
  return d.toISOString().slice(0, 10);
}

function triggerBinaryDownload(bytes: Uint8Array, fileName: string): void {
  const androidBridge =
    typeof window !== 'undefined'
      ? (window as unknown as {
          AlKahlaniAndroid?: {
            saveBase64File?: (name: string, base64: string, mime: string) => boolean;
          };
        }).AlKahlaniAndroid
      : undefined;
  if (androidBridge?.saveBase64File) {
    try {
      let binary = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      if (androidBridge.saveBase64File(fileName, btoa(binary), 'application/octet-stream')) return;
    } catch {
      // fall through
    }
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function OwnerCloudArchivePanel() {
  const { state, pushToast } = useStore();
  const syncCfg = state.settings.syncConfig;
  const accessToken = syncCfg?.supabaseAccessToken || '';
  const supabaseUrl = syncCfg?.supabaseUrl;
  const supabaseAnonKey = syncCfg?.supabaseAnonKey;

  const [stats, setStats] = useState<CloudStorageStatsReport | null>(null);
  const [logs, setLogs] = useState<AdminArchiveLogEntry[]>([]);
  const [loadingStats, setLoadingStats] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);

  const [selectedTable, setSelectedTable] = useState<SyncableTableName>('invoices');
  const [cutoffDate, setCutoffDate] = useState<string>(() => defaultCutoffDateIso(6));
  const [tenantFilter, setTenantFilter] = useState('');
  const [passphrase, setPassphrase] = useState('');

  const [busyStep, setBusyStep] = useState<'pull' | 'prune' | 'inspect' | null>(null);
  const [progressText, setProgressText] = useState('');
  const [staged, setStaged] = useState<StagedArchiveState | null>(null);
  const [confirmDownloaded, setConfirmDownloaded] = useState(false);

  // Offline .alkarchive inspector
  const inspectFileRef = useRef<HTMLInputElement | null>(null);
  const [inspectPass, setInspectPass] = useState('');
  const [inspected, setInspected] = useState<CloudArchiveEnvelope | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);

  const totalArchivableRows = useMemo(() => {
    if (!stats) return 0;
    return stats.tables.filter((t) => t.archivable).reduce((s, t) => s + t.rowCount, 0);
  }, [stats]);

  const handleRefreshStats = async () => {
    setLoadingStats(true);
    setStatsError(null);
    try {
      const [statsRes, logsRes] = await Promise.all([
        fetchCloudStorageStats({ supabaseUrl, supabaseAnonKey, accessToken }),
        fetchAdminArchiveLogs({ supabaseUrl, supabaseAnonKey, accessToken }),
      ]);
      if (statsRes.ok) {
        setStats(statsRes.report);
      } else {
        setStatsError(statsRes.error);
      }
      if (logsRes.ok) {
        setLogs(logsRes.logs);
      }
    } finally {
      setLoadingStats(false);
    }
  };

  const handlePullAndDownloadArchive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) {
      pushToast('error', 'اربط جلسة المطور السحابية أولاً من لوحة القيادة.');
      return;
    }
    if (passphrase.trim().length < 6) {
      pushToast('error', 'كلمة مرور تشفير الأرشيف يجب أن تكون 6 خانات على الأقل.');
      return;
    }
    if (!cutoffDate) {
      pushToast('error', 'اختر تاريخ القطع للأرشفة.');
      return;
    }

    const beforeIso = `${cutoffDate}T00:00:00.000Z`;
    setBusyStep('pull');
    setProgressText('جاري سحب البيانات التاريخية من السحابة...');
    setStaged(null);
    setConfirmDownloaded(false);

    try {
      const pulled = await pullCloudArchiveBatch({
        supabaseUrl,
        supabaseAnonKey,
        accessToken,
        tableName: selectedTable,
        beforeIso,
        tenantId: tenantFilter.trim(),
        onProgress: (loaded, total) => {
          setProgressText(`تم سحب ${loaded} من أصل ${total} سجل...`);
        },
      });
      if (!pulled.ok) {
        pushToast('error', pulled.error);
        return;
      }
      if (pulled.rows.length === 0) {
        pushToast(
          'info',
          `لا توجد سجلات في جدول «${SYNC_TABLE_LABELS_AR[selectedTable]}» أقدم من ${cutoffDate}.`
        );
        return;
      }

      setProgressText(`جاري ضغط وتشفير ${pulled.rows.length} سجل بصيغة AES-256-GCM...`);
      const encoded = await encodeEncryptedCloudArchiveFile({
        tableName: selectedTable,
        tenantId: tenantFilter.trim(),
        beforeIso,
        rows: pulled.rows,
        passphrase: passphrase.trim(),
      });

      // Verify round-trip integrity in memory before offering prune option
      const verifyCheck = await decodeEncryptedCloudArchiveFile(encoded.bytes, passphrase.trim());
      if (!verifyCheck.ok) {
        pushToast('error', 'فشل التحقق الداخلي من سلامة ملف الأرشيف قبل التنزيل — أُلغيت العملية.');
        return;
      }

      triggerBinaryDownload(encoded.bytes, encoded.fileName);
      setStaged({
        tableName: selectedTable,
        beforeIso,
        tenantId: tenantFilter.trim(),
        fileName: encoded.fileName,
        recordCount: encoded.recordCount,
        recordIds: encoded.recordIds,
        checksumSha256: encoded.checksumSha256,
        createdAt: encoded.createdAt,
        verifiedOnDevice: true,
      });
      pushToast(
        'success',
        `تم سحب وتنزيل ${encoded.recordCount} سجل مشفّراً إلى جهازك (${encoded.fileName}). تحقق من الملف ثم أكّد التفريغ.`
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'تعذّر إنشاء ملف الأرشيف المشفّر.');
    } finally {
      setBusyStep(null);
      setProgressText('');
    }
  };

  const handlePruneArchivedFromCloud = async () => {
    if (!staged || !confirmDownloaded) return;
    setBusyStep('prune');
    setProgressText(`جاري تفريغ ${staged.recordCount} سجل مؤرشف من السحابة...`);
    try {
      const res = await pruneVerifiedCloudArchive({
        supabaseUrl,
        supabaseAnonKey,
        accessToken,
        tableName: staged.tableName,
        beforeIso: staged.beforeIso,
        tenantId: staged.tenantId,
        recordIds: staged.recordIds,
        checksumSha256: staged.checksumSha256,
        notes: `Archived to developer device: ${staged.fileName}`,
        onProgress: (deletedSoFar, total) => {
          setProgressText(`تم تفريغ ${deletedSoFar} من ${total} سجل...`);
        },
      });
      if (!res.ok) {
        pushToast('error', res.error);
        return;
      }
      pushToast(
        'success',
        `تم تفريغ ${res.deletedCount} سجل مؤرشف من جدول «${SYNC_TABLE_LABELS_AR[staged.tableName]}» بنجاح لتخفيف المزامنة.`
      );
      setStaged(null);
      setConfirmDownloaded(false);
      await handleRefreshStats();
    } finally {
      setBusyStep(null);
      setProgressText('');
    }
  };

  const handleInspectLocalArchive = async (file: File | null) => {
    if (!file) return;
    setInspectError(null);
    setInspected(null);
    if (!inspectPass.trim()) {
      setInspectError('أدخل كلمة مرور فك التشفير أولاً قبل اختيار الملف.');
      return;
    }
    setBusyStep('inspect');
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const res = await decodeEncryptedCloudArchiveFile(buf, inspectPass.trim());
      if (!res.ok) {
        setInspectError(res.error);
      } else {
        setInspected(res.envelope);
        pushToast('success', `الأرشيف سليم وموثّق (${res.envelope.recordCount} سجل).`);
      }
    } catch {
      setInspectError('تعذّر قراءة ملف الأرشيف المحلي.');
    } finally {
      setBusyStep(null);
      if (inspectFileRef.current) inspectFileRef.current.value = '';
    }
  };

  return (
    <div className="space-y-6 text-xs" data-testid="owner-cloud-archive-panel">
      {/* Intro Banner */}
      <div className="bg-slate-900 border border-amber-500/30 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
            <HardDriveDownload className="w-4 h-4" />
            <span>سحب وأرشفة البيانات التاريخية إلى جهاز المطور لتخفيف المزامنة</span>
          </div>
          <p className="text-slate-300 leading-relaxed">
            تتيح لك هذه الآلية سحب الحركات القديمة والثقيلة من السحابة وحفظها على جهازك في ملف
            مشفّر <span className="font-mono text-emerald-300">.alkarchive</span> (AES-256-GCM + SHA-256)،
            ثم تفريغ السجلات المؤرشفة فقط من السحابة بعد تأكيد التنزيل. الجداول الأساسية (المستخدمون،
            الفروع، الحسابات، العملاء، الموردون، الأصناف، الاشتراكات) محمية كلياً ولا تُمس.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleRefreshStats()}
          disabled={loadingStats}
          className="h-9 px-4 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingStats ? 'animate-spin' : ''}`} />
          <span>{loadingStats ? 'جاري الفحص...' : 'فحص حجم جداول السحابة'}</span>
        </button>
      </div>

      {!accessToken && (
        <div className="bg-amber-950/35 border border-amber-500/40 rounded-xl p-4 flex items-center gap-2.5 text-amber-200">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>
            يتطلب سحب الأرشيف وتفريغ السحابة تنشيط جلسة المطور السحابية أولاً من تبويب «لوحة القيادة الرئيسية».
          </span>
        </div>
      )}

      {statsError && (
        <div className="bg-red-950/35 border border-red-500/40 rounded-xl p-4 text-red-200">
          {statsError}
        </div>
      )}

      {/* Step 1 & 2 Offload Form */}
      <form
        onSubmit={(e) => void handlePullAndDownloadArchive(e)}
        className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4"
      >
        <div className="flex items-center gap-2 font-bold text-white text-sm">
          <Archive className="w-4 h-4 text-sky-400" />
          <span>الخطوة 1: سحب وتشفير السجلات القديمة إلى جهاز المطور</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label htmlFor="archive-table" className="block text-slate-300 font-medium mb-1">
              الجدول المراد أرشفته (قابلة للأرشفة فقط)
            </label>
            <select
              id="archive-table"
              value={selectedTable}
              onChange={(e) => {
                setSelectedTable(e.target.value as SyncableTableName);
                setStaged(null);
                setConfirmDownloaded(false);
              }}
              className="w-full h-10 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
            >
              {ARCHIVABLE_SYNC_TABLES.map((tbl) => (
                <option key={tbl} value={tbl}>
                  {SYNC_TABLE_LABELS_AR[tbl]} ({tbl})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="archive-cutoff" className="block text-slate-300 font-medium mb-1">
              سحب السجلات الأقدم من تاريخ
            </label>
            <input
              id="archive-cutoff"
              type="date"
              required
              value={cutoffDate}
              onChange={(e) => {
                setCutoffDate(e.target.value);
                setStaged(null);
                setConfirmDownloaded(false);
              }}
              className="w-full h-10 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
            />
          </div>

          <div>
            <label htmlFor="archive-tenant" className="block text-slate-300 font-medium mb-1">
              معرّف مشترك محدد (اختياري)
            </label>
            <input
              id="archive-tenant"
              type="text"
              dir="ltr"
              value={tenantFilter}
              onChange={(e) => setTenantFilter(e.target.value)}
              placeholder="فارغ = كل المشتركين"
              className="w-full h-10 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white text-right font-mono"
            />
          </div>

          <div>
            <label htmlFor="archive-pass" className="block text-slate-300 font-medium mb-1">
              كلمة مرور تشفير الأرشيف *
            </label>
            <input
              id="archive-pass"
              type="password"
              required
              minLength={6}
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="6 خانات فأكثر لحماية الملف"
              className="w-full h-10 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-[11px] text-slate-400">
            {progressText || 'يتم تنزيل الملف المشفّر والتحقق من بصمته تلقائياً قبل السماح بأي حذف من السحابة.'}
          </div>
          <button
            type="submit"
            disabled={busyStep !== null || !accessToken}
            className="h-10 px-5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold inline-flex items-center gap-2 cursor-pointer"
          >
            <Lock className="w-4 h-4" />
            <span>
              {busyStep === 'pull' ? 'جاري السحب والتشفير...' : 'سحب وتنزيل أرشيف مشفّر (.alkarchive)'}
            </span>
          </button>
        </div>
      </form>

      {/* Step 2: Verified Prune Confirmation Card */}
      {staged && (
        <div
          data-testid="staged-archive-prune-card"
          className="bg-emerald-950/30 border border-emerald-500/40 rounded-2xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-emerald-300 font-bold text-sm">
                <CheckCircle2 className="w-4 h-4" />
                <span>الخطوة 2: تأكيد تفريغ السجلات المؤرشفة من السحابة</span>
              </div>
              <div className="text-slate-200">
                الملف المنزّل: <span className="font-mono text-amber-300">{staged.fileName}</span> ·
                الجدول: <strong>{SYNC_TABLE_LABELS_AR[staged.tableName]}</strong> · عدد السجلات:{' '}
                <strong className="num text-emerald-300">{staged.recordCount}</strong>
              </div>
              <div className="text-[11px] text-slate-400 font-mono break-all" dir="ltr">
                SHA-256: {staged.checksumSha256}
              </div>
            </div>
          </div>

          <label className="flex items-start gap-2.5 cursor-pointer text-slate-200 bg-slate-950/60 border border-slate-800 rounded-xl p-3">
            <input
              type="checkbox"
              checked={confirmDownloaded}
              onChange={(e) => setConfirmDownloaded(e.target.checked)}
              className="mt-0.5 accent-amber-400"
            />
            <span>
              أؤكد أن ملف الأرشيف المشفّر (.alkarchive) قد حُفظ بأمان على جهازي وأحتفظ بكلمة مروره،
              وأوافق على حذف هذه الـ <strong className="num">{staged.recordCount}</strong> سجل الأقدم
              من <strong>{staged.beforeIso.slice(0, 10)}</strong> من السحابة فقط لتخفيف المزامنة.
            </span>
          </label>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setStaged(null);
                setConfirmDownloaded(false);
              }}
              className="h-9 px-4 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              إلغاء التفريغ (إبقاء السحابة كما هي)
            </button>
            <button
              type="button"
              disabled={!confirmDownloaded || busyStep !== null}
              onClick={() => void handlePruneArchivedFromCloud()}
              className="h-9 px-4 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>
                {busyStep === 'prune'
                  ? 'جاري التفريغ الآمن...'
                  : `تفريغ ${staged.recordCount} سجل من السحابة الآن`}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Storage Stats Table */}
      {stats && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-bold text-white text-sm">
              <Database className="w-4 h-4 text-amber-400" />
              <span>تقرير سعة جداول المزامنة السحابية</span>
            </div>
            <div className="flex flex-wrap gap-3 text-[11px]">
              <span className="text-slate-300">
                إجمالي الصفوف: <strong className="text-white num">{stats.totalRows}</strong>
              </span>
              <span className="text-emerald-300">
                قابلة للأرشفة: <strong className="num">{totalArchivableRows}</strong>
              </span>
              <span className="text-amber-300">
                الحجم التقريبي: <strong className="num">{formatBytesReadable(stats.totalBytes)}</strong>
              </span>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-800 rounded-xl max-h-96 overflow-y-auto">
            <table className="w-full text-right border-collapse">
              <thead className="bg-slate-950 text-slate-300 sticky top-0">
                <tr>
                  <th className="p-2.5 border-b border-slate-800">الجدول</th>
                  <th className="p-2.5 border-b border-slate-800">الصفوف</th>
                  <th className="p-2.5 border-b border-slate-800">الحجم</th>
                  <th className="p-2.5 border-b border-slate-800">أقدم حركة</th>
                  <th className="p-2.5 border-b border-slate-800">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {stats.tables.map((t) => (
                  <tr key={t.tableName} className="hover:bg-slate-800/40">
                    <td className="p-2.5">
                      <div className="font-semibold text-white">
                        {SYNC_TABLE_LABELS_AR[t.tableName as SyncableTableName] || t.tableName}
                      </div>
                      <div className="font-mono text-[10.5px] text-slate-400">{t.tableName}</div>
                    </td>
                    <td className="p-2.5 font-mono num text-white">{t.rowCount}</td>
                    <td className="p-2.5 font-mono num text-amber-300">
                      {formatBytesReadable(t.sizeBytes)}
                    </td>
                    <td className="p-2.5 font-mono text-slate-400">
                      {t.oldestUpdatedAt ? t.oldestUpdatedAt.slice(0, 10) : '—'}
                    </td>
                    <td className="p-2.5">
                      {t.archivable ? (
                        <button
                          type="button"
                          onClick={() => setSelectedTable(t.tableName as SyncableTableName)}
                          className="text-[11px] font-semibold text-emerald-300 hover:underline cursor-pointer"
                        >
                          قابل للأرشفة (اختيار)
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] text-sky-300">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>أساسي محمي</span>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Offline Archive Verifier & Inspector */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex items-center gap-2 font-bold text-white text-sm">
          <FileCheck2 className="w-4 h-4 text-emerald-400" />
          <span>فحص وقراءة أرشيف محلي (.alkarchive) دون إنترنت</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="password"
            value={inspectPass}
            onChange={(e) => setInspectPass(e.target.value)}
            placeholder="كلمة مرور فك تشفير الملف..."
            className="h-9 px-3 rounded-lg bg-slate-950 border border-slate-700 text-white w-60"
          />
          <input
            ref={inspectFileRef}
            type="file"
            accept=".alkarchive,application/octet-stream"
            className="hidden"
            onChange={(e) => void handleInspectLocalArchive(e.target.files?.[0] || null)}
          />
          <button
            type="button"
            disabled={busyStep === 'inspect'}
            onClick={() => inspectFileRef.current?.click()}
            className="h-9 px-4 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>اختيار ملف .alkarchive للتحقق</span>
          </button>
        </div>
        {inspectError && <div className="text-red-300 font-semibold">{inspectError}</div>}
        {inspected && (
          <div className="bg-emerald-950/30 border border-emerald-500/30 rounded-xl p-3 space-y-1 text-slate-200">
            <div className="font-bold text-emerald-300">
              ملف سليم وموثّق: {SYNC_TABLE_LABELS_AR[inspected.tableName as SyncableTableName] || inspected.tableName} ({inspected.recordCount} سجل)
            </div>
            <div className="text-[11px] text-slate-400 font-mono" dir="ltr">
              Before: {inspected.beforeIso.slice(0, 10)} · Created: {inspected.createdAt.slice(0, 19)} · SHA-256: {inspected.checksumSha256.slice(0, 24)}...
            </div>
          </div>
        )}
      </div>

      {/* Archive Execution Logs */}
      {logs.length > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
          <h3 className="font-bold text-white text-sm">سجل عمليات الأرشفة والتفريغ السابقة</h3>
          <div className="overflow-x-auto border border-slate-800 rounded-xl">
            <table className="w-full text-right border-collapse">
              <thead className="bg-slate-950 text-slate-300">
                <tr>
                  <th className="p-2 border-b border-slate-800">التاريخ</th>
                  <th className="p-2 border-b border-slate-800">الجدول</th>
                  <th className="p-2 border-b border-slate-800">المؤرشف / المفرّغ</th>
                  <th className="p-2 border-b border-slate-800">أقدم من</th>
                  <th className="p-2 border-b border-slate-800">البصمة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {logs.map((lg) => (
                  <tr key={lg.id}>
                    <td className="p-2 font-mono text-slate-400">{lg.executedAt.slice(0, 16).replace('T', ' ')}</td>
                    <td className="p-2 font-semibold text-white">{lg.tableName}</td>
                    <td className="p-2 font-mono num text-emerald-300">
                      {lg.archivedCount} / {lg.deletedCount}
                    </td>
                    <td className="p-2 font-mono text-slate-300">{lg.cutoffBefore.slice(0, 10)}</td>
                    <td className="p-2 font-mono text-[10.5px] text-amber-300">{lg.checksumSha256.slice(0, 16)}...</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
