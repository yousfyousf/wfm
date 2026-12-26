const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await context.newPage();
  
  const requests = [];
  const responses = [];
  
  page.on('request', req => {
    const url = req.url();
    if (url.includes('/api/')) {
      requests.push({ method: req.method(), url: url.split('run.app')[1] || url });
    }
  });
  
  page.on('response', async resp => {
    const url = resp.url();
    if (url.includes('/api/')) {
      let body = '';
      try { body = await resp.text(); } catch (e) {}
      responses.push({
        status: resp.status(),
        url: url.split('run.app')[1] || url,
        body: body.substring(0, 200)
      });
    }
  });
  
  page.on('console', msg => {
    if (msg.type() === 'error') console.log('CONSOLE ERROR:', msg.text());
  });
  
  await page.goto('https://service-99999999999999999-171805764837.asia-southeast1.run.app/');
  await page.waitForTimeout(5000);
  
  console.log('=== API REQUESTS ===');
  requests.forEach(r => console.log(`${r.method} ${r.url}`));
  console.log('\n=== API RESPONSES ===');
  responses.forEach(r => console.log(`${r.status} ${r.url} -> ${r.body}`));
  
  await browser.close();
})();
