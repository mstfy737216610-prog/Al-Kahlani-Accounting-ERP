import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Building2,
  Calculator,
  ClipboardCheck,
  Clock,
  CloudCog,
  Coins,
  ExternalLink,
  FileText,
  HardDriveDownload,
  Layers,
  MapPin,
  Package,
  PackageCheck,
  Printer,
  Receipt,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { getConfiguredGuideUrl } from '../config/ownerConfig';
import { useStore } from '../context/StoreContext';
import { getAndroidBridge } from '../utils/databaseEngine';

interface VisualUserManualModalProps {
  open: boolean;
  onClose: () => void;
}

type ChapterCategory =
  | 'البدء والأساسيات'
  | 'المبيعات والسندات'
  | 'العملاء والأصناف والمخازن'
  | 'الموظفون والمحاسبة والتقارير'
  | 'السحابة والنسخ والتطبيق';

type DiagramKind =
  | 'onboarding'
  | 'sales_vouchers'
  | 'branches_governance'
  | 'parties_regions'
  | 'inventory_units'
  | 'transfers_shortage'
  | 'payroll_attendance'
  | 'accounting_funds'
  | 'reports_analytics'
  | 'sync_apk';

interface ChapterDef {
  id: string;
  number: number;
  category: ChapterCategory;
  diagram: DiagramKind;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  steps: Array<{ title: string; desc: string }>;
  tips: string[];
}

const CHAPTERS: ChapterDef[] = [
  {
    id: 'registration_isolation',
    number: 1,
    category: 'البدء والأساسيات',
    diagram: 'onboarding',
    title: '١. التسجيل والبدء النظيف وعزل الحسابات',
    subtitle: 'بيئة نظيفة 100% خالية من البيانات الوهمية مع عزل فوري لكل شركة',
    icon: UserPlus,
    steps: [
      {
        title: 'إنشاء حساب الشركة أو الفرع لأول مرة',
        desc: 'عند فتح النظام لأول مرة تظهر شاشة الترحيب النظيفة؛ ينشئ المالك أو المدير حساب الشركة مع ترقيم تسلسلي بسيط لكل فرع (1، 2، 3...) دون أي قيود تجريبية مسبقة.',
      },
      {
        title: 'عزل الجلسة وربط المعرّف السحابي',
        desc: 'يُربط كل فرع بحساب مصادقة خاص ومستقل في الخدمة السحابية، وإذا تغيّر معرّف المستخدم يُعاد ربط السجل تلقائياً دون تسريب أي بيانات بين الشركات.',
      },
      {
        title: 'انضمام فرع جديد بكود التفعيل',
        desc: 'يُصدر مدير النظام رمز انضمام مشفّر للفرع من مركز الفروع أو بوابة المزامنة، فيتصل الفرع الجديد بسجلات شركته فقط خلال ثوانٍ.',
      },
      {
        title: 'أكواد الفروع المحجوبة عن شاشات البيع',
        desc: 'تُستخدم أكواد الفروع داخلياً للمحاسبة والمزامنة مع إخفاء الرموز التقنية من رؤوس الفواتير وقوائم الاختيار السريع لراحة المحاسب.',
      },
    ],
    tips: [
      'لا تشارك كلمة مرور المالك مع المحاسبين؛ أنشئ لكل موظف أو فرع حسابه الخاص بصلاحيات محددة.',
      'يمكنك مسح الجلسة المحلية وإعادة تهيئة جهاز غير مسجّل بنقرة واحدة من شاشة الدخول.',
    ],
  },
  {
    id: 'dashboard_navigation',
    number: 2,
    category: 'البدء والأساسيات',
    diagram: 'onboarding',
    title: '٢. الشاشة الرئيسية والملاحة السريعة',
    subtitle: 'لوحة مؤشرات لحظية + شريط سريع للهاتف + بحث ذكي شامل',
    icon: Layers,
    steps: [
      {
        title: 'بطاقات المؤشرات المباشرة (KPIs)',
        desc: 'تعرض لوحة المعلومات المبيعات اليومية والشهرية، أرصدة الصناديق، الذمم المستحقة، وتنبيهات النواقص والموافقات بنظرة واحدة.',
      },
      {
        title: 'واجهة Desktop ERP وواجهة الهاتف',
        desc: 'على الحاسوب تظهر الأشرطة الكلاسيكية المختصرة، وعلى الهاتف يتحول التنقل تلقائياً لشريط سفلي سلس وقائمة منسدلة منسقة للشاشات الصغيرة.',
      },
      {
        title: 'اختصارات لوحة المفاتيح والبحث الشامل',
        desc: 'افتح البحث الشامل (Ctrl+K أو أيقونة العدسة) للوصول لأي فاتورة أو عميل أو صنف أو رقم دفتر أو صفحة ورقية فوراً.',
      },
    ],
    tips: [
      'تُرتّب الصفحات داخل الأشرطة حسب الأولوية التشغيلية (الفواتير، السندات، المخزون، الموظفون، التقارير).',
    ],
  },
  {
    id: 'invoices_pos',
    number: 3,
    category: 'المبيعات والسندات',
    diagram: 'sales_vouchers',
    title: '٣. فواتير البيع والشراء والمرتجعات والمسودات',
    subtitle: 'دعم البيع النقدي والآجل بالريال والدولار والسعودي مع حساب الربح الفوري',
    icon: Receipt,
    steps: [
      {
        title: 'إنشاء فاتورة بيع أو شراء',
        desc: 'اختر العميل أو المورد، أضف الأصناف بالوحدة المناسبة، وحدد نوع الدفع (نقدي / آجل / دفع جزئي) مع حفظ تلقائي لرقم الدفتر والصفحة.',
      },
      {
        title: 'حفظ المسودات والتعليق السريع',
        desc: 'يمكن حفظ الفاتورة كمسودة مؤقتة أثناء جرد أو تفاوض مع العميل دون التأثير على المخزون أو الصندوق حتى اعتمادها نهائياً.',
      },
      {
        title: 'فواتير المرتجعات وضبط الكميات',
        desc: 'عند استرجاع بضاعة تُعاد الكميات آلياً لمخزن الفرع وتُعكس قيود المبيعات والتكلفة والضريبة والذمم بدقة.',
      },
    ],
    tips: [
      'العمليات الاعتيادية لا تُزعج المدير بإشعارات متكررة، بينما تنبيهات التحصيل والموافقات تصل فوراً.',
    ],
  },
  {
    id: 'quick_collection_notifications',
    number: 4,
    category: 'المبيعات والسندات',
    diagram: 'sales_vouchers',
    title: '٤. التحصيل السريع وإشعارات واتساب والرسائل',
    subtitle: 'متابعة كل دفعة تحصيل (جزئية أو كاملة) مع تنبيه إداري وإشعار عميل',
    icon: Coins,
    steps: [
      {
        title: 'إشعار فوري عند كل تحصيل عميل',
        desc: 'كل سند قبض أو تحصيل نقدي/بنكي من عميل — سواء سداداً جزئياً أو كاملاً — يرسل إشعاراً مباشراً للنظام والإدارة برقم السند والمبلغ.',
      },
      {
        title: 'إرسال الإيصال عبر واتساب أو SMS',
        desc: 'بعد الحفظ مباشرة تتوفر أزرار مشاركة ملخص الفاتورة أو سند القبض للعميل بالرصيد السابق والحالي بنقرة واحدة.',
      },
      {
        title: 'مطابقة دفاتر التحصيل الورقية',
        desc: 'سجّل اسم الدفتر الميداني ورقم الصفحة لتسهيل مراجعة مندوبي التحصيل في نهاية الأسبوع.',
      },
    ],
    tips: [
      'راجع مركز الإشعارات أعلى الشاشة لتتبع كل عمليات التحصيل اليومية في الفروع.',
    ],
  },
  {
    id: 'financial_vouchers',
    number: 5,
    category: 'المبيعات والسندات',
    diagram: 'sales_vouchers',
    title: '٥. السندات المالية والحسابات المقابلة',
    subtitle: 'سندات قبض وصرف وتوريد نقدي مع ترحيل مزدوج فوري',
    icon: Wallet,
    steps: [
      {
        title: 'سند القبض وسند الصرف',
        desc: 'حدد الطرف المستفيد أو الحساب المقابل (مصروفات عمومية، إيجار، نقل، سلفة موظف، مورد) وحدد الصندوق أو البنك.',
      },
      {
        title: 'الترقيم التسلسلي المستقل لكل فرع',
        desc: 'يحصل كل فرع على تسلسل نظيف خاص به لسندات القبض والصرف والفواتير دون تداخل مع الفروع الأخرى.',
      },
      {
        title: 'تعديل أو إلغاء السندات المقيد بالصلاحية',
        desc: 'يُمنع تعديل أو حذف السندات المعتمدة لغير المخولين، مع تسجيل أي تعديل إداري في سجل التدقيق.',
      },
    ],
    tips: [
      'احرص على كتابة بيان واضح في خانة الغرض المالي ليسهل ظهوره في كشوف الحسابات والتقارير.',
    ],
  },
  {
    id: 'branch_expense_cap',
    number: 6,
    category: 'المبيعات والسندات',
    diagram: 'branches_governance',
    title: '٦. سقف مصروفات الفروع والموافقات الإدارية',
    subtitle: 'حماية الصندوق من الصرف الزائد عبر تعليق تلقائي بانتظار موافقة الأدمن',
    icon: Building2,
    steps: [
      {
        title: 'تعيين السقف اليومي لكل فرع',
        desc: 'يحدد المدير الحد الأقصى لمصروفات الفرع اليومية من إعدادات الفروع.',
      },
      {
        title: 'فحص الصرف لحظياً عند إنشاء السند',
        desc: 'ضمن السقف المسموح يُصرف المبلغ ويرحّل فوراً؛ أما عند تجاوز الحد اليومي فيتحول السند إلى حالة «معلّق بانتظار الموافقة».',
      },
      {
        title: 'موافقة أو رفض المدير وسجل التغييرات',
        desc: 'يستلم المدير تنبيهاً فورياً للمراجعة؛ عند الاعتماد يُخصم من الصندوق ويرحّل، ويُسجل كل تعديل للمدير داخل الفرع بنموذج (قبل ← بعد).',
      },
    ],
    tips: [
      'السندات المعلقة لا تؤثر على رصيد الصندوق حتى تتم الموافقة عليها رسمياً.',
    ],
  },
  {
    id: 'parties_ledger_books',
    number: 7,
    category: 'العملاء والأصناف والمخازن',
    diagram: 'parties_regions',
    title: '٧. العملاء والموردون ونظام الدفاتر والصفحات',
    subtitle: 'كشوف حسابات تفصيلية بالعملات المتعددة ومطابقة الدفتر الورقي',
    icon: Users,
    steps: [
      {
        title: 'ملف العميل والمورد الشامل',
        desc: 'احفظ بيانات التواصل، المنطقة، الحد الائتماني، الرصيد الافتتاحي، وموقع GPS للعميل.',
      },
      {
        title: 'ربط الدفتر الورقي ورقم الصفحة',
        desc: 'أثناء التسجيل في الفواتير أو السندات، اربط الحركة برقم الدفتر والصفحة لتظهر كمرجع رسمي في كشف الحساب.',
      },
      {
        title: 'تحديد أعمار الديون (FIFO)',
        desc: 'يعرض النظام تقادم المديونية (0–30 / 31–60 / 61–90 / +90 يوم) لاتخاذ قرار التحصيل في الوقت المناسب.',
      },
    ],
    tips: [
      'يمكن تفعيل صلاحية منع المستخدم العادي من تعديل اسم العميل بعد الإنشاء لضمان سلامة المراجعة.',
    ],
  },
  {
    id: 'vip_groups_credit',
    number: 8,
    category: 'العملاء والأصناف والمخازن',
    diagram: 'parties_regions',
    title: '٨. المجموعات المميزة وصلاحيات التجاوز والديون',
    subtitle: 'شرائح تسعير وأصناف مميزة وضوابط الائتمان للعملاء',
    icon: ShieldCheck,
    steps: [
      {
        title: 'تصنيف الأصناف والعملاء في مجموعات',
        desc: 'أنشئ مجموعات أصناف (مبيدات فطرية، بذور، أسمدة، أصناف مميزة) وحدد قواعد البيع لكل فئة.',
      },
      {
        title: 'سقف الائتمان وصلاحية التجاوز',
        desc: 'عند وصول العميل للحد الائتماني أو تأخر السداد، يمنع النظام البيع الآجل تلقائياً ما لم يمتلك المستخدم صلاحية التجاوز.',
      },
    ],
    tips: [
      'استخدم تعديل أسماء المجموعات المخصصة مباشرة من صفحة الأصناف لتوحيد التقارير.',
    ],
  },
  {
    id: 'regions_keyless_maps',
    number: 9,
    category: 'العملاء والأصناف والمخازن',
    diagram: 'parties_regions',
    title: '٩. المناطق الجغرافية وخرائط العملاء التفاعلية',
    subtitle: 'توزيع العملاء حسب المحافظات والمديريات وتوجيه مندوبي التوزيع',
    icon: MapPin,
    steps: [
      {
        title: 'هيكلة المناطق والمديريات',
        desc: 'قسّم خطوط التوزيع إلى مناطق رئيسية وفرعية لقياس مبيعات وتحصيلات كل خط بيعي.',
      },
      {
        title: 'خريطة العملاء التفاعلية بدون تعقيد',
        desc: 'يعرض النظام خريطة العملاء ومواقع الفروع بخريطة تفاعلية مدمجة تعمل دون الحاجة لإدخال مفاتيح خرائط معقدة.',
      },
    ],
    tips: [
      'حدّث إحداثيات العملاء من الميدان عبر زر تحديد الموقع السريع على الهاتف.',
    ],
  },
  {
    id: 'inventory_units_display',
    number: 10,
    category: 'العملاء والأصناف والمخازن',
    diagram: 'inventory_units',
    title: '١٠. الأصناف والوحدات المتعددة وأنماط العرض',
    subtitle: 'مرونة كاملة: عرض بأصغر وحدة، أكبر وحدة، أو تفصيل هرمي متدرج',
    icon: Package,
    steps: [
      {
        title: 'تعريف الصنف ووحداته (حبة / باكت / كرتون)',
        desc: 'حدد الوحدة الأساسية الصغرى وأضف معامل التحويل للوحدات الكبرى مع تسعيرة مستقلة لكل وحدة.',
      },
      {
        title: 'التحكم في نمط عرض الكميات',
        desc: 'اختر من الإعدادات أو شريط الأصناف نمط العرض المفضل: أصغر وحدة (14 حبة)، أكبر وحدة (1 كرتون + 2 حبة)، أو هرمي (1 كرتون · 1 باكت · 2 حبة).',
      },
      {
        title: 'وحدات ومجموعات مخصصة 100% دون قيود افتراضية',
        desc: 'لا يفرض النظام أي وحدات أو مجموعات جاهزة مسبقاً؛ أضف وحداتك ومجموعاتك بحرية مع إمكانية تعديل الاسم أو الحذف الكامل في أي وقت.',
      },
    ],
    tips: [
      'التخزين الداخلي يتم دائماً بالوحدة الأساسية الصغرى لمنع أخطاء الكسور العشرية نهائياً.',
    ],
  },
  {
    id: 'standalone_quotes',
    number: 11,
    category: 'العملاء والأصناف والمخازن',
    diagram: 'sales_vouchers',
    title: '١١. عروض الأسعار المستقلة وتحويلها لفواتير',
    subtitle: 'تسعير احترافي للعملاء والشركات مع تحويل مباشر بضغطة زر',
    icon: FileText,
    steps: [
      {
        title: 'إنشاء عرض سعر مستقل',
        desc: 'من قائمة «عروض الأسعار» أعدّ عرض السعر بالكميات والوحدات وصلاحية العرض دون التأثير على كميات المخزن.',
      },
      {
        title: 'الطباعة والتحويل إلى فاتورة بيع',
        desc: 'عند موافقة العميل حوّل عرض السعر مباشرة إلى فاتورة بيع معتمدة بنقرة واحدة مع الاحتفاظ بمرجع العرض.',
      },
    ],
    tips: [
      'تظهر عروض الأسعار في قائمة مستقلة واضحة بعيداً عن تشتيت شاشات المحاسبة.',
    ],
  },
  {
    id: 'warehouse_daily_entries',
    number: 12,
    category: 'العملاء والأصناف والمخازن',
    diagram: 'transfers_shortage',
    title: '١٢. حركة المخزون اليومية والتوريد بين الفروع',
    subtitle: 'شاشة إدخال سريع تبقى في يوم العمل وتعرض حركات اليوم فقط',
    icon: ArrowLeftRight,
    steps: [
      {
        title: 'إدخال الوارد والمنصرف اليومي دون مغادرة الشاشة',
        desc: 'عند حفظ حركة وارد أو منصرف يبقى المستخدم داخل شاشة اليوم مع تصفير السطور تلقائياً لتسريع الإدخال المتتابع.',
      },
      {
        title: 'جدول حركات اليوم فقط أسفل النموذج',
        desc: 'تظهر مباشرة أسفل الإدخال عمليات اليوم الحالي فقط للمراجعة السريعة، بينما يبقى «سجل المدخلات والتوريدات» للأرشيف التاريخي الكامل.',
      },
    ],
    tips: [
      'استخدم تبويب سجل المدخلات عند الحاجة لمراجعة تواريخ سابقة أو تصفية حركة صنف معين.',
    ],
  },
  {
    id: 'goods_requests_shortages',
    number: 13,
    category: 'العملاء والأصناف والمخازن',
    diagram: 'transfers_shortage',
    title: '١٣. طلبات البضاعة ومعالجة النواقص والمرتجعات',
    subtitle: 'تتبع الشحنات من الطلب حتى المطابقة وتسوية النقص المعلّق',
    icon: PackageCheck,
    steps: [
      {
        title: 'طلب التوريد والشحن',
        desc: 'يرفع الفرع الطالِب قائمة الأصناف، ثم يشحن المخزن أو الفرع المرسل الكمية الفعلية مع توثيق سند التحويل.',
      },
      {
        title: 'اكتشاف النقص وتعليق التسوية',
        desc: 'إذا استلم أمين المخزن كمية أقل من المشحونة تتوقف الشحنة في حالة «نقص معلّق» ويصل إشعار فوري للمُرسل والمدير.',
      },
      {
        title: 'المرتجعات المخزنية بين الفروع',
        desc: 'تُعاد الأصناف التالفة أو الزائدة بسند إرجاع رسمي يُنقص رصيد الفرع ويرفع رصيد المخزن الرئيسي فوراً.',
      },
    ],
    tips: [
      'لا يختفي تنبيه النقص المعلّق إلا بعد حسم المسؤولية أو تعويض الكمية محاسبياً.',
    ],
  },
  {
    id: 'physical_stocktake',
    number: 14,
    category: 'العملاء والأصناف والمخازن',
    diagram: 'inventory_units',
    title: '١٤. الجرد الفعلي وتسويات المخزون',
    subtitle: 'مطابقة الرصيد الدفتري مع الجرد الفعلي ومعالجة الفروقات بالزيادة أو العجز',
    icon: ClipboardCheck,
    steps: [
      {
        title: 'فتح جلسة جرد للفرع',
        desc: 'أدخل الكميات الفعلية الموجودة على الرفوف ليقارنها النظام آلياً بالأرصدة الدفترية.',
      },
      {
        title: 'توليد تسوية العجز أو الزيادة',
        desc: 'بعد اعتماد المدير، يرحّل النظام الفروقات إلى حسابات تسوية المخزون ويحدّث الكميات الفعلية.',
      },
    ],
    tips: [
      'أجرِ جرداً دورياً شهرياً للأصناف عالية الحركة لمنع تراكم الفروقات.',
    ],
  },
  {
    id: 'staff_attendance_holidays',
    number: 15,
    category: 'الموظفون والمحاسبة والتقارير',
    diagram: 'payroll_attendance',
    title: '١٥. الموظفون والحضور والانصراف والأذونات والعُطل',
    subtitle: 'ضبط ساعات الدوام الرسمي، الأذونات الميدانية، واحتساب التأخير',
    icon: Clock,
    steps: [
      {
        title: 'تسجيل الحضور والانصراف اليومي',
        desc: 'سجّل حضور الموظف وانصرافه لاحتساب دقائق التأخير بعد فترة السماح المعتمدة.',
      },
      {
        title: 'إدارة العُطل والأذونات الرسمية',
        desc: 'عند تحديد يوم كعطلة رسمية أو إجازة معتمدة لا يُحسب فيه غياب تلقائي على الموظفين.',
      },
    ],
    tips: [
      'يمكن تحديد ساعات الدوام وفترة السماح من إعدادات شؤون الموظفين لتلائم طبيعة كل فرع.',
    ],
  },
  {
    id: 'daily_allowance_payroll',
    number: 16,
    category: 'الموظفون والمحاسبة والتقارير',
    diagram: 'payroll_attendance',
    title: '١٦. المصروف اليومي وتثبيت الغياب والرواتب المزدوجة',
    subtitle: 'المصروف اليومي لأيام الحضور فقط + زر تثبيت الغياب + كشف شهري موحد بسطر لكل موظف',
    icon: Calculator,
    steps: [
      {
        title: 'تثبيت غياب غير المسجلين بضغطة زر',
        desc: 'في نهاية الدوام استخدم زر «تثبيت غياب غير المسجلين» لتسجيل الغياب تلقائياً للذين لم يحضروا ولم يكن اليوم عطلة رسمية.',
      },
      {
        title: 'صرف المصروف اليومي من الصندوق للحاضرين فقط',
        desc: 'يُتاح زر الصرف من الصندوق للموظف الحاضر فقط (ويمكن تسجيل 0 أو مبلغ أقل عند عدم الأخذ الكامل)، فيُخصم المبلغ مباشرة من الصندوق المختار ويُنشئ سنداً وقيداً تلقائياً، بينما يُقفل على الغائبين.',
      },
      {
        title: 'إضافة الموظفين مباشرة من شجرة الحسابات والخصومات الآلية',
        desc: 'عند إضافة حساب فرعي تحت «رواتب وأجور الموظفين» في شجرة الحسابات يُنشأ ملف الموظف تلقائياً بالربط المحاسبي الكامل، مع خصومات التأخير وكشف شهري موحّد للطباعة.',
      },
    ],
    tips: [
      'بدّل في التبويب الشهري بين «الكشف الشهري الموحّد» للطباعة والاعتماد، و«تفاصيل الحضور» للمراجعة اليومية.',
    ],
  },
  {
    id: 'double_entry_coa',
    number: 17,
    category: 'الموظفون والمحاسبة والتقارير',
    diagram: 'accounting_funds',
    title: '١٧. القيد المزدوج وشجرة الحسابات وربط الموظفين',
    subtitle: 'توازن محاسبي صارم (مدين = دائن) وإضافة الموظفين من الشجرة مباشرة',
    icon: BookOpen,
    steps: [
      {
        title: 'شجرة الحسابات المرنة وربط الموظفين',
        desc: 'تغطي الأصول، الالتزامات، حقوق الملكية، الإيرادات، تكلفة المبيعات، والمصروفات مع دعم ربط أي حساب فرعي تحت الرواتب بملف موظف مباشرة.',
      },
      {
        title: 'دفتر الأستاذ وميزان المراجعة',
        desc: 'راجع حركات أي حساب برصيد افتتاحي ورصيد متحرك وتأكد من تطابق مجموع المدين والدائن في كل لحظة.',
      },
      {
        title: 'القوائم المالية (الدخل والميزانية العمومية)',
        desc: 'تقيس صافي الربح التشغيلي والمركز المالي للفرع أو للشركة موحّدةً.',
      },
    ],
    tips: [
      'استعمل زر «إعادة بناء القيود» داخل المالية إذا استوردت بيانات قديمة أو عدلت أرصدة افتتاحية.',
    ],
  },
  {
    id: 'cash_funds_closures',
    number: 18,
    category: 'الموظفون والمحاسبة والتقارير',
    diagram: 'accounting_funds',
    title: '١٨. الصناديق والإقفال اليومي والشهري',
    subtitle: 'جرد الصندوق النقدي وتقفيل الورديات اليومية وحماية الفترات المغلقة',
    icon: ShieldCheck,
    steps: [
      {
        title: 'مطابقة الرصيد النقدي الفعلي',
        desc: 'أدخل فئات النقد الموجودة بالدرج ليقارنها النظام برصيد الصندوق الدفتري ويوضح أي زيادة أو عجز.',
      },
      {
        title: 'إغلاق الفترة ومنع التعديل الرجعي',
        desc: 'بعد اعتماد الإقفال اليومي أو الشهري تُقفل الحركات السابقة لمنع أي تلاعب لاحق بالدفاتر.',
      },
    ],
    tips: [
      'أغلق الصندوق يومياً قبل مغادرة الفرع لتفادي تراكم الفروقات النقدية.',
    ],
  },
  {
    id: 'currencies_transfers_budgets',
    number: 19,
    category: 'الموظفون والمحاسبة والتقارير',
    diagram: 'accounting_funds',
    title: '١٩. العملات والحوالات والشيكات والموازنات',
    subtitle: 'تثبيت أسعار الصرف والقيود متعددة العملات ومتابعة الشيكات المستحقة',
    icon: Coins,
    steps: [
      {
        title: 'أسعار الصرف والتحويل بين العملات',
        desc: 'حدّث أسعار الصرف (ريال يمني، دولار، ريال سعودي) لتحويل القيم بدقة في التقارير الموحدة.',
      },
      {
        title: 'تتبع الحوالات والشيكات والموازنات',
        desc: 'راقب تواريخ استحقاق الشيكات والحوالات وقارن المصروف الفعلي بالموازنة التقديرية المعتمدة.',
      },
    ],
    tips: [
      'ثبّت سعر الصرف لكل حركة مالية عند إنشائها لتظل المقارنات التاريخية دقيقة.',
    ],
  },
  {
    id: 'reports_18_export',
    number: 20,
    category: 'الموظفون والمحاسبة والتقارير',
    diagram: 'reports_analytics',
    title: '٢٠. التقارير الـ 18 المصنّفة وحركة الأصناف وتصدير CSV',
    subtitle: 'منظومة تقارير شاملة تضم حركة الأصناف التفصيلية وتقارير الدفاتر وكشف الفرع',
    icon: BarChart3,
    steps: [
      {
        title: 'التنقل المبوب بين التقارير الـ 18',
        desc: 'تضم المبيعات، المشتريات، حركة الأصناف التفصيلية والتتبع حسب الفترة، الأرباح، الذمم، تقارير العملاء حسب الدفاتر، المتوقفين، الفروع، وأعمار الديون في قائمة بحثية مدمجة.',
      },
      {
        title: 'الطباعة المباشرة والتصدير إلى Excel / CSV',
        desc: 'كل تقرير جاهز للطباعة على طابعات A4 أو الحرارية بأرقام وأعمدة مرتبة خالية من الرموز التقنية، مع تصدير فوري لـ CSV.',
      },
    ],
    tips: [
      'يمكن تصفية معظم التقارير بتاريخ محدد أو لفرع واحد أو لكافة الفروع مجتمعةً.',
    ],
  },
  {
    id: 'cloud_sync_39_tables',
    number: 21,
    category: 'السحابة والنسخ والتطبيق',
    diagram: 'sync_apk',
    title: '٢١. المزامنة السحابية (39 جدولاً) والتحقق وعزل RLS',
    subtitle: 'فحص صحة الجداول قبل المزامنة + إعادة محاولة السجلات المتعثرة من Outbox',
    icon: CloudCog,
    steps: [
      {
        title: 'فحص ما قبل المزامنة',
        desc: 'يتحقق النظام من الإعدادات، اتصال الشبكة، صلاحية الجلسة، سلامة أقسام المزامنة السحابية، وحالة طابور الرفع.',
      },
      {
        title: 'إدارة طابور الرفع وإعادة المحاولة',
        desc: 'في حال تعثر سجل بسبب انقطاع الشبكة يظهر سبب الفشل بالعربية مع زر «إعادة محاولة السجل» أو «إعادة محاولة الكل».',
      },
      {
        title: 'العزل الصارم بين المشتركين والفروع',
        desc: 'تضمن سياسات العزل السحابية عدم وصول أي شركة أو مستخدم لسجلات شركة أخرى على الإطلاق.',
      },
    ],
    tips: [
      'راجع فحص ما قبل المزامنة قبل تشغيل المزامنة لأول مرة على جهاز جديد.',
    ],
  },
  {
    id: 'backup_owner_mobile',
    number: 22,
    category: 'السحابة والنسخ والتطبيق',
    diagram: 'sync_apk',
    title: '٢٢. النسخ التلقائي 10 مساءً وبوابة المالك وتطبيق الهاتف',
    subtitle: 'حفظ تلقائي لقاعدة بيانات مضغوطة يومياً + تشغيل سلس على الهواتف الذكية',
    icon: HardDriveDownload,
    steps: [
      {
        title: 'النسخ التلقائي اليومي الساعة 10:00 مساءً',
        desc: 'اختر مجلد النسخ الاحتياطي مرة واحدة من الإعدادات ليُنشئ النظام نسخة مضغوطة مشفرة يومياً الساعة 22:00 تلقائياً.',
      },
      {
        title: 'بوابة المالك وحماية التراخيص',
        desc: 'لمالك المنصة بوابة محمية لتوليد مفاتيح التفعيل وإدارة الاشتراكات وعزل المستأجرين.',
      },
      {
        title: 'تشغيل تطبيق أندرويد بسهولة',
        desc: 'يدعم النظام العمل الكامل دون اتصال على الهواتف والأجهزة اللوحية مع مزامنة آمنة فور توفر الشبكة.',
      },
    ],
    tips: [
      'احتفظ بنسخة احتياطية مشفرة خارجية بشكل أسبوعي لضمان أقصى درجات الأمان.',
    ],
  },
];

function ChapterDiagram({ kind }: { kind: DiagramKind }) {
  switch (kind) {
    case 'onboarding':
      return (
        <svg viewBox="0 0 720 120" className="w-full h-28" role="img" aria-label="مخطط التسجيل النظيف وعزل الحسابات">
          <defs>
            <marker id="arrow-onb" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#1b59a3" />
            </marker>
          </defs>
          <rect x="530" y="24" width="170" height="70" rx="8" fill="#e8f1fb" stroke="#4d79a8" strokeWidth="1.8" />
          <text x="615" y="52" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#0f2d52">بدء نظيف 100%</text>
          <text x="615" y="74" textAnchor="middle" fontSize="11" fill="#35547a">تسجيل شركة جديدة</text>
          <line x1="528" y1="59" x2="486" y2="59" stroke="#1b59a3" strokeWidth="2.2" markerEnd="url(#arrow-onb)" />
          <rect x="285" y="24" width="196" height="70" rx="8" fill="#ecfdf5" stroke="#059669" strokeWidth="1.8" />
          <text x="383" y="52" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#065f46">عزل معرف الشركة والفرع</text>
          <text x="383" y="74" textAnchor="middle" fontSize="11" fill="#047857">ترقيم تسلسلي بسيط 1، 2، 3</text>
          <line x1="283" y1="59" x2="241" y2="59" stroke="#1b59a3" strokeWidth="2.2" markerEnd="url(#arrow-onb)" />
          <rect x="20" y="24" width="216" height="70" rx="8" fill="#eff6ff" stroke="#2563eb" strokeWidth="1.8" />
          <text x="128" y="52" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#1e3a8a">مساحة عمل مستقلة</text>
          <text x="128" y="74" textAnchor="middle" fontSize="11" fill="#1d4ed8">لوحة مؤشرات وبحث شامل</text>
        </svg>
      );

    case 'sales_vouchers':
      return (
        <svg viewBox="0 0 720 120" className="w-full h-28" role="img" aria-label="دورة الفواتير والتحصيل والسندات">
          <defs>
            <marker id="arrow-sv" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#1b59a3" />
            </marker>
          </defs>
          <rect x="530" y="24" width="170" height="70" rx="8" fill="#e8f1fb" stroke="#4d79a8" strokeWidth="1.8" />
          <text x="615" y="52" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#0f2d52">فاتورة / عرض سعر</text>
          <text x="615" y="74" textAnchor="middle" fontSize="11" fill="#35547a">تسلسل مستقل لكل فرع</text>
          <line x1="528" y1="59" x2="486" y2="59" stroke="#1b59a3" strokeWidth="2.2" markerEnd="url(#arrow-sv)" />
          <rect x="285" y="24" width="196" height="70" rx="8" fill="#fef3c7" stroke="#d97706" strokeWidth="1.8" />
          <text x="383" y="52" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#78350f">سند قبض / تحصيل</text>
          <text x="383" y="74" textAnchor="middle" fontSize="11" fill="#92400e">إشعار فوري للجزئي والكامل</text>
          <line x1="283" y1="59" x2="241" y2="59" stroke="#1b59a3" strokeWidth="2.2" markerEnd="url(#arrow-sv)" />
          <rect x="20" y="24" width="216" height="70" rx="8" fill="#ecfdf5" stroke="#059669" strokeWidth="1.8" />
          <text x="128" y="52" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#065f46">ترحيل الصندوق والأستاذ</text>
          <text x="128" y="74" textAnchor="middle" fontSize="11" fill="#047857">إيصال واتساب + SMS</text>
        </svg>
      );

    case 'branches_governance':
      return (
        <svg viewBox="0 0 720 120" className="w-full h-28" role="img" aria-label="مخطط الرقابة على مصروفات الفروع">
          <rect x="520" y="25" width="180" height="68" rx="8" fill="#e8f1fb" stroke="#4d79a8" strokeWidth="1.8" />
          <text x="610" y="53" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#0f2d52">سند مصروف في الفرع</text>
          <text x="610" y="74" textAnchor="middle" fontSize="11" fill="#35547a">فحص السقف اليومي للفرع</text>
          <path d="M 518 59 L 470 59" stroke="#1b59a3" strokeWidth="2.2" />
          <polygon points="405,22 468,59 405,96 342,59" fill="#fef3c7" stroke="#d97706" strokeWidth="1.8" />
          <text x="405" y="56" textAnchor="middle" fontSize="11" fontWeight="bold" fill="#78350f">تجاوز السقف؟</text>
          <text x="405" y="72" textAnchor="middle" fontSize="10" fill="#92400e">نعم / لا</text>
          <line x1="342" y1="45" x2="210" y2="30" stroke="#059669" strokeWidth="2" />
          <rect x="18" y="10" width="190" height="42" rx="6" fill="#ecfdf5" stroke="#059669" strokeWidth="1.6" />
          <text x="113" y="36" textAnchor="middle" fontSize="12" fontWeight="bold" fill="#065f46">ضمن السقف: صرف وترحيل فوري</text>
          <line x1="342" y1="74" x2="210" y2="88" stroke="#dc2626" strokeWidth="2" />
          <rect x="18" y="66" width="190" height="42" rx="6" fill="#fef2f2" stroke="#dc2626" strokeWidth="1.6" />
          <text x="113" y="92" textAnchor="middle" fontSize="12" fontWeight="bold" fill="#991b1b">تجاوز: معلق حتى موافقة الأدمن</text>
        </svg>
      );

    case 'parties_regions':
      return (
        <svg viewBox="0 0 720 120" className="w-full h-28" role="img" aria-label="ربط العملاء بالمناطق والدفاتر الورقية">
          <rect x="520" y="24" width="180" height="70" rx="8" fill="#e8f1fb" stroke="#4d79a8" strokeWidth="1.8" />
          <text x="610" y="52" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#0f2d52">ملف العميل / المورد</text>
          <text x="610" y="74" textAnchor="middle" fontSize="11" fill="#35547a">المنطقة + الحد الائتماني</text>
          <line x1="518" y1="59" x2="475" y2="59" stroke="#1b59a3" strokeWidth="2" />
          <rect x="275" y="24" width="198" height="70" rx="8" fill="#eff6ff" stroke="#2563eb" strokeWidth="1.8" />
          <text x="374" y="52" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#1e3a8a">الدفتر الورقي والصفحة</text>
          <text x="374" y="74" textAnchor="middle" fontSize="11" fill="#1d4ed8">مطابقة ميدانية + موقع GPS</text>
          <line x1="273" y1="59" x2="232" y2="59" stroke="#1b59a3" strokeWidth="2" />
          <rect x="20" y="24" width="210" height="70" rx="8" fill="#ecfdf5" stroke="#059669" strokeWidth="1.8" />
          <text x="125" y="52" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#065f46">أعمار الديون والخريطة</text>
          <text x="125" y="74" textAnchor="middle" fontSize="11" fill="#047857">كشف حساب متعدد العملات</text>
        </svg>
      );

    case 'inventory_units':
      return (
        <svg viewBox="0 0 720 120" className="w-full h-28" role="img" aria-label="وحدات المخزون المتعددة وأنماط العرض">
          <rect x="520" y="24" width="180" height="70" rx="8" fill="#e8f1fb" stroke="#4d79a8" strokeWidth="1.8" />
          <text x="610" y="52" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#0f2d52">التخزين بالوحدة الصغرى</text>
          <text x="610" y="74" textAnchor="middle" fontSize="11" fill="#35547a">دقة حسابية 100% دون كسور</text>
          <line x1="518" y1="59" x2="475" y2="59" stroke="#1b59a3" strokeWidth="2" />
          <rect x="275" y="24" width="198" height="70" rx="8" fill="#fef3c7" stroke="#d97706" strokeWidth="1.8" />
          <text x="374" y="52" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#78350f">أنماط العرض الثلاثة</text>
          <text x="374" y="74" textAnchor="middle" fontSize="11" fill="#92400e">أصغر / أكبر / تفصيل هرمي</text>
          <line x1="273" y1="59" x2="232" y2="59" stroke="#1b59a3" strokeWidth="2" />
          <rect x="20" y="24" width="210" height="70" rx="8" fill="#ecfdf5" stroke="#059669" strokeWidth="1.8" />
          <text x="125" y="52" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#065f46">الجرد وتعديل الأسماء</text>
          <text x="125" y="74" textAnchor="middle" fontSize="11" fill="#047857">تسوية فروقات المخزون فوراً</text>
        </svg>
      );

    case 'transfers_shortage':
      return (
        <svg viewBox="0 0 720 120" className="w-full h-28" role="img" aria-label="مخطط التحويل المخزني وتسوية النواقص">
          <rect x="545" y="25" width="155" height="68" rx="8" fill="#e8f1fb" stroke="#4d79a8" strokeWidth="1.8" />
          <text x="622" y="53" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#0f2d52">طلب توريد / اليومية</text>
          <text x="622" y="74" textAnchor="middle" fontSize="11" fill="#35547a">إدخال سريع لليوم فقط</text>
          <line x1="543" y1="59" x2="505" y2="59" stroke="#1b59a3" strokeWidth="2" />
          <rect x="355" y="25" width="148" height="68" rx="8" fill="#eff6ff" stroke="#2563eb" strokeWidth="1.8" />
          <text x="429" y="53" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#1e3a8a">شحن واستلام</text>
          <text x="429" y="74" textAnchor="middle" fontSize="11" fill="#1d4ed8">مطابقة الكمية المستلمة</text>
          <line x1="353" y1="59" x2="220" y2="30" stroke="#059669" strokeWidth="2" />
          <rect x="20" y="10" width="200" height="42" rx="6" fill="#ecfdf5" stroke="#059669" strokeWidth="1.6" />
          <text x="120" y="36" textAnchor="middle" fontSize="12" fontWeight="bold" fill="#065f46">مكتمل: إضافة فورية للمخزن</text>
          <line x1="353" y1="62" x2="220" y2="88" stroke="#d97706" strokeWidth="2" />
          <rect x="20" y="66" width="200" height="42" rx="6" fill="#fffbeb" stroke="#d97706" strokeWidth="1.6" />
          <text x="120" y="92" textAnchor="middle" fontSize="12" fontWeight="bold" fill="#92400e">نقص: تعليق وإشعار المرسل والأدمن</text>
        </svg>
      );

    case 'payroll_attendance':
      return (
        <svg viewBox="0 0 720 120" className="w-full h-28" role="img" aria-label="معادلة احتساب الراتب المزدوج والدوام">
          <rect x="515" y="25" width="185" height="68" rx="8" fill="#ecfdf5" stroke="#059669" strokeWidth="1.8" />
          <text x="607" y="52" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#065f46">الراتب الأساسي</text>
          <text x="607" y="73" textAnchor="middle" fontSize="11" fill="#047857">+ البدلات الشهرية</text>
          <text x="492" y="65" textAnchor="middle" fontSize="22" fontWeight="bold" fill="#059669">+</text>
          <rect x="285" y="25" width="185" height="68" rx="8" fill="#eff6ff" stroke="#2563eb" strokeWidth="1.8" />
          <text x="377" y="52" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#1e3a8a">مصروف أيام الحضور</text>
          <text x="377" y="73" textAnchor="middle" fontSize="11" fill="#1d4ed8">أيام الحضور فقط × اليومي</text>
          <text x="262" y="65" textAnchor="middle" fontSize="22" fontWeight="bold" fill="#dc2626">−</text>
          <rect x="20" y="25" width="220" height="68" rx="8" fill="#fef2f2" stroke="#dc2626" strokeWidth="1.8" />
          <text x="130" y="52" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#991b1b">تثبيت الغياب والخصم</text>
          <text x="130" y="73" textAnchor="middle" fontSize="11" fill="#b91c1c">التأخير (500/س) + الغياب + السلف</text>
        </svg>
      );

    case 'accounting_funds':
      return (
        <svg viewBox="0 0 720 120" className="w-full h-28" role="img" aria-label="مخطط الدورة المحاسبية للقيد المزدوج والصناديق">
          <defs>
            <marker id="arrow-acc" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#1b59a3" />
            </marker>
          </defs>
          <rect x="550" y="25" width="155" height="68" rx="8" fill="#e8f1fb" stroke="#4d79a8" strokeWidth="1.8" />
          <text x="627" y="53" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#0f2d52">فاتورة / سند / عملة</text>
          <text x="627" y="74" textAnchor="middle" fontSize="11" fill="#35547a">تثبيت الصرف والبيان</text>
          <line x1="548" y1="59" x2="508" y2="59" stroke="#1b59a3" strokeWidth="2.2" markerEnd="url(#arrow-acc)" />
          <rect x="355" y="25" width="148" height="68" rx="8" fill="#ecfdf5" stroke="#059669" strokeWidth="1.8" />
          <text x="429" y="53" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#065f46">قيد مزدوج آلي</text>
          <text x="429" y="74" textAnchor="middle" fontSize="11" fill="#047857">مدين = دائن (متوازن)</text>
          <line x1="353" y1="59" x2="313" y2="59" stroke="#1b59a3" strokeWidth="2.2" markerEnd="url(#arrow-acc)" />
          <rect x="175" y="25" width="133" height="68" rx="8" fill="#eff6ff" stroke="#2563eb" strokeWidth="1.8" />
          <text x="241" y="53" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#1e3a8a">الأستاذ والصناديق</text>
          <text x="241" y="74" textAnchor="middle" fontSize="11" fill="#1d4ed8">إقفال يومي وشهري</text>
          <line x1="173" y1="59" x2="138" y2="59" stroke="#1b59a3" strokeWidth="2.2" markerEnd="url(#arrow-acc)" />
          <rect x="15" y="25" width="118" height="68" rx="8" fill="#fef3c7" stroke="#d97706" strokeWidth="1.8" />
          <text x="74" y="53" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#78350f">القوائم المالية</text>
          <text x="74" y="74" textAnchor="middle" fontSize="11" fill="#92400e">الدخل والميزانية</text>
        </svg>
      );

    case 'reports_analytics':
      return (
        <svg viewBox="0 0 720 120" className="w-full h-28" role="img" aria-label="منظومة التقارير والتصدير والطباعة">
          <rect x="520" y="24" width="180" height="70" rx="8" fill="#e8f1fb" stroke="#4d79a8" strokeWidth="1.8" />
          <text x="610" y="52" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#0f2d52">17 تقريراً مصنّفاً</text>
          <text x="610" y="74" textAnchor="middle" fontSize="11" fill="#35547a">مبيعات، مخزون، أرباح، ذمم</text>
          <line x1="518" y1="59" x2="475" y2="59" stroke="#1b59a3" strokeWidth="2" />
          <rect x="275" y="24" width="198" height="70" rx="8" fill="#eff6ff" stroke="#2563eb" strokeWidth="1.8" />
          <text x="374" y="52" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#1e3a8a">تصفية فرع / كل الفروع</text>
          <text x="374" y="74" textAnchor="middle" fontSize="11" fill="#1d4ed8">مع احترام نمط عرض الوحدات</text>
          <line x1="273" y1="59" x2="232" y2="59" stroke="#1b59a3" strokeWidth="2" />
          <rect x="20" y="24" width="210" height="70" rx="8" fill="#ecfdf5" stroke="#059669" strokeWidth="1.8" />
          <text x="125" y="52" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#065f46">طباعة A4 وتصدير CSV</text>
          <text x="125" y="74" textAnchor="middle" fontSize="11" fill="#047857">ملفات Excel متوافقة 100%</text>
        </svg>
      );

    case 'sync_apk':
    default:
      return (
        <svg viewBox="0 0 720 120" className="w-full h-28" role="img" aria-label="دورة المزامنة السحابية 39 جدول والنسخ التلقائي وAPK">
          <rect x="515" y="25" width="185" height="68" rx="8" fill="#e8f1fb" stroke="#4d79a8" strokeWidth="1.8" />
          <text x="607" y="53" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#0f2d52">فحص 39 جدولاً أوفلاين</text>
          <text x="607" y="74" textAnchor="middle" fontSize="11" fill="#35547a">Pre-Flight + Outbox Retry</text>
          <line x1="513" y1="59" x2="468" y2="59" stroke="#1b59a3" strokeWidth="2.2" />
          <rect x="270" y="25" width="195" height="68" rx="8" fill="#ecfdf5" stroke="#059669" strokeWidth="1.8" />
          <text x="367" y="53" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#065f46">مزامنة فرع وعزل RLS</text>
          <text x="367" y="74" textAnchor="middle" fontSize="11" fill="#047857">عزل كامل لكل شركة وفرع</text>
          <line x1="268" y1="59" x2="225" y2="59" stroke="#1b59a3" strokeWidth="2.2" />
          <rect x="20" y="25" width="202" height="68" rx="8" fill="#fef3c7" stroke="#d97706" strokeWidth="1.8" />
          <text x="121" y="53" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#78350f">نسخ 10 مساءً + APK</text>
          <text x="121" y="74" textAnchor="middle" fontSize="11" fill="#92400e">نسخة مضغوطة + تطبيق Termux</text>
        </svg>
      );
  }
}

type ManualViewTab = 'chapters' | 'screens' | 'constants';

interface ScreenCatalogEntry {
  num: number;
  category: string;
  name: string;
  moduleRef: string;
  purpose: string;
  permissions: string;
}

const SCREEN_CATALOG_39: ScreenCatalogEntry[] = [
  { num: 1, category: 'التفعيل والمنصة', name: 'شاشة قفل الترخيص وتفعيل الجهاز', moduleRef: 'App.tsx', purpose: 'التحقق من بصمة العتاد وربط الفرع الجديد أو استعادة .alkbackup قبل الدخول.', permissions: 'مفتوح عند القفل / بصمة الجهاز' },
  { num: 2, category: 'التفعيل والمنصة', name: 'شاشة تسجيل الدخول وتأسيس الشركة', moduleRef: 'LoginScreen.tsx', purpose: 'مصادقة المستخدمين أوفلاين/أونلاين وتأسيس شركة نظيفة وتمرير tenantId لـ SQLCipher.', permissions: 'الجميع (مع عزل الجلسة)' },
  { num: 3, category: 'التفعيل والمنصة', name: 'بوابة مطوّر النظام وإعلانات المشتركين', moduleRef: 'OwnerPortalView.tsx', purpose: 'إدارة المشتركين، تعديل أسعار السحابة وDrive فقط، وبث إعلانات الشريط.', permissions: 'مطوّر النظام (super_admin)' },
  { num: 4, category: 'التفعيل والمنصة', name: 'استوديو توليد التراخيص ومفاتيح العتاد', moduleRef: 'LicenseGeneratorPanel.tsx', purpose: 'توليد مفاتيح تفعيل مرتبطة ببصمة الجهاز للمدد السنوية ومتعددة السنوات.', permissions: 'مطوّر النظام (super_admin)' },
  { num: 5, category: 'لوحة التحكم والملاحة', name: 'لوحة التحكم والمؤشرات الحية', moduleRef: 'DashboardView.tsx', purpose: 'عرض المبيعات، الصناديق، مركز تنبيهات الرقابة الحية، وترتيب تحصيل الفروع.', permissions: 'نطاق الفرع / canViewBranchCollectionRanking' },
  { num: 6, category: 'لوحة التحكم والملاحة', name: 'شاشة البحث الشامل الفوري (Ctrl+K)', moduleRef: 'GlobalSearchModal.tsx', purpose: 'بحث فوري عبر الفواتير والسندات والعملاء والأصناف والدفاتر الورقية.', permissions: 'scopeByBranch حسب الفرع' },
  { num: 7, category: 'لوحة التحكم والملاحة', name: 'الدليل الإرشادي المرئي ومرجع الشاشات', moduleRef: 'VisualUserManualModal.tsx', purpose: 'شرح تفاعلي بالرسوم التوضيحية + كتالوج الـ 39 شاشة + ثوابت النظام.', permissions: 'جميع المستخدمين' },
  { num: 8, category: 'لوحة التحكم والملاحة', name: 'معاينة الطباعة الاحترافية A4 / 80mm', moduleRef: 'PrintPreviewModal.tsx', purpose: 'معاينة وطباعة الفواتير والسندات وكشوف الحسابات عبر المتصفح أو جسر أندرويد.', permissions: 'canPrintDocuments' },
  { num: 9, category: 'المبيعات والسندات', name: 'فواتير المبيعات والتحصيل السريع', moduleRef: 'InvoicesView.tsx', purpose: 'بيع نقدي/آجل/مسودات، فحص الشذوذ، وتحصيل قبض فوري مضمّن للعميل.', permissions: 'canCreate / قفل الفترة المحاسبية' },
  { num: 10, category: 'المبيعات والسندات', name: 'فواتير المشتريات', moduleRef: 'InvoicesView.tsx', purpose: 'تسجيل فواتير الشراء، زيادة المخزون، وتحديث التكلفة وذمم الموردين.', permissions: 'canCreate / قفل الفترة المحاسبية' },
  { num: 11, category: 'المبيعات والسندات', name: 'مرتجعات المبيعات', moduleRef: 'InvoicesView.tsx', purpose: 'إرجاع البضاعة للمخزن وعكس الإيراد والتكلفة وذمة العميل بدقة.', permissions: 'canCreate / قفل الفترة المحاسبية' },
  { num: 12, category: 'المبيعات والسندات', name: 'مرتجعات المشتريات', moduleRef: 'InvoicesView.tsx', purpose: 'رد بضاعة للمورد وتخفيض المخزون والتزام الموردين.', permissions: 'canCreate / قفل الفترة المحاسبية' },
  { num: 13, category: 'المبيعات والسندات', name: 'عروض الأسعار وطلبات الحجز', moduleRef: 'QuotesView.tsx', purpose: 'إعداد عروض أسعار قابلة للتحويل المباشر إلى فاتورة مبيعات.', permissions: 'canCreate' },
  { num: 14, category: 'المبيعات والسندات', name: 'السندات المالية ورقابة الصرف', moduleRef: 'VouchersView.tsx', purpose: 'قبض وصرف وإيداع/سحب بنكي مع فرض السقف اليومي للمصروفات.', permissions: 'canEditVoucher / canApproveBranchExpenseOverflow' },
  { num: 15, category: 'المخازن والأصناف', name: 'مركز المخازن الرئيسي', moduleRef: 'WarehousesHubView.tsx', purpose: 'عرض مستودعات الفروع والتنقل بين التوريد والجرد والتحويل.', permissions: 'canManageWarehouses' },
  { num: 16, category: 'المخازن والأصناف', name: 'مدخلات وتوريدات المخازن اليومية', moduleRef: 'WarehouseEntriesView.tsx', purpose: 'توريد بضاعة أول المدة والتسويات الموجبة والتوريدات المباشرة.', permissions: 'canManageWarehouses' },
  { num: 17, category: 'المخازن والأصناف', name: 'محضر الجرد الفعلي والمطابقة', moduleRef: 'StocktakePanel.tsx', purpose: 'مطابقة الجرد الفعلي بالدفتري وترحيل تسويات العجز والزيادة.', permissions: 'canManageWarehouses' },
  { num: 18, category: 'المخازن والأصناف', name: 'التحويلات بين الفروع وتسوية النواقص', moduleRef: 'TransfersView.tsx', purpose: 'إرسال واستلام المخزون والنقدية ومعالجة فروقات النقص المعلقة.', permissions: 'canTransferStock / canApproveTransferShortage' },
  { num: 19, category: 'المخازن والأصناف', name: 'الأصناف والوحدات والباركود', moduleRef: 'InventoryView.tsx', purpose: 'إدارة الأصناف بالوحدات الهرمية (4 خانات عشرية) والمجموعات الخاصة.', permissions: 'canManageItems / canManageUnitsAndGroups' },
  { num: 20, category: 'المخازن والأصناف', name: 'استيراد البيانات من Excel', moduleRef: 'ExcelImportModal.tsx', purpose: 'استيراد الأصناف والعملاء والموردين والأرصدة الافتتاحية مع المعاينة.', permissions: 'canImportExcel' },
  { num: 21, category: 'العملاء والخرائط', name: 'العملاء والموردون والدفاتر الورقية', moduleRef: 'PartiesView.tsx', purpose: 'بطاقات الأطراف، الدفاتر الورقية، ترحيل الفرع، وكشف الحساب المعزول.', permissions: 'canAddCustomer / canEditCustomerName / canTransferCustomerBranch' },
  { num: 22, category: 'العملاء والخرائط', name: 'المناطق الجغرافية وتقاريرها', moduleRef: 'RegionsView.tsx', purpose: 'توزيع المناطق الجغرافية ومتابعة العملاء المتأخرين والموقوفين.', permissions: 'canManageRegions' },
  { num: 23, category: 'العملاء والخرائط', name: 'خريطة العملاء والمزارع والفروع', moduleRef: 'CustomerMapView.tsx', purpose: 'تثبيت مواقع GPS وخريطة محلية بدون مفتاح مدفوع مع كاش أونلاين.', permissions: 'scopeByBranch' },
  { num: 24, category: 'المحاسبة والمالية', name: 'شجرة الحسابات والقيود اليومية', moduleRef: 'AccountingView.tsx', purpose: 'الدليل المحاسبي، القيود المتوازنة، وحارس منع ربط الموظفين بالصناديق.', permissions: 'canManageAccounts' },
  { num: 25, category: 'المحاسبة والمالية', name: 'الصناديق والبنوك وإقفال الورديات', moduleRef: 'AccountingView.tsx', purpose: 'إدارة الصناديق والحسابات البنكية وجرد وإقفال الورديات اليومية.', permissions: 'canManageCashboxes' },
  { num: 26, category: 'المحاسبة والمالية', name: 'الأرصدة الافتتاحية الموحّدة', moduleRef: 'OpeningBalancesPanel.tsx', purpose: 'إدخال ومراجعة الأرصدة الافتتاحية المتوازنة مقابل 3103.', permissions: 'canManageOpeningBalances' },
  { num: 27, category: 'المحاسبة والمالية', name: 'الحوالات المالية ومتابعة الصرف', moduleRef: 'FinanceHubView.tsx', purpose: 'توثيق الحوالات الواردة والصادرة عبر شبكات الصرافة والعمولات.', permissions: 'نطاق الفرع' },
  { num: 28, category: 'المحاسبة والمالية', name: 'العملات وأسعار الصرف ومحول العملات', moduleRef: 'المركز المالي', purpose: 'إدارة أسعار الصرف المعتمدة وتحويل العملات لحظياً.', permissions: 'إدارة الإعدادات / نطاق الفرع' },
  { num: 29, category: 'المحاسبة والمالية', name: 'الشيكات البنكية وضريبة VAT', moduleRef: 'المركز المالي', purpose: 'حافظة الشيكات المستحقة وحساب إقرار ضريبة القيمة المضافة.', permissions: 'تصدير التقارير' },
  { num: 30, category: 'الموارد البشرية والعمل', name: 'حضور وانصراف الموظفين والأذونات', moduleRef: 'الحضور والانصراف', purpose: 'تسجيل الحضور والانصراف، جدول الدوام المرن، والأذونات والعطل.', permissions: 'إدارة الحضور' },
  { num: 31, category: 'الموارد البشرية والعمل', name: 'مسير الرواتب الشهري والمستحقات', moduleRef: 'مركز العمليات', purpose: 'احتساب الراتب الأساسي + مصروف أيام الحضور − خصم التأخير والغياب.', permissions: 'إدارة الحضور / اعتماد السحوبات' },
  { num: 32, category: 'الموارد البشرية والعمل', name: 'تقارير الحضور والدوام التحليلية', moduleRef: 'مركز العمليات', purpose: 'تقارير الالتزام والانضباط الإجمالية والتفصيلية القابلة للطباعة.', permissions: 'إدارة الحضور' },
  { num: 33, category: 'الموارد البشرية والعمل', name: 'الملاحظات والتذكيرات والشبكة التجارية', moduleRef: 'مساحة العمل', purpose: 'مهام التحصيل، دليل وكلاء الشبكة التجارية، ورسائل العملاء.', permissions: 'إرسال الرسائل' },
  { num: 34, category: 'الرقابة والإدارة', name: 'مركز التقارير المحاسبية (20 تقريراً)', moduleRef: 'التقارير والكشوفات', purpose: '20 تقريراً مصنفة في 5 مجموعات مع الطباعة A4 والتصدير CSV.', permissions: 'تصدير التقارير' },
  { num: 35, category: 'الرقابة والإدارة', name: 'تقارير المصروفات التحليلية', moduleRef: 'تقارير المصروفات', purpose: 'تحليل المصروفات حسب التصنيف والفرع والفترة الزمنية.', permissions: 'تصدير التقارير' },
  { num: 36, category: 'الرقابة والإدارة', name: 'سجل الرقابة والتحقق من السلامة', moduleRef: 'سجل الرقابة والتدقيق', purpose: 'مراقبة التعديلات الحساسة والتحقق التشفيري من سلسلة التدقيق.', permissions: 'عرض سجل التدقيق' },
  { num: 37, category: 'الرقابة والإدارة', name: 'إدارة الفروع والمستخدمين والصلاحيات', moduleRef: 'الإدارة وقوالب الصلاحيات', purpose: 'إدارة الفروع ومفاتيح الانضمام وقوالب الصلاحيات وسقوف الموظفين.', permissions: 'مدير النظام' },
  { num: 38, category: 'الرقابة والإدارة', name: 'الترقيم الذكي والباقات والاشتراكات', moduleRef: 'الترقيم والاشتراكات', purpose: 'نطاقات الترقيم المستقلة للفروع وتفعيل باقات المزامنة والنسخ الاحتياطي.', permissions: 'مدير النظام' },
  { num: 39, category: 'الرقابة والإدارة', name: 'المزامنة السحابية والنسخ المشفر والإعدادات', moduleRef: 'المزامنة ومركز البيانات والإعدادات', purpose: 'مزامنة سحابية معزولة، نسخ احتياطي مشفر، وقفل الفترة المحاسبية.', permissions: 'النسخ الاحتياطي / الإعدادات' },
];

const SYSTEM_CONSTANTS_APPENDIX = [
  { group: 'الأمان والتشفير', name: 'حماية ملفات النسخ الاحتياطي', value: 'تشفير AES-256-GCM', ref: 'محرك النسخ المشفر', notes: 'اشتقاق مفاتيح آمن بـ 100,000 دورة مع Salt وعنصر عشوائي لكل نسخة' },
  { group: 'الأمان والتشفير', name: 'حماية قاعدة البيانات على الهاتف', value: 'تشفير محلي كامل', ref: 'وحدة التخزين الآمن', notes: 'تشفير القاعدة بمفتاح محفوظ داخل الخزنة الآمنة للجهاز' },
  { group: 'الأمان والتشفير', name: 'حماية الاتصال بالشبكة', value: 'اتصال مشفر فقط (HTTPS)', ref: 'سياسة الأمان', notes: 'منع الاتصال غير المشفر ومنع النسخ الخارجي غير المصرح به' },
  { group: 'النسخ الاحتياطي', name: 'النسخ اليومي التلقائي', value: 'الساعة 22:00 يومياً', ref: 'جدولة النسخ التلقائي', notes: 'حفظ تلقائي لنسخ مضغوطة مشفرة في المجلد الذي يختاره المستخدم' },
  { group: 'الرقابة والتدقيق', name: 'سلسلة التدقيق الرقمية', value: 'توقيع متسلسل SHA-256', ref: 'محرك الرقابة والتدقيق', notes: 'منع التلاعب بسجلات العمليات الحساسة داخل النظام' },
  { group: 'الدقة والعمليات', name: 'دقة الكميات والمبالغ', value: '4 خانات للكميات / 2 للمبالغ', ref: 'محرك الوحدات والمحاسبة', notes: 'تحويل دقيق للوحدات الهرمية ودقة حسابية للأرصدة والفواتير' },
  { group: 'الشذوذ والائتمان', name: 'كشف التكرار / الخصم / المهلة', value: '5 دقائق / >= 30% / 30 يوماً', ref: 'محرك التنبيهات', notes: 'إنذار الفاتورة المكررة والخصم المرتفع وتأخر السداد الفعلي' },
  { group: 'ترتيب الفروع', name: 'معادلة كفاءة التحصيل', value: '40% تحصيل + 30% التزام + 20% نقد + 10% فواتير', ref: 'محرك تقييم الفروع', notes: 'تقييم عادل وموحّد لأداء الفروع من 100 نقطة' },
  { group: 'الدوام والعمل', name: 'ساعات الدوام الافتراضية', value: '08:00–21:00 (جمعة عطلة)', ref: 'وحدة الحضور والانصراف', notes: 'فترة سماح قابلة للتعديل مع حساب آلي للتأخير والغياب' },
  { group: 'المزامنة والترقيم', name: 'العزل السحابي ونطاقات الفروع', value: 'عزل كامل لكل مشترك وفرع', ref: 'محرك المزامنة والترقيم', notes: 'منع تصادم أرقام المستندات بين الأجهزة المستقلة أوفلاين' },
  { group: 'الباقات والدعم', name: 'الباقة السنوية / الدعم الرسمي', value: '25,000 ر.ي · 737216610', ref: 'إدارة الاشتراكات', notes: 'يمكن تعديل بيانات الدعم من تبويب بيانات حساب المالك' },
];

export function VisualUserManualModal({ open, onClose }: VisualUserManualModalProps) {
  const { state, isPlatformOwnerSession } = useStore();
  const [manualTab, setManualTab] = useState<ManualViewTab>('chapters');
  const [activeId, setActiveId] = useState<string>(CHAPTERS[0].id);
  const [searchTerm, setSearchTerm] = useState('');
  const guidePdfUrl = getConfiguredGuideUrl(state.settings.guideUrl || state.ownerConfig.guideUrl);

  const visibleCatalog = useMemo(
    () =>
      isPlatformOwnerSession
        ? SCREEN_CATALOG_39
        : SCREEN_CATALOG_39.filter(
            (s) => s.moduleRef !== 'OwnerPortalView.tsx' && s.moduleRef !== 'LicenseGeneratorPanel.tsx'
          ),
    [isPlatformOwnerSession]
  );

  const filteredChapters = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return CHAPTERS;
    return CHAPTERS.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.subtitle.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.steps.some((s) => s.title.toLowerCase().includes(q) || s.desc.toLowerCase().includes(q)) ||
        c.tips.some((t) => t.toLowerCase().includes(q)),
    );
  }, [searchTerm]);

  const filteredScreens = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return visibleCatalog;
    return visibleCatalog.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        s.moduleRef.toLowerCase().includes(q) ||
        s.purpose.toLowerCase().includes(q) ||
        s.permissions.toLowerCase().includes(q)
    );
  }, [searchTerm, visibleCatalog]);

  const filteredConstants = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return SYSTEM_CONSTANTS_APPENDIX;
    return SYSTEM_CONSTANTS_APPENDIX.filter(
      (c) =>
        c.group.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.value.toLowerCase().includes(q) ||
        c.ref.toLowerCase().includes(q) ||
        c.notes.toLowerCase().includes(q)
    );
  }, [searchTerm]);

  const groupedChapters = useMemo(() => {
    const order: ChapterCategory[] = [
      'البدء والأساسيات',
      'المبيعات والسندات',
      'العملاء والأصناف والمخازن',
      'الموظفون والمحاسبة والتقارير',
      'السحابة والنسخ والتطبيق',
    ];
    return order
      .map((category) => ({
        category,
        items: filteredChapters.filter((c) => c.category === category),
      }))
      .filter((g) => g.items.length > 0);
  }, [filteredChapters]);

  if (!open) return null;

  const activeChapter =
    filteredChapters.find((c) => c.id === activeId) || filteredChapters[0] || CHAPTERS[0];
  const Icon = activeChapter.icon;

  const handlePrintManual = () => {
    const bridge = (window as unknown as { AlKahlaniAndroid?: { printPage?: () => void } }).AlKahlaniAndroid;
    if (bridge?.printPage) {
      bridge.printPage();
    } else {
      window.print();
    }
  };

  return (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="الدليل الإرشادي المرئي لنظام الكحلاني"
      data-testid="visual-user-manual-modal"
      className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-2 sm:p-5"
    >
      <div className="bg-white dark:bg-slate-900 border-2 border-[#4d79a8] dark:border-slate-700 rounded-xl shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden text-xs">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3 bg-gradient-to-l from-[#143760] to-[#1b59a3] text-white flex flex-wrap items-center justify-between gap-2 shrink-0 no-print">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-amber-300 shrink-0" />
            <div>
              <h2 className="text-sm font-display font-bold">
                الدليل الإرشادي المرئي ومرجع الشاشات (39 شاشة) — نظام الكحلاني
              </h2>
              <p className="text-[11px] text-sky-100">
                22 فصلاً مرئياً + كتالوج الـ 39 شاشة + ملحق ثوابت النظام والتشفير والمزامنة
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="manual-tab-chapters"
              onClick={() => setManualTab('chapters')}
              className={`h-7 px-2.5 rounded-md font-semibold cursor-pointer ${
                manualTab === 'chapters' ? 'bg-amber-400 text-slate-950' : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
            >
              الفصول (22)
            </button>
            <button
              type="button"
              data-testid="manual-tab-screens"
              onClick={() => setManualTab('screens')}
              className={`h-7 px-2.5 rounded-md font-semibold cursor-pointer ${
                manualTab === 'screens' ? 'bg-amber-400 text-slate-950' : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
            >
              كتالوج الشاشات (39)
            </button>
            <button
              type="button"
              data-testid="manual-tab-constants"
              onClick={() => setManualTab('constants')}
              className={`h-7 px-2.5 rounded-md font-semibold cursor-pointer ${
                manualTab === 'constants' ? 'bg-amber-400 text-slate-950' : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
            >
              ثوابت النظام والأمان
            </button>
            {guidePdfUrl && (
              <button
                type="button"
                data-testid="manual-open-external-pdf-btn"
                onClick={() => {
                  const b = getAndroidBridge();
                  if (b?.openExternalUrl) {
                    b.openExternalUrl(guidePdfUrl);
                    return;
                  }
                  const a = document.createElement('a');
                  a.href = guidePdfUrl;
                  a.target = '_blank';
                  a.rel = 'noopener noreferrer';
                  document.body.appendChild(a);
                  a.click();
                  a.remove();
                }}
                className="h-7 px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>دليل الاستخدام والتشغيل (PDF)</span>
              </button>
            )}
            <button
              type="button"
              onClick={handlePrintManual}
              className="h-7 px-2.5 rounded-md bg-white/15 hover:bg-white/25 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة / PDF</span>
            </button>
            <button
              type="button"
              aria-label="إغلاق الدليل المرئي"
              onClick={onClose}
              className="h-7 w-7 rounded-md bg-white/15 hover:bg-red-600 text-white inline-flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {manualTab === 'chapters' ? (
        <div className="flex-1 overflow-hidden flex flex-col md:flex-row">
          {/* Chapters Sidebar */}
          <aside className="md:w-72 bg-slate-50 dark:bg-slate-950 border-b md:border-b-0 md:border-l border-slate-200 dark:border-slate-800 p-3 flex flex-col gap-2 shrink-0 no-print max-h-56 md:max-h-none overflow-y-auto">
            <div className="relative shrink-0">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="ابحث في الفصول الـ 22..."
                aria-label="ابحث في فصول الدليل الإرشادي"
                className="w-full h-8 pr-8 pl-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs focus:outline-none focus:ring-2 focus:ring-[#1b59a3]"
              />
            </div>

            <div className="flex md:flex-col gap-1.5 overflow-x-auto md:overflow-x-visible md:overflow-y-auto pb-1">
              {groupedChapters.map((group) => (
                <div key={group.category} className="flex md:flex-col gap-1 shrink-0 md:shrink">
                  <div className="hidden md:block text-[10px] font-bold text-slate-500 dark:text-slate-400 px-2 pt-2 pb-0.5">
                    {group.category}
                  </div>
                  {group.items.map((c) => {
                    const CIcon = c.icon;
                    const isSel = c.id === activeChapter.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setActiveId(c.id)}
                        className={`flex items-center gap-2 px-2.5 py-2 rounded-lg text-right font-semibold whitespace-nowrap md:whitespace-normal cursor-pointer transition-colors ${
                          isSel
                            ? 'bg-[#1b59a3] text-white shadow-sm'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                        }`}
                      >
                        <CIcon className="w-3.5 h-3.5 shrink-0" />
                        <span className="leading-snug">{c.title}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
              {groupedChapters.length === 0 && (
                <div className="p-3 text-center text-slate-500 dark:text-slate-400">
                  لا توجد فصول مطابقة لعبارة البحث.
                </div>
              )}
            </div>
          </aside>

          {/* Active Chapter Detail */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-[#1b59a3] dark:text-sky-300 flex items-center justify-center shrink-0">
                  <Icon className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[11px] font-semibold text-[#1b59a3] dark:text-sky-400">
                    {activeChapter.category} · الفصل {activeChapter.number} من {CHAPTERS.length}
                  </div>
                  <h3 className="text-base font-display font-bold text-slate-900 dark:text-slate-100">
                    {activeChapter.title}
                  </h3>
                  <p className="text-slate-500 dark:text-slate-400 mt-0.5">{activeChapter.subtitle}</p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-semibold shrink-0">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>دليل معتمد</span>
              </span>
            </div>

            {/* Visual Flow SVG Diagram */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <ChapterDiagram kind={activeChapter.diagram} />
            </div>

            {/* Numbered Operational Steps */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {activeChapter.steps.map((st, idx) => (
                <div
                  key={st.title}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 space-y-1.5"
                >
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#1b59a3] text-white font-mono text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-slate-100">{st.title}</span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-400 leading-relaxed">{st.desc}</p>
                </div>
              ))}
            </div>

            {/* Quick Pro Tips */}
            <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900 space-y-1.5">
              <div className="font-bold text-amber-900 dark:text-amber-200">
                إرشادات سريعة للتشغيل اليومي:
              </div>
              <ul className="list-disc list-inside space-y-1 text-amber-950 dark:text-amber-100/90">
                {activeChapter.tips.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            </div>

            {/* Prev / Next Chapter Footer Navigation */}
            <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800 no-print">
              <button
                type="button"
                disabled={activeChapter.number <= 1}
                onClick={() => {
                  const prev = CHAPTERS.find((c) => c.number === activeChapter.number - 1);
                  if (prev) setActiveId(prev.id);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
              >
                الفصل السابق
              </button>
              <span className="text-[11px] font-mono text-slate-500">
                {activeChapter.number} / {CHAPTERS.length}
              </span>
              <button
                type="button"
                disabled={activeChapter.number >= CHAPTERS.length}
                onClick={() => {
                  const next = CHAPTERS.find((c) => c.number === activeChapter.number + 1);
                  if (next) setActiveId(next.id);
                }}
                className="px-3 py-1.5 rounded-lg bg-[#1b59a3] text-white font-semibold disabled:opacity-40 cursor-pointer"
              >
                الفصل التالي
              </button>
            </div>
          </div>
        </div>
        ) : manualTab === 'screens' ? (
          <div className="flex-1 overflow-y-auto p-4 space-y-3" data-testid="manual-screens-catalog">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  كتالوج شاشات النظام الكامل (39 شاشة)
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  تغطية شاملة لوظيفة كل شاشة والملف البرمجي والصلاحيات المرتبطة بها
                </p>
              </div>
              <div className="relative w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="ابحث في الـ 39 شاشة..."
                  className="w-full h-8 pr-8 pl-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>
            </div>
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full md:table-fixed text-right border-collapse text-[11px]">
                <thead className="bg-slate-100 dark:bg-slate-800">
                  <tr>
                    <th className="p-2 border-b border-slate-200 dark:border-slate-700 w-9">#</th>
                    <th className="p-2 border-b border-slate-200 dark:border-slate-700 w-[13%]">القسم</th>
                    <th className="p-2 border-b border-slate-200 dark:border-slate-700 w-[19%]">اسم الشاشة</th>
                    <th className="p-2 border-b border-slate-200 dark:border-slate-700 w-[17%]">الوحدة / الملف</th>
                    <th className="p-2 border-b border-slate-200 dark:border-slate-700 w-[33%]">الغرض والأثر المحاسبي</th>
                    <th className="p-2 border-b border-slate-200 dark:border-slate-700 w-[14%]">الصلاحيات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredScreens.map((sc) => (
                    <tr key={sc.num} className="hover:bg-sky-50/40 dark:hover:bg-slate-800/40 align-top">
                      <td className="p-2 font-mono font-bold text-[#1b59a3]">{sc.num}</td>
                      <td className="p-2 font-semibold text-slate-600 dark:text-slate-300 break-words">{sc.category}</td>
                      <td className="p-2 font-bold text-slate-900 dark:text-slate-100 break-words">{sc.name}</td>
                      <td className="p-2 font-mono text-[10.5px] text-slate-600 dark:text-slate-400 break-all">{sc.moduleRef}</td>
                      <td className="p-2 text-slate-700 dark:text-slate-300 leading-relaxed break-words">{sc.purpose}</td>
                      <td className="p-2 font-mono text-[10.5px] text-emerald-700 dark:text-emerald-300 break-words">{sc.permissions}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-4 space-y-3" data-testid="manual-constants-appendix">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  ملحق ثوابت النظام والأمان والتشفير والمزامنة
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  القيم المرجعية الثابتة في المحرك المحاسبي وSQLCipher وملفات .alkbackup
                </p>
              </div>
              <div className="relative w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="ابحث في الثوابت..."
                  className="w-full h-8 pr-8 pl-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>
            </div>
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full md:table-fixed text-right border-collapse text-[11px]">
                <thead className="bg-slate-100 dark:bg-slate-800">
                  <tr>
                    <th className="p-2 border-b border-slate-200 dark:border-slate-700 w-[12%]">الفئة</th>
                    <th className="p-2 border-b border-slate-200 dark:border-slate-700 w-[21%]">الثابت / القاعدة</th>
                    <th className="p-2 border-b border-slate-200 dark:border-slate-700 w-[23%]">القيمة المعتمدة</th>
                    <th className="p-2 border-b border-slate-200 dark:border-slate-700 w-[17%]">الملف المرجعي</th>
                    <th className="p-2 border-b border-slate-200 dark:border-slate-700 w-[27%]">الوصف الهندسي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredConstants.map((cst) => (
                    <tr key={cst.name} className="hover:bg-sky-50/40 dark:hover:bg-slate-800/40 align-top">
                      <td className="p-2 font-semibold text-slate-600 dark:text-slate-300 break-words">{cst.group}</td>
                      <td className="p-2 font-mono font-bold text-[#1b59a3] dark:text-sky-300 break-words">{cst.name}</td>
                      <td className="p-2 font-mono text-[10.5px] text-emerald-700 dark:text-emerald-300 break-all">{cst.value}</td>
                      <td className="p-2 font-mono text-[10.5px] text-slate-500 break-all">{cst.ref}</td>
                      <td className="p-2 text-slate-700 dark:text-slate-300 leading-relaxed break-words">{cst.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
