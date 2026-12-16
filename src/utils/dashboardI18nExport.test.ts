import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveDashboardActionLabel } from './dashboardExcelExport';
import { telemetryEventsToTabular } from './bulkExport';

test('dashboard export labels/headers localize to English, Arabic by default', () => {
  assert.equal(resolveDashboardActionLabel('CREATE_REPORT', true), 'Add Report');
  assert.equal(resolveDashboardActionLabel('BAN_USER', true), 'Ban / Unban');
  assert.equal(resolveDashboardActionLabel('CREATE_REPORT'), 'إضافة بلاغ');

  const en = telemetryEventsToTabular([], true);
  assert.equal(en.headers[0], '#');
  assert.ok(en.headers.includes('User'));
  assert.ok(en.headers.includes('Owner Notes'));

  const ar = telemetryEventsToTabular([]);
  assert.equal(ar.headers[0], 'م');
  assert.ok(ar.headers.includes('ملاحظات المالك'));
});
