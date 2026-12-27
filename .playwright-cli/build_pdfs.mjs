import fs from 'node:fs';
import path from 'node:path';

const logoPath = path.resolve('Al-Kahlani ahmed/assets/alkahlani_logo.jpg');
const logoDataUri = 'data:image/jpeg;base64,' + fs.readFileSync(logoPath).toString('base64');

function imgUri(dir, file) {
  const full = path.join(dir, file);
  if (!fs.existsSync(full)) return '';
  return 'data:image/png;base64,' + fs.readFileSync(full).toString('base64');
}

const commonCss = `
  @page {
    size: A4 portrait;
    margin: 14mm 12mm 16mm 12mm;
    @bottom-left {
      content: "صفحة " counter(page) " من " counter(pages);
      font-family: "Noto Sans Arabic", sans-serif;
      font-size: 8.5pt;
      color: #64748b;
    }
    @bottom-right {
      content: "الكحلاني الزراعي للمحاسبة — الدليل الرسمي";
      font-family: "Noto Sans Arabic", sans-serif;
      font-size: 8.5pt;
      color: #64748b;
    }
  }
  @page :first {
    margin: 0;
    @bottom-left { content: none; }
    @bottom-right { content: none; }
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    direction: rtl;
    font-family: "Noto Sans Arabic", "DejaVu Sans", sans-serif;
    color: #0f172a;
    background: #ffffff;
    font-size: 9.8pt;
    line-height: 1.65;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  h1, h2, h3, h4, .heading {
    font-family: "Noto Kufi Arabic", "Noto Sans Arabic", sans-serif;
    margin: 0;
  }

  /* Cover */
  .cover {
    width: 210mm;
    height: 297mm;
    position: relative;
    background: linear-gradient(155deg, #071b34 0%, #0f3b6f 52%, #0a5c4b 100%);
    color: #ffffff;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 20mm 18mm 18mm 18mm;
    page-break-after: always;
    overflow: hidden;
  }
  .cover::before {
    content: "";
    position: absolute;
    top: -60mm;
    left: -60mm;
    width: 170mm;
    height: 170mm;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(16,185,129,0.22) 0%, rgba(16,185,129,0) 70%);
  }
  .cover::after {
    content: "";
    position: absolute;
    bottom: -45mm;
    right: -45mm;
    width: 145mm;
    height: 145mm;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(251,191,36,0.16) 0%, rgba(251,191,36,0) 70%);
  }
  .cover-top, .cover-mid, .cover-bottom { position: relative; z-index: 2; }
  .cover-brand {
    display: flex;
    align-items: center;
    gap: 14px;
    border-bottom: 1px solid rgba(255,255,255,0.2);
    padding-bottom: 14px;
  }
  .cover-logo {
    width: 74px;
    height: 74px;
    border-radius: 16px;
    object-fit: cover;
    border: 2.5px solid rgba(255,255,255,0.85);
    background: #ffffff;
    box-shadow: 0 10px 30px rgba(0,0,0,0.35);
  }
  .cover-badge {
    display: inline-block;
    padding: 4px 12px;
    border-radius: 999px;
    background: rgba(16,185,129,0.22);
    border: 1px solid rgba(110,231,183,0.55);
    color: #a7f3d0;
    font-size: 9pt;
    font-weight: 700;
    margin-bottom: 14px;
  }
  .cover-title {
    font-size: 30pt;
    line-height: 1.35;
    font-weight: 800;
    margin-bottom: 12px;
  }
  .cover-sub {
    font-size: 13pt;
    color: rgba(241,245,249,0.92);
    max-width: 92%;
    line-height: 1.75;
    margin-bottom: 24px;
  }
  .cover-stats {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 12px;
    margin-top: 10px;
  }
  .cover-stat {
    background: rgba(255,255,255,0.1);
    border: 1px solid rgba(255,255,255,0.2);
    border-radius: 12px;
    padding: 12px 14px;
  }
  .cover-stat-num {
    font-family: "Noto Kufi Arabic", sans-serif;
    font-size: 16pt;
    font-weight: 800;
    color: #fcd34d;
  }
  .cover-stat-lbl {
    font-size: 8.5pt;
    color: #e2e8f0;
  }
  .cover-bottom {
    border-top: 1px solid rgba(255,255,255,0.2);
    padding-top: 12px;
    display: flex;
    justify-content: space-between;
    font-size: 9pt;
    color: #cbd5e1;
  }

  /* Page sections */
  .page-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-bottom: 2px solid #0f3b6f;
    padding-bottom: 6px;
    margin-bottom: 12px;
  }
  .page-header-brand {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .page-header-brand img {
    width: 24px;
    height: 24px;
    border-radius: 6px;
    object-fit: cover;
  }
  .page-header-brand span {
    font-family: "Noto Kufi Arabic", sans-serif;
    font-size: 9pt;
    font-weight: 700;
    color: #0f3b6f;
  }
  .page-header-tag {
    font-size: 8pt;
    font-weight: 700;
    color: #0a5c4b;
    background: #ecfdf5;
    border: 1px solid #a7f3d0;
    padding: 2px 9px;
    border-radius: 999px;
  }

  .toc-title {
    font-size: 18pt;
    color: #0f3b6f;
    margin-bottom: 10px;
    border-right: 5px solid #0a5c4b;
    padding-right: 10px;
  }
  .toc-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px 14px;
    margin-top: 10px;
  }
  .toc-item {
    border: 1px solid #e2e8f0;
    background: #f8fafc;
    border-radius: 10px;
    padding: 9px 12px;
    display: flex;
    align-items: flex-start;
    gap: 10px;
  }
  .toc-num {
    width: 26px;
    height: 26px;
    border-radius: 8px;
    background: #0f3b6f;
    color: #ffffff;
    font-family: "Noto Kufi Arabic", sans-serif;
    font-weight: 700;
    font-size: 9.5pt;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .toc-item h4 { font-size: 9.5pt; color: #0f172a; margin-bottom: 2px; }
  .toc-item p { font-size: 8pt; color: #475569; margin: 0; line-height: 1.45; }

  .summary-box {
    margin-top: 14px;
    background: linear-gradient(135deg, #f0f9ff 0%, #ecfdf5 100%);
    border: 1px solid #bae6fd;
    border-right: 4px solid #0f3b6f;
    border-radius: 10px;
    padding: 12px 14px;
  }
  .summary-box h3 { font-size: 11pt; color: #0f3b6f; margin-bottom: 6px; }
  .summary-box ul { margin: 0; padding-right: 18px; }
  .summary-box li { font-size: 8.8pt; margin-bottom: 3px; color: #1e293b; }

  .chapter-break { page-break-before: always; }
  .chapter-banner {
    background: linear-gradient(125deg, #0f3b6f 0%, #0a5c4b 100%);
    color: #ffffff;
    border-radius: 12px;
    padding: 11px 16px;
    margin-bottom: 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .chapter-banner .ch-label {
    font-size: 8pt;
    color: #a7f3d0;
    font-weight: 700;
  }
  .chapter-banner h2 {
    font-size: 13.5pt;
    font-weight: 800;
    margin-top: 1px;
  }
  .chapter-banner .ch-num {
    font-family: "Noto Kufi Arabic", sans-serif;
    font-size: 20pt;
    font-weight: 800;
    color: rgba(255,255,255,0.3);
  }

  .screen-card {
    border: 1px solid #dbe4ef;
    border-radius: 12px;
    overflow: hidden;
    background: #ffffff;
    margin-bottom: 13px;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .screen-head {
    background: #f1f5f9;
    border-bottom: 1px solid #dbe4ef;
    padding: 7px 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .screen-head h3 {
    font-size: 10.5pt;
    color: #0f3b6f;
    font-weight: 700;
  }
  .screen-head .pill {
    font-size: 7.5pt;
    font-weight: 700;
    background: #0f3b6f;
    color: #ffffff;
    border-radius: 999px;
    padding: 2px 8px;
  }
  .screen-shot-wrap {
    background: #eef2f7;
    padding: 8px;
    border-bottom: 1px solid #e2e8f0;
    text-align: center;
  }
  .screen-shot-wrap img {
    width: 100%;
    height: auto;
    max-height: 98mm;
    object-fit: contain;
    border-radius: 6px;
    border: 1px solid #cbd5e1;
    background: #ffffff;
    display: block;
    margin: 0 auto;
  }
  .screen-body {
    padding: 9px 12px;
  }
  .screen-desc {
    margin: 0 0 6px 0;
    font-size: 9pt;
    color: #334155;
  }
  .steps-list {
    margin: 0;
    padding-right: 18px;
    font-size: 8.6pt;
    color: #0f172a;
  }
  .steps-list li { margin-bottom: 2.5px; }
  .tip-box {
    margin-top: 6px;
    background: #fffbeb;
    border: 1px solid #fde68a;
    border-right: 3px solid #d97706;
    border-radius: 7px;
    padding: 5px 9px;
    font-size: 8.2pt;
    color: #78350f;
  }
  .note-green {
    margin-top: 6px;
    background: #ecfdf5;
    border: 1px solid #a7f3d0;
    border-right: 3px solid #059669;
    border-radius: 7px;
    padding: 5px 9px;
    font-size: 8.2pt;
    color: #064e3b;
  }

  /* Mobile side-by-side cards */
  .mobile-card {
    border: 1px solid #dbe4ef;
    border-radius: 12px;
    overflow: hidden;
    background: #ffffff;
    margin-bottom: 11px;
    page-break-inside: avoid;
    break-inside: avoid;
    display: grid;
    grid-template-columns: 56mm 1fr;
    align-items: stretch;
  }
  .mobile-card-img {
    background: linear-gradient(160deg, #0f172a 0%, #1e293b 100%);
    padding: 8px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .phone-frame {
    border-radius: 14px;
    overflow: hidden;
    border: 2.5px solid #475569;
    background: #ffffff;
    box-shadow: 0 6px 18px rgba(0,0,0,0.4);
    width: 100%;
  }
  .phone-frame img {
    width: 100%;
    height: auto;
    display: block;
    max-height: 120mm;
    object-fit: contain;
    object-position: top;
  }
  .mobile-card-info {
    padding: 10px 13px;
    display: flex;
    flex-direction: column;
    justify-content: center;
  }
  .mobile-card-info .m-badge {
    display: inline-block;
    width: fit-content;
    font-size: 7.5pt;
    font-weight: 700;
    color: #0a5c4b;
    background: #ecfdf5;
    border: 1px solid #a7f3d0;
    padding: 1.5px 8px;
    border-radius: 999px;
    margin-bottom: 5px;
  }
  .mobile-card-info h3 {
    font-size: 11pt;
    color: #0f3b6f;
    margin-bottom: 5px;
  }
  .ref-table {
    width: 100%;
    border-collapse: collapse;
    margin-top: 8px;
    font-size: 8.4pt;
  }
  .ref-table th {
    background: #0f3b6f;
    color: #ffffff;
    padding: 6px 8px;
    text-align: right;
    font-family: "Noto Kufi Arabic", sans-serif;
  }
  .ref-table td {
    border: 1px solid #cbd5e1;
    padding: 5px 8px;
    color: #1e293b;
  }
  .ref-table tr:nth-child(even) td { background: #f8fafc; }
`;

function renderDesktopCard(dir, s) {
  const src = imgUri(dir, s.file);
  return `
  <div class="screen-card">
    <div class="screen-head">
      <h3>${s.title}</h3>
      <span class="pill">${s.tag}</span>
    </div>
    ${src ? `<div class="screen-shot-wrap"><img src="${src}" alt="${s.title}" /></div>` : ''}
    <div class="screen-body">
      <p class="screen-desc">${s.desc}</p>
      <ol class="steps-list">${s.steps.map(st => `<li>${st}</li>`).join('')}</ol>
      ${s.tip ? `<div class="${s.tipKind === 'green' ? 'note-green' : 'tip-box'}"><strong>${s.tipKind === 'green' ? 'معلومة معتمدة:' : 'تنبيه مهم:'}</strong> ${s.tip}</div>` : ''}
    </div>
  </div>`;
}

function renderMobileCard(dir, s) {
  const src = imgUri(dir, s.file);
  return `
  <div class="mobile-card">
    <div class="mobile-card-img">
      <div class="phone-frame">${src ? `<img src="${src}" alt="${s.title}" />` : ''}</div>
    </div>
    <div class="mobile-card-info">
      <span class="m-badge">${s.tag}</span>
      <h3>${s.title}</h3>
      <p class="screen-desc">${s.desc}</p>
      <ol class="steps-list">${s.steps.map(st => `<li>${st}</li>`).join('')}</ol>
      ${s.tip ? `<div class="${s.tipKind === 'green' ? 'note-green' : 'tip-box'}"><strong>${s.tipKind === 'green' ? 'ميزة جديدة:' : 'نصيحة سريعة:'}</strong> ${s.tip}</div>` : ''}
    </div>
  </div>`;
}

function buildDesktopHtml() {
  const dir = '.playwright-cli/manual_desktop';
  const chapters = [
    {
      num: '01',
      title: 'الدخول والواجهة الرئيسية والقائمة الموحدة',
      sub: 'بداية الاستخدام اليومي، تخصيص وتثبيت الأقسام، والوصول السريع',
      screens: [
        {
          file: '01_login.png',
          title: '1. شاشة تسجيل الدخول والتأمين',
          tag: 'الحماية والدخول',
          desc: 'تتيح الدخول الآمن لكل مستخدم باسم المستخدم وكلمة المرور الخاصة به مع عزل كامل لبيانات كل مشترك وفروعه.',
          steps: [
            'أدخل اسم المستخدم وكلمة المرور المعتمدَين من مدير النظام.',
            'يدعم النظام العمل دون إنترنت مع تشفير محلي لقاعدة البيانات.',
            'عند أول تشغيل يتم توجيهك لإعداد قاعدة البيانات وتحديد حساب المدير الرئيسي.',
          ],
          tip: 'كلمات المرور مشفرة ولا تُحفظ كنص صريح؛ ويمكن للمدير إدارة الصلاحيات والفروع من قسم المستخدمين.',
          tipKind: 'green',
        },
        {
          file: '02_dashboard.png',
          title: '2. لوحة التحكم الرئيسية (سطح المكتب)',
          tag: 'الشاشة الرئيسية',
          desc: 'مركز قيادة يعرض الأقسام المثبّتة بالترتيب الذي يحدده المستخدم أو المدير، مع مؤشرات الصناديق والعمليات اليومية.',
          steps: [
            'استخدم الشريط العلوي للتنقل بين التبويبات أو فتح زر «القائمة الرئيسية» في الأعلى.',
            'بدّل نطاق الفرع من الأعلى بين «قاعدة موحدة — جميع الفروع» أو فرع محدد.',
            'اضغط زر «تثبيت / تخصيص» لتعديل ترتيب البطاقات والأزرار السريعة مباشرة.',
          ],
          tip: 'أي قسم لا يملك المستخدم صلاحية الوصول إليه يُخفى تلقائياً في الحاسوب والهاتف معاً.',
          tipKind: 'green',
        },
        {
          file: '02b_quick_menu.png',
          title: '3. القائمة السريعة للوصول الفوري',
          tag: 'تنقل سريع',
          desc: 'نافذة منبثقة فورية تجمع أهم حسابات النشاط والدليل المحاسبي في تبويبين واضحين مع بحث مباشر.',
          steps: [
            'افتحها في أي وقت عبر زر «القائمة السريعة» البرتقالي في الشريط العلوي.',
            'بدّل بين تبويب «حسابات النشاط» وتبويب «الدليل المحاسبي».',
            'استخدم مربع البحث لتصفية الاختصارات والانتقال بنقرة واحدة.',
          ],
        },
        {
          file: '03_main_menu_drawer.png',
          title: '4. القائمة الرئيسية الموحّدة في الأعلى',
          tag: 'كل الأقسام',
          desc: 'درج جانبي منظم يجمع جميع أقسام النظام (المبيعات، المشتريات، المالية، المخازن، التقارير، والإعدادات) مع بحث سريع.',
          steps: [
            'انقر زر «القائمة الرئيسية» الظاهر في أعلى الشاشة.',
            'ابحث باسم أي شاشة للوصول الفوري إليها دون مغادرة عملك.',
            'تُحترم صلاحيات كل دور تلقائياً لإظهار الأقسام المسموحة فقط.',
          ],
        },
        {
          file: '04_dashboard_customize.png',
          title: '5. التخصيص الفوري للأقسام والأزرار داخل الرئيسية',
          tag: 'تخصيص مباشر',
          desc: 'تتيح إعادة ترتيب الأقسام المثبتة وإظهار أو إخفاء البطاقات وإضافة أزرار اختصار سريعة مباشرة من لوحة التحكم.',
          steps: [
            'اضغط «تثبيت / تخصيص» من أعلى شبكة الأقسام.',
            'استخدم أسهم الترتيب لتحريك كل قسم أو إضافته/إزالته فوراً.',
            'لإدارة متقدمة حسب كل مستخدم أو دور، انتقل إلى: الإعدادات ← تثبيت وترتيب الرئيسية.',
          ],
          tip: 'التعديلات تُحفظ تلقائياً وتتزامن بين الحاسوب والهاتف لنفس المستخدم.',
          tipKind: 'green',
        },
      ],
    },
    {
      num: '02',
      title: 'المبيعات والمشتريات وعروض الأسعار والمردودات',
      sub: 'إصدار الفواتير بالترقيم المؤسسي الموحّد مع رمز الفرع وإعادة الترتيب عند الحذف',
      screens: [
        {
          file: '05_sales.png',
          title: '6. فواتير المبيعات (نقدي وآجل)',
          tag: 'المبيعات',
          desc: 'شاشة متكاملة لإصدار فواتير البيع وتعديلها وطباعتها مع دعم الوحدات المتعددة، الأسعار، الخصومات، والمجموعات الخاصة.',
          steps: [
            'حدد العميل، المخزن، وطريقة الدفع (نقدي أو آجل)، وتُختار الصناديق المرتبطة تلقائياً.',
            'أضف الأصناف مع اختيار الوحدة المناسبة والكمية والسعر والخصم.',
            'عند الحفظ يُولّد رقم موحّد على مستوى المؤسسة متضمناً رمز الفرع وتُرحَّل القيود والمخزون فوراً.',
          ],
          tip: 'عند حذف أي فاتورة يتم إعادة ترتيب الأرقام التسلسلية تلقائياً لمنع الفجوات الرقمية (وفق إعدادات الترقيم الذكي).',
          tipKind: 'green',
        },
        {
          file: '06_purchases.png',
          title: '7. فواتير المشتريات',
          tag: 'المشتريات',
          desc: 'تسجيل فواتير الشراء من الموردين وتحديث أرصدة المخازن والتكلفة المرجّحة وذمم الموردين آلياً.',
          steps: [
            'اختر المورد والمخزن المستلم وطريقة السداد.',
            'أدخل بنود المشتريات مع الأسعار والكميات والخصومات.',
            'احفظ الفاتورة لزيادة رصيد المخزون وإثبات القيد المحاسبي تلقائياً.',
          ],
        },
        {
          file: '07_sales_return.png',
          title: '8. مردودات المبيعات',
          tag: 'مرتجع بيع',
          desc: 'إرجاع أصناف مباعة من عميل مع عكس القيد المالي وإعادة الكمية إلى المخزن تلقائياً.',
          steps: [
            'حدد العميل والمخزن والأصناف المُرتجعة وكمياتها.',
            'راجع صافي المرتجع وأثره على رصيد العميل أو الصندوق.',
            'اعتمد الحفظ لتسوية الحساب وإصدار سند/إشعار مرتجع.',
          ],
        },
        {
          file: '08_purchases_return.png',
          title: '9. مردودات المشتريات',
          tag: 'مرتجع شراء',
          desc: 'إرجاع بضاعة إلى المورد وخصم قيمتها من ذمة المورد ورصيد المخزن بدقة.',
          steps: [
            'اختر المورد والمخزن والأصناف المراد إرجاعها.',
            'حدد الكمية والسعر وتأكد من صحة القيمة الإجمالية.',
            'احفظ لتعديل رصيد المخزن وذمة المورد تلقائياً.',
          ],
        },
        {
          file: '09_quotes.png',
          title: '10. عروض الأسعار وطلبات الحجز',
          tag: 'عروض الأسعار',
          desc: 'إنشاء عروض أسعار للعملاء دون التأثير على المخزون أو الذمم، مع إمكانية تحويل العرض إلى فاتورة مبيعات لاحقاً.',
          steps: [
            'أدخل بيانات العميل وتاريخ صلاحية العرض والبنود المقترحة.',
            'اطبع العرض أو شاركه مع العميل للموافقة.',
            'حوّل العرض المعتمد إلى فاتورة بيع بضغطة واحدة.',
          ],
        },
      ],
    },
    {
      num: '03',
      title: 'السندات المالية والعملاء والموردون واستيراد Excel',
      sub: 'الحساب المقابل الذكي، المطابقة بالاسم فقط مع تطبيع NFKC، وتحميل نموذج Excel',
      screens: [
        {
          file: '10_vouchers.png',
          title: '11. السندات المالية (القبض والصرف والمصاريف)',
          tag: 'السندات',
          desc: 'إصدار سندات قبض العملاء، صرف الموردين، المصروفات العامة، والرواتب مع اختيار تلقائي دقيق للحساب المقابل.',
          steps: [
            'حدد نوع السند (قبض عميل / صرف مورد / مصروف عام / راتب).',
            'يرتبط الحساب المقابل تلقائياً بحساب العملاء المدينون في سند القبض أو الموردين الدائنون في سند الصرف.',
            'اختر الصندوق والمبلغ والتاريخ ثم احفظ ليُرحّل القيد المحاسبي فوراً.',
          ],
        },
        {
          file: '11_parties.png',
          title: '12. العملاء والموردون والمجموعات',
          tag: 'الأطراف',
          desc: 'دليل متكامل للعملاء والموردين مع عرض المجموعات منفصلة، كشوفات الحساب، الأرصدة الافتتاحية، وحدود الائتمان.',
          steps: [
            'تنقّل بين تبويبات «العملاء»، «الموردون»، «المناطق»، «المجموعات»، و«التقارير».',
            'اضغط «كشف حساب عميل» لعرض الحركة التفصيلية والرصيد التراكمي.',
            'استخدم أزرار الهاتف/واتساب/التعديل/الحذف المباشرة من كل صف.',
          ],
        },
        {
          file: '12_excel_import.png',
          title: '13. استيراد العملاء والأرصدة الافتتاحية من Excel',
          tag: 'محدّث جذرياً',
          desc: 'يدعم ملفات xlsx وxls وcsv محلياً 100% دون إنترنت، مع قواعد ذكية لمنع التكرار بالاسم فقط وتطبيع عربي كامل (NFKC).',
          steps: [
            'اضغط «تحميل نموذج جاهز» لتنزيل ملف Excel منسق بالأعمدة العربية المعتمدة (يعمل على الحاسوب والأندرويد مباشرة عبر مجلد التنزيلات).',
            'اضغط «اختيار ملف Excel» لمعاينة الصفوف قبل الحفظ.',
            'يُرفض التكرار فقط عند تطابق الاسم الكامل بعد تطبيع الحروف العربية وإزالة التشكيل وأشكال العرض غير المرئية.',
            'إذا اشترك عميلان مختلفان بنفس رقم الهاتف يظهر تحذير قابل للتجاوز دون رفض، وإذا تصادم الكود يُولّد كود جديد تلقائياً (تلقائي*).',
            'يمكنك استبعاد أو تضمين أي صف يدوياً قبل الضغط على «تأكيد الاستيراد».',
          ],
          tip: 'تُدرج أرصدة العملاء المستوردة من Excel كأرصدة افتتاحية نظامية مع إنشاء المجموعات والمناطق غير المسجلة تلقائياً.',
          tipKind: 'green',
        },
        {
          file: '13_regions.png',
          title: '14. إدارة المناطق والخطوط الزراعية',
          tag: 'المناطق',
          desc: 'تقسيم العملاء جغرافياً إلى مناطق وخطوط توزيع لتسهيل التحصيل والمتابعة وتقارير المبيعات حسب المنطقة.',
          steps: [
            'أضف كل منطقة باسمها ورمزها والفرع التابع لها والمشرف.',
            'اربط العملاء بالمناطق ليظهر توزيع الديون والمبيعات لكل خط.',
            'استعرض تقارير العملاء لكل منطقة وصدّرها أو اطبعها.',
          ],
        },
        {
          file: '14_customer_map.png',
          title: '15. خريطة العملاء والمزارع والفروع (قمر صناعي فقط)',
          tag: 'قمر صناعي فقط',
          desc: 'خريطة تفاعلية تعتمد حصرياً على صور القمر الصناعي لعرض مواقع العملاء المتأخرين والمنتظمين والفروع بدقة عالية.',
          steps: [
            'استخدم أزرار اختصار المدن والمناطق للتكبير الفوري فوق كل محافظة.',
            'ابحث عن أي عميل أو موقع لتثبيت دبوسه أو تعديل إحداثياته عبر GPS.',
            'تظهر مواقع العملاء المتأخرين باللون الأحمر مع إجمالي ذمم المواقع المثبتة وزر طباعة الخريطة.',
          ],
          tip: 'يمكنك إظهار أو إخفاء أسماء المدن والطرق مع بقاء العرض بصور القمر الصناعي المعتمدة فقط.',
          tipKind: 'green',
        },
      ],
    },
    {
      num: '04',
      title: 'المخازن والأصناف والتحويلات بين الفروع',
      sub: 'إدارة المخزون متعدد الوحدات وحساب جاري الفروع البيني المستقل (1119)',
      screens: [
        {
          file: '15_warehouses.png',
          title: '16. المخازن والتوريد والجرد',
          tag: 'المخازن',
          desc: 'متابعة أرصدة المخازن لكل فرع، السندات المخزنية (إدخال/صرف)، وعمليات الجرد الفعلي وتسوية الفروقات.',
          steps: [
            'اختر المخزن لمراجعة الأرصدة الحالية وقيمة المخزون.',
            'سجّل سندات التوريد أو الصرف المخزني واربطها بالمرجع والمستلم.',
            'نفّذ محاضر الجرد ومطابقة الكميات الفعلية مع النظامية.',
          ],
        },
        {
          file: '16_inventory.png',
          title: '17. الأصناف والوحدات والباركود',
          tag: 'الأصناف',
          desc: 'تعريف الأصناف بأسماء تجارية وعلمية، وحدات متعددة، أسعار تكلفة وبيع وحد أدنى للبيع، وحد إعادة الطلب وتاريخ الصلاحية.',
          steps: [
            'أضف الصنف وحدد الكود والوحدة الأساسية وأسعار الشراء والبيع.',
            'اضبط حد إعادة الطلب وتاريخ الانتهاء لتفعيل التنبيهات المبكرة.',
            'تظهر الكميات موزعة على كل مخزن مع إمكانية البحث والباركود.',
          ],
        },
        {
          file: '17_transfers.png',
          title: '18. التحويل بين الفروع وحساب جاري الفروع (1119)',
          tag: 'تحويلات بينية',
          desc: 'تحويل البضائع والنقدية بين الفروع مع تتبع الحالة (معلّق / في الطريق / مستلم) وفصل التحويلات النقدية البينية محاسبياً.',
          steps: [
            'حدد الفرع والمخزن المُرسل والفرع والمخزن المستلم والأصناف والكميات.',
            'يتابع الفرع المستلم الشحنة ويعتمد الاستلام لترحيل الرصيد النهائي.',
            'للتحويلات النقدية بين الفروع، يُرحَّل القيد تلقائياً عبر حساب «جاري الفروع وتحويلات نقدية بينية (1119)».',
          ],
          tip: 'تم فصل التحويلات النقدية البينية تماماً عن حساب البنك (1102) لضمان دقة كشف البنك وميزانية كل فرع.',
          tipKind: 'green',
        },
      ],
    },
    {
      num: '05',
      title: 'التعريفات والمالية والمحاسبة وشجرة الحسابات',
      sub: 'العملات، الحسابات الأب والفرعية، القوائم المالية، الحوالات والشيكات',
      screens: [
        {
          file: '18_definitions.png',
          title: '19. التعريفات والربط الأساسي',
          tag: 'التعريفات',
          desc: 'نقطة البداية لضبط الصناديق والمخازن والمجموعات الخاصة وأنواع المصاريف والربط الافتراضي لكل فرع.',
          steps: [
            'عرّف الصناديق النقدية لكل فرع ومخازنه الأساسية.',
            'اربط الحسابات المحاسبية الافتراضية لضمان ترحيل تلقائي سليم.',
            'اضبط المجموعات الخاصة وشروط الائتمان وفترة السماح لكل فئة.',
          ],
        },
        {
          file: '19_definitions_currencies.png',
          title: '20. تعريف العملات وأسعار الصرف',
          tag: 'متعدد العملات',
          desc: 'إدارة العملة المحلية والعملات الأجنبية (مثل السعودي والدولار) وأسعار الصرف المعتمدة في الفواتير والسندات والتقارير.',
          steps: [
            'أضف العملة برمزها واسمها وسعر الصرف مقابل العملة المحلية.',
            'حدّث أسعار الصرف عند الحاجة دون التأثير على الحركات التاريخية المثبتة.',
            'استخدم الفلتر حسب العملة داخل التقارير وحركة الصناديق.',
          ],
        },
        {
          file: '20_accounting.png',
          title: '21. المالية وشجرة الحسابات والأرصدة الافتتاحية',
          tag: 'دليل الحسابات',
          desc: 'شجرة حسابات متكاملة (الأصول، الخصوم، حقوق الملكية، الإيرادات، المصروفات) بتسلسل أب ← رئيسي ← فرعي وقيود اليومية.',
          steps: [
            'تصفّح الهيكل الهرمي للحسابات وتأكد من وجود الحسابات الأساسية المحمية مثل جاري الفروع (1119).',
            'أضف حسابات فرعية تحت الحساب الأب المناسب مع تحديد الفرع عند اللزوم.',
            'راجع القيود اليومية المرحّلة آلياً والأرصدة الافتتاحية وميزان المراجعة.',
          ],
          tip: 'النظام يحمي حسابات العملاء والموردين والصناديق والأصول الثابتة من التصفير عند إقفال الفترات المالية.',
          tipKind: 'green',
        },
        {
          file: '21_finance_hub.png',
          title: '22. الحوالات والعملات والشيكات والضريبة',
          tag: 'المركز المالي',
          desc: 'متابعة الحوالات الصادرة والواردة، الشيكات المؤجلة، تبديل العملات، والإقرارات الضريبية في لوحة موحدة.',
          steps: [
            'سجّل الحوالات أو الشيكات مع تاريخ الاستحقاق وحالة التحصيل.',
            'راقب فروق الصرف وحسابات الضرائب المرتبطة بالفواتير.',
          ],
        },
      ],
    },
    {
      num: '06',
      title: 'الموظفون والمتابعة والتنبيهات والرقابة والتقارير',
      sub: 'الحضور والرواتب، التنبيهات الذكية، التدقيق المشفّر، وتقرير حركة اليوم',
      screens: [
        {
          file: '22_operations_hub.png',
          title: '23. الموظفون والدوام والرواتب',
          tag: 'الموارد البشرية',
          desc: 'إدارة ملفات الموظفين، الحضور والانصراف، الإجازات، ومسيرات الرواتب وربطها بسندات الصرف.',
          steps: [
            'أضف الموظفين مع رواتبهم الأساسية والفرع التابعين له.',
            'سجّل الحضور والغياب والإجازات ثم اعتمد صرف الرواتب الشهرية.',
          ],
        },
        {
          file: '23_workspace_hub.png',
          title: '24. التذكيرات والملاحظات والشبكة التجارية',
          tag: 'مساحة العمل',
          desc: 'تنظيم الملاحظات الداخلية، تذكيرات المتابعة اليومية، وسجل جهات الاتصال والشركاء التجاريين.',
          steps: [
            'أنشئ تذكيرات بتاريخ استحقاق مرتبطة بمهام التحصيل أو التوريد.',
            'شارك التعاميم الداخلية عبر الشريط العلوي لجميع الفروع.',
          ],
        },
        {
          file: '24_alerts_center.png',
          title: '25. مركز التنبيهات والتحصيل والمتابعة',
          tag: 'التنبيهات',
          desc: 'يرصد تلقائياً العملاء المتأخرين، نواقص المخزون، الأصناف القريبة الانتهاء، والتحويلات المعلقة.',
          steps: [
            'راجع التنبيهات المصنفة حسب الأولوية والفرع.',
            'اتخذ إجراء التحصيل أو التواصل المباشر أو اعتماد التحويل من نفس الشاشة.',
          ],
        },
        {
          file: '25_audit_log.png',
          title: '26. سجل الرقابة والتدقيق المشفّر',
          tag: 'الأمان والرقابة',
          desc: 'سجل غير قابل للتلاعب يوثّق التعديلات والحذف ومحاولات الدخول الفاشلة وتجاوز الحدود وبصمات المدير.',
          steps: [
            'صفِّ السجل حسب النوع (التعديلات، الحذف، تجاوز الحدود، الدخول الفاشل، رقابة العملاء).',
            'تُحفظ سلسلة تحقق مشفّرة للتأكد من سلامة السجل وعدم التلاعب به.',
          ],
        },
        {
          file: '26_reports_today.png',
          title: '27. التقارير والكشوفات (حركة اليوم افتراضياً)',
          tag: '24 تقريراً',
          desc: 'يفتح مباشرة على «حركة اليوم» بتاريخ اليوم تلقائياً مع أزرار سريعة لباقي الفترات (أمس، آخر 7 أيام، هذا الشهر، الشهر الماضي، السنة).',
          steps: [
            'اختر تقريراً سريعاً من الأزرار العلوية (حركة اليوم، ميزان المراجعة، قائمة الدخل، الميزانية، كشف عميل، أعمار الديون، تقييم المخزون).',
            'صفِّ حسب الفرع، الفترة، العميل، نوع العملية، العملة، والمستخدم.',
            'صدّر إلى CSV أو اطبع مع تخصيص الأعمدة الظاهرة.',
          ],
        },
      ],
    },
    {
      num: '07',
      title: 'المزامنة والفروع والاشتراكات وإعدادات النظام',
      sub: 'المزامنة السحابية الفورية مع الفروع، العزل الكامل، ولوحة تثبيت وترتيب الرئيسية',
      screens: [
        {
          file: '27_sync_merge.png',
          title: '28. المزامنة السحابية والنسخ الاحتياطي',
          tag: 'مزامنة + Drive',
          desc: 'إدارة المزامنة السحابية الفورية بين الفروع، النسخ المشفّرة (.alkbackup)، والربط مع Google Drive.',
          steps: [
            'راقب حالة الاتصال وصندوق الانتظار (Outbox) وفعّل المزامنة التلقائية.',
            'عند اشتراك المشترك الرئيسي في المزامنة السحابية تُفعّل المزامنة مباشرة لجميع الفروع المرتبطة بمفتاحه.',
            'يمكنك أخذ نسخة احتياطية مشفّرة أو استعادتها بأمان تام مع عزل كامل لبيانات كل مشترك.',
          ],
        },
        {
          file: '28_admin.png',
          title: '29. إدارة الفروع والمستخدمين والصلاحيات',
          tag: 'الإدارة',
          desc: 'إنشاء الفروع ورموزها، إضافة المستخدمين، وتحديد صلاحيات كل دور بدقة (مدير، أمين فرع، محاسب، بائع).',
          steps: [
            'أنشئ الفرع برمزه (مثال: BR-01) ليُستخدم في الترقيم الموحّد وتقارير الفروع.',
            'أضف المستخدم وحدد دوره والفرع المصرّح له به ومجموعة الصلاحيات التفصيلية.',
          ],
        },
        {
          file: '29_subscriptions.png',
          title: '30. الباقات والاشتراكات والتفعيل',
          tag: 'الاشتراكات',
          desc: 'عرض باقتك الحالية والفترة التجريبية والتبديل بين وضع السحابة + Drive أو Drive فقط وإدارة التراخيص للمالك.',
          steps: [
            'تابع حالة الاشتراك وتاريخ الانتهاء وعدد الفروع والمستخدمين المسموحين.',
            'فعّل أو جدّد الاشتراك عبر التواصل المباشر مع المطور من داخل الواجهة.',
          ],
        },
        {
          file: '30_settings_invoices.png',
          title: '31. الإعدادات — الشعار والفواتير المعتمدة',
          tag: 'إعدادات 1/7',
          desc: 'رفع شعار المؤسسة، تعديل الاسم العربي والإنجليزي، الهواتف، الرقم الضريبي، العملة المحلية، وتذييل الفواتير المطبوعة.',
          steps: [
            'اضغط «تغيير الشعار» لاعتماد شعارك في الفواتير والتقارير والقائمة.',
            'حدّث بيانات المؤسسة وتُحفظ مباشرة في جميع الفواتير الجديدة.',
          ],
        },
        {
          file: '31_settings_numbering.png',
          title: '32. الإعدادات — الترقيم الذكي وإعادة الترتيب',
          tag: 'إعدادات 2/7',
          desc: 'ضبط آلية الترقيم الموحّد لكل المؤسسة مع رمز الفرع وبادئات الفواتير والسندات والقيود.',
          steps: [
            'اختر صيغة الترقيم الموحّد وأدخل البادئة المناسبة لكل مستند.',
            'فعّل خيار إعادة الترتيب التسلسلي التلقائي عند حذف أي فاتورة أو سند.',
          ],
        },
        {
          file: '32_settings_messaging.png',
          title: '33. الإعدادات — الرسائل النصية (SMS / واتساب)',
          tag: 'إعدادات 3/7',
          desc: 'تخصيص الإرسال التلقائي أو اليدوي لإشعارات فواتير البيع والآجل وسندات القبض والصرف للعملاء.',
          steps: [
            'اختر القناة الافتراضية (واتساب أو SMS) ووضع الإرسال.',
            'فعّل العمليات المطلوب إرسال رسائل لها تلقائياً.',
          ],
        },
        {
          file: '33_settings_alerts.png',
          title: '34. الإعدادات — جدولة تنبيهات المالك',
          tag: 'إعدادات 4/7',
          desc: 'التحكم بتوقيت وتكرار تنبيهات التحصيل والديون المتأخرة ومطابقة الصناديق المرسلة للمالك.',
          steps: [
            'حدد حدود التأخر والأيام والتقارير اليومية المطلوب التذكير بها.',
          ],
        },
        {
          file: '34_settings_items.png',
          title: '35. الإعدادات — الأصناف والتحويلات',
          tag: 'إعدادات 5/7',
          desc: 'ضبط خيارات التحقق من الكميات، الأسعار الدنيا، وسياسة التحويل والاستلام بين الفروع والمخازن.',
          steps: [
            'اختر القواعد المناسبة لتشغيل الأصناف والمخازن والتحويلات البينية.',
          ],
        },
        {
          file: '35_settings_dashboard_layout.png',
          title: '36. الإعدادات — تثبيت وترتيب الرئيسية حسب المستخدم/الدور',
          tag: 'ميزة جديدة · 6/7',
          desc: 'لوحة تحكم شاملة لتثبيت الأقسام والتبويبات وترتيبها لكل مستخدم أو دور، وتُطبَّق تلقائياً على الحاسوب والهاتف معاً.',
          steps: [
            'من قائمة «تخصيص لـ» اختر مستخدماً محدداً أو قالب دور كامل.',
            'استخدم أزرار الصعود والنزول أو «للأعلى» أو «إزالة» لترتيب الأقسام المثبّتة كما تشاء.',
            'أضف أزرار اختصار مخصّصة يمكن ربطها بقسم وتبويب فرعي مباشر.',
            'الأقسام التي لا يملك المستخدم صلاحية فتحها تُقفل تلقائياً ولا تظهر له.',
          ],
          tip: 'استخدم زر «استعادة الافتراضي» في أي وقت للرجوع للترتيب القياسي، وراجع معاينة الترتيب الفعلي أعلى اللوحة قبل المغادرة.',
          tipKind: 'green',
        },
        {
          file: '36_settings_display.png',
          title: '37. الإعدادات — الخطوط والواجهة والمظهر',
          tag: 'إعدادات 7/7',
          desc: 'توحيد الخطوط العربية، ضبط المظهر (فاتح / داكن)، وحجم العرض المناسب لشاشتك.',
          steps: [
            'بدّل بين الوضع الفاتح والداكن أو عدّل حجم الخط الموحّد.',
            'تُطبّق الإعدادات فوراً على جميع شاشات وتقارير النظام.',
          ],
        },
      ],
    },
  ];

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8" />
<style>${commonCss}</style>
</head>
<body>
  <section class="cover">
    <div class="cover-top">
      <div class="cover-brand">
        <img class="cover-logo" src="${logoDataUri}" alt="شعار الكحلاني" />
        <div>
          <h2 style="font-size:15pt;color:#fff;">مؤسسة الكحلاني الزراعية</h2>
          <div style="font-size:9.5pt;color:#cbd5e1;">Al-Kahlani Accounting ERP — نسخة سطح المكتب</div>
        </div>
      </div>
    </div>
    <div class="cover-mid">
      <div class="cover-badge">الدليل الرسمي الشامل والمحدّث · إصدار 2026</div>
      <h1 class="cover-title">دليل المستخدم الكامل<br/>لنظام الكحلاني المحاسبي</h1>
      <p class="cover-sub">مرجع بصري مفصّل يغطي جميع شاشات سطح المكتب (37 شاشة وتبويباً) بالصور الحقيقية من النظام، مع شرح قواعد الترقيم الموحّد، استيراد Excel الذكي، جاري الفروع (1119)، خريطة القمر الصناعي، وتثبيت وترتيب الأقسام.</p>
      <div class="cover-stats">
        <div class="cover-stat">
          <div class="cover-stat-num">37</div>
          <div class="cover-stat-lbl">شاشة وتبويب موثّق بالصور</div>
        </div>
        <div class="cover-stat">
          <div class="cover-stat-num">7</div>
          <div class="cover-stat-lbl">فصول عملية متدرّجة</div>
        </div>
        <div class="cover-stat">
          <div class="cover-stat-num">24+</div>
          <div class="cover-stat-lbl">تقرير وكشف مالي وإداري</div>
        </div>
      </div>
    </div>
    <div class="cover-bottom">
      <span>إصدار مستقل مخصّص لنسخة الحاسوب (Windows / Web)</span>
      <span>يوجد دليل منفصل مخصّص لنسخة الهاتف (Mobile Guide)</span>
    </div>
  </section>

  <section>
    <div class="page-header">
      <div class="page-header-brand">
        <img src="${logoDataUri}" alt="logo" />
        <span>دليل المستخدم — نسخة الحاسوب</span>
      </div>
      <span class="page-header-tag">فهرس المحتويات وأبرز التحديثات</span>
    </div>
    <h2 class="toc-title">محتويات الدليل</h2>
    <div class="toc-grid">
      ${chapters.map(ch => `
        <div class="toc-item">
          <div class="toc-num">${ch.num}</div>
          <div>
            <h4>${ch.title}</h4>
            <p>${ch.sub} (${ch.screens.length} شاشة)</p>
          </div>
        </div>
      `).join('')}
    </div>

    <div class="summary-box">
      <h3>أبرز التحسينات الموثّقة في هذا الإصدار</h3>
      <ul>
        <li><strong>تثبيت وترتيب الرئيسية لكل مستخدم/دور:</strong> تبويب مخصّص داخل الإعدادات يتحكم في الأقسام المثبتة والأزرار السريعة مع تطبيق نفس الترتيب على الحاسوب والهاتف واحترام الصلاحيات تلقائياً.</li>
        <li><strong>استيراد Excel الذكي وتحميل النموذج:</strong> منع التكرار بالاسم فقط بعد تطبيع عربي كامل (NFKC)، السماح بمشاركة الهاتف مع تحذير قابل للتجاوز، توليد كود تلقائي عند تصادم الأكواد، ودعم تنزيل ملف Excel داخل تطبيق الأندرويد مباشرة.</li>
        <li><strong>جاري الفروع وتحويلات نقدية بينية (1119):</strong> فصل كامل للتحويلات النقدية بين الفروع عن حساب البنك (1102) لضمان سلامة القوائم المالية.</li>
        <li><strong>الترقيم الموحّد مع رمز الفرع:</strong> تسلسل رقمي موحّد للفواتير والسندات والقيود مع إعادة الترتيب التلقائي عند الحذف.</li>
        <li><strong>خريطة القمر الصناعي فقط:</strong> عرض حصري بصور القمر الصناعي لتحديد مواقع العملاء والمزارع والفروع بدقة.</li>
        <li><strong>التقارير بحركة اليوم افتراضياً:</strong> يفتح قسم التقارير مباشرة على تاريخ اليوم مع أزرار سريعة لباقي الفترات.</li>
        <li><strong>مزامنة الفروع المباشرة:</strong> تفعيل المزامنة السحابية لجميع الفروع المرتبطة بمفتاح المشترك الرئيسي فوراً دون تأخير.</li>
      </ul>
    </div>

    <table class="ref-table">
      <thead>
        <tr><th>المستند / القسم</th><th>الحساب المحاسبي المقابل التلقائي</th><th>ملاحظة</th></tr>
      </thead>
      <tbody>
        <tr><td>سند قبض عميل</td><td>العملاء المدينون (1103)</td><td>يُختار تلقائياً مع ربط اسم العميل والفرع</td></tr>
        <tr><td>سند صرف مورد</td><td>الموردون الدائنون (2101)</td><td>يُخصم من رصيد الصندوق وذمة المورد</td></tr>
        <tr><td>تحويل نقدي بين الفروع</td><td>جاري الفروع وتحويلات بينية (1119)</td><td>منفصل تماماً عن حساب البنك (1102)</td></tr>
        <tr><td>استيراد عملاء Excel</td><td>أرصدة افتتاحية نظامية</td><td>لا يمس الفواتير التاريخية ويُنشئ المجموعات تلقائياً</td></tr>
      </tbody>
    </table>
  </section>

  ${chapters.map(ch => `
    <section class="chapter-break">
      <div class="page-header">
        <div class="page-header-brand">
          <img src="${logoDataUri}" alt="logo" />
          <span>نظام الكحلاني المحاسبي — نسخة سطح المكتب</span>
        </div>
        <span class="page-header-tag">الفصل ${ch.num}</span>
      </div>
      <div class="chapter-banner">
        <div>
          <div class="ch-label">الفصل ${ch.num} · ${ch.screens.length} شاشة موثّقة</div>
          <h2>${ch.title}</h2>
        </div>
        <div class="ch-num">${ch.num}</div>
      </div>
      ${ch.screens.map(s => renderDesktopCard(dir, s)).join('')}
    </section>
  `).join('')}
</body>
</html>`;
}

function buildMobileHtml() {
  const dir = '.playwright-cli/manual_mobile';
  const chapters = [
    {
      num: '01',
      title: 'البداية والتنقل وتثبيت الأقسام على الهاتف',
      sub: 'الدخول، الشاشة الرئيسية المخصّصة للهاتف، شريط التبويبات السفلي، والقائمة الكاملة',
      screens: [
        {
          file: '01_mobile_login.png',
          title: '1. تسجيل الدخول عبر الهاتف',
          tag: 'البداية الآمنة',
          desc: 'واجهة عربية مريحة بقياس الهاتف تتيح الدخول الفوري بحسابك والعمل سواء عبر الإنترنت أو دون اتصال (أوفلاين).',
          steps: [
            'أدخل اسم المستخدم وكلمة المرور المخصّصَين لك.',
            'يدعم التطبيق حفظ الجلسة والتشفير المحلي الكامل على جهاز الأندرويد.',
          ],
          tip: 'في حال انقطاع الإنترنت تستمر جميع عمليات البيع والسندات بالحفظ محلياً ثم تتزامن تلقائياً فور عودة الشبكة.',
          tipKind: 'green',
        },
        {
          file: '02_mobile_dashboard.png',
          title: '2. الرئيسية على الهاتف ومؤشرات اليوم',
          tag: 'الرئيسية',
          desc: 'تعرض أهم أربعة أرقام (مبيعات اليوم، إجمالي الصناديق، ذمم العملاء، والتنبيهات) ثم الأقسام المثبّتة بالترتيب المعتمد لك.',
          steps: [
            'الشريط العلوي يضم أيقونة القائمة السريعة، البحث، مبدّل الفرع، التنبيهات، والمظهر الفاتح/الداكن.',
            'الشريط السفلي ثابت للوصول السريع إلى: الرئيسية، مبيعات، سندات، عملاء، القائمة.',
            'تُعرض أرصدة الصناديق وأحدث الفواتير أسفل الأقسام المثبتة مباشرة.',
          ],
        },
        {
          file: '02b_mobile_quick_menu.png',
          title: '3. القائمة السريعة على الهاتف',
          tag: 'اختصارات فورية',
          desc: 'اضغط أيقونة البرق أعلى الشاشة لفتح نافذة الاختصارات اليومية وتصفية الحسابات بالبحث الفوري.',
          steps: [
            'بدّل بين «حسابات النشاط» و«الدليل المحاسبي».',
            'ابحث عن أي عملية واضغط للانتقال مباشرة.',
          ],
        },
        {
          file: '03_mobile_pin_panel.png',
          title: '4. تثبيت وترتيب الأقسام مباشرة من الهاتف',
          tag: 'ميزة جديدة',
          desc: 'يتيح لك زر «تثبيت أقسام» التحكم في الأقسام الظاهرة وترتيبها بأزرار الأسهم أو الإزالة أو الإضافة الفورية.',
          steps: [
            'اضغط «تثبيت أقسام» بجوار عنوان الأقسام المثبتة.',
            'استخدم سهمي ↑ و ↓ لإعادة ترتيب كل قسم أو زر × لإزالته.',
            'اضغط على أي قسم أسفل اللوحة لتثبيته فوراً، وتُحفظ التعديلات على الحاسوب أيضاً.',
          ],
          tip: 'الأقسام غير المصرّح بها لصلاحيات حسابك لا تظهر لك في القائمة تلقائياً.',
          tipKind: 'green',
        },
        {
          file: '04_mobile_menu_sheet.png',
          title: '5. قائمة «جميع الأقسام» السفلية',
          tag: 'تنقل كامل',
          desc: 'انقر تبويب «القائمة» في الشريط السفلي لفتح بطاقة سفلية تضم جميع شاشات النظام مقسمة في مجموعات مع بحث فوري.',
          steps: [
            'اكتب اسم الشاشة في حقل «ابحث عن شاشة أو قسم...».',
            'انقر أي زر للانتقال، واستخدم سهم الرجوع في الشريط العلوي للعودة خطوة للخلف.',
          ],
        },
      ],
    },
    {
      num: '02',
      title: 'العمليات اليومية: الفواتير والسندات والعملاء',
      sub: 'إدخال سريع متناسق مع شاشة الهاتف دون تجاوز في العرض',
      screens: [
        {
          file: '05_mobile_sales.png',
          title: '6. فواتير المبيعات (إدخال + سجل)',
          tag: 'تبويب مبيعات',
          desc: 'شاشة متناسقة كلياً مع الهاتف تفصل بين «فاتورة مبيعات جديدة» و«السجل» لتجنّب التزاحم.',
          steps: [
            'حدد التاريخ وطريقة الدفع (نقدي/آجل) والعميل والمخزن والصندوق.',
            'اضغط «+ إضافة صنف إلى الفاتورة» واختر الصنف والوحدة والكمية.',
            'راجع الصافي ثم اضغط «حفظ الفاتورة»؛ يمكنك التبديل لتبويب السجل لمراجعة أو طباعة الفواتير.',
          ],
        },
        {
          file: '08_mobile_purchases.png',
          title: '7. فواتير المشتريات عبر الهاتف',
          tag: 'المشتريات',
          desc: 'تسجيل فواتير الشراء الواردة للمخازن من الموردين ومراجعتها مباشرة أثناء استلام البضاعة.',
          steps: [
            'افتح القائمة ← المشتريات.',
            'حدد المورد والمخزن وأضف الأصناف والكميات المستلمة ثم احفظ.',
          ],
        },
        {
          file: '09_mobile_sales_return.png',
          title: '8. مرتجعات المبيعات',
          tag: 'مرتجع بيع',
          desc: 'معالجة إرجاع الأصناف من العميل ميدانياً مع تحديث المخزون ورصيد العميل فوراً.',
          steps: [
            'افتح القائمة ← مرتجع بيع.',
            'اختر العميل والصنف المُرجع والكمية ثم اعتمد الحفظ.',
          ],
        },
        {
          file: '06_mobile_vouchers.png',
          title: '9. السندات المالية (القبض والصرف)',
          tag: 'تبويب سندات',
          desc: 'مناسبة للمندوبين والمحصّلين لتسجيل سندات القبض من العملاء أو صرف المصروفات الميدانية فوراً.',
          steps: [
            'اختر نوع السند (قبض عميل / صرف مورد / مصروف عام).',
            'يتحدد الحساب المقابل تلقائياً حسب نوع السند.',
            'أدخل المبلغ والبيان واحفظ لإصدار السند وترحيله.',
          ],
        },
        {
          file: '07_mobile_parties.png',
          title: '10. العملاء والموردون وكشوفات الحساب',
          tag: 'تبويب عملاء',
          desc: 'عرض العملاء والموردين مع المجموعات منفصلة، الرصيد، البحث السريع، والاتصال أو واتساب بضغطة واحدة.',
          steps: [
            'ابحث بالاسم أو الهاتف أو المنطقة.',
            'استخدم أيقونات الاتصال وواتساب وكشف الحساب مباشرة من البطاقة.',
            'يدعم استيراد Excel وتنزيل النموذج الجاهز مباشرة إلى مجلد التنزيلات في الهاتف (Download/AlKahlani).',
          ],
          tip: 'في نسخة الأندرويد تم ربط زر «تحميل نموذج جاهز» بجسر الحفظ الأصلي لتنزيل ملف xlsx حقيقي مباشرة على هاتفك.',
          tipKind: 'green',
        },
      ],
    },
    {
      num: '03',
      title: 'المخازن والأصناف والتحويلات والخريطة الميدانية',
      sub: 'متابعة البضائع والتعريفات والمواقع عبر القمر الصناعي من أي مكان',
      screens: [
        {
          file: '10_mobile_inventory.png',
          title: '11. الأصناف والمخزون',
          tag: 'الأصناف',
          desc: 'الاستعلام عن الأسعار والكميات المتوفرة في كل مخزن وتفاصيل الوحدات والباركود أثناء البيع الميداني.',
          steps: [
            'ابحث باسم الصنف أو الكود أو المادة الفعالة.',
            'أضف صنفاً جديداً أو راجع أسعار البيع والتكلفة والحد الأدنى.',
          ],
        },
        {
          file: '11_mobile_warehouses.png',
          title: '12. إدارة المخازن والجرد',
          tag: 'المخازن',
          desc: 'مراجعة أرصدة كل مخزن وتنفيذ الجرد الفعلي من داخل المخزن بالهاتف مباشرة.',
          steps: [
            'اختر المخزن لمشاهدة قائمة الأصناف والكميات.',
            'سجّل محاضر الجرد ومطابقة الفروقات.',
          ],
        },
        {
          file: '12_mobile_transfers.png',
          title: '13. التحويلات بين الفروع',
          tag: 'التحويلات',
          desc: 'إرسال واستلام البضائع والتحويلات النقدية بين الفروع ومتابعة الإرساليات التي في الطريق.',
          steps: [
            'أنشئ تحويل بضاعة أو نقدية من فرعك إلى فرع آخر.',
            'يعتمد الفرع المستلم الاستلام من هاتفه لتحديث الأرصدة فوراً.',
          ],
          tip: 'التحويلات النقدية البينية تُرحّل إلى حساب جاري الفروع (1119) ولا تختلط بحساب البنك (1102).',
          tipKind: 'green',
        },
        {
          file: '13_mobile_definitions.png',
          title: '14. التعريفات والربط والعملات',
          tag: 'التعريفات',
          desc: 'عرض وتعديل الصناديق والمخازن والمجموعات الخاصة وأسعار العملات بسرعة من الهاتف.',
          steps: [
            'انتقل بين التبويبات لمراجعة الصناديق أو المخازن أو العملات.',
          ],
        },
        {
          file: '14_mobile_customer_map.png',
          title: '15. خريطة العملاء والمزارع (قمر صناعي فقط)',
          tag: 'GPS + قمر صناعي',
          desc: 'مهمة جداً للمناديب لتحديد مواقع العملاء المتأخرين والوصول إليهم أو تثبيت إحداثيات GPS مباشرة.',
          steps: [
            'اختر المدينة أو المنطقة لتضييق نطاق البحث.',
            'ثبّت موقع العميل الحالي عبر زر GPS أو عدّل دبابيس العملاء والمزارع.',
          ],
        },
      ],
    },
    {
      num: '04',
      title: 'التقارير والتنبيهات والمحاسبة والمزامنة والإعدادات',
      sub: 'متابعة المدير اليومية من الجوال وضبط المزامنة وتثبيت الأقسام',
      screens: [
        {
          file: '15_mobile_reports_today.png',
          title: '16. التقارير والكشوفات (حركة اليوم تلقائياً)',
          tag: '24 تقريراً',
          desc: 'تفتح مباشرة على «حركة اليوم» بتاريخ اليوم مع أزرار الفترات السريعة وتصفية الفرع والعميل والعملة.',
          steps: [
            'استعرض ملخص الصناديق والمدين والدائن وحركة اليوم فور الفتح.',
            'اضغط «طباعة» أو «CSV» لتصدير التقرير مباشرة إلى الهاتف.',
          ],
        },
        {
          file: '16_mobile_alerts_center.png',
          title: '17. مركز التنبيهات الذكية',
          tag: 'المتابعة الفورية',
          desc: 'يعرض تنبيهات التحصيل، الديون المتجاوزة للاستحقاق، النواقص، وطلبات الاعتماد المعلّقة.',
          steps: [
            'راجع التنبيهات وتواصل مباشرة مع العميل أو راجع الفاتورة.',
          ],
        },
        {
          file: '20_mobile_accounting.png',
          title: '18. المحاسبة وشجرة الحسابات والقيود',
          tag: 'المالية',
          desc: 'مراجعة أرصدة الحسابات الأب والفرعية والقيود اليومية مباشرة من هاتف المدير.',
          steps: [
            'تصفّح دليل الحسابات أو راجع القيود المرحلة وآخر الأرصدة.',
          ],
        },
        {
          file: '17_mobile_sync_merge.png',
          title: '19. المزامنة والنسخ الاحتياطي',
          tag: 'سحابة + Drive',
          desc: 'متابعة حالة المزامنة السحابية مع الفروع وعدد السجلات المعلقة في وضع أوفلاين وأخذ نسخ احتياطية مشفّرة.',
          steps: [
            'تأكد من تفعيل المزامنة التلقائية لتحديث الفروع لحظياً.',
            'يمكنك تشغيل «مزامنة الكل الآن» أو حفظ نسخة مشفّرة (.alkbackup) على هاتفك.',
          ],
          tip: 'بمجرد تفعيل اشتراك المزامنة للمشترك الرئيسي تعمل المزامنة مباشرة لجميع الفروع المربوطة.',
          tipKind: 'green',
        },
        {
          file: '21_mobile_subscriptions.png',
          title: '20. الاشتراكات والتراخيص',
          tag: 'الباقة',
          desc: 'الاطلاع على حالة الباقة والفترة التجريبية ووضع السحابة وGoogle Drive.',
          steps: [
            'راجع حالة اشتراكك وتواصل مع المطور للتجديد أو الترقية بضغطة واحدة.',
          ],
        },
        {
          file: '18_mobile_settings.png',
          title: '21. الإعدادات والطباعة والترقيم',
          tag: 'الإعدادات',
          desc: 'نفس إعدادات الحاسوب كاملة ومُهيأة للعرض المريح على الهاتف مع شريط تبويبات قابل للسحب أفقياً.',
          steps: [
            'اسحب شريط التبويبات العلوي للتنقل بين الشعار، الترقيم الذكي، الرسائل، التنبيهات، الأصناف، تثبيت الرئيسية، والخطوط.',
          ],
        },
        {
          file: '19_mobile_settings_pinning.png',
          title: '22. تثبيت وترتيب الرئيسية من إعدادات الهاتف',
          tag: 'ميزة جديدة',
          desc: 'نفس لوحة الإدارة المتقدمة لضبط الأقسام المثبتة وترتيبها لكل مستخدم أو دور، وتنعكس فوراً على الحاسوب والهاتف معاً.',
          steps: [
            'اختر المستخدم أو الدور من قائمة «تخصيص لـ».',
            'رتّب الأقسام بالأسهم أو أضف/أزل الأقسام ضمن الصلاحيات المتاحة.',
            'تظهر المعاينة المرقّمة مباشرة أعلى القائمة للتأكد من الشكل النهائي.',
          ],
        },
      ],
    },
  ];

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8" />
<style>${commonCss}</style>
</head>
<body>
  <section class="cover" style="background: linear-gradient(155deg, #0a3a2f 0%, #0f3b6f 55%, #081e3b 100%);">
    <div class="cover-top">
      <div class="cover-brand">
        <img class="cover-logo" src="${logoDataUri}" alt="شعار الكحلاني" />
        <div>
          <h2 style="font-size:15pt;color:#fff;">مؤسسة الكحلاني الزراعية</h2>
          <div style="font-size:9.5pt;color:#cbd5e1;">Al-Kahlani Mobile ERP — دليل الهاتف والأندرويد</div>
        </div>
      </div>
    </div>
    <div class="cover-mid">
      <div class="cover-badge">ملف منفصل مخصّص للهاتف وتطبيق الأندرويد · 2026</div>
      <h1 class="cover-title">دليل استخدام الهاتف<br/>لنظام الكحلاني المحاسبي</h1>
      <p class="cover-sub">شرح عملي مصوّر خطوة بخطوة لجميع شاشات الجوال (22 شاشة حقيقية بقياس الهاتف)، يغطي الشريط السفلي، تثبيت وترتيب الأقسام، الفواتير والسندات الميدانية، تحميل نماذج Excel على أندرويد، خريطة القمر الصناعي، والمزامنة أوفلاين.</p>
      <div class="cover-stats">
        <div class="cover-stat">
          <div class="cover-stat-num">22</div>
          <div class="cover-stat-lbl">شاشة هاتف حقيقية</div>
        </div>
        <div class="cover-stat">
          <div class="cover-stat-num">4</div>
          <div class="cover-stat-lbl">فصول عملية مصوّرة</div>
        </div>
        <div class="cover-stat">
          <div class="cover-stat-num">100%</div>
          <div class="cover-stat-lbl">دعم أوفلاين وأندرويد</div>
        </div>
      </div>
    </div>
    <div class="cover-bottom">
      <span>مصمّم خصيصاً للهواتف الذكية وتطبيق APK</span>
      <span>مسار حفظ ملفات Excel والتنزيلات: Download/AlKahlani/</span>
    </div>
  </section>

  <section>
    <div class="page-header">
      <div class="page-header-brand">
        <img src="${logoDataUri}" alt="logo" />
        <span>دليل الهاتف وتطبيق الأندرويد</span>
      </div>
      <span class="page-header-tag">فهرس المحتويات وإرشادات الأندرويد</span>
    </div>
    <h2 class="toc-title">محتويات دليل الهاتف</h2>
    <div class="toc-grid">
      ${chapters.map(ch => `
        <div class="toc-item">
          <div class="toc-num" style="background:#0a5c4b;">${ch.num}</div>
          <div>
            <h4>${ch.title}</h4>
            <p>${ch.sub} (${ch.screens.length} شاشة)</p>
          </div>
        </div>
      `).join('')}
    </div>

    <div class="summary-box">
      <h3>إرشادات مهمة لمستخدمي تطبيق الأندرويد</h3>
      <ul>
        <li><strong>تحميل نموذج Excel وتصدير الملفات:</strong> عند الضغط على «تحميل نموذج جاهز» أو أي تصدير، يُحفظ الملف تلقائياً عبر جسر الحفظ المدمج داخل الهاتف في مجلد <code>Download/AlKahlani/</code> ويظهر إشعار يؤكد المسار.</li>
        <li><strong>استيراد العملاء من Excel:</strong> يتم منع التكرار فقط عند تطابق الاسم الكامل بعد التطبيع العربي (NFKC)، مع إتاحة مشاركة رقم الهاتف بتحذير قابل للتجاوز، وتوليد كود تلقائي عند تصادم الأكواد.</li>
        <li><strong>العمل دون إنترنت:</strong> يمكنك إصدار الفواتير والسندات والجرد أوفلاين؛ تُحفظ البيانات محلياً بتشفير قوي وتُزامَن فور توفر الاتصال.</li>
        <li><strong>تثبيت وترتيب الأقسام:</strong> من الرئيسية اضغط «تثبيت أقسام» أو من «الإعدادات ← تثبيت وترتيب الرئيسية»؛ نفس الترتيب يظهر على الحاسوب والهاتف.</li>
      </ul>
    </div>

    <table class="ref-table">
      <thead>
        <tr><th>أيقونة الشريط السفلي</th><th>الوظيفة</th><th>نصيحة سريعة</th></tr>
      </thead>
      <tbody>
        <tr><td>الرئيسية</td><td>مؤشرات اليوم والأقسام المثبّتة والصناديق</td><td>اضغط «تثبيت أقسام» لتخصيص الشاشة فوراً</td></tr>
        <tr><td>مبيعات</td><td>إنشاء فاتورة بيع ومراجعة السجل</td><td>يفصل بين الإدخال والسجل لوضوح أكبر</td></tr>
        <tr><td>سندات</td><td>سندات القبض والصرف والمصاريف</td><td>الحساب المقابل يُختار تلقائياً حسب النوع</td></tr>
        <tr><td>عملاء</td><td>العملاء والموردون والمجموعات واستيراد Excel</td><td>يدعم الاتصال وواتساب وكشف الحساب بضغطة</td></tr>
        <tr><td>القائمة</td><td>جميع أقسام النظام (مخازن، تقارير، خريطة، إعدادات)</td><td>استخدم مربع البحث أعلى القائمة للوصول الفوري</td></tr>
      </tbody>
    </table>
  </section>

  ${chapters.map(ch => `
    <section class="chapter-break">
      <div class="page-header">
        <div class="page-header-brand">
          <img src="${logoDataUri}" alt="logo" />
          <span>نظام الكحلاني المحاسبي — دليل الهاتف والأندرويد</span>
        </div>
        <span class="page-header-tag">الفصل ${ch.num}</span>
      </div>
      <div class="chapter-banner" style="background: linear-gradient(125deg, #0a5c4b 0%, #0f3b6f 100%);">
        <div>
          <div class="ch-label">الفصل ${ch.num} · ${ch.screens.length} شاشة هاتف</div>
          <h2>${ch.title}</h2>
        </div>
        <div class="ch-num">${ch.num}</div>
      </div>
      ${ch.screens.map(s => renderMobileCard(dir, s)).join('')}
    </section>
  `).join('')}
</body>
</html>`;
}

fs.writeFileSync('.playwright-cli/manual_desktop.html', buildDesktopHtml(), 'utf8');
fs.writeFileSync('.playwright-cli/manual_mobile.html', buildMobileHtml(), 'utf8');
console.log('HTML_BUILT', {
  desktopMB: (fs.statSync('.playwright-cli/manual_desktop.html').size / 1024 / 1024).toFixed(2),
  mobileMB: (fs.statSync('.playwright-cli/manual_mobile.html').size / 1024 / 1024).toFixed(2),
});
