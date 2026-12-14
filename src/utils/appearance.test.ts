import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_APPEARANCE,
  buildFaviconSvgDataUrl,
  normalizeAppearance,
  sanitizeHexColor,
} from './appearance.ts';
import { formatArabicRelativeTime, formatFullArabicDateTime } from './relativeTime.ts';
import {
  patchAndroidManifest,
  patchMainActivityWebView,
} from '../../mobile-android/scripts/configure-android.mjs';

test('sanitizeHexColor validates 3-digit & 6-digit hex and falls back safely', () => {
  assert.equal(sanitizeHexColor('#abc'), '#aabbcc');
  assert.equal(sanitizeHexColor('  #1E3A5F  '), '#1E3A5F');
  assert.equal(sanitizeHexColor('javascript:alert(1)', '#0ea5e9'), '#0ea5e9');
  assert.equal(sanitizeHexColor(null, '#10b981'), '#10b981');
});

test('normalizeAppearance handles valid presets, invalid fallbacks, and system theme default', () => {
  const custom = normalizeAppearance({
    preset: 'emerald-glass',
    accentColor: '#10b981',
    brandIcon: 'wrench',
    glassIntensity: 'vivid',
  });
  assert.deepEqual(custom, {
    preset: 'emerald-glass',
    accentColor: '#10b981',
    brandIcon: 'wrench',
    glassIntensity: 'vivid',
    lowSpecMode: false,
    lowSpecModeSource: 'auto',
    cursorStyle: 'system',
    cursorEnabled: false,
    statCardPalette: 'default',
  });

  const withStatPalette = normalizeAppearance({
    statCardPalette: 'emerald',
  });
  assert.equal(withStatPalette.statCardPalette, 'emerald');
  assert.equal(
    normalizeAppearance({ statCardPalette: 'unknown-palette' as never }).statCardPalette,
    'default'
  );

  const manualDisabledCursor = normalizeAppearance({
    lowSpecMode: true,
    lowSpecModeSource: 'manual',
    cursorStyle: 'wameed-mini',
    cursorEnabled: false,
  });
  assert.equal(manualDisabledCursor.lowSpecMode, true);
  assert.equal(manualDisabledCursor.lowSpecModeSource, 'manual');
  assert.equal(manualDisabledCursor.cursorStyle, 'wameed-mini');
  assert.equal(manualDisabledCursor.cursorEnabled, false);

  const systemCursorDefaultsOff = normalizeAppearance({
    cursorStyle: 'system',
  });
  assert.equal(systemCursorDefaultsOff.cursorEnabled, false);

  const lightFallback = normalizeAppearance(
    {
      preset: 'unknown-preset' as never,
      accentColor: 'bad-color',
      brandIcon: 'unknown-icon' as never,
      glassIntensity: 'extreme' as never,
    },
    false
  );
  assert.equal(lightFallback.preset, 'light-glass');
  assert.equal(lightFallback.accentColor, '#1E3A5F');
  assert.equal(lightFallback.brandIcon, 'shield');
  assert.equal(lightFallback.glassIntensity, 'balanced');

  const emptyDark = normalizeAppearance(undefined, true);
  assert.deepEqual(emptyDark, DEFAULT_APPEARANCE);
  assert.equal(DEFAULT_APPEARANCE.preset, 'violet-glass');
  assert.equal(DEFAULT_APPEARANCE.cursorStyle, 'system');
  assert.equal(DEFAULT_APPEARANCE.cursorEnabled, false);
  assert.equal(DEFAULT_APPEARANCE.statCardPalette, 'default');
});

test('buildFaviconSvgDataUrl generates encoded SVG data URI for selected brand icon and accent', () => {
  const shieldUri = buildFaviconSvgDataUrl('shield', '#0ea5e9');
  assert.ok(shieldUri.startsWith('data:image/svg+xml,'));
  const decodedShield = decodeURIComponent(shieldUri.replace('data:image/svg+xml,', ''));
  assert.ok(decodedShield.includes('#143a78') && decodedShield.includes('#0284c7'));
  assert.ok(decodedShield.includes('<svg'));

  const zapUri = buildFaviconSvgDataUrl('zap', 'not-a-hex');
  const decodedZap = decodeURIComponent(zapUri.replace('data:image/svg+xml,', ''));
  assert.ok(decodedZap.includes('#0ea5e9'));
  assert.ok(decodedZap.includes('<polygon') || decodedZap.includes('M35 12'));
});

test('formatArabicRelativeTime formats Arabic intervals clearly', () => {
  const now = new Date('2026-12-05T12:00:00.000Z').getTime();
  assert.equal(formatArabicRelativeTime('2026-12-05T11:59:35.000Z', now), 'الآن');
  assert.equal(formatArabicRelativeTime('2026-12-05T11:58:00.000Z', now), 'منذ دقيقتين');
  assert.equal(formatArabicRelativeTime('2026-12-05T11:55:00.000Z', now), 'منذ 5 دقائق');
  assert.equal(formatArabicRelativeTime('2026-12-05T10:00:00.000Z', now), 'منذ ساعتين');
  assert.equal(formatArabicRelativeTime('2026-12-04T12:00:00.000Z', now), 'أمس');
  assert.equal(formatArabicRelativeTime('', now), '—');
  assert.match(formatFullArabicDateTime('2026-12-05T12:00:00.000Z'), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
});

test('patchAndroidManifest enables RTL, hardware acceleration, adjustResize, and WhatsApp share queries', () => {
  const rawManifest = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:label="@string/app_name">
        <activity android:name=".MainActivity" android:exported="true">
        </activity>
    </application>
</manifest>`;

  const patched = patchAndroidManifest(rawManifest);
  assert.ok(patched.includes('android:supportsRtl="true"'));
  assert.ok(patched.includes('android:hardwareAccelerated="true"'));
  assert.ok(patched.includes('android:usesCleartextTraffic="false"'));
  assert.ok(
    patchAndroidManifest(rawManifest, { allowCleartextDev: true }).includes(
      'android:usesCleartextTraffic="true"'
    )
  );
  assert.ok(patched.includes('android:windowSoftInputMode="adjustResize"'));
  assert.ok(patched.includes('com.whatsapp'));
});

test('patchMainActivityWebView configures responsive WebView scaling and file access for Java & Kotlin', () => {
  const javaSample = `package com.balaghat.tracker;
import com.getcapacitor.BridgeActivity;
public class MainActivity extends BridgeActivity {
}`;
  const patchedJava = patchMainActivityWebView(javaSample, false);
  assert.ok(patchedJava.includes('settings.setAllowFileAccess(true);'));
  assert.ok(patchedJava.includes('settings.setUseWideViewPort(true);'));
  assert.ok(patchedJava.includes('settings.setLoadWithOverviewMode(false);'));
  assert.ok(patchedJava.includes('settings.setTextZoom(100);'));

  const ktSample = `package com.balaghat.tracker
import com.getcapacitor.BridgeActivity
class MainActivity : BridgeActivity() {
}`;
  const patchedKt = patchMainActivityWebView(ktSample, true);
  assert.ok(patchedKt.includes('allowFileAccess = true'));
  assert.ok(patchedKt.includes('useWideViewPort = true'));
  assert.ok(patchedKt.includes('loadWithOverviewMode = false'));
  assert.ok(patchedKt.includes('textZoom = 100'));
});
