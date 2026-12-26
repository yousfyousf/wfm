const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await context.newPage();
  
  const errors = [];
  const networkErrors = [];
  
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  
  page.on('response', resp => {
    if (resp.status() >= 400) {
      networkErrors.push({ status: resp.status(), url: resp.url() });
    }
  });
  
  const url = 'https://service-99999999999999999-171805764837.asia-southeast1.run.app/';
  await page.goto(url);
  await page.waitForTimeout(5000);
  await page.screenshot({ path: 'screenshot_1_dashboard.png' });
  
  console.log('=== VERSION ===');
  console.log(await page.evaluate(async () => {
    try { const r = await fetch('/api/version'); return await r.json(); } catch(e) { return e.message; }
  }));
  
  console.log('=== CONSOLE ERRORS ===');
  errors.forEach(e => console.log(e));
  console.log('=== NETWORK ERRORS ===');
  networkErrors.forEach(e => console.log(e.status, e.url));
  
  await browser.close();
})();
