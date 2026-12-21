import assert from 'node:assert/strict';
import test from 'node:test';
import type { Request, Response } from 'express';
import { createHttpTransferMetrics } from './httpTransferMetrics.js';

test('HTTP transfer metrics count API route bytes without retaining request or response bodies', () => {
  const metrics = createHttpTransferMetrics();
  const completions: Array<() => void> = [];
  const req = {
    path: '/api/customer-sync/diff',
    method: 'POST',
    headers: { 'content-length': '123' },
    baseUrl: '/api/customer-sync',
    route: { path: '/diff' },
    body: { record: 'PRIVATE_REQUEST_BODY_SHOULD_NOT_BE_RETAINED' },
  } as unknown as Request;
  const headers = new Map<string, number>([['content-length', 456]]);
  const res = {
    statusCode: 200,
    once: (_event: string, callback: () => void) => { completions.push(callback); return res; },
    getHeader: (name: string) => headers.get(name.toLowerCase()),
  } as unknown as Response;
  let calledNext = false;

  metrics.middleware(req, res, () => { calledNext = true; });
  assert.equal(calledNext, true);
  assert.equal(completions.length, 1);
  completions[0]();

  const snapshot = metrics.snapshot();
  assert.equal(snapshot.totals.requests, 1);
  assert.equal(snapshot.totals.requestBytes, 123);
  assert.equal(snapshot.totals.responseBytes, 456);
  assert.deepEqual(Object.keys(snapshot.byRoute), ['POST /api/customer-sync/diff']);
  assert.equal(snapshot.byRoute['POST /api/customer-sync/diff'].statuses['200'], 1);
  assert.ok(!JSON.stringify(snapshot).includes('PRIVATE_REQUEST_BODY_SHOULD_NOT_BE_RETAINED'));

  const getReq = {
    path: '/api/posts', method: 'GET', headers: {}, baseUrl: '/api/posts', route: { path: '/' },
  } as unknown as Request;
  const getRes = {
    statusCode: 204, once: (_event: string, callback: () => void) => { completions.push(callback); return getRes; },
    getHeader: () => undefined,
  } as unknown as Response;
  metrics.middleware(getReq, getRes, () => undefined);
  completions[1]();
  const afterGet = metrics.snapshot();
  assert.equal(afterGet.totals.requests, 2);
  assert.equal(afterGet.totals.unmeasuredRequestBytes, 0);
  assert.equal(afterGet.totals.unmeasuredResponseBytes, 0);
  assert.equal(afterGet.totals.requestBytes, 123);
  assert.equal(afterGet.totals.responseBytes, 456);
});
