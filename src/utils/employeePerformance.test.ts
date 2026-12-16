import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildEmployeePerformance } from './employeePerformance';

test('employee performance aggregates real actions per employee', () => {
  const now = new Date('2026-12-16T12:00:00Z');
  const rows = buildEmployeePerformance([
    { operatorName: 'أحمد', operatorPhone: '0501', actionType: 'CREATE_REPORT', timestamp: '2026-12-16T08:00:00Z', reportId: '1' },
    { operatorName: 'أحمد', operatorPhone: '0501', actionType: 'UPDATE_REPORT', timestamp: '2026-12-15T08:00:00Z', reportId: '1' },
    { operatorName: 'سارة', operatorPhone: '0502', actionType: 'EXPORT_DATA', timestamp: '2026-12-16T09:00:00Z' },
  ], [{ operatorName: 'أحمد', operatorPhone: '0501', reportsCount: 7 }], false, now);
  assert.equal(rows[0].name, 'أحمد');
  assert.equal(rows[0].createdReports, 1);
  assert.equal(rows[0].updatedReports, 1);
  assert.equal(rows[0].uniqueReports, 1);
  assert.equal(rows[0].workspaceReports, 7);
  assert.equal(rows[0].daily.length, 14);
  assert.equal(rows[1].exports, 1);
});
