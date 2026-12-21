import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const settingsSource = readFileSync(new URL('./OneDriveSettingsModal.tsx', import.meta.url), 'utf8');
const appSource = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
const appearanceSettingsSource = readFileSync(new URL('./AppearanceModal.tsx', import.meta.url), 'utf8');

test('GitHub update card is removed from Settings while the top-bar update control remains', () => {
  assert.doesNotMatch(
    settingsSource,
    /settings-app-updates-card|locked-github-repo-badge|update-check-status-box|settings-in-app-update-btn/
  );
  assert.doesNotMatch(settingsSource, /GitHub App Updates|تحديثات التطبيق من مستودع GitHub/);
  assert.doesNotMatch(settingsSource, /updateCheckResult|onCheckUpdatesNow|onInstallUpdateNow/);
  assert.doesNotMatch(
    appearanceSettingsSource,
    /locked-brand-logo-section|Official «Follow-Up System» Emblem|الشعار الرسمي المعتمد|cursor-settings-panel|appearance-cursor-|Cursor Settings \(Desktop Only\)|إعدادات مؤشر الفأرة/
  );

  assert.match(appSource, /<header[\s\S]*?<BrandLogoIcon[\s\S]*?data-testid="app-header-version-badge"/);
  assert.match(appSource, /data-testid="app-header-version-badge"/);
  assert.match(
    appSource,
    /data-testid="app-header-version-badge"[\s\S]*?runVersionUpdateCheck\(false, true, \{ silentBackground: false \}\)/
  );
  assert.match(appSource, /<AppUpdateModal[\s\S]*?updateInfo=\{updateCheckResult\}/);
});
