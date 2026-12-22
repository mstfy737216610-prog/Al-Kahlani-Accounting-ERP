# حماية جسر JavaScript بين WebView و Android (تصدير الملفات المشفرة والطباعة)
-keepclassmembers class com.alkahlani.accounting.erp.MainActivity$AlKahlaniBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes JavascriptInterface
-keepattributes *Annotation*

# SQLCipher native JNI bindings
-keep class net.zetetic.database.** { *; }
-keep class net.zetetic.database.sqlcipher.** { *; }
-dontwarn net.zetetic.database.**

# AndroidX Security Crypto (Keystore & EncryptedSharedPreferences)
-keep class androidx.security.crypto.** { *; }
-keep class com.google.crypto.tink.** { *; }
-dontwarn com.google.crypto.tink.**
