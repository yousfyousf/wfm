import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { UserApprovalGate } from './UserApprovalGate';

test('UserApprovalGate renders the pending waiting screen with operator identity', () => {
  const html = renderToString(
    React.createElement(UserApprovalGate, {
      operatorName: 'أحمد محمد',
      operatorPhone: '+966500000000',
      onOpenDashboard: () => undefined,
      onIdentityChanged: () => undefined,
    })
  );

  assert.match(html, /data-testid="user-approval-gate"/);
  assert.match(html, /في انتظار موافقة المالك/);
  assert.match(html, /data-testid="approval-gate-status"/);
  assert.match(html, /قيد المراجعة/);
  assert.match(html, /data-testid="approval-gate-check-btn"/);
  assert.match(html, /data-testid="approval-gate-dashboard-btn"/);
  assert.match(html, /تسجيل دخول الداشبورد/);
  assert.match(html, /data-testid="approval-gate-edit-identity-btn"/);
  assert.match(html, /تغيير الاسم ورقم التليفون/);
  assert.ok(
    html.indexOf('approval-gate-dashboard-btn') < html.indexOf('في انتظار موافقة المالك'),
    'dashboard login must be at the top of the gate'
  );
  assert.match(html, /أحمد محمد/);
  assert.match(html, /\+966500000000/);
  // Pending users must never get an "approved" affordance inside the gate.
  assert.doesNotMatch(html, /تم الاعتماد/);
});

test('userApproval helpers expose the backend approval contract', async () => {
  // Stub the network at globalThis.fetch so no live backend is needed.
  // telemetrySync resolves `fetch` at call time, so this intercepts cleanly.
  // (ESM namespace objects are frozen — module-level monkey-patching is not
  // possible under node:test.)
  const statusCalls: string[] = [];
  const postCalls: unknown[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (init?.method && String(init.method).toUpperCase() === 'POST') {
      postCalls.push(body);
      return new Response(
        JSON.stringify({ ok: true, status: 'pending', approved: false }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    statusCalls.push(url);
    return new Response(
      JSON.stringify({ ok: true, status: 'pending', approved: false }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const mod = await import('../utils/userApproval');
    const { getUserApprovalKey, fetchUserApprovalStatus, requestUserAccess } = mod;

    // Node environment: device id falls back to 'server_node'.
    assert.equal(getUserApprovalKey(), 'server_node');

    const status = await fetchUserApprovalStatus();
    assert.equal(status.status, 'pending');
    assert.equal(status.approved, false);
    assert.ok(statusCalls.length >= 1, 'status GET must hit the network');
    assert.match(statusCalls[0], /user-approval\/status/);

    const submitted = await requestUserAccess({
      operatorName: 'اختبار',
      operatorPhone: '+966500000000',
    });
    assert.equal(submitted.status, 'pending');
    assert.ok(postCalls.length >= 1, 'request POST must hit the network');
    const payload = postCalls[0] as Record<string, unknown>;
    assert.equal(payload.operatorName, 'اختبار');
    assert.equal(payload.operatorPhone, '+966500000000');
    assert.equal(payload.deviceId, 'server_node');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
