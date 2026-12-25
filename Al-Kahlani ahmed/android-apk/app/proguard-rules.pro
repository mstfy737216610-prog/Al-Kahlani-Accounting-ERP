# ============================================================================
# Al-Kahlani Accounting ERP — Hardened R8 / ProGuard Rules (Release APK)
# ============================================================================

# تعمية وتقليص قوي للكود وتجميع الكلاسات غير المحمية لتصعيب الهندسة العكسية
-optimizationpasses 5
-allowaccessmodification
-repackageclasses 'a.k'
-renamesourcefileattribute SourceFile
-keepattributes !SourceFile,!LineNumberTable,JavascriptInterface,*Annotation*

# إزالة كافة السجلات التقنية (Logs) من نسخة الإطلاق نهائياً
-assumenosideeffects class android.util.Log {
    public static boolean isLoggable(java.lang.String, int);
    public static int v(...);
    public static int d(...);
    public static int i(...);
    public static int w(...);
    public static int e(...);
    public static int wtf(...);
}

# حماية جسر JavaScript بين WebView و Android فقط (مع تعمية بقية الدوال الداخلية)
-keepclassmembers class com.alkahlani.accounting.erp.MainActivity$AlKahlaniBridge {
    @android.webkit.JavascriptInterface <methods>;
}

# SQLCipher native JNI bindings (لا يجوز تغيير أسمائها لضمان عمل التشفير)
-keep class net.zetetic.database.** { *; }
-keep class net.zetetic.database.sqlcipher.** { *; }
-dontwarn net.zetetic.database.**

# AndroidX Security Crypto (Keystore & EncryptedSharedPreferences)
-keep class androidx.security.crypto.** { *; }
-keep class com.google.crypto.tink.** { *; }
-dontwarn com.google.crypto.tink.**

# إزالة التحذيرات غير المؤثرة
-dontwarn java.lang.invoke.**
