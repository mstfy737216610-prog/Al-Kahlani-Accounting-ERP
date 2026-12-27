#!/usr/bin/env bash
set -e
trap 'playwright-cli close' EXIT
SEED_B64=$(base64 -w 0 .playwright-cli/seed_state.json)
cat << JSEOF > .playwright-cli/run_desktop.js
async (page) => {
  const seedJson = Buffer.from('${SEED_B64}', 'base64').toString('utf8');
  const dir = '.playwright-cli/manual_desktop';
  const results = [];
  const log = (name, ok, extra = '') => results.push(name + ':' + (ok ? 'OK' : 'MISS') + (extra ? '(' + extra + ')' : ''));

  const dismissModals = async () => {
    for (let i = 0; i < 4; i++) {
      const qm = page.getByTestId('quick-menu-modal');
      if ((await qm.count()) > 0 && (await qm.first().isVisible().catch(() => false))) {
        const closeBtn = qm.locator('button[aria-label="إغلاق القائمة السريعة"]').first();
        if ((await closeBtn.count()) > 0) await closeBtn.click({ force: true }).catch(() => {});
        else await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
        continue;
      }
      const mm = page.getByTestId('main-menu-drawer');
      if ((await mm.count()) > 0 && (await mm.first().isVisible().catch(() => false))) {
        const bgBtn = mm.locator('button[aria-label="إغلاق الخلفية"], button[aria-label*="إغلاق"]').first();
        if ((await bgBtn.count()) > 0) await bgBtn.click({ force: true }).catch(() => {});
        else await page.keyboard.press('Escape');
        await page.waitForTimeout(250);
        continue;
      }
      const anyClose = page.locator('[role="dialog"] button[aria-label*="إغلاق"]').first();
      if ((await anyClose.count()) > 0 && (await anyClose.isVisible().catch(() => false))) {
        await anyClose.click({ force: true }).catch(() => {});
        await page.waitForTimeout(250);
        continue;
      }
      break;
    }
  };

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('http://localhost:3000', { waitUntil: 'domcontentloaded' });
  await page.evaluate((json) => {
    localStorage.clear();
    localStorage.setItem('alkahlani_agro_accounting_v5_clean', json);
  }, seedJson);
  await page.reload({ waitUntil: 'networkidle' }).catch(() => {});
  await page.waitForTimeout(900);
  await page.screenshot({ path: dir + '/01_login.png' });
  log('01_login', true);

  // Log in as admin
  const userInput = page.locator('input[type="text"], input:not([type="password"]):not([type="checkbox"])').first();
  const passInput = page.locator('input[type="password"]').first();
  await userInput.fill('admin');
  await passInput.fill('Admin1234');
  await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
  await page.waitForTimeout(1600);

  // Capture Quick Menu modal if it auto-opens, then dismiss it cleanly
  const qm = page.getByTestId('quick-menu-modal');
  if ((await qm.count()) > 0 && (await qm.first().isVisible().catch(() => false))) {
    await page.screenshot({ path: dir + '/02b_quick_menu.png' });
    log('02b_quick_menu', true);
    await dismissModals();
    await page.waitForTimeout(350);
  }
  await dismissModals();

  await page.screenshot({ path: dir + '/02_dashboard.png' });
  log('02_dashboard', true);

  // Inline Dashboard Customize Panel
  const custBtn = page.getByTestId('dashboard-customize-btn');
  if ((await custBtn.count()) > 0) {
    await custBtn.click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: dir + '/04_dashboard_customize.png' });
    log('04_dashboard_customize', true);
    await custBtn.click();
    await page.waitForTimeout(250);
  } else {
    log('04_dashboard_customize', false);
  }

  // Open top header main menu drawer
  const openMenu = async () => {
    const mm = page.getByTestId('main-menu-drawer');
    if ((await mm.count()) > 0 && (await mm.first().isVisible().catch(() => false))) {
      return true;
    }
    await dismissModals();
    const btn = page.getByTestId('desktop-main-menu-btn').first();
    if ((await btn.count()) > 0 && (await btn.isVisible().catch(() => false))) {
      await btn.click({ force: true });
      await page.waitForTimeout(350);
      return true;
    }
    return false;
  };

  if (await openMenu()) {
    await page.screenshot({ path: dir + '/03_main_menu_drawer.png' });
    log('03_main_menu_drawer', true);
    await dismissModals();
    await page.waitForTimeout(250);
  } else {
    log('03_main_menu_drawer', false);
  }

  const gotoNav = async (label, file, extraWait = 850) => {
    await page.evaluate(() => window.scrollTo(0, 0));
    const opened = await openMenu();
    if (opened) {
      const target = page.locator('[data-testid="main-menu-drawer"] button, nav[aria-label="القائمة الرئيسية"] button').filter({ hasText: label }).first();
      if ((await target.count()) > 0) {
        await target.scrollIntoViewIfNeeded().catch(() => {});
        await target.click({ force: true });
        await page.waitForTimeout(extraWait);
        await dismissModals();
        if (file) await page.screenshot({ path: dir + '/' + file });
        log(file || label, true);
        return true;
      }
      await dismissModals();
      await page.waitForTimeout(200);
    }
    const direct = page.locator('button').filter({ hasText: label }).first();
    if ((await direct.count()) > 0 && (await direct.isVisible().catch(() => false))) {
      await direct.click({ force: true });
      await page.waitForTimeout(extraWait);
      await dismissModals();
      if (file) await page.screenshot({ path: dir + '/' + file });
      log(file || label, true, 'direct');
      return true;
    }
    log(file || label, false);
    return false;
  };

  await gotoNav('فواتير المبيعات', '05_sales.png');
  await gotoNav('فواتير المشتريات', '06_purchases.png');
  await gotoNav('مردود المبيعات', '07_sales_return.png');
  await gotoNav('مردود المشتريات', '08_purchases_return.png');
  await gotoNav('عروض الأسعار', '09_quotes.png');
  await gotoNav('السندات والمصاريف', '10_vouchers.png');
  await gotoNav('العملاء والموردون', '11_parties.png');

  // Open Excel Import modal inside Parties
  const excelBtn = page.locator('button').filter({ hasText: /استيراد.*Excel|استيراد Excel/ }).first();
  if ((await excelBtn.count()) > 0) {
    await excelBtn.click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: dir + '/12_excel_import.png' });
    log('12_excel_import', true);
    await dismissModals();
    const closeX = page.locator('button:has-text("إغلاق"), button:has-text("إلغاء")').last();
    if ((await closeX.count()) > 0) await closeX.click().catch(() => {});
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
  } else {
    log('12_excel_import', false);
  }

  await gotoNav('المناطق والخطوط', '13_regions.png');
  await gotoNav('خريطة العملاء', '14_customer_map.png', 2400);

  await gotoNav('المخازن والجرد', '15_warehouses.png');
  await gotoNav('الأصناف والوحدات', '16_inventory.png');
  await gotoNav('التحويل بين الفروع', '17_transfers.png');
  await gotoNav('التعريفات والربط', '18_definitions.png');
  const curTab = page.locator('button').filter({ hasText: 'العملات' }).first();
  if ((await curTab.count()) > 0) {
    await curTab.click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: dir + '/19_definitions_currencies.png' });
    log('19_definitions_currencies', true);
  } else {
    log('19_definitions_currencies', false);
  }
  await gotoNav('الصناديق والمالية', '20_accounting.png');
  await gotoNav('الحوالات والعملات والضريبة', '21_finance_hub.png');
  await gotoNav('الموظفون والدوام والرواتب', '22_operations_hub.png');
  await gotoNav('التذكيرات والشبكة', '23_workspace_hub.png');
  await gotoNav('التنبيهات والتحصيل', '24_alerts_center.png');
  await gotoNav('الرقابة والتدقيق', '25_audit_log.png');
  await gotoNav('التقارير والكشوفات', '26_reports_today.png');
  await gotoNav('المزامنة والنسخ', '27_sync_merge.png');
  await gotoNav('الفروع والمستخدمون', '28_admin.png');
  await gotoNav('الاشتراك والباقة', '29_subscriptions.png');

  // Settings tabs
  await gotoNav('الإعدادات', '30_settings_invoices.png');
  const clickSettingsTab = async (txt, file) => {
    const t = page.locator('main button, button').filter({ hasText: txt }).first();
    if ((await t.count()) > 0) {
      await t.scrollIntoViewIfNeeded().catch(() => {});
      await t.click();
      await page.waitForTimeout(550);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: dir + '/' + file });
      log(file, true);
    } else {
      log(file, false);
    }
  };
  await clickSettingsTab('الترقيم الذكي', '31_settings_numbering.png');
  await clickSettingsTab('الرسائل النصية', '32_settings_messaging.png');
  await clickSettingsTab('جدولة تنبيهات المالك', '33_settings_alerts.png');
  await clickSettingsTab('الأصناف والتحويلات', '34_settings_items.png');
  await clickSettingsTab('تثبيت وترتيب الرئيسية', '35_settings_dashboard_layout.png');
  await clickSettingsTab('الخطوط والواجهة', '36_settings_display.png');

  return results.join('\n');
}
JSEOF
playwright-cli open --browser=chromium http://localhost:3000
playwright-cli run-code "$(cat .playwright-cli/run_desktop.js)"
ls -1 .playwright-cli/manual_desktop | wc -l
