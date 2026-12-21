import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSqlConfigured,
  parseDatabaseUrl,
  resolvePoolConfig,
  sslOptionForMode,
} from '../src/db/index';

test('DATABASE_URL: Neon pooled URL parses with TLS and drops unknown params', () => {
  const cfg = parseDatabaseUrl(
    'postgresql://wfm_owner:p%40ss%3Aword@ep-cool-name-123456-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require'
  );
  assert.ok(cfg);
  assert.equal(cfg.source, 'database_url');
  assert.equal(cfg.host, 'ep-cool-name-123456-pooler.eu-central-1.aws.neon.tech');
  assert.equal(cfg.port, 5432);
  assert.equal(cfg.user, 'wfm_owner');
  assert.equal(cfg.password, 'p@ss:word');
  assert.equal(cfg.database, 'neondb');
  assert.deepEqual(cfg.ssl, { rejectUnauthorized: true });
  assert.equal(cfg.max, 3);
});

test('DATABASE_URL: Supabase pooler URL keeps custom port and user', () => {
  const cfg = parseDatabaseUrl(
    'postgres://postgres.abcdefghijklmnopqrst:secret@aws-0-eu-central-1.pooler.supabase.com:6543/postgres'
  );
  assert.ok(cfg);
  assert.equal(cfg.host, 'aws-0-eu-central-1.pooler.supabase.com');
  assert.equal(cfg.port, 6543);
  assert.equal(cfg.user, 'postgres.abcdefghijklmnopqrst');
  assert.equal(cfg.database, 'postgres');
  // No sslmode in the string, but a remote host still gets TLS.
  assert.deepEqual(cfg.ssl, { rejectUnauthorized: false });
});

test('DATABASE_URL: sslmode variants map to pg ssl options', () => {
  assert.equal(sslOptionForMode('disable', 'db.example.com'), undefined);
  assert.deepEqual(sslOptionForMode('verify-full', 'db.example.com'), {
    rejectUnauthorized: true,
  });
  assert.deepEqual(sslOptionForMode('verify-ca', 'db.example.com'), {
    rejectUnauthorized: true,
  });
  assert.deepEqual(sslOptionForMode('no-verify', 'db.example.com'), {
    rejectUnauthorized: false,
  });
  assert.equal(sslOptionForMode(null, 'localhost'), undefined);
  assert.equal(sslOptionForMode(undefined, '127.0.0.1'), undefined);
  assert.deepEqual(sslOptionForMode(null, 'db.example.com'), {
    rejectUnauthorized: false,
  });
  assert.deepEqual(sslOptionForMode('require', 'ep-x-pooler.eu-central-1.aws.neon.tech'), {
    rejectUnauthorized: true,
  });
  assert.deepEqual(sslOptionForMode(null, 'ep-x.eu-central-1.aws.neon.tech'), {
    rejectUnauthorized: true,
  });
  assert.deepEqual(sslOptionForMode('disable', 'ep-x.eu-central-1.aws.neon.tech'), {
    rejectUnauthorized: true,
  });
  assert.deepEqual(sslOptionForMode('no-verify', 'ep-x.eu-central-1.aws.neon.tech'), {
    rejectUnauthorized: false,
  });

  const local = parseDatabaseUrl('postgres://dev:dev@localhost:5433/wfm_dev');
  assert.ok(local);
  assert.equal(local.ssl, undefined);
  assert.equal(local.port, 5433);
});

test('DATABASE_URL: invalid values are rejected, not silently used', () => {
  assert.equal(parseDatabaseUrl(''), null);
  assert.equal(parseDatabaseUrl(undefined), null);
  assert.equal(parseDatabaseUrl('not a url'), null);
  assert.equal(parseDatabaseUrl('mysql://user:pass@host/db'), null);
  assert.equal(parseDatabaseUrl('postgres://user:pass@host/'), null);
  assert.equal(parseDatabaseUrl('postgres:///db'), null);
  assert.equal(isSqlConfigured({ DATABASE_URL: 'garbage' }), false);
  assert.equal(
    isSqlConfigured({ DATABASE_URL: 'postgres://u:p@host.example.com/db' }),
    true
  );
});

test('resolvePoolConfig: DATABASE_URL wins over SQL_*, SQL_* still works', () => {
  const both = resolvePoolConfig({
    DATABASE_URL: 'postgres://u:p@ep-x.aws.neon.tech/neondb?sslmode=require',
    SQL_HOST: '10.0.0.5',
    SQL_USER: 'sql_user',
    SQL_DB_NAME: 'sql_db',
  });
  assert.equal(both?.source, 'database_url');
  assert.equal(both?.host, 'ep-x.aws.neon.tech');

  const invalidPrimaryDoesNotFallThrough = resolvePoolConfig({
    DATABASE_URL: 'not-a-postgres-url',
    SQL_HOST: 'different-db.internal',
    SQL_USER: 'sql_user',
    SQL_DB_NAME: 'sql_db',
  });
  assert.equal(invalidPrimaryDoesNotFallThrough, null);

  const sqlOnly = resolvePoolConfig({
    SQL_HOST: '10.0.0.5',
    SQL_PORT: '5433',
    SQL_USER: 'sql_user',
    SQL_PASSWORD: 'pw',
    SQL_DB_NAME: 'sql_db',
  });
  assert.equal(sqlOnly?.source, 'sql_env');
  assert.equal(sqlOnly?.port, 5433);
  // Cloud SQL default stays no-TLS unless explicitly requested.
  assert.equal(sqlOnly?.ssl, undefined);
  assert.equal(sqlOnly?.max, 5);

  const sqlTls = resolvePoolConfig({ SQL_HOST: 'db.example.com', SQL_SSL: 'true' });
  assert.deepEqual(sqlTls?.ssl, { rejectUnauthorized: false });

  const capped = resolvePoolConfig({
    DATABASE_URL: 'postgres://u:p@host.example.com/db',
    SQL_POOL_MAX: '50',
  });
  assert.equal(capped?.max, 10);

  assert.equal(resolvePoolConfig({}), null);
  assert.equal(isSqlConfigured({ SQL_HOST: '127.0.0.1' }), true);
});
