# معمارية المزامنة السحابية وعزل الفروع والمشتركين — نظام الكحلاني للمحاسبة

## 1. مبدأ التشغيل الأوفلاين أولاً (Offline-First Outbox Architecture)
يعمل كل جهاز وفرع اعتماداً على قاعدة بيانات محلية كاملة (SQLCipher AES-256 على أندرويد أو IndexedDB/SQLite في الويب) بحيث لا تتوقف الفواتير أو السندات أو التحويلات عند انقطاع الإنترنت.
- كل عملية إنشاء أو تعديل أو حذف تُسجّل في الحالة المحلية وتُدمغ ببيانات التتبع:
  - `globalId` (معرّف عالمي فريد UUID)
  - `tenantId` / `userId` (معرّف المشترك المعزول)
  - `branchId` (معرّف الفرع المنفّذ)
  - `syncFlag` (`0` بانتظار الرفع، `1` متزامن، `2` محذوف منطقياً)
  - `updatedAt` و `lastSyncTime` وفق الساعة الرتيبة (`monotonicClock`).
- تُدفع الحركات إلى طابور الصادر `syncOutbox` (سعة قصوى `5,000` قيد مع تنبيه عند `4,000` وأرشفة تلقائية للزائد) وتُعاد المحاولة تلقائياً عند عودة الشبكة.

---

## 2. عزل المشتركين والفروع عبر Supabase RLS (39 جدولاً)
تغطي المزامنة السحابية **39 جدولاً** متطابقة بين العميل (`SYNCABLE_TABLE_NAMES`) وخادم PostgreSQL (`database/supabase_schema_rls.sql`):
- **الجداول الأساسية:** `users`, `branches`, `warehouses`, `cashboxes`, `employees`, `roles`, `regions`, `customer_groups`, `special_groups`
- **المحاسبة والأطراف:** `accounts`, `budgets`, `currencies`, `customers`, `suppliers`, `inventory_items`, `product_ledger`, `warehouse_entries`, `opening_balances`
- **العمليات والحركات:** `invoices`, `returns`, `quotes`, `expenses`, `remittances`, `checks`, `cash_transfers`, `stock_transfers`, `customer_transfers`, `daily_shift_closings`, `transfer_reconciliations`, `branch_approvals`, `journal_entries`, `stock_requests`
- **الموارد البشرية والتواصل:** `attendance_records`, `holidays`, `stocktake_reports`, `reminders`, `network_partners`, `ticker_announcements`, `message_logs`

### قواعد الحماية والعزل (Row-Level Security):
1. كل صف سحابي مرتبط بـ `owner_user_id` (`tenant_id`) الخاص بالمشترك.
2. سياسات RLS تمنع أي مستخدم أو فرع من قراءة أو تعديل صفوف مشترك آخر نهائياً.
3. لا يُخزّن أو يُمرّر `service_role_key` في كود العميل أو تطبيق أندرويد مطلقاً، ولا تظهر حقول إعدادات Supabase الخام في واجهة المشتركين.

---

## 3. العمل على أجهزة مستقلة ومنع تضارب الترقيم
عند عمل عدة فروع على أجهزة مستقلة تماماً أوفلاين:
1. **تقسيم النطاقات الرقمية (`rbacNumbering.ts`):**
   - الفرع الرئيسي (`BR-01`): النطاق `1000 – 199999`
   - الفرع الثاني (`BR-02`): النطاق `200000 – 299999`
   - الفرع الثالث (`BR-03`): النطاق `300000 – 399999` وهكذا.
   - هذا يضمن عدم تداخل أرقام الفواتير أو السندات أو قيود اليومية عند المزامنة اللاحقة أو الدمج عبر الملفات.
2. **معرفات الصفوف العالمية (`globalId`):**
   - يعتمد الدمج والمزامنة على `globalId` لمنع الكتابة فوق سجلات فرع آخر.
3. **إعداد فرع جديد عبر كود الربط:**
   - يولد مدير النظام مفتاح ربط للفرع من إدارة الفروع، فيدخله الفرع الجديد لاستقبال هيكله وعزل جلسة Supabase Auth الخاصة به دون الحاجة لمشاركة كلمة مرور المالك.

---

## 4. سحب الأرشيف السحابي الكامل والوضع الهجين (`cloud_and_drive` vs `drive_only`)
- **وضع السحابة + Google Drive (`cloud_and_drive`):**
  - مزامنة لحظية وتلقائية عبر Supabase RLS.
  - ميزة **سحب الأرشيف السحابي الكامل (`pullFullCloudArchive`)**: تسمح للمصرّح لهم (`canPullFullCloudArchive`) باسترداد كامل أرشيف الشركة الـ 39 جدولاً على جهاز جديد أو بعد تهيئة الهاتف.
- **وضع Google Drive والنسخ المشفر فقط (`drive_only`):**
  - باقة اقتصادية تعطل الاتصال والمزامنة السحابية مع Supabase وتُبقي كامل دورة العمل الأوفلاين نشطة.
  - يدعم التصدير والاستيراد عبر ملفات `.alkbackup` المشفرة بـ **AES-256-GCM** عبر Google Drive أو الحفظ التلقائي اليومي الساعة `22:00` في مجلد الهاتف/الحاسوب.

---

## 5. مسارات وتدفق النسخ المشفر `.alkbackup`
```
حالة النظام (AppState)
  └─> sanitizeStateForExport() [حذف التوكنات + كلمات المرور النصية + مفاتيح الربط المؤقتة]
        └─> Gzip Compression
              └─> PBKDF2-SHA256 (100,000 دورة + Salt 16B عشوائي)
                    └─> AES-256-GCM (IV 12B عشوائي + 38B Header AAD)
                          └─> ملف .alkbackup (توقيع ALK1)
```
عند الاستيراد على أي جهاز (ويب أو أندرويد)، تُفحص الترويسة وتُطلب كلمة المرور ويُتحقق من بصمة `GCM Auth Tag` وبصمة `SHA-256` الداخلية قبل استبدال أو دمج البيانات.

---

## 6. أرشفة وتخفيف السحابة إلى جهاز المطور (`.alkarchive`)
لضمان بقاء قاعدة بيانات **Supabase** خفيفة وسريعة مع نمو حجم الفواتير والحركات:
- يضم **بوابة المطوّر (`OwnerPortalView`)** تبويب **«أرشفة وتخفيف السحابة»** (محصور بصلاحية `is_platform_admin()`).
- **السحب المقسّم (Pagination):** يدعم كلٌ من `runCloudSyncAll` (دفعات `1,000` صف بترتيب `updated_at ASC, id ASC`) وتصدير الأرشيف (دفعات `500` صف) بحيث لا تضيع أي سجلات بسبب حد PostgREST الافتراضي.
- **حماية الجداول الأساسية:** تُسمح الأرشفة والحذف فقط على 21 جدول حركة/سجل تاريخي (`invoices`, `returns`, `journal_entries`, `product_ledger`, `message_logs`, إلخ) بينما تُحظر كلياً على الجداول الأساسية (`users`, `branches`, `accounts`, `customers`, `suppliers`, `inventory_items`, `subscriptions`, `platform_admins`).
- **تدفق الأمان من خطوتين:**
  1. سحب الدفعات الأقدم من تاريخ القطع وتشفيرها محلياً بـ **AES-256-GCM + PBKDF2 (100,000 دورة)** بصيغة `.alkarchive` مع التحقق الذاتي من فك التشفير وبصمة `SHA-256` قبل التنزيل.
  2. بعد تأكيد المطور حفظ الملف، تُستدعى دالة `admin_prune_archived_records` لتفريغ **المعرّفات المؤرشفة فقط** وتوثيق العملية في جدول `admin_archive_logs`.

