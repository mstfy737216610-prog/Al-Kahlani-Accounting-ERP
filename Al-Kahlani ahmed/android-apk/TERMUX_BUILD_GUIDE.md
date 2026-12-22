# دليل بناء تطبيق **الكحلاني للمحاسبة (Al-Kahlani ERP)** كملف APK منفصل

> **للدليل التفصيلي الكامل خطوة بخطوة بدءاً من وحدة التنزيلات (Downloads) في الهاتف وحل جميع المشكلات، راجع أيضاً:**
> `Al-Kahlani ahmed/docs/دليل_التثبيت_من_ترميكس_التنزيلات.md`

تم تجهيز مشروع أندرويد كامل بـ **Java الخالصة** (أسرع وأخف على الرام في Termux) مع `WebViewAssetLoader` (نطاق آمن `https://appassets.androidplatform.net`) لدعم:
- العمل **بدون إنترنت (Offline-First)** وتخزين `localStorage` الدائم.
- استيراد وتصدير ملفات الدمج والمزامنة (`.alk-org.json` و `.alk-delta.json`) مباشرة إلى مجلد `Download/AlKahlani/`.
- الطباعة المباشرة عبر `Android PrintManager` (بلوتوث / PDF / Wi-Fi).
- تحديد مواقع العملاء بـ **GPS** وخرائط جوجل، وفتح روابط **واتساب / SMS / الاتصال** مباشرة.

---

## الطريقة الأولى: البناء مباشرة من هاتفك عبر Termux (من وحدة التنزيلات)

### 1) تجهيز Termux وتصريح وحدة التنزيلات (مرة واحدة فقط)
> **هام:** حمّل **Termux من F-Droid أو GitHub** وليس من متجر Google Play.

```bash
termux-setup-storage
pkg update && pkg upgrade -y
pkg install -y git nodejs-lts openjdk-17 gradle aapt2 wget unzip
```

### 2) تثبيت Android SDK (Platform 34 + Build-Tools 34.0.0)
```bash
mkdir -p "$HOME/android-sdk/cmdline-tools"
cd "$HOME/android-sdk/cmdline-tools"
wget https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip -O tools.zip
unzip -q tools.zip && mv cmdline-tools latest && rm tools.zip

export ANDROID_HOME="$HOME/android-sdk"
export ANDROID_SDK_ROOT="$HOME/android-sdk"
export PATH="$PATH:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools"

echo 'export ANDROID_HOME="$HOME/android-sdk"' >> ~/.bashrc
echo 'export ANDROID_SDK_ROOT="$HOME/android-sdk"' >> ~/.bashrc
echo 'export PATH="$PATH:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools"' >> ~/.bashrc

yes | sdkmanager --licenses
sdkmanager "platforms;android-34" "build-tools;34.0.0"
```

### 3) نقل المشروع من وحدة التنزيلات (`Download`) إلى `$HOME/AlKahlaniERP` وبناؤه
> لا تشغّل البناء مباشرة داخل `~/storage/downloads/` بسبب قيود نظام ملفات أندرويد (FUSE)، بل فك/انسخ المشروع إلى `$HOME/AlKahlaniERP`:

```bash
mkdir -p "$HOME/AlKahlaniERP"
# إذا كان لديك ملف مضغوط في التنزيلات:
unzip -q ~/storage/downloads/اسم_ملف_المشروع.zip -d "$HOME/AlKahlaniERP"

cd "$HOME/AlKahlaniERP"
sed -i 's/\r$//' "Al-Kahlani ahmed/android-apk/build-termux.sh"

# بناء سريع باستخدام حزمة الويب الجاهزة المدمجة:
bash "Al-Kahlani ahmed/android-apk/build-termux.sh" debug --skip-web

# أو لإعادة بناء الويب من المصدر ثم تجميع APK تجريبي / نهائي:
bash "Al-Kahlani ahmed/android-apk/build-termux.sh" debug
bash "Al-Kahlani ahmed/android-apk/build-termux.sh" release
```

سيتم نسخ ملف الـ APK الناتج تلقائياً إلى وحدة التنزيلات في هاتفك بالاسم الدقيق:
- `Download/app-debug.apk` (أو `~/storage/downloads/app-debug.apk`)
- `Download/app-release.apk` (أو `~/storage/downloads/app-release.apk`)

لتثبيت التطبيق مباشرة بعد البناء:
```bash
termux-open ~/storage/downloads/app-debug.apk
```

---

## الطريقة الثانية: التوقيع وتعديل الشعار عبر MT Manager
إذا قمت ببناء `release` بدون متغيرات `ALK_KEYSTORE_*` في Termux (سينتج `app-release.apk` غير موقّع):
1. افتح تطبيق **MT Manager** وانتقل إلى ملف `app-release.apk` في مجلد `Download`.
2. اضغط على الملف ← اختر **Function (وظائف)** ← **APK Sign (توقيع APK)**.
3. اختر مفتاح التوقيع الخاص بك (أو أنشئ مفتاح JKS جديد واحفظه لديك للتحديثات المستقبلية).
4. ثبّت النسخة الموقّعة مباشرة على أجهزة الفروع والعملاء.

### ملاحظة للتوقيع الرسمي من Termux (اختياري):
```bash
keytool -genkey -v -keystore "$HOME/alkahlani.keystore" -alias alkahlani -keyalg RSA -keysize 2048 -validity 10000
export ALK_KEYSTORE_PATH="$HOME/alkahlani.keystore"
export ALK_KEYSTORE_PASS="كلمة_المرور"
export ALK_KEY_ALIAS="alkahlani"
export ALK_KEY_PASS="كلمة_المرور"
bash "Al-Kahlani ahmed/android-apk/build-termux.sh" release
```

---

## الطريقة الثالثة: البناء السحابي المجاني عبر GitHub Actions (بدون استهلاك رام الهاتف)
1. ارفع المشروع إلى مستودع GitHub خاص بك.
2. انسخ الملف `Al-Kahlani ahmed/android-apk/github-workflow-build-apk.yml` إلى المسار:
   `.github/workflows/build-apk.yml`
3. ادفع التغييرات إلى `main`، ثم افتح تبويب **Actions** وحمّل ملف **AlKahlani-ERP-Debug-APK** الجاهز خلال دقيقتين.

---

## حلول سريعة لأشهر مشاكل Termux
- **خطأ `AAPT2 daemon startup failed` على معالجات ARM64:** تأكد من تثبيت `pkg install aapt2` — السكربت يمرر `-Pandroid.aapt2FromMavenOverride=$(which aapt2)` تلقائياً.
- **خطأ نفاد الذاكرة `OutOfMemoryError`:** افتح `gradle.properties` وقلل `-Xmx1536m` إلى `-Xmx1024m` وأغلق التطبيقات الأخرى في الخلفية.
- **تغيير أيقونة التطبيق:** استبدل `app/src/main/res/drawable/ic_launcher_foreground.xml` بشعارك أو عدّل الأيقونة بسهولة من **MT Manager**.
