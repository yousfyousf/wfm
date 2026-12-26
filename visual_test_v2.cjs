const { chromium } = require('playwright');
const fs = require('fs');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const viewports = [
    { width: 1920, height: 1080, name: 'desktop-xl' },
    { width: 390, height: 844, name: 'mobile' }
  ];

  for (const vp of viewports) {
    const context = await browser.newContext({ viewport: vp });
    const page = await context.newPage();
    await page.goto('https://service-99999999999999999-171805764837.asia-southeast1.run.app/');
    await page.waitForTimeout(5000);
    await page.screenshot({ path: `screenshot_login_${vp.name}.png` });
    
    // Simulate AI HQ tab click
    await page.click('text="مكتب الشركة"');
    await page.waitForTimeout(2000);
    await page.screenshot({ path: `screenshot_aihq_${vp.name}.png` });
    await context.close();
  }
  await browser.close();
})();
