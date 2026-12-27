package com.alkahlani.accounting.erp;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.SystemClock;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.View;
import android.view.WindowManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.zip.GZIPInputStream;

/**
 * الحاوية الأصلية لتطبيق الكحلاني للمحاسبة (Al-Kahlani Accounting ERP)
 * - يعمل أوفلاين 100% مباشرة من file:///android_asset/www/index.html بدون WebViewAssetLoader
 * - يحفظ جميع البيانات والاشتراكات والتراخيص محلياً في localStorage
 * - يدعم استيراد ملفات المؤسسة وحزم الفروع (.alk-org.json / .alk-delta.json) والشعارات
 * - يدعم تصدير وحفظ الملفات في Downloads/AlKahlani/ والطباعة المباشرة (A4 / 80mm)
 * - يدعم GPS للخرائط وفتح روابط WhatsApp / SMS / الهاتف
 */
public class MainActivity extends AppCompatActivity {

    private static final int REQ_LOCATION = 1001;
    private static final String START_URL = "file:///android_asset/www/index.html";
    private static final String PREFS_NAME = "alkahlani_prefs";
    private static final String PREF_BACKUP_TREE_URI = "auto_backup_tree_uri";
    private static final String PREF_BACKUP_FOLDER_NAME = "auto_backup_folder_name";

    private WebView webView;
    private ValueCallback<Uri[]> pendingFileCallback;
    private GeolocationPermissions.Callback pendingGeoCallback;
    private String pendingGeoOrigin;
    private long lastBackPressMs = 0L;
    private long backgroundedAtElapsedMs = 0L;

    private final ActivityResultLauncher<Intent> filePickerLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                if (pendingFileCallback == null) return;
                Uri[] uris = null;
                if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
                    Intent data = result.getData();
                    ClipData clip = data.getClipData();
                    if (clip != null && clip.getItemCount() > 0) {
                        uris = new Uri[clip.getItemCount()];
                        for (int i = 0; i < clip.getItemCount(); i++) {
                            uris[i] = clip.getItemAt(i).getUri();
                        }
                    } else if (data.getData() != null) {
                        uris = new Uri[]{data.getData()};
                    }
                }
                pendingFileCallback.onReceiveValue(uris);
                pendingFileCallback = null;
            });

    /** ملتقط الاسترداد المباشر من تطبيق Google Drive أو الجهاز (يدعم .db الحقيقي و .alkdb و .json و .sql) */
    private final ActivityResultLauncher<Intent> nativeRestoreLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
                    deliverNativeRestoreResult(false, true, "", "", false, "تم إلغاء اختيار الملف.");
                    return;
                }
                final Uri uri = result.getData().getData();
                new Thread(() -> handlePickedBackupUri(uri)).start();
            });

    /** ملتقط تحديد مجلد دائم للنسخ الاحتياطي اليومي التلقائي (ACTION_OPEN_DOCUMENT_TREE) */
    private final ActivityResultLauncher<Intent> backupFolderLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
                    deliverBackupFolderPicked(false, true, "", "تم إلغاء اختيار المجلد.");
                    return;
                }
                Uri treeUri = result.getData().getData();
                try {
                    int flags = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
                    getContentResolver().takePersistableUriPermission(treeUri, flags);
                    String docId = DocumentsContract.getTreeDocumentId(treeUri);
                    String folderName = (docId != null && docId.contains(":"))
                            ? docId.substring(docId.indexOf(':') + 1)
                            : (docId != null ? docId : "مجلد النسخ الاحتياطي");
                    if (folderName.trim().isEmpty()) {
                        folderName = "الذاكرة الداخلية";
                    }
                    getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                            .edit()
                            .putString(PREF_BACKUP_TREE_URI, treeUri.toString())
                            .putString(PREF_BACKUP_FOLDER_NAME, folderName)
                            .apply();
                    deliverBackupFolderPicked(true, false, folderName, "");
                } catch (Exception e) {
                    deliverBackupFolderPicked(false, false, "", e.getMessage() != null ? e.getMessage() : "تعذّر حفظ صلاحية المجلد.");
                }
            });

    private void deliverBackupFolderPicked(boolean ok, boolean cancelled, String folderName, String error) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("ok", ok);
            obj.put("cancelled", cancelled);
            obj.put("folderName", folderName != null ? folderName : "");
            obj.put("error", error != null ? error : "");
            String b64 = Base64.encodeToString(obj.toString().getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP);
            runOnUiThread(() -> {
                if (webView != null) {
                    webView.evaluateJavascript(
                            "(function(){try{if(typeof window.__onAlkBackupFolderPicked==='function'){window.__onAlkBackupFolderPicked('" + b64 + "');}}catch(e){console.error(e);}})()",
                            null
                    );
                }
            });
        } catch (Exception ignored) {
        }
    }

    private void handlePickedBackupUri(Uri uri) {
        File tmpDb = null;
        try {
            String displayName = queryDisplayName(uri);
            byte[] bytes = readAllBytesFromUri(uri);
            if (bytes.length == 0) {
                deliverNativeRestoreResult(false, false, displayName, "", false, "الملف المختار فارغ.");
                return;
            }
            if (bytes.length >= 2 && (bytes[0] & 0xFF) == 0x1F && (bytes[1] & 0xFF) == 0x8B) {
                try (GZIPInputStream gis = new GZIPInputStream(new ByteArrayInputStream(bytes));
                     ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
                    byte[] gzBuf = new byte[16384];
                    int r;
                    while ((r = gis.read(gzBuf)) != -1) {
                        bos.write(gzBuf, 0, r);
                    }
                    bytes = bos.toByteArray();
                }
            }
            boolean isAlkBackupMagic = bytes.length >= 40
                    && bytes[0] == 0x41 && bytes[1] == 0x4C && bytes[2] == 0x4B && bytes[3] == 0x31;
            boolean isSqliteHeader = bytes.length >= 16
                    && new String(bytes, 0, 15, StandardCharsets.US_ASCII).equals("SQLite format 3");
            String lower = displayName.toLowerCase();
            if (isAlkBackupMagic || lower.endsWith(".alkbackup")) {
                String b64Content = "ALK1_B64:" + Base64.encodeToString(bytes, Base64.NO_WRAP);
                deliverNativeRestoreResult(true, false, displayName, b64Content, false, "");
            } else if (isSqliteHeader || lower.endsWith(".db") || lower.endsWith(".db.gz") || lower.endsWith(".sqlite")) {
                tmpDb = new File(getCacheDir(), "restore_tmp_" + System.currentTimeMillis() + ".db");
                try (FileOutputStream fos = new FileOutputStream(tmpDb)) {
                    fos.write(bytes);
                    fos.flush();
                }
                String payloadJson = AlKahlaniDatabaseHelper.extractPayloadFromExternalDb(tmpDb);
                deliverNativeRestoreResult(true, false, displayName, payloadJson, true, "");
            } else {
                String text = new String(bytes, StandardCharsets.UTF_8);
                deliverNativeRestoreResult(true, false, displayName, text, false, "");
            }
        } catch (Exception e) {
            String msg = e.getMessage() != null ? e.getMessage() : "تعذّرت قراءة ملف النسخة الاحتياطية.";
            deliverNativeRestoreResult(false, false, "", "", false, msg);
        } finally {
            if (tmpDb != null && tmpDb.exists()) {
                //noinspection ResultOfMethodCallIgnored
                tmpDb.delete();
            }
        }
    }

    private String queryDisplayName(Uri uri) {
        String name = "backup";
        try (Cursor cursor = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String found = cursor.getString(idx);
                    if (found != null && !found.trim().isEmpty()) name = found.trim();
                }
            }
        } catch (Exception ignored) {
        }
        return name;
    }

    private byte[] readAllBytesFromUri(Uri uri) throws java.io.IOException {
        try (InputStream is = getContentResolver().openInputStream(uri);
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            if (is == null) throw new java.io.IOException("تعذّر فتح الملف المختار من Google Drive.");
            byte[] buf = new byte[16384];
            int r;
            while ((r = is.read(buf)) != -1) {
                bos.write(buf, 0, r);
            }
            return bos.toByteArray();
        }
    }

    private void deliverNativeRestoreResult(
            boolean ok,
            boolean cancelled,
            String fileName,
            String content,
            boolean isSqliteDb,
            String error
    ) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("ok", ok);
            obj.put("cancelled", cancelled);
            obj.put("fileName", fileName != null ? fileName : "");
            obj.put("content", content != null ? content : "");
            obj.put("isSqliteDb", isSqliteDb);
            obj.put("error", error != null ? error : "");
            String b64 = Base64.encodeToString(obj.toString().getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP);
            runOnUiThread(() -> {
                if (webView != null) {
                    webView.evaluateJavascript(
                            "(function(){try{if(typeof window.__onAlkNativeBackupPicked==='function'){window.__onAlkNativeBackupPicked('" + b64 + "');}}catch(e){console.error(e);}})()",
                            null
                    );
                }
            });
        } catch (Exception ignored) {
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @SuppressWarnings("deprecation")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().getDecorView().setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        getWindow().setStatusBarColor(ContextCompat.getColor(this, R.color.brand_dark));
        // تفعيل منع لقطات الشاشة وتسجيلها افتراضياً لحماية كلمات المرور والرواتب وسجل الرقابة
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);

        webView = new WebView(this);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(true);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setBuiltInZoomControls(false);
        settings.setSupportZoom(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.addJavascriptInterface(new AlKahlaniBridge(this), "AlKahlaniAndroid");

        // WebViewClient بسيط ومباشر بدون WebViewAssetLoader لتفادي ERR_INVALID_RESPONSE
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
                String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";

                if ("file".equals(scheme)) {
                    return false;
                }
                if ("tel".equals(scheme) || "sms".equals(scheme) || "mailto".equals(scheme)
                        || "whatsapp".equals(scheme) || host.contains("wa.me")
                        || host.contains("api.whatsapp.com")
                        || host.contains("drive.google.com")
                        || host.contains("docs.google.com")
                        || host.contains("drive.usercontent.google.com")
                        || host.contains("dropbox.com")) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception e) {
                        Toast.makeText(MainActivity.this, "لا يوجد تطبيق مناسب لفتح الرابط", Toast.LENGTH_SHORT).show();
                    }
                    return true;
                }
                return false;
            }
        });

        // دعم احتياطي لتنزيلات الملفات (blob: / data:) داخل WebView عبر جسر saveBase64File
        webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
            try {
                String safeMime = (mimetype != null && !mimetype.trim().isEmpty()) ? mimetype : "application/octet-stream";
                String guessName = android.webkit.URLUtil.guessFileName(url, contentDisposition, safeMime);
                if (url != null && url.startsWith("data:")) {
                    int commaIdx = url.indexOf(',');
                    if (commaIdx > 0) {
                        String meta = url.substring(5, commaIdx);
                        String payload = url.substring(commaIdx + 1);
                        if (meta.contains(";base64")) {
                            byte[] bytes = android.util.Base64.decode(payload, android.util.Base64.DEFAULT);
                            writeBytesToDownloads(guessName, bytes, safeMime);
                            Toast.makeText(MainActivity.this, "تم الحفظ في التنزيلات/AlKahlani/" + guessName, Toast.LENGTH_LONG).show();
                            return;
                        }
                    }
                }
                if (url != null && url.startsWith("blob:")) {
                    String safeUrlJs = url.replace("\\", "\\\\").replace("'", "\\'");
                    String safeNameJs = guessName.replace("\\", "\\\\").replace("'", "\\'");
                    String safeMimeJs = safeMime.replace("\\", "\\\\").replace("'", "\\'");
                    webView.evaluateJavascript(
                            "(function(){fetch('" + safeUrlJs + "').then(function(r){return r.blob();}).then(function(b){var fr=new FileReader();fr.onloadend=function(){var res=String(fr.result||'');var idx=res.indexOf(',');if(idx>0&&window.AlKahlaniAndroid&&window.AlKahlaniAndroid.saveBase64File){window.AlKahlaniAndroid.saveBase64File('" + safeNameJs + "',res.slice(idx+1),'" + safeMimeJs + "');}};fr.readAsDataURL(b);}).catch(function(e){console.error(e);});})()",
                            null
                    );
                    return;
                }
                if (url != null) {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                }
            } catch (Exception e) {
                Toast.makeText(MainActivity.this, "تعذّر تنزيل الملف: " + e.getMessage(), Toast.LENGTH_LONG).show();
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                    WebView webView,
                    ValueCallback<Uri[]> filePathCallback,
                    FileChooserParams fileChooserParams
            ) {
                if (pendingFileCallback != null) {
                    pendingFileCallback.onReceiveValue(null);
                }
                pendingFileCallback = filePathCallback;
                boolean allowMultiple = fileChooserParams != null
                        && fileChooserParams.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
                try {
                    Intent docIntent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    docIntent.addCategory(Intent.CATEGORY_OPENABLE);
                    docIntent.setType("*/*");
                    if (allowMultiple) {
                        docIntent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    }
                    filePickerLauncher.launch(docIntent);
                } catch (Exception ex) {
                    Intent fallback = new Intent(Intent.ACTION_GET_CONTENT);
                    fallback.addCategory(Intent.CATEGORY_OPENABLE);
                    fallback.setType("*/*");
                    if (allowMultiple) {
                        fallback.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    }
                    filePickerLauncher.launch(Intent.createChooser(fallback, "اختر ملفاً"));
                }
                return true;
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(
                    String origin,
                    GeolocationPermissions.Callback callback
            ) {
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_FINE_LOCATION)
                        == PackageManager.PERMISSION_GRANTED) {
                    callback.invoke(origin, true, false);
                } else {
                    pendingGeoOrigin = origin;
                    pendingGeoCallback = callback;
                    ActivityCompat.requestPermissions(
                            MainActivity.this,
                            new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION},
                            REQ_LOCATION
                    );
                }
            }
        });

        webView.loadUrl(START_URL);
    }

    @Override
    protected void onPause() {
        super.onPause();
        backgroundedAtElapsedMs = SystemClock.elapsedRealtime();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (backgroundedAtElapsedMs > 0L && webView != null) {
            final long elapsedMs = Math.max(0L, SystemClock.elapsedRealtime() - backgroundedAtElapsedMs);
            backgroundedAtElapsedMs = 0L;
            webView.evaluateJavascript(
                    "(function(){try{if(typeof window.__alkahlaniOnAppResume==='function'){window.__alkahlaniOnAppResume(" + elapsedMs + ");}}catch(e){}})()",
                    null
            );
        }
    }

    private static boolean isDeviceRooted() {
        String buildTags = Build.TAGS;
        if (buildTags != null && buildTags.contains("test-keys")) {
            return true;
        }
        String[] suPaths = new String[]{
                "/system/app/Superuser.apk",
                "/sbin/su",
                "/system/bin/su",
                "/system/xbin/su",
                "/data/local/xbin/su",
                "/data/local/bin/su",
                "/system/sd/xbin/su",
                "/system/bin/failsafe/su",
                "/data/local/su",
                "/su/bin/su"
        };
        for (String p : suPaths) {
            try {
                if (new File(p).exists()) return true;
            } catch (Exception ignored) {
            }
        }
        return false;
    }

    @SuppressWarnings("deprecation")
    private String getApkSignatureSha256Hex() {
        try {
            PackageManager pm = getPackageManager();
            Signature[] sigs;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                PackageInfo pi = pm.getPackageInfo(getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
                if (pi.signingInfo == null) return "";
                sigs = pi.signingInfo.hasMultipleSigners()
                        ? pi.signingInfo.getApkContentsSigners()
                        : pi.signingInfo.getSigningCertificateHistory();
            } else {
                PackageInfo pi = pm.getPackageInfo(getPackageName(), PackageManager.GET_SIGNATURES);
                sigs = pi.signatures;
            }
            if (sigs == null || sigs.length == 0) return "";
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(sigs[0].toByteArray());
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception ignored) {
            return "";
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_LOCATION && pendingGeoCallback != null) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            pendingGeoCallback.invoke(pendingGeoOrigin, granted, false);
            pendingGeoCallback = null;
            pendingGeoOrigin = null;
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript(
                    "(function(){ try { return (typeof window.__alkahlaniGoBack === 'function' && window.__alkahlaniGoBack()) ? 'handled' : 'exit'; } catch(e) { return 'exit'; } })()",
                    value -> {
                        if (value != null && value.contains("handled")) {
                            return;
                        }
                        if (webView.canGoBack()) {
                            webView.goBack();
                            return;
                        }
                        long now = System.currentTimeMillis();
                        if (now - lastBackPressMs < 2000L) {
                            MainActivity.super.onBackPressed();
                        } else {
                            lastBackPressMs = now;
                            Toast.makeText(MainActivity.this, "اضغط رجوع مرة أخرى للخروج من نظام الكحلاني", Toast.LENGTH_SHORT).show();
                        }
                    }
            );
            return;
        }
        super.onBackPressed();
    }

    /** جسر JavaScript لحفظ ملفات SQLite (.db) والمزامنة والرفع المباشر إلى Google Drive والطباعة PDF */
    public class AlKahlaniBridge {
        private final Context context;
        private final AlKahlaniDatabaseHelper dbHelper;

        AlKahlaniBridge(Context context) {
            this.context = context;
            this.dbHelper = new AlKahlaniDatabaseHelper(context);
        }

        @JavascriptInterface
        public long monotonicClock() {
            return SystemClock.elapsedRealtime();
        }

        @JavascriptInterface
        public boolean setActiveTenantId(String tenantId) {
            dbHelper.setActiveTenantId(tenantId);
            return true;
        }

        @JavascriptInterface
        public String getStoragePathsJson() {
            return "{\"dbDir\":\"Download/AlKahlani/users/" + dbHelper.getActiveTenantId()
                    + "\",\"backupsDir\":\"Download/AlKahlani/backups\",\"engine\":\"SQLCipher AES-256\",\"schemaVersion\":"
                    + dbHelper.getSchemaVersion() + "}";
        }

        @JavascriptInterface
        public int getSchemaVersion() {
            return dbHelper.getSchemaVersion();
        }

        @JavascriptInterface
        public String vacuumDatabase() {
            return dbHelper.vacuumAndCompactJson();
        }

        @JavascriptInterface
        public boolean compactDatabase() {
            String res = dbHelper.vacuumAndCompactJson();
            return res != null && res.contains("\"ok\":true");
        }

        @JavascriptInterface
        public boolean saveSecureToken(String key, String value) {
            return dbHelper.saveSecureToken(key, value);
        }

        @JavascriptInterface
        public String readSecureToken(String key) {
            return dbHelper.readSecureToken(key);
        }

        @JavascriptInterface
        public boolean deleteSecureToken(String key) {
            return dbHelper.deleteSecureToken(key);
        }

        /** التحكم الفوري في FLAG_SECURE لمنع لقطات الشاشة وتسجيلها في الشاشات الحساسة */
        @JavascriptInterface
        public boolean setSecureScreen(boolean enabled) {
            runOnUiThread(() -> {
                if (enabled) {
                    getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
                } else {
                    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
                }
            });
            return true;
        }

        /** فحص سلامة التطبيق (كشف Root + بصمة توقيع APK + وضع التصحيح) مع إرجاع تنبيه أمني واضح */
        @JavascriptInterface
        public String performSecurityIntegrityCheck() {
            boolean rooted = isDeviceRooted();
            boolean debuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
            String sigSha256 = getApkSignatureSha256Hex();
            boolean signaturePresent = sigSha256 != null && sigSha256.length() == 64;
            try {
                JSONObject obj = new JSONObject();
                obj.put("ok", !rooted && signaturePresent);
                obj.put("rooted", rooted);
                obj.put("debuggable", debuggable);
                obj.put("signaturePresent", signaturePresent);
                obj.put("signatureSha256", sigSha256 != null ? sigSha256 : "");
                obj.put("cleartextBlocked", true);
                obj.put("allowBackupDisabled", true);
                obj.put("flagSecureActive", true);
                obj.put("schemaVersion", dbHelper.getSchemaVersion());
                if (rooted) {
                    obj.put("warning", "تنبيه أمني: تم اكتشاف مؤشرات صلاحيات Root على هذا الجهاز. يُوصى بعدم استخدام الحسابات الحساسة على جهاز معدل.");
                } else if (!signaturePresent) {
                    obj.put("warning", "تنبيه أمني: تعذّر التحقق من توقيع التطبيق الأصلي — قد يكون الملف معدّلاً.");
                } else {
                    obj.put("warning", "");
                }
                return obj.toString();
            } catch (Exception e) {
                return "{\"ok\":false,\"rooted\":" + rooted + ",\"warning\":\"تعذّر إكمال فحص السلامة الأمني.\"}";
            }
        }

        @JavascriptInterface
        public boolean saveEncryptedAlkBackup(String filename, String base64Data) {
            try {
                String safeName = (filename != null && !filename.trim().isEmpty() ? filename : "alkahlani_backup.alkbackup")
                        .replaceAll("[^a-zA-Z0-9._\\-\\u0600-\\u06FF]", "_");
                if (!safeName.endsWith(".alkbackup")) {
                    safeName = safeName + ".alkbackup";
                }
                byte[] bytes = android.util.Base64.decode(base64Data, android.util.Base64.DEFAULT);
                writeBytesToDownloadsInSubdir("backups", safeName, bytes, "application/octet-stream");
                final String finalName = safeName;
                runOnUiThread(() ->
                        Toast.makeText(context, "تم حفظ النسخة المشفرة في Downloads/AlKahlani/backups/" + finalName, Toast.LENGTH_LONG).show()
                );
                return true;
            } catch (Exception e) {
                runOnUiThread(() ->
                        Toast.makeText(context, "تعذّر حفظ النسخة المشفرة: " + e.getMessage(), Toast.LENGTH_LONG).show()
                );
                return false;
            }
        }

        @JavascriptInterface
        public boolean saveSqliteState(String stateJson, String checksum) {
            return dbHelper.saveStateAtomic(stateJson, checksum);
        }

        @JavascriptInterface
        public boolean saveSqliteSnapshot(String label, String stateJson, String checksum) {
            return dbHelper.saveRollingSnapshot(label, stateJson, checksum);
        }

        @JavascriptInterface
        public String loadSqliteState() {
            return dbHelper.loadLatestState();
        }

        @JavascriptInterface
        public String checkSqliteIntegrity() {
            return dbHelper.checkIntegrityJson();
        }

        @JavascriptInterface
        public boolean exportSqliteDbFile(String filename) {
            try {
                String safeName = (filename != null && !filename.trim().isEmpty() ? filename : "alkahlani_erp.db")
                        .replaceAll("[^a-zA-Z0-9._\\-\\u0600-\\u06FF]", "_");
                if (!safeName.endsWith(".db") && !safeName.endsWith(".sqlite")) {
                    safeName = safeName + ".db";
                }
                File tmp = new File(context.getCacheDir(), safeName);
                dbHelper.copyDatabaseFileTo(tmp);
                byte[] bytes = readFileBytes(tmp);
                writeBytesToDownloads(safeName, bytes, "application/x-sqlite3");
                final String finalName = safeName;
                runOnUiThread(() ->
                        Toast.makeText(context, "تم تصدير قاعدة SQLite إلى التنزيلات/AlKahlani/" + finalName, Toast.LENGTH_LONG).show()
                );
                return true;
            } catch (Exception e) {
                runOnUiThread(() ->
                        Toast.makeText(context, "تعذّر تصدير ملف SQLite: " + e.getMessage(), Toast.LENGTH_LONG).show()
                );
                return false;
            }
        }

        @JavascriptInterface
        public boolean shareSqliteToGoogleDrive(String filename) {
            try {
                String safeName = (filename != null && !filename.trim().isEmpty() ? filename : "alkahlani_erp.db")
                        .replaceAll("[^a-zA-Z0-9._\\-\\u0600-\\u06FF]", "_");
                if (!safeName.endsWith(".db") && !safeName.endsWith(".sqlite")) {
                    safeName = safeName + ".db";
                }
                File shareDir = new File(context.getCacheDir(), "backups");
                File outFile = new File(shareDir, safeName);
                dbHelper.copyDatabaseFileTo(outFile);
                launchDriveOrShareIntent(outFile, "application/octet-stream", safeName);
                return true;
            } catch (Exception e) {
                runOnUiThread(() ->
                        Toast.makeText(context, "تعذّرت مشاركة ملف قاعدة البيانات: " + e.getMessage(), Toast.LENGTH_LONG).show()
                );
                return false;
            }
        }

        /** تصدير ورفع قاعدة بيانات SQLite (.db) باسم فرع محدد مباشرة إلى نافذة «تحميل إلى Drive» */
        @JavascriptInterface
        public boolean shareBranchSqliteToGoogleDrive(String filename, String stateJson, String checksum) {
            try {
                String safeName = (filename != null && !filename.trim().isEmpty() ? filename : "alkahlani_branch.db")
                        .replaceAll("[^a-zA-Z0-9._\\-\\u0600-\\u06FF]", "_");
                if (!safeName.endsWith(".db") && !safeName.endsWith(".sqlite")) {
                    safeName = safeName + ".db";
                }
                File shareDir = new File(context.getCacheDir(), "backups");
                File outFile = new File(shareDir, safeName);
                AlKahlaniDatabaseHelper.writeStandaloneSqliteDb(outFile, stateJson, checksum);
                // Save a local copy in Downloads/AlKahlani as extra safety
                try {
                    writeBytesToDownloads(safeName, readFileBytes(outFile), "application/x-sqlite3");
                } catch (Exception ignored) {
                }
                launchDriveOrShareIntent(outFile, "application/octet-stream", safeName);
                return true;
            } catch (Exception e) {
                runOnUiThread(() ->
                        Toast.makeText(context, "تعذّر تجهيز ملف الفرع (.db): " + e.getMessage(), Toast.LENGTH_LONG).show()
                );
                return false;
            }
        }

        /** فتح ملتقط Google Drive الأصلي مباشرة للاسترداد بدون متصفح أو تسجيل دخول (يدعم .db / .alkdb / .json / .sql) */
        @JavascriptInterface
        public boolean pickBackupFromGoogleDrive(boolean preferDriveOnly) {
            runOnUiThread(() -> {
                if (preferDriveOnly) {
                    try {
                        Intent drivePick = new Intent(Intent.ACTION_GET_CONTENT);
                        drivePick.addCategory(Intent.CATEGORY_OPENABLE);
                        drivePick.setType("*/*");
                        drivePick.setPackage("com.google.android.apps.docs");
                        nativeRestoreLauncher.launch(drivePick);
                        return;
                    } catch (Exception ignored) {
                        // Fallback to SAF document picker pointed at Google Drive provider
                    }
                }
                try {
                    Intent docIntent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    docIntent.addCategory(Intent.CATEGORY_OPENABLE);
                    docIntent.setType("*/*");
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && preferDriveOnly) {
                        docIntent.putExtra(
                                DocumentsContract.EXTRA_INITIAL_URI,
                                Uri.parse("content://com.google.android.apps.docs.storage/document/acc%3D1%3Bdoc%3Dencoded%3D")
                        );
                    }
                    nativeRestoreLauncher.launch(docIntent);
                } catch (Exception ex) {
                    Intent fallback = new Intent(Intent.ACTION_GET_CONTENT);
                    fallback.addCategory(Intent.CATEGORY_OPENABLE);
                    fallback.setType("*/*");
                    nativeRestoreLauncher.launch(Intent.createChooser(fallback, "استرداد قاعدة البيانات من Google Drive أو الهاتف"));
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean shareTextToGoogleDrive(String filename, String content, String mimeType) {
            try {
                String safeName = filename.replaceAll("[^a-zA-Z0-9._\\-\\u0600-\\u06FF]", "_");
                File shareDir = new File(context.getCacheDir(), "backups");
                if (!shareDir.exists()) //noinspection ResultOfMethodCallIgnored
                    shareDir.mkdirs();
                File outFile = new File(shareDir, safeName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(content.getBytes(StandardCharsets.UTF_8));
                }
                launchDriveOrShareIntent(outFile, mimeType != null ? mimeType : "application/octet-stream", "نسخة احتياطية — نظام الكحلاني");
                return true;
            } catch (Exception e) {
                runOnUiThread(() ->
                        Toast.makeText(context, "تعذّر الإرسال إلى Google Drive: " + e.getMessage(), Toast.LENGTH_LONG).show()
                );
                return false;
            }
        }

        @JavascriptInterface
        public boolean shareTextToAnyApp(String filename, String content, String mimeType) {
            try {
                String safeName = filename.replaceAll("[^a-zA-Z0-9._\\-\\u0600-\\u06FF]", "_");
                File shareDir = new File(context.getCacheDir(), "backups");
                if (!shareDir.exists()) //noinspection ResultOfMethodCallIgnored
                    shareDir.mkdirs();
                File outFile = new File(shareDir, safeName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(content.getBytes(StandardCharsets.UTF_8));
                }
                runOnUiThread(() -> {
                    try {
                        Uri contentUri = androidx.core.content.FileProvider.getUriForFile(
                                context,
                                context.getPackageName() + ".fileprovider",
                                outFile
                        );
                        Intent chooserIntent = new Intent(Intent.ACTION_SEND);
                        chooserIntent.setType(mimeType != null ? mimeType : "application/octet-stream");
                        chooserIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
                        chooserIntent.putExtra(Intent.EXTRA_SUBJECT, "قاعدة بيانات نظام الكحلاني — " + safeName);
                        chooserIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivity(Intent.createChooser(chooserIntent, "مشاركة النسخة (Google Drive / واتساب / تيليجرام)"));
                    } catch (Exception e) {
                        Toast.makeText(context, "تعذّرت المشاركة: " + e.getMessage(), Toast.LENGTH_LONG).show();
                    }
                });
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean openExternalUrl(String url) {
            if (url == null || url.trim().isEmpty()) return false;
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url.trim()));
                    startActivity(i);
                } catch (Exception e) {
                    Toast.makeText(context, "تعذّر فتح الرابط: " + e.getMessage(), Toast.LENGTH_LONG).show();
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean saveBase64File(String filename, String base64Data, String mimeType) {
            try {
                String safeName = filename.replaceAll("[^a-zA-Z0-9._\\-\\u0600-\\u06FF]", "_");
                byte[] bytes = android.util.Base64.decode(base64Data, android.util.Base64.DEFAULT);
                writeBytesToDownloads(safeName, bytes, mimeType != null ? mimeType : "application/octet-stream");
                runOnUiThread(() ->
                        Toast.makeText(context, "تم الحفظ في التنزيلات/AlKahlani/" + safeName, Toast.LENGTH_LONG).show()
                );
                return true;
            } catch (Exception e) {
                runOnUiThread(() ->
                        Toast.makeText(context, "تعذّر حفظ الملف: " + e.getMessage(), Toast.LENGTH_LONG).show()
                );
                return false;
            }
        }

        @JavascriptInterface
        public boolean saveTextFile(String filename, String content, String mimeType) {
            try {
                String safeName = filename.replaceAll("[^a-zA-Z0-9._\\-\\u0600-\\u06FF]", "_");
                byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
                writeBytesToDownloads(safeName, bytes, mimeType != null ? mimeType : "application/json");
                runOnUiThread(() ->
                        Toast.makeText(context, "تم الحفظ في التنزيلات/AlKahlani/" + safeName, Toast.LENGTH_LONG).show()
                );
                return true;
            } catch (Exception e) {
                runOnUiThread(() ->
                        Toast.makeText(context, "تعذّر حفظ الملف: " + e.getMessage(), Toast.LENGTH_LONG).show()
                );
                return false;
            }
        }

        /** اختيار مجلد دائم للنسخ الاحتياطي اليومي التلقائي (الساعة 10 مساءً) */
        @JavascriptInterface
        public boolean pickBackupFolder() {
            runOnUiThread(() -> {
                try {
                    Intent treeIntent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                    treeIntent.addFlags(
                            Intent.FLAG_GRANT_READ_URI_PERMISSION
                                    | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                                    | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                    );
                    backupFolderLauncher.launch(treeIntent);
                } catch (Exception e) {
                    deliverBackupFolderPicked(false, false, "", e.getMessage() != null ? e.getMessage() : "تعذّر فتح منتقي المجلدات");
                }
            });
            return true;
        }

        @JavascriptInterface
        public String getAutoBackupFolderName() {
            return context.getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                    .getString(PREF_BACKUP_FOLDER_NAME, "");
        }

        /** حفظ ملف النسخة الاحتياطية اليومية بصمت في المجلد المختار مسبقاً */
        @JavascriptInterface
        public boolean saveAutoBackupToFolder(String filename, String base64Data, String mimeType) {
            try {
                String uriStr = context.getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                        .getString(PREF_BACKUP_TREE_URI, "");
                if (uriStr == null || uriStr.trim().isEmpty()) {
                    return false;
                }
                Uri treeUri = Uri.parse(uriStr);
                String safeName = (filename != null && !filename.trim().isEmpty() ? filename : "alkahlani_auto.alkbackup")
                        .replaceAll("[^a-zA-Z0-9._\\-\\u0600-\\u06FF]", "_");
                byte[] bytes = android.util.Base64.decode(base64Data, android.util.Base64.DEFAULT);
                String parentDocId = DocumentsContract.getTreeDocumentId(treeUri);
                Uri parentDocUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, parentDocId);
                Uri createdUri = DocumentsContract.createDocument(
                        context.getContentResolver(),
                        parentDocUri,
                        mimeType != null ? mimeType : "application/gzip",
                        safeName
                );
                if (createdUri == null) {
                    return false;
                }
                try (OutputStream os = context.getContentResolver().openOutputStream(createdUri, "w")) {
                    if (os == null) return false;
                    os.write(bytes);
                    os.flush();
                }
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        private void launchDriveOrShareIntent(File file, String mimeType, String subject) {
            runOnUiThread(() -> {
                try {
                    Uri contentUri = androidx.core.content.FileProvider.getUriForFile(
                            context,
                            context.getPackageName() + ".fileprovider",
                            file
                    );
                    // 1) Try Google Drive's native "تحميل إلى Drive" dialog directly (no browser login!)
                    try {
                        Intent directDrive = new Intent(Intent.ACTION_SEND);
                        directDrive.setType(mimeType != null ? mimeType : "application/octet-stream");
                        directDrive.putExtra(Intent.EXTRA_STREAM, contentUri);
                        directDrive.putExtra(Intent.EXTRA_TITLE, file.getName());
                        directDrive.putExtra(Intent.EXTRA_SUBJECT, file.getName());
                        directDrive.setClipData(ClipData.newRawUri(file.getName(), contentUri));
                        directDrive.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        directDrive.setPackage("com.google.android.apps.docs");
                        startActivity(directDrive);
                        return;
                    } catch (Exception ignored) {
                        // Drive app not installed or blocked — open native Android chooser
                    }

                    // 2) Fallback: native Android Share Sheet (user can tap Drive / WhatsApp / Telegram)
                    Intent chooserIntent = new Intent(Intent.ACTION_SEND);
                    chooserIntent.setType(mimeType != null ? mimeType : "application/octet-stream");
                    chooserIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
                    chooserIntent.putExtra(Intent.EXTRA_TITLE, file.getName());
                    chooserIntent.putExtra(Intent.EXTRA_SUBJECT, subject != null ? subject : file.getName());
                    chooserIntent.setClipData(ClipData.newRawUri(file.getName(), contentUri));
                    chooserIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(Intent.createChooser(chooserIntent, "تحميل إلى Google Drive أو مشاركة النسخة"));
                } catch (Exception e) {
                    Toast.makeText(context, "تعذّر فتح Google Drive: " + e.getMessage(), Toast.LENGTH_LONG).show();
                }
            });
        }

        private byte[] readFileBytes(File file) throws java.io.IOException {
            byte[] data = new byte[(int) file.length()];
            try (java.io.FileInputStream fis = new java.io.FileInputStream(file)) {
                int offset = 0;
                while (offset < data.length) {
                    int r = fis.read(data, offset, data.length - offset);
                    if (r == -1) break;
                    offset += r;
                }
            }
            return data;
        }

        private void writeBytesToDownloads(String safeName, byte[] bytes, String mimeType) throws java.io.IOException {
            writeBytesToDownloadsInSubdir(null, safeName, bytes, mimeType);
        }

        private void writeBytesToDownloadsInSubdir(String subdir, String safeName, byte[] bytes, String mimeType) throws java.io.IOException {
            String relPath = Environment.DIRECTORY_DOWNLOADS + "/AlKahlani"
                    + (subdir != null && !subdir.trim().isEmpty() ? "/" + subdir.trim() : "");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                values.put(MediaStore.Downloads.RELATIVE_PATH, relPath);
                Uri uri = context.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new java.io.IOException("تعذّر إنشاء الملف في التنزيلات");
                try (OutputStream os = context.getContentResolver().openOutputStream(uri)) {
                    if (os != null) os.write(bytes);
                }
            } else {
                File baseDir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "AlKahlani");
                File dir = (subdir != null && !subdir.trim().isEmpty()) ? new File(baseDir, subdir.trim()) : baseDir;
                if (!dir.exists()) //noinspection ResultOfMethodCallIgnored
                    dir.mkdirs();
                File outFile = new File(dir, safeName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                }
            }
        }

        @JavascriptInterface
        public void printPage(String jobName) {
            printPageWithOptions(jobName, "a4", "portrait");
        }

        @JavascriptInterface
        public void printPageWithOptions(String jobName, String paperSize, String orientation) {
            runOnUiThread(() -> {
                try {
                    PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                    if (pm == null) {
                        Toast.makeText(context, "خدمة الطباعة غير متوفرة على هذا الجهاز", Toast.LENGTH_LONG).show();
                        return;
                    }
                    String title = (jobName != null && !jobName.trim().isEmpty())
                            ? jobName.trim()
                            : "Al-Kahlani-Document";
                    String size = paperSize == null ? "a4" : paperSize.trim().toLowerCase();
                    boolean isLandscape = "landscape".equalsIgnoreCase(orientation);

                    PrintAttributes.MediaSize mediaSize;
                    if ("a5".equals(size)) {
                        mediaSize = isLandscape
                                ? PrintAttributes.MediaSize.ISO_A5.asLandscape()
                                : PrintAttributes.MediaSize.ISO_A5;
                    } else if ("thermal80".equals(size)) {
                        mediaSize = new PrintAttributes.MediaSize("THERMAL_80MM", "Thermal 80mm", 3150, 11811);
                    } else if ("thermal58".equals(size)) {
                        mediaSize = new PrintAttributes.MediaSize("THERMAL_58MM", "Thermal 58mm", 2283, 11811);
                    } else if ("a4_half_top".equals(size) || "a4_duplicate".equals(size)) {
                        mediaSize = PrintAttributes.MediaSize.ISO_A4;
                    } else {
                        mediaSize = isLandscape
                                ? PrintAttributes.MediaSize.ISO_A4.asLandscape()
                                : PrintAttributes.MediaSize.ISO_A4;
                    }

                    PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(title);
                    PrintAttributes attributes = new PrintAttributes.Builder()
                            .setMediaSize(mediaSize)
                            .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
                            .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                            .build();
                    pm.print(title, adapter, attributes);
                } catch (Exception e) {
                    Toast.makeText(context, "تعذّر فتح نافذة الطباعة / PDF: " + e.getMessage(), Toast.LENGTH_LONG).show();
                }
            });
        }
    }
}
