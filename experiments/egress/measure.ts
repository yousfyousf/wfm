import { createPostgresSocialAdapterFromPool, SOCIAL_SNAPSHOT_COLLECTIONS } from '../../server/socialDurableStore.ts';

// Offline synthetic workload, not a live database or a measurement of Neon billing.
// Ten refreshes after warm-up: nine unchanged, one with a changed posts version.
const posts = Array.from({ length: 1000 }, (_, index) => ({ id: `synthetic-${index}`, text: 'x'.repeat(500) }));
const rows = new Map(SOCIAL_SNAPSHOT_COLLECTIONS.map((collection) => [collection, {
  payload: collection === 'posts' ? posts : [], version: 1,
}]));

async function run(versioned: boolean) {
  let queries = 0;
  const pool = {
    async query<T>(sql: string): Promise<{ rows: T[] }> {
      if (sql.startsWith('SELECT 1 FROM wfm_social_store')) return { rows: [] };
      queries++;
      if (sql.startsWith('SELECT collection, version FROM')) {
        return { rows: [...rows.entries()].map(([collection, row]) => ({ collection, version: row.version })) as T[] };
      }
      if (sql.startsWith('SELECT collection, payload, version FROM')) {
        return { rows: [...rows.entries()].map(([collection, row]) => ({ collection, payload: row.payload, version: row.version })) as T[] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
  rows.get('posts')!.version = 1;
  const adapter = createPostgresSocialAdapterFromPool(pool);
  let versions: Record<string, string | null> = {};
  const warm = await adapter.loadIfChanged!(versions);
  versions = warm.versions;
  const start = adapter.transferMetrics!();
  const startQueries = queries;
  for (let i = 0; i < 10; i++) {
    if (i === 9) rows.get('posts')!.version++;
    const result = await adapter.loadIfChanged!(versioned ? versions : {});
    versions = result.versions;
  }
  const end = adapter.transferMetrics!();
  const totals = (metrics: typeof end) => Object.values(metrics.byCollection).reduce((sum, m) => ({
    payloadBytes: sum.payloadBytes + m.payloadBytes,
    payloadReads: sum.payloadReads + m.payloadReads,
    versionChecks: sum.versionChecks + m.versionChecks,
  }), { payloadBytes: 0, payloadReads: 0, versionChecks: 0 });
  const before = totals(start);
  const after = totals(end);
  return {
    queries: queries - startQueries,
    payloadReads: after.payloadReads - before.payloadReads,
    payloadBytes: after.payloadBytes - before.payloadBytes,
    versionChecksAcrossCollections: after.versionChecks - before.versionChecks,
  };
}

const repeatedFullPayload = await run(false);
const versionChecked = await run(true);
console.log(JSON.stringify({
  scenario: '1000 synthetic posts, 10 refreshes after warm-up, 9 unchanged and 1 changed',
  repeatedFullPayload,
  versionChecked,
  avoidedPayloadBytes: repeatedFullPayload.payloadBytes - versionChecked.payloadBytes,
  scope: 'JSON payload size only; does not include version rows, SQL protocol, retries, HTTP, or Neon account-wide traffic',
}, null, 2));
