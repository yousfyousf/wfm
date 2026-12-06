import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require(process.env.PLAYWRIGHT_PATH || '/opt/npm-tools/node_modules/playwright'); }
const { chromium } = pw;
const URL = process.env.APP_URL || 'http://localhost:3000/';
const browser = await chromium.launch();
let failed = 0;
async function check(label, ctxOpts, prep) {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  if (prep) await page.addInitScript(prep);
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const r = await page.evaluate(() => {
    const el = document.querySelector('[data-companion-root]');
    if (!el) return { found: false };
    const b = el.getBoundingClientRect();
    return { found: true, w: b.width, h: b.height, inBody: el.closest('body') === document.body, x: b.x, y: b.y,
      vw: innerWidth, vh: innerHeight, vis: getComputedStyle(el).visibility, op: getComputedStyle(el).opacity };
  });
  const ok = r.found && r.w > 0 && r.h > 0 && r.vis === 'visible' && r.op === '1' && r.x >= 0 && r.y >= 0 && r.x < r.vw && r.y < r.vh;
  console.log(ok ? 'PASS' : 'FAIL', label, JSON.stringify(r));
  if (!ok) failed++;
  if (label === 'normal') { await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(1500);
    const again = await page.evaluate(() => { const e = document.querySelector('[data-companion-root]'); const b = e?.getBoundingClientRect(); return !!b && b.width > 0; });
    console.log(again ? 'PASS' : 'FAIL', 'after reload'); if (!again) failed++; }
  await ctx.close();
}
await check('normal', { viewport: { width: 1280, height: 800 } });
await check('phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await check('reduced-motion', { viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
await browser.close();
process.exit(failed ? 1 : 0);
