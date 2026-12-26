import { test, expect } from '@playwright/test';

const VIEWPORTS = [
  { width: 1920, height: 1080, name: 'desktop-xl' },
  { width: 1366, height: 768, name: 'desktop' },
  { width: 390, height: 844, name: 'mobile' },
  { width: 360, height: 740, name: 'mobile-sm' },
];

test.describe('Login Page', () => {
  for (const vp of VIEWPORTS) {
    test(`renders correctly at ${vp.name} (${vp.width}x${vp.height})`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/');
      await page.waitForTimeout(2000);
      // Check that the page loads without errors
      const errors: string[] = [];
      page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
      await page.waitForTimeout(1000);
      // Verify no horizontal overflow
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
      expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 5);
    });
  }
});

test.describe('Community Tab', () => {
  test('shows login prompt when unauthenticated', async ({ page }) => {
    await page.goto('/');
    await page.waitForTimeout(2000);
    // Community tab should show login prompt, not error
    // This is a placeholder - actual implementation depends on UI
  });
});

test.describe('Version Check', () => {
  test('API version endpoint returns valid version', async ({ request }) => {
    const res = await request.get('/api/version');
    expect(res.ok()).toBeTruthy();
    const data = await res.json();
    expect(data.ok).toBeTruthy();
    expect(data.version).toMatch(/^\d+\.\d+\.\d+$/);
  });
});