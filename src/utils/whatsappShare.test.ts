import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMonthExcelFilename,
  buildWhatsAppProtocolUrl,
  buildWhatsAppSummaryMessage,
  buildWhatsAppWebUrl,
  normalizeWhatsAppPhone,
  triggerBlobDownload,
} from './whatsappShare';
import { INITIAL_SEED_REPORTS } from './reportLogic';

test('normalizes WhatsApp phone numbers and builds protocol/web URLs cleanly', () => {
  assert.equal(normalizeWhatsAppPhone('+966 50 123-4567'), '966501234567');
  assert.equal(normalizeWhatsAppPhone('00201012345678'), '201012345678');
  assert.equal(normalizeWhatsAppPhone(''), '');

  const protoWithPhone = buildWhatsAppProtocolUrl('+966501234567', 'مرحبا');
  assert.ok(protoWithPhone.startsWith('whatsapp://send?'));
  assert.ok(protoWithPhone.includes('phone=966501234567'));
  assert.ok(protoWithPhone.includes('text='));

  const protoNoPhone = buildWhatsAppProtocolUrl('', 'ملف الشهر');
  assert.ok(protoNoPhone.startsWith('whatsapp://send?text='));
  assert.equal(protoNoPhone.includes('phone='), false);

  const webWithPhone = buildWhatsAppWebUrl('966501234567', 'تقرير');
  assert.ok(webWithPhone.startsWith('https://wa.me/966501234567?text='));

  const webNoPhone = buildWhatsAppWebUrl('', 'تقرير');
  assert.ok(webNoPhone.startsWith('https://wa.me/?text='));
});

test('builds month Excel filename and Arabic WhatsApp summary message', () => {
  const filename = buildMonthExcelFilename('متابعة البلاغات.xlsx', '11-2026');
  assert.equal(filename, 'متابعة البلاغات_11-2026.xlsx');

  const novReports = INITIAL_SEED_REPORTS.filter(
    (r) => r.monthYear === '11-2026'
  );
  const msg = buildWhatsAppSummaryMessage({
    selectedMonth: '11-2026',
    monthReports: novReports,
    alertSettings: {
      alertsEnabled: true,
      maxDelayMinutesThreshold: 15,
      approachingMinutesWindow: 5,
    },
    excelFilename: filename,
  });

  assert.ok(msg.includes('11-2026'));
  assert.ok(msg.includes('إجمالي البلاغات: 2'));
  assert.ok(msg.includes('البلاغات المتجاوزة للحد (15 دقيقة): 2'));
  assert.ok(msg.includes('متابعة البلاغات_11-2026.xlsx'));
});

test('triggerBlobDownload uses Capacitor Filesystem + Share in the Android APK (no WebView blob downloads)', async () => {
  const calls: Array<{ plugin: string; opts: Record<string, unknown> }> = [];
  const g = globalThis as unknown as { window?: unknown };
  const previousWindow = g.window;
  g.window = {
    Capacitor: {
      Plugins: {
        Filesystem: {
          writeFile: async (opts: Record<string, unknown>) => {
            calls.push({ plugin: 'Filesystem', opts });
            return { uri: 'file:///cache/export.xlsx' };
          },
        },
        Share: {
          share: async (opts: Record<string, unknown>) => {
            calls.push({ plugin: 'Share', opts });
          },
        },
      },
    },
    setTimeout,
  };
  try {
    triggerBlobDownload(new Blob(['xlsx-bytes']), 'export.xlsx');
    // triggerBlobDownload is fire-and-forget; let the native path settle.
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(calls.length, 2);
    assert.equal(calls[0].plugin, 'Filesystem');
    assert.equal(calls[0].opts.path, 'export.xlsx');
    assert.equal(calls[0].opts.directory, 'CACHE');
    assert.equal(calls[1].plugin, 'Share');
    assert.equal(calls[1].opts.url, 'file:///cache/export.xlsx');
  } finally {
    g.window = previousWindow;
  }
});
