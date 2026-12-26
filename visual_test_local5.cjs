const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await context.newPage();
  const errors = [];
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });

  await page.goto('http://localhost:3000/');
  await page.waitForTimeout(3000);

  // Close registration modal
  const closeBtn = await page.$('[data-testid="user-registration-modal"] button');
  if (closeBtn) await closeBtn.click({ force: true });
  await page.waitForTimeout(500);

  // Click community tab
  const communityTab = await page.$('button:has-text("المجتمع")');
  if (communityTab) {
    await communityTab.click({ force: true });
    await page.waitForTimeout(2000);
    await page.screenshot({ path: 'screenshot_local_community.png' });
    console.log('Community tab loaded');
  }

  // Click AI HQ tab and test knowledge
  const aihqTab = await page.$('button:has-text("مكتب الشركة")');
  if (aihqTab) {
    await aihqTab.click({ force: true });
    await page.waitForTimeout(2000);
    await page.screenshot({ path: 'screenshot_local_aihq_chat.png' });
    console.log('AI HQ tab loaded');
  }

  console.log('Console errors:', errors.length);
  errors.forEach(e => console.log('  -', e));

  await browser.close();
})();
