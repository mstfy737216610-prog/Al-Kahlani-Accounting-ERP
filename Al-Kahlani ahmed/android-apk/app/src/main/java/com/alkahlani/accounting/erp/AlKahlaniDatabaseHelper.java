package com.alkahlani.accounting.erp;

import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.os.Environment;

import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;

import net.zetetic.database.DatabaseErrorHandler;
import net.zetetic.database.sqlcipher.SQLiteDatabase;
import net.zetetic.database.sqlcipher.SQLiteOpenHelper;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;

/**
 * محرك قاعدة بيانات SQLCipher المشفّرة بالكامل بتشفير AES-256 (alkahlani_erp.db)
 * - يتم توليد مفتاح تشفير عشوائي 256-bit عند أول تشغيل وحفظه داخل Android Keystore / EncryptedSharedPreferences
 * - ترحيل آمن من SQLite غير المشفر (إن وُجد) إلى SQLCipher مع التحقق من سلامة البيانات قبل الحذف
 * - وضع WAL + معاملات ACID + لقطات استرداد داخلية (5 لقطات)
 * - مسار مرآة محلي مخصص للمشترك: /sdcard/Download/AlKahlani/users/{tenant_id}/
 */
public class AlKahlaniDatabaseHelper extends SQLiteOpenHelper {

    public static final String DB_NAME = "alkahlani_erp.db";
    private static final int DB_VERSION = 4;
    private static final int MAX_SNAPSHOTS = 5;
    private static final String KEY_PREFS = "alk_sqlcipher_keystore_v1";
    private static final String SESSION_PREFS = "alk_session_keystore_v1";
    private static final String KEY_FIELD = "db_master_passphrase";
    private volatile int currentSchemaVersion = DB_VERSION;

    static {
        try {
            System.loadLibrary("sqlcipher");
        } catch (UnsatisfiedLinkError ignored) {
        }
    }

    private final Context appContext;
    private volatile String activeTenantId = "default";

    public AlKahlaniDatabaseHelper(Context context) {
        super(
                context.getApplicationContext(),
                DB_NAME,
                getOrCreatePassphraseBytes(context.getApplicationContext()),
                null,
                DB_VERSION,
                0,
                (DatabaseErrorHandler) null,
                null,
                false
        );
        this.appContext = context.getApplicationContext();
        migrateLegacyPlaintextIfNeeded();
    }

    public synchronized void setActiveTenantId(String tenantId) {
        if (tenantId != null && !tenantId.trim().isEmpty()) {
            this.activeTenantId = tenantId.trim().replaceAll("[^a-zA-Z0-9_-]", "_");
        }
    }

    public String getActiveTenantId() {
        return activeTenantId;
    }

    /** إنشاء MasterKey مدعوم بعتاد الجهاز (StrongBox عند توفره أو Android Keystore TEE قياسي) */
    private static MasterKey buildHardwareBackedMasterKey(Context context) throws Exception {
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P) {
            try {
                return new MasterKey.Builder(context)
                        .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                        .setRequestStrongBoxBacked(true)
                        .build();
            } catch (Exception ignored) {
                // Device lacks dedicated StrongBox chip — fall through to TEE-backed Keystore
            }
        }
        return new MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build();
    }

    private static SharedPreferences openEncryptedPrefs(Context context, String name) throws Exception {
        MasterKey masterKey = buildHardwareBackedMasterKey(context);
        return EncryptedSharedPreferences.create(
                context,
                name,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        );
    }

    /** الحصول على أو توليد مفتاح تشفير عشوائي 32 بايت داخل Android Keystore / EncryptedSharedPreferences */
    private static synchronized byte[] getOrCreatePassphraseBytes(Context context) {
        try {
            SharedPreferences encPrefs = openEncryptedPrefs(context, KEY_PREFS);
            String existing = encPrefs.getString(KEY_FIELD, "");
            if (existing == null || existing.trim().length() < 32) {
                byte[] randomBytes = new byte[32];
                new SecureRandom().nextBytes(randomBytes);
                StringBuilder hex = new StringBuilder(64);
                for (byte b : randomBytes) {
                    hex.append(String.format("%02x", b));
                }
                existing = hex.toString();
                encPrefs.edit().putString(KEY_FIELD, existing).apply();
            }
            return existing.getBytes(StandardCharsets.UTF_8);
        } catch (Exception ex) {
            // Fallback to private app-only SharedPreferences if Keystore hardware is unavailable on old emulator
            SharedPreferences fallback = context.getSharedPreferences(KEY_PREFS + "_fb", Context.MODE_PRIVATE);
            String existing = fallback.getString(KEY_FIELD, "");
            if (existing == null || existing.trim().length() < 32) {
                byte[] randomBytes = new byte[32];
                new SecureRandom().nextBytes(randomBytes);
                StringBuilder hex = new StringBuilder(64);
                for (byte b : randomBytes) {
                    hex.append(String.format("%02x", b));
                }
                existing = hex.toString();
                fallback.edit().putString(KEY_FIELD, existing).apply();
            }
            return existing.getBytes(StandardCharsets.UTF_8);
        }
    }

    /** حفظ رمز جلسة مزامنة داخل EncryptedSharedPreferences المرتبط بعتاد الجهاز */
    public boolean saveSecureToken(String key, String value) {
        if (key == null || key.trim().isEmpty()) return false;
        try {
            SharedPreferences prefs = openEncryptedPrefs(appContext, SESSION_PREFS);
            prefs.edit().putString(key.trim(), value != null ? value : "").apply();
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    public String readSecureToken(String key) {
        if (key == null || key.trim().isEmpty()) return "";
        try {
            SharedPreferences prefs = openEncryptedPrefs(appContext, SESSION_PREFS);
            return prefs.getString(key.trim(), "");
        } catch (Exception ignored) {
            return "";
        }
    }

    public boolean deleteSecureToken(String key) {
        if (key == null || key.trim().isEmpty()) return false;
        try {
            SharedPreferences prefs = openEncryptedPrefs(appContext, SESSION_PREFS);
            prefs.edit().remove(key.trim()).apply();
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    /** ترحيل آمن من قاعدة SQLite عادية قديمة (غير مشفرة) إلى SQLCipher AES-256 دون فقدان بيانات */
    private void migrateLegacyPlaintextIfNeeded() {
        File dbFile = appContext.getDatabasePath(DB_NAME);
        if (dbFile == null || !dbFile.exists() || dbFile.length() < 100) {
            return;
        }
        try (FileInputStream fis = new FileInputStream(dbFile)) {
            byte[] header = new byte[15];
            int read = fis.read(header);
            if (read == 15 && "SQLite format 3".equals(new String(header, StandardCharsets.US_ASCII))) {
                // Unencrypted legacy database detected — read state safely via android.database.sqlite and rewrite encrypted
                String legacyPayload = extractPayloadFromExternalDb(dbFile);
                File backupPlain = new File(dbFile.getParentFile(), DB_NAME + ".legacy_migrating");
                if (dbFile.renameTo(backupPlain)) {
                    if (legacyPayload != null && !legacyPayload.isEmpty()) {
                        String migratedChecksum = computeSha256Hex(legacyPayload);
                        saveStateAtomic(legacyPayload, migratedChecksum);
                        String check = loadLatestState();
                        if (check != null && check.equals(legacyPayload)) {
                            //noinspection ResultOfMethodCallIgnored
                            backupPlain.delete();
                        }
                    }
                }
            }
        } catch (Exception ignored) {
        }
    }

    private static String computeSha256Hex(String input) {
        if (input == null || input.isEmpty()) return "";
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                hex.append(String.format("%02x", b));
            }
            return hex.toString();
        } catch (Exception ignored) {
            return "";
        }
    }

    @Override
    public void onConfigure(SQLiteDatabase db) {
        super.onConfigure(db);
        try {
            db.enableWriteAheadLogging();
            db.rawExecSQL("PRAGMA foreign_keys=ON;");
            db.rawExecSQL("PRAGMA cipher_memory_security = ON;");
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL(
                "CREATE TABLE IF NOT EXISTS erp_state (" +
                        "id INTEGER PRIMARY KEY CHECK (id = 1)," +
                        "payload TEXT NOT NULL," +
                        "checksum TEXT NOT NULL," +
                        "updated_at INTEGER NOT NULL" +
                        ");"
        );
        db.execSQL(
                "CREATE TABLE IF NOT EXISTS erp_snapshots (" +
                        "id INTEGER PRIMARY KEY AUTOINCREMENT," +
                        "label TEXT NOT NULL," +
                        "payload TEXT NOT NULL," +
                        "checksum TEXT NOT NULL," +
                        "created_at INTEGER NOT NULL" +
                        ");"
        );
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_snapshots_created ON erp_snapshots(created_at DESC);");

        String[] syncTables = new String[]{
                "users", "branches", "employees", "roles", "invoices", "returns",
                "customers", "suppliers", "inventory_items", "product_ledger",
                "expenses", "cash_transfers", "stock_transfers",
                "transfer_reconciliations", "branch_approvals", "daily_shift_closings",
                "accounts", "journal_entries", "audit_logs"
        };
        for (String tbl : syncTables) {
            db.execSQL(
                    "CREATE TABLE IF NOT EXISTS " + tbl + " (" +
                            "id TEXT PRIMARY KEY," +
                            "global_id TEXT UNIQUE NOT NULL," +
                            "sync_flag INTEGER NOT NULL DEFAULT 0," +
                            "created_at TEXT NOT NULL," +
                            "updated_at TEXT NOT NULL," +
                            "last_sync_time INTEGER NOT NULL DEFAULT 0," +
                            "user_id TEXT NOT NULL," +
                            "branch_id TEXT NOT NULL," +
                            "payload_json TEXT NOT NULL DEFAULT '{}'" +
                            ");"
            );
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_" + tbl + "_sync ON " + tbl + "(sync_flag, updated_at);");
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_" + tbl + "_tenant ON " + tbl + "(user_id, branch_id);");
        }

        db.execSQL(
                "CREATE TABLE IF NOT EXISTS sync_outbox (" +
                        "id TEXT PRIMARY KEY," +
                        "global_id TEXT NOT NULL," +
                        "table_name TEXT NOT NULL," +
                        "operation TEXT NOT NULL," +
                        "record_id TEXT NOT NULL," +
                        "payload_json TEXT NOT NULL," +
                        "user_id TEXT NOT NULL," +
                        "branch_id TEXT NOT NULL," +
                        "created_at TEXT NOT NULL," +
                        "updated_at TEXT NOT NULL," +
                        "retry_count INTEGER NOT NULL DEFAULT 0," +
                        "last_error TEXT," +
                        "status TEXT NOT NULL DEFAULT 'pending'" +
                        ");"
        );
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_sync_outbox_status ON sync_outbox(status, created_at);");

        db.execSQL(
                "CREATE TABLE IF NOT EXISTS monotonic_sync_anchor (" +
                        "id INTEGER PRIMARY KEY CHECK (id = 1)," +
                        "wall_clock_ms INTEGER NOT NULL," +
                        "elapsed_realtime_ms INTEGER NOT NULL," +
                        "boot_epoch INTEGER NOT NULL DEFAULT 1," +
                        "updated_at TEXT NOT NULL" +
                        ");"
        );
        db.execSQL(
                "CREATE TABLE IF NOT EXISTS schema_migrations (" +
                        "version INTEGER PRIMARY KEY," +
                        "name TEXT NOT NULL," +
                        "applied_at INTEGER NOT NULL," +
                        "checksum TEXT NOT NULL DEFAULT ''" +
                        ");"
        );
        createMasterCatalogTables(db);
        recordMigrationApplied(db, DB_VERSION, "init_or_v4_master_catalog_and_migrations");
    }

    /** جداول دليل الأصناف المركزي الموحّد وبيانات المخزون/الأسعار المعزولة لكل فرع */
    private void createMasterCatalogTables(SQLiteDatabase db) {
        db.execSQL(
                "CREATE TABLE IF NOT EXISTS master_items (" +
                        "global_id TEXT PRIMARY KEY," +
                        "code TEXT NOT NULL DEFAULT ''," +
                        "barcode TEXT NOT NULL DEFAULT ''," +
                        "name TEXT NOT NULL DEFAULT ''," +
                        "category_id TEXT," +
                        "base_unit TEXT NOT NULL DEFAULT 'حبة'," +
                        "extra_units_json TEXT NOT NULL DEFAULT '[]'," +
                        "item_type TEXT NOT NULL DEFAULT 'normal'," +
                        "is_archived INTEGER NOT NULL DEFAULT 0," +
                        "unified_sell_price REAL," +
                        "user_id TEXT NOT NULL DEFAULT ''," +
                        "created_at TEXT NOT NULL DEFAULT ''," +
                        "updated_at TEXT NOT NULL DEFAULT ''," +
                        "sync_flag INTEGER NOT NULL DEFAULT 0" +
                        ");"
        );
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_master_items_user ON master_items(user_id, is_archived);");

        db.execSQL(
                "CREATE TABLE IF NOT EXISTS branch_item_stocks (" +
                        "id TEXT PRIMARY KEY," +
                        "global_id TEXT NOT NULL," +
                        "branch_id TEXT NOT NULL," +
                        "user_id TEXT NOT NULL DEFAULT ''," +
                        "stock_by_warehouse_json TEXT NOT NULL DEFAULT '{}'," +
                        "reorder_level REAL NOT NULL DEFAULT 0," +
                        "cost_price REAL NOT NULL DEFAULT 0," +
                        "sell_price REAL NOT NULL DEFAULT 0," +
                        "min_sell_price REAL," +
                        "max_sell_price REAL," +
                        "updated_at TEXT NOT NULL DEFAULT ''," +
                        "sync_flag INTEGER NOT NULL DEFAULT 0" +
                        ");"
        );
        db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS idx_branch_stock_unique ON branch_item_stocks(global_id, branch_id);");
    }

    private void recordMigrationApplied(SQLiteDatabase db, int version, String name) {
        try {
            ContentValues cv = new ContentValues();
            cv.put("version", version);
            cv.put("name", name != null ? name : ("v" + version));
            cv.put("applied_at", System.currentTimeMillis());
            cv.put("checksum", computeSha256Hex(version + ":" + name));
            db.insertWithOnConflict("schema_migrations", null, cv, android.database.sqlite.SQLiteDatabase.CONFLICT_REPLACE);
            currentSchemaVersion = Math.max(currentSchemaVersion, version);
        } catch (Exception ignored) {
        }
    }

    /** إضافة عمود بشكل آمن فقط إن لم يكن موجوداً (ممنوع مسح أو إعادة إنشاء الجداول) */
    private void safeAddColumnIfMissing(SQLiteDatabase db, String table, String column, String sqlTypeWithDefault) {
        boolean exists = false;
        try (Cursor c = db.rawQuery("PRAGMA table_info(" + table + ");", null)) {
            int nameIdx = c.getColumnIndex("name");
            while (c.moveToNext()) {
                if (nameIdx >= 0 && column.equalsIgnoreCase(c.getString(nameIdx))) {
                    exists = true;
                    break;
                }
            }
        } catch (Exception ignored) {
            return;
        }
        if (!exists) {
            db.execSQL("ALTER TABLE " + table + " ADD COLUMN " + column + " " + sqlTypeWithDefault + ";");
        }
    }

    /** إنشاء لقطة تحقق مؤقتة قبل الترحيل لإمكانية التراجع التلقائي (Rollback) عند أي فشل */
    private File createPreMigrateSnapshotFile() {
        File dbFile = appContext.getDatabasePath(DB_NAME);
        if (dbFile == null || !dbFile.exists()) return null;
        File snap = new File(dbFile.getParentFile(), DB_NAME + ".pre_migrate");
        try (FileInputStream in = new FileInputStream(dbFile);
             FileOutputStream out = new FileOutputStream(snap)) {
            byte[] buf = new byte[8192];
            int len;
            while ((len = in.read(buf)) > 0) {
                out.write(buf, 0, len);
            }
            out.flush();
            return snap;
        } catch (Exception ignored) {
            return null;
        }
    }

    private void restorePreMigrateSnapshotFile(File snap) {
        if (snap == null || !snap.exists()) return;
        File dbFile = appContext.getDatabasePath(DB_NAME);
        if (dbFile == null) return;
        try (FileInputStream in = new FileInputStream(snap);
             FileOutputStream out = new FileOutputStream(dbFile)) {
            byte[] buf = new byte[8192];
            int len;
            while ((len = in.read(buf)) > 0) {
                out.write(buf, 0, len);
            }
            out.flush();
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        // لقطة مؤقتة آمنة قبل أي ترحيل بنية جديد (تُحذف تلقائياً بعد نجاح التحقق)
        File preSnap = createPreMigrateSnapshotFile();
        db.beginTransaction();
        try {
            db.execSQL(
                    "CREATE TABLE IF NOT EXISTS schema_migrations (" +
                            "version INTEGER PRIMARY KEY," +
                            "name TEXT NOT NULL," +
                            "applied_at INTEGER NOT NULL," +
                            "checksum TEXT NOT NULL DEFAULT ''" +
                            ");"
            );
            // إضافة الجداول الناقصة فقط دون مسح أو إعادة إنشاء أي جدول قديم
            onCreate(db);

            if (oldVersion < 4) {
                createMasterCatalogTables(db);
                safeAddColumnIfMissing(db, "inventory_items", "is_archived", "INTEGER NOT NULL DEFAULT 0");
                safeAddColumnIfMissing(db, "inventory_items", "schema_version", "INTEGER NOT NULL DEFAULT 4");
                recordMigrationApplied(db, 4, "v4_master_item_catalog_and_branch_stocks");
            }
            db.setTransactionSuccessful();
            currentSchemaVersion = newVersion;
            if (preSnap != null && preSnap.exists()) {
                //noinspection ResultOfMethodCallIgnored
                preSnap.delete();
            }
        } catch (Exception ex) {
            // التراجع التلقائي عن المعاملة وعدم إتلاف البيانات القائمة
            restorePreMigrateSnapshotFile(preSnap);
            throw ex;
        } finally {
            db.endTransaction();
        }
    }

    public int getSchemaVersion() {
        return currentSchemaVersion;
    }

    /** ضغط قاعدة SQLCipher واستعادة المساحة المهدرة (WAL Checkpoint + VACUUM) */
    public synchronized String vacuumAndCompactJson() {
        long beforeBytes = 0L;
        long afterBytes = 0L;
        boolean ok = false;
        String err = "";
        try {
            File dbFile = appContext.getDatabasePath(DB_NAME);
            if (dbFile != null && dbFile.exists()) beforeBytes = dbFile.length();
            SQLiteDatabase db = getWritableDatabase();
            try (Cursor c = db.rawQuery("PRAGMA wal_checkpoint(TRUNCATE);", null)) {
                c.moveToFirst();
            }
            db.rawExecSQL("VACUUM;");
            if (dbFile != null && dbFile.exists()) afterBytes = dbFile.length();
            ok = true;
        } catch (Exception e) {
            err = e.getMessage() != null ? e.getMessage().replace("\"", "'") : "error";
        }
        long freedBytes = Math.max(0L, beforeBytes - afterBytes);
        return "{\"ok\":" + ok + ",\"beforeBytes\":" + beforeBytes + ",\"afterBytes\":" + afterBytes +
                ",\"freedBytes\":" + freedBytes + ",\"schemaVersion\":" + currentSchemaVersion +
                ",\"error\":\"" + err + "\"}";
    }

    /** مسار القاعدة الحي المعزول لكل مشترك */
    public File getTenantUserDir() {
        File dl = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        File dir = new File(new File(new File(dl, "AlKahlani"), "users"), activeTenantId);
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    /** مسار النسخ الاحتياطية المشفرة .alkbackup */
    public File getBackupsDir() {
        File dl = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        File dir = new File(new File(dl, "AlKahlani"), "backups");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    /** حفظ ذرّي (ACID Transaction) لحالة النظام داخل قاعدة SQLCipher المشفرة مع مرآة للمشترك */
    public synchronized boolean saveStateAtomic(String payload, String checksum) {
        if (payload == null || payload.isEmpty()) return false;
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            ContentValues cv = new ContentValues();
            cv.put("id", 1);
            cv.put("payload", payload);
            cv.put("checksum", checksum != null ? checksum : "");
            cv.put("updated_at", System.currentTimeMillis());
            db.insertWithOnConflict("erp_state", null, cv, android.database.sqlite.SQLiteDatabase.CONFLICT_REPLACE);
            db.setTransactionSuccessful();
        } catch (Exception e) {
            return false;
        } finally {
            db.endTransaction();
        }
        // Best-effort encrypted mirror copy into Downloads/AlKahlani/users/{tenant_id}/alkahlani_erp.db
        try {
            File tenantFile = new File(getTenantUserDir(), DB_NAME);
            copyDatabaseFileTo(tenantFile);
        } catch (Exception ignored) {
        }
        return true;
    }

    public synchronized boolean saveRollingSnapshot(String label, String payload, String checksum) {
        if (payload == null || payload.isEmpty()) return false;
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            ContentValues cv = new ContentValues();
            cv.put("label", label != null ? label : "auto");
            cv.put("payload", payload);
            cv.put("checksum", checksum != null ? checksum : "");
            cv.put("created_at", System.currentTimeMillis());
            db.insert("erp_snapshots", null, cv);

            db.execSQL(
                    "DELETE FROM erp_snapshots WHERE id NOT IN (" +
                            "SELECT id FROM erp_snapshots ORDER BY id DESC LIMIT " + MAX_SNAPSHOTS +
                            ");"
            );
            db.setTransactionSuccessful();
            return true;
        } catch (Exception e) {
            return false;
        } finally {
            db.endTransaction();
        }
    }

    public synchronized String loadLatestState() {
        SQLiteDatabase db = getReadableDatabase();
        try (Cursor c = db.rawQuery("SELECT payload FROM erp_state WHERE id = 1 LIMIT 1", null)) {
            if (c.moveToFirst()) {
                return c.getString(0);
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    /** فحص سلامة وتشفير قاعدة SQLCipher AES-256 */
    public synchronized String checkIntegrityJson() {
        String status = "unknown";
        int snapshots = 0;
        long sizeBytes = 0L;
        boolean ok = false;
        boolean encryptedVerified = false;
        try {
            SQLiteDatabase db = getReadableDatabase();
            try (Cursor c = db.rawQuery("PRAGMA integrity_check;", null)) {
                if (c.moveToFirst()) {
                    status = c.getString(0);
                    ok = "ok".equalsIgnoreCase(status);
                }
            }
            try (Cursor c2 = db.rawQuery("SELECT COUNT(*) FROM erp_snapshots;", null)) {
                if (c2.moveToFirst()) {
                    snapshots = c2.getInt(0);
                }
            }
            File dbFile = appContext.getDatabasePath(DB_NAME);
            if (dbFile != null && dbFile.exists()) {
                sizeBytes = dbFile.length();
                try (FileInputStream fis = new FileInputStream(dbFile)) {
                    byte[] hdr = new byte[15];
                    int r = fis.read(hdr);
                    encryptedVerified = !(r == 15 && "SQLite format 3".equals(new String(hdr, StandardCharsets.US_ASCII)));
                }
            }
        } catch (Exception e) {
            status = e.getMessage() != null ? e.getMessage().replace("\"", "'") : "error";
        }
        long sizeKb = Math.max(1L, sizeBytes / 1024L);
        return "{\"ok\":" + ok + ",\"encrypted\":" + encryptedVerified + ",\"status\":\"" + status +
                "\",\"sizeKb\":" + sizeKb + ",\"snapshots\":" + snapshots +
                ",\"journalMode\":\"WAL\",\"engine\":\"SQLCipher AES-256\",\"tenantId\":\"" + activeTenantId + "\"}";
    }

    public synchronized File copyDatabaseFileTo(File destFile) throws IOException {
        SQLiteDatabase db = getWritableDatabase();
        try (Cursor c = db.rawQuery("PRAGMA wal_checkpoint(TRUNCATE);", null)) {
            c.moveToFirst();
        } catch (Exception ignored) {
        }
        File src = appContext.getDatabasePath(DB_NAME);
        if (src == null || !src.exists()) {
            throw new IOException("ملف قاعدة البيانات غير موجود بعد — قم بحفظ حركة واحدة أولاً.");
        }
        File parent = destFile.getParentFile();
        if (parent != null && !parent.exists()) {
            //noinspection ResultOfMethodCallIgnored
            parent.mkdirs();
        }
        try (FileInputStream in = new FileInputStream(src);
             FileOutputStream out = new FileOutputStream(destFile)) {
            byte[] buf = new byte[8192];
            int len;
            while ((len = in.read(buf)) > 0) {
                out.write(buf, 0, len);
            }
            out.flush();
        }
        return destFile;
    }

    public static File writeStandaloneSqliteDb(File destFile, String payload, String checksum) throws IOException {
        if (payload == null || payload.isEmpty()) {
            throw new IOException("لا توجد بيانات صالحة لتصدير قاعدة البيانات.");
        }
        File parent = destFile.getParentFile();
        if (parent != null && !parent.exists()) {
            //noinspection ResultOfMethodCallIgnored
            parent.mkdirs();
        }
        if (destFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            destFile.delete();
        }
        android.database.sqlite.SQLiteDatabase outDb = null;
        try {
            outDb = android.database.sqlite.SQLiteDatabase.openOrCreateDatabase(destFile, null);
            outDb.execSQL(
                    "CREATE TABLE IF NOT EXISTS erp_state (" +
                            "id INTEGER PRIMARY KEY CHECK (id = 1)," +
                            "payload TEXT NOT NULL," +
                            "checksum TEXT NOT NULL," +
                            "updated_at INTEGER NOT NULL" +
                            ");"
            );
            ContentValues cv = new ContentValues();
            cv.put("id", 1);
            cv.put("payload", payload);
            cv.put("checksum", checksum != null ? checksum : "");
            cv.put("updated_at", System.currentTimeMillis());
            outDb.insertWithOnConflict("erp_state", null, cv, android.database.sqlite.SQLiteDatabase.CONFLICT_REPLACE);
        } finally {
            if (outDb != null) {
                try {
                    outDb.close();
                } catch (Exception ignored) {
                }
            }
        }
        return destFile;
    }

    public static String extractPayloadFromExternalDb(File externalDbFile) throws IOException {
        if (externalDbFile == null || !externalDbFile.exists() || externalDbFile.length() < 100) {
            throw new IOException("ملف قاعدة البيانات (.db) فارغ أو غير صالح.");
        }
        android.database.sqlite.SQLiteDatabase extDb = null;
        try {
            extDb = android.database.sqlite.SQLiteDatabase.openDatabase(
                    externalDbFile.getAbsolutePath(),
                    null,
                    android.database.sqlite.SQLiteDatabase.OPEN_READONLY
            );
            try (Cursor ic = extDb.rawQuery("PRAGMA integrity_check;", null)) {
                if (ic.moveToFirst()) {
                    String status = ic.getString(0);
                    if (!"ok".equalsIgnoreCase(status)) {
                        throw new IOException("ملف SQLite تالف أو غير مكتمل: " + status);
                    }
                }
            }
            try (Cursor c = extDb.rawQuery("SELECT payload FROM erp_state WHERE id = 1 LIMIT 1;", null)) {
                if (c.moveToFirst()) {
                    String json = c.getString(0);
                    if (json != null && !json.trim().isEmpty()) {
                        return json;
                    }
                }
            } catch (Exception ignored) {
            }
            try (Cursor c2 = extDb.rawQuery("SELECT payload_json FROM erp_full_snapshot WHERE id = 1 LIMIT 1;", null)) {
                if (c2.moveToFirst()) {
                    String json = c2.getString(0);
                    if (json != null && !json.trim().isEmpty()) {
                        return json;
                    }
                }
            } catch (Exception ignored) {
            }
            try (Cursor c3 = extDb.rawQuery("SELECT state_json FROM erp_full_snapshot WHERE id = 1 LIMIT 1;", null)) {
                if (c3.moveToFirst()) {
                    String json = c3.getString(0);
                    if (json != null && !json.trim().isEmpty()) {
                        return json;
                    }
                }
            } catch (Exception ignored) {
            }
            throw new IOException("ملف SQLite المختار لا يحتوي على بيانات نظام الكحلاني (erp_state).");
        } finally {
            if (extDb != null) {
                try {
                    extDb.close();
                } catch (Exception ignored) {
                }
            }
        }
    }
}
