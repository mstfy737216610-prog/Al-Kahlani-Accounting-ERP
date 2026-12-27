#!/usr/bin/env bash
set -e
trap 'playwright-cli close' EXIT
SEED_B64=$(base64 -w 0 .playwright-cli/seed_state.json)
cat << JSEOF > .playwright-cli/run_mobile.js
async (page) => {
  const seedJson = Buffer.from('${SEED_B64}', 'base64').toString('utf8');
  const dir = '.playwright-cli/manual_mobile';
  const results = [];
  const log = (name, ok, extra = '') => results.push(name + ':' + (ok ? 'OK' : 'MISS') + (extra ? '(' + extra + ')' : ''));

  const dismissModals = async () => {
    for (let i = 0; i < 3; i++) {
      const qm = page.getByTestId('quick-menu-modal');
      if ((await qm.count()) > 0 && (await qm.first().isVisible().catch(() => false))) {
        const closeBtn = qm.locator('button[aria-label="إغلاق القائمة السريعة"]').first();
        if ((await closeBtn.count()) > 0) await closeBtn.click({ force: true }).catch(() => {});
        else await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
        continue;
      }
      break;
    }
  };

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('http://localhost:3000', { waitUntil: 'domcontentloaded' });
  await page.evaluate((json) => {
    localStorage.clear();
    localStorage.setItem('alkahlani_agro_accounting_v5_clean', json);
  }, seedJson);
  await page.reload({ waitUntil: 'networkidle' }).catch(() => {});
  await page.waitForTimeout(900);
  await page.screenshot({ path: dir + '/01_mobile_login.png' });
  log('01_mobile_login', true);

  // Login
  const userInput = page.locator('input[type="text"], input:not([type="password"]):not([type="checkbox"])').first();
  const passInput = page.locator('input[type="password"]').first();
  await userInput.fill('admin');
  await passInput.fill('Admin1234');
  await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
  await page.waitForTimeout(1600);

  // Check if Quick Menu auto-opens
  const qm = page.getByTestId('quick-menu-modal');
  if ((await qm.count()) > 0 && (await qm.first().isVisible().catch(() => false))) {
    await page.screenshot({ path: dir + '/02b_mobile_quick_menu.png' });
    log('02b_mobile_quick_menu', true);
    await dismissModals();
  } else {
    // Open quick menu via header lightning icon to document it
    const qmBtn = page.getByTestId('mobile-quick-menu-btn');
    if ((await qmBtn.count()) > 0) {
      await qmBtn.click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: dir + '/02b_mobile_quick_menu.png' });
      log('02b_mobile_quick_menu', true, 'header_btn');
      await dismissModals();
    }
  }

  const dismissToasts = async () => {
    for (let i = 0; i < 6; i++) {
      const tb = page.locator('button[aria-label="إغلاق الإشعار"], div.fixed button:has(svg.lucide-x)').first();
      if ((await tb.count()) > 0 && (await tb.isVisible().catch(() => false))) {
        await tb.click({ force: true }).catch(() => {});
        await page.waitForTimeout(120);
      } else break;
    }
  };

  await page.evaluate(() => window.scrollTo(0, 0));
  await dismissToasts();
  await page.waitForTimeout(250);
  await page.screenshot({ path: dir + '/02_mobile_dashboard.png' });
  log('02_mobile_dashboard', true);

  // Pin sections panel
  const pinBtn = page.getByTestId('mobile-pin-sections-btn');
  if ((await pinBtn.count()) > 0) {
    await pinBtn.scrollIntoViewIfNeeded().catch(() => {});
    await pinBtn.click();
    await page.waitForTimeout(450);
    await dismissToasts();
    await page.screenshot({ path: dir + '/03_mobile_pin_panel.png' });
    log('03_mobile_pin_panel', true);
    await pinBtn.click();
    await page.waitForTimeout(250);
  } else {
    log('03_mobile_pin_panel', false);
  }

  // Full menu bottom sheet
  const menuTab = page.locator('[data-mobile-tab="menu"]').first();
  if ((await menuTab.count()) > 0) {
    await menuTab.click();
    await page.waitForTimeout(450);
    await page.screenshot({ path: dir + '/04_mobile_menu_sheet.png' });
    log('04_mobile_menu_sheet', true);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
  } else {
    log('04_mobile_menu_sheet', false);
  }

  const gotoBottomTab = async (tabId, file) => {
    await dismissModals();
    await page.keyboard.press('Escape').catch(() => {});
    const t = page.locator('[data-mobile-tab="' + tabId + '"]').first();
    if ((await t.count()) > 0) {
      await t.click();
      await page.waitForTimeout(800);
      await dismissToasts();
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: dir + '/' + file });
      log(file, true);
      return true;
    }
    log(file, false);
    return false;
  };

  const gotoMenuItem = async (label, file, extraWait = 850) => {
    await dismissModals();
    await page.evaluate(() => window.scrollTo(0, 0));
    const menuBtn = page.locator('[data-mobile-tab="menu"]').first();
    if ((await menuBtn.count()) > 0) {
      await menuBtn.click();
      await page.waitForTimeout(400);
      const sheet = page.locator('div.fixed.inset-0').last();
      const target = sheet.getByRole('button', { name: label, exact: true }).last();
      if ((await target.count()) > 0) {
        await target.scrollIntoViewIfNeeded().catch(() => {});
        await target.click({ force: true });
        await page.waitForTimeout(extraWait);
        await dismissToasts();
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: dir + '/' + file });
        log(file, true);
        return true;
      }
      await page.keyboard.press('Escape');
    }
    log(file, false);
    return false;
  };

  await gotoBottomTab('sales', '05_mobile_sales.png');
  await gotoBottomTab('vouchers', '06_mobile_vouchers.png');
  await gotoBottomTab('parties', '07_mobile_parties.png');
  await gotoMenuItem('المشتريات', '08_mobile_purchases.png');
  await gotoMenuItem('مرتجع بيع', '09_mobile_sales_return.png');
  await gotoMenuItem('الأصناف', '10_mobile_inventory.png');
  await gotoMenuItem('المخازن', '11_mobile_warehouses.png');
  await gotoMenuItem('التحويلات', '12_mobile_transfers.png');
  await gotoMenuItem('التعريفات', '13_mobile_definitions.png');
  await gotoMenuItem('الخريطة', '14_mobile_customer_map.png', 2200);
  await gotoMenuItem('التقارير', '15_mobile_reports_today.png');
  await gotoMenuItem('التنبيهات', '16_mobile_alerts_center.png');
  await gotoMenuItem('المزامنة', '17_mobile_sync_merge.png');
  await gotoMenuItem('المحاسبة', '20_mobile_accounting.png');
  await gotoMenuItem('الاشتراك', '21_mobile_subscriptions.png');
  await gotoMenuItem('الإعدادات', '18_mobile_settings.png');
  const dlTab = page.locator('button').filter({ hasText: 'تثبيت وترتيب الرئيسية' }).first();
  if ((await dlTab.count()) > 0) {
    await dlTab.scrollIntoViewIfNeeded().catch(() => {});
    await dlTab.click();
    await page.waitForTimeout(550);
    await dismissToasts();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: dir + '/19_mobile_settings_pinning.png' });
    log('19_mobile_settings_pinning', true);
  } else {
    log('19_mobile_settings_pinning', false);
  }

  return results.join('\n');
}
JSEOF
playwright-cli open --browser=chromium http://localhost:3000
playwright-cli run-code "$(cat .playwright-cli/run_mobile.js)"
ls -1 .playwright-cli/manual_mobile | wc -l
