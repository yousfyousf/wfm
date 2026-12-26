import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createUserApprovalStore,
  createUserWorkspacesStore,
} from './telemetryStore.ts';

/**
 * Multi-instance Cloud Run regression (fix/sync-restore-full-audit, 2026-12-26).
 *
 * Two in-memory store pairs share one durable "bus" (the Neon collection
 * storage). Instance A is the replica that handled a device registration and
 * saved an authenticated (usr_…) workspace; instance B is a cold replica
 * that only hydrates via refreshFromDurable() — the exact call POST
 * /api/workspace/restore now performs before matching.
 */

function sharedDurableBus() {
  const rows = new Map<string, { payload: unknown; version: number }>();
  const clone = (value: unknown): unknown =>
    value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const adapter = {
    loadCollection: async (collection: string): Promise<unknown | null> =>
      rows.has(collection) ? clone(rows.get(collection)!.payload) : null,
    loadCollectionIfChanged: async (
      collection: string,
      knownVersion: string | null | undefined,
    ): Promise<{ changed: boolean; version: string | null; payload?: unknown | null }> => {
      const row = rows.get(collection);
      const version = row ? String(row.version) : null;
      if (knownVersion !== undefined && knownVersion !== null && knownVersion === version) {
        return { changed: false, version };
      }
      return { changed: true, version, payload: row ? clone(row.payload) : null };
    },
    save: async (collection: string, data: unknown): Promise<string> => {
      const version = (rows.get(collection)?.version ?? 0) + 1;
      rows.set(collection, { payload: clone(data), version });
      return String(version);
    },
  };
  return adapter;
}

const DEVICE_SECRET_HASH = 'b'.repeat(64);
const NAME_A = 'محمود';
const PHONE_A = '0500000001';

async function seedInstanceA(adapter: ReturnType<typeof sharedDurableBus>) {
  const approvalA = createUserApprovalStore({ durableAdapter: adapter });
  const workspaceA = createUserWorkspacesStore({ durableAdapter: adapter });

  const request = approvalA.requestAccess({
    userKey: 'dev-a',
    deviceId: 'dev-a',
    operatorName: NAME_A,
    operatorPhone: PHONE_A,
    deviceSecretHash: DEVICE_SECRET_HASH,
    password: 'Str0ng!Pass',
  });
  const approved = approvalA.approveUserResult(request.userKey, 'auto-sync', {
    transfer: true,
  });
  assert.ok(approved.entry, 'auto-approval must approve the pending record');
  const publicId = approved.entry!.publicId;
  assert.match(
    String(publicId ?? ''),
    /^usr_[0-9a-f]{32}$/,
    'an approved identity must carry a usr_ public key',
  );
  await approvalA.flushPersistence();

  workspaceA.upsertWorkspace({
    ownerKey: publicId,
    deviceId: 'dev-a',
    operatorName: NAME_A,
    operatorPhone: PHONE_A,
    version: '2.0.96',
    programName: 'خطة الرصد',
    reports: [{ id: 'rep-a1', contractor: 'ق-1' }],
  });
  await workspaceA.flushPersistence();
  return { publicId: String(publicId) };
}

test('instance B restores instance A usr_* workspace and identity after refreshFromDurable', async () => {
  const adapter = sharedDurableBus();
  const { publicId } = await seedInstanceA(adapter);

  // Cold replica: empty memory until the durable refresh lands — this is
  // exactly the state POST /api/workspace/restore now handles.
  const approvalB = createUserApprovalStore({ durableAdapter: adapter });
  const workspaceB = createUserWorkspacesStore({ durableAdapter: adapter });
  assert.equal(
    workspaceB.getWorkspace(publicId),
    null,
    'cold memory must not hold instance A workspace yet',
  );

  await workspaceB.refreshFromDurable();
  await approvalB.refreshFromDurable();

  const restored = workspaceB.getWorkspace(publicId);
  assert.ok(restored, 'instance B must see instance A workspace after the durable refresh');
  assert.equal(restored!.operatorName, NAME_A);
  assert.ok(
    restored!.reports.some((report) => report.id === 'rep-a1'),
    'restored workspace keeps its reports',
  );

  const identityB = approvalB.getByDeviceId('dev-a');
  assert.equal(identityB?.status, 'approved');
  assert.equal(identityB?.publicId, publicId);
});

test('device-keyed save on a cold replica cannot claim, merge or delete another usr_* workspace', async () => {
  const adapter = sharedDurableBus();
  const { publicId } = await seedInstanceA(adapter);

  // Instance B hydrates its memory (like the snapshot route would), then an
  // UNAUTHENTICATED device-keyed save from the same person arrives from a
  // second device.
  const workspaceB = createUserWorkspacesStore({ durableAdapter: adapter });
  await workspaceB.initDurable();
  assert.ok(workspaceB.getWorkspace(publicId), 'hydrated replica sees the usr_* workspace');
  const reportsBefore = workspaceB.getWorkspace(publicId)!.reports.length;

  const summary = workspaceB.upsertWorkspace({
    deviceId: 'dev-b',
    operatorName: NAME_A,
    operatorPhone: PHONE_A,
    version: '2.0.96',
    programName: 'خطة أخرى',
    reports: [{ id: 'rep-b1', contractor: 'ق-9' }],
  });

  const authenticated = workspaceB.getWorkspace(publicId);
  assert.ok(authenticated, 'usr_* workspace must survive an unauthenticated sibling save');
  assert.equal(authenticated!.reports.length, reportsBefore, 'no silent merge into usr_* data');
  assert.notEqual(authenticated!.deviceId, 'dev-b', 'usr_* workspace is not claimed by dev-b');
  const dualDeletes = summary.pendingDualDeleteIds;
  assert.ok(
    !Array.isArray(dualDeletes) || !dualDeletes.includes(publicId),
    'usr_* workspace must never be proposed for dual-delete by an unauthenticated save',
  );
});
