import assert from 'node:assert/strict';
import test from 'node:test';
import { formatSqlErrorCause, sanitizeTelemetryText } from '../src/db/telemetry.ts';
import { isTransientPoolDisconnectError } from '../src/db/index.ts';

test('sanitizeTelemetryText strips NUL bytes, trims, applies fallback and max length', () => {
  assert.equal(sanitizeTelemetryText('abc\0def\0', 'fb'), 'abcdef');
  assert.equal(sanitizeTelemetryText('   \0  ', 'fallback'), 'fallback');
  assert.equal(sanitizeTelemetryText(null, 'unknown'), 'unknown');
  assert.equal(sanitizeTelemetryText(undefined, ''), '');
  assert.equal(sanitizeTelemetryText('x'.repeat(100), 'fb', 10), 'xxxxxxxxxx');
});

test('formatSqlErrorCause extracts Postgres code, message, and detail from DrizzleQueryError-like shapes', () => {
  const err = Object.assign(new Error('Failed query: insert into "telemetry_events"...'), {
    cause: Object.assign(new Error('invalid byte sequence for encoding "UTF8": 0x00'), {
      code: '22021',
      detail: 'bad input',
    }),
  });
  const formatted = formatSqlErrorCause(err);
  assert.equal(formatted, '[22021] invalid byte sequence for encoding "UTF8": 0x00 (bad input)');
  assert.equal(formatSqlErrorCause('plain failure'), 'plain failure');
});

test('isTransientPoolDisconnectError recognizes closed-pool and timeout disconnects', () => {
  assert.equal(isTransientPoolDisconnectError(new Error('Cannot use a pool after calling end on the pool')), true);
  assert.equal(isTransientPoolDisconnectError(new Error('Connection terminated due to connection timeout')), true);
  assert.equal(isTransientPoolDisconnectError(new Error('Connection terminated unexpectedly')), true);
  assert.equal(isTransientPoolDisconnectError(Object.assign(new Error('terminating'), { code: '57P01' })), true);
  assert.equal(isTransientPoolDisconnectError(Object.assign(new Error('syntax error'), { code: '42601' })), false);
});
