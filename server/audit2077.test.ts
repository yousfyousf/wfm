import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const server = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf-8');
const dashboard = fs.readFileSync(
  path.join(process.cwd(), 'src/components/OwnerDashboardView.tsx'),
  'utf-8'
);

test('audit 2.0.77: rate limits + ids cap on customer-sync/diff and ack-dual-deletes', () => {
  assert.ok(server.includes("takeRateLimitSlot(`customer-sync:${actor.callerKey}`"));
  assert.ok(server.includes("takeRateLimitSlot(`ack-dual-deletes:${actor.callerKey}`"));
  assert.ok(server.includes('body.ids.length > 1000'));
  assert.ok(server.includes('body.deletedKeys.length > 10000'));
});

test('audit 2.0.77: users endpoints return Arabic errors without DB leak', () => {
  assert.ok(!server.includes("res.status(503).json({ error: msg })"));
  assert.ok(server.includes('تعذّر جلب قائمة المستخدمين مؤقتًا'));
  assert.ok(server.includes('تعذّرت مزامنة بيانات المستخدم مؤقتًا'));
  assert.ok(!server.includes("error: 'Missing user credentials in token'"));
});

test('audit 2.0.77: dashboard mobile tab bar includes backup; registered-users via origins helper with visible error', () => {
  assert.ok(dashboard.includes('data-testid="dashboard-tab-backup"'));
  assert.ok(dashboard.includes('الحفظ الدائم والنسخ الاحتياطي'));
  assert.ok(!dashboard.includes("fetch('/api/dashboard/registered-users'"));
  assert.ok(!dashboard.includes('fetch(`/api/dashboard/registered-users/'));
  assert.ok(dashboard.includes('getJsonFromBackendEndpoints'));
  assert.ok(dashboard.includes('data-testid="registered-users-error"'));
  assert.ok(dashboard.includes('setRegisteredUsersError'));
});
