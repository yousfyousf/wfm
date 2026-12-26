const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const viewports = [
    { width: 1920, height: 1080, name: 'desktop-xl' },
    { width: 390, height: 844, name: 'mobile' }
  ];

  for (const vp of viewports) {
    const context = await browser.newContext({ viewport: vp });
    const page = await context.newPage();
    await page.goto('http://localhost:3000/');
    await page.waitForTimeout(3000);
    await page.screenshot({ path: `screenshot_local_login_${vp.name}.png` });

    // Close registration modal if present
    const closeBtn = await page.$('[data-testid="user-registration-modal"] button:has-text("×")') || await page.$('[data-testid="user-registration-modal"] button:has-text("إغلاق")');
    if (closeBtn) {
      await closeBtn.click();
      await page.waitForTimeout(500);
    }

    // Click AI HQ tab
    const aihqTab = await page.$('button:has-text("مكتب الشركة")');
    if (aihqTab) {
      await aihqTab.click({ force: true });
      await page.waitForTimeout(2000);
      await page.screenshot({ path: `screenshot_local_aihq_${vp.name}.png` });
      console.log(`Success: Clicked AI HQ tab on ${vp.name}`);
    } else {
      console.log(`Failed: AI HQ tab not found on ${vp.name}`);
    }

    await context.close();
  }
  await browser.close();
})();
