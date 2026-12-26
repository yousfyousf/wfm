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
    
    // Try multiple selectors
    const aihqTab = await page.$('text="AI HQ"') || await page.$('text="مكتب الشركة"') || await page.$('[data-action="tab-ai-hq"]');
    if (aihqTab) {
      await aihqTab.click();
      await page.waitForTimeout(2000);
      await page.screenshot({ path: `screenshot_local_aihq_${vp.name}.png` });
      console.log(`Success: Clicked AI HQ tab on ${vp.name}`);
    } else {
      console.log(`Failed: AI HQ tab not found on ${vp.name}`);
      // Dump all buttons
      const buttons = await page.$$eval('button', els => els.map(e => e.textContent?.trim()).filter(t => t));
      console.log('Buttons:', buttons.join(' | '));
    }

    await context.close();
  }
  await browser.close();
})();
