import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  assignDashboardRole,
  createDashboardRole,
  createDashboardRbacStore,
  deleteDashboardRole,
  getDashboardPermissions,
  normalizeDashboardRbacState,
  removeDashboardRoleAssignment,
  updateDashboardRole,
  type DashboardRbacState,
} from './dashboardRbac.js';

const NOW = new Date('2026-12-21T10:00:00.000Z');
const OWNER = 'owner@example.com';
const STAFF = 'analyst@example.com';

function role(permissions: string[] = ['users.view']) {
  return createDashboardRole({
    id: 'role-analyst-0001',
    nameAr: 'محلل',
    nameEn: 'Analyst',
    permissions,
    now: NOW,
  });
}

test('RBAC starts with no role assignments and grants no permissions by default', () => {
  const state = normalizeDashboardRbacState(undefined);
  assert.ok(state);
  assert.deepEqual(state.roles, []);
  assert.deepEqual(state.assignments, []);
  assert.deepEqual(getDashboardPermissions(state, STAFF), []);
});

test('RBAC rejects unknown permission keys in create, update, and persisted state', () => {
  assert.equal(role(['users.view', 'users.admin']), null);
  const initial: DashboardRbacState = {
    schemaVersion: 1,
    roles: [role()!],
    assignments: [],
  };
  assert.equal(updateDashboardRole(initial, 'role-analyst-0001', { permissions: ['users.view', 'users.admin'] }, NOW), null);
  assert.equal(normalizeDashboardRbacState({
    ...initial,
    roles: [{ ...initial.roles[0], permissions: ['users.admin'] }],
  }), null);
});

test('only explicit role assignments grant permissions and the owner cannot be assigned a staff role', () => {
  const created = role(['users.view']);
  assert.ok(created);
  const initial: DashboardRbacState = { schemaVersion: 1, roles: [created], assignments: [] };
  assert.deepEqual(getDashboardPermissions(initial, STAFF), []);
  assert.equal(assignDashboardRole(initial, OWNER.toUpperCase(), created.id, OWNER, NOW), null);
  const assigned = assignDashboardRole(initial, STAFF, created.id, OWNER, NOW);
  assert.ok(assigned);
  assert.deepEqual(getDashboardPermissions(assigned, 'ANALYST@example.com'), ['users.view']);
  assert.equal(getDashboardPermissions(assigned, OWNER).includes('users.export'), false);
});

test('deleting a role removes all assignments that point to it', () => {
  const created = role();
  assert.ok(created);
  const assigned = assignDashboardRole({ schemaVersion: 1, roles: [created], assignments: [] }, STAFF, created.id, OWNER, NOW);
  assert.ok(assigned);
  const deleted = deleteDashboardRole(assigned, created.id);
  assert.ok(deleted);
  assert.deepEqual(deleted.roles, []);
  assert.deepEqual(deleted.assignments, []);
  assert.deepEqual(getDashboardPermissions(deleted, STAFF), []);
});

test('role assignment removal rejects the owner and removes only the selected staff assignment', () => {
  const created = role();
  assert.ok(created);
  const first = assignDashboardRole({ schemaVersion: 1, roles: [created], assignments: [] }, STAFF, created.id, OWNER, NOW);
  assert.ok(first);
  const withSecond = assignDashboardRole(first, 'reader@example.com', created.id, OWNER, NOW);
  assert.ok(withSecond);
  assert.equal(removeDashboardRoleAssignment(withSecond, OWNER, OWNER), null);
  const removed = removeDashboardRoleAssignment(withSecond, STAFF, OWNER);
  assert.ok(removed);
  assert.equal(removed.assignments.length, 1);
  assert.equal(removed.assignments[0].email, 'reader@example.com');
});

test('Cloud Run disabled store fails closed instead of falling back to a local file', async () => {
  const store = createDashboardRbacStore({ disabled: true, filePath: '/tmp/wfm-rbac-must-not-write.json' });
  assert.deepEqual(await store.read(), { ok: false, error: 'unavailable' });
  assert.deepEqual(await store.replace({ schemaVersion: 1, roles: [], assignments: [] }), { ok: false, error: 'unavailable' });
  assert.equal(fs.existsSync('/tmp/wfm-rbac-must-not-write.json'), false);
});

test('CAS conflict refreshes the latest persisted state and rejects stale replacement', async () => {
  const firstRole = role(['users.view'])!;
  const newerRole = createDashboardRole({
    id: 'role-newer-00001',
    nameAr: 'مشاهد',
    nameEn: 'Viewer',
    permissions: ['community.posts.view'],
    now: NOW,
  })!;
  let stored: unknown = { schemaVersion: 1, roles: [firstRole], assignments: [] } satisfies DashboardRbacState;
  let version = 'v1';
  const adapter = {
    async loadCollection() { return stored; },
    async loadCollectionIfChanged(_collection: 'dashboardRbac', knownVersion: string | null) {
      return knownVersion === version
        ? { changed: false, version }
        : { changed: true, version, payload: stored };
    },
    async saveIfVersion(_collection: 'dashboardRbac', data: DashboardRbacState, expectedVersion: string | null) {
      if (expectedVersion !== version) return { saved: false, version };
      stored = data;
      version = `v${Number(version.slice(1)) + 1}`;
      return { saved: true, version };
    },
  };
  const store = createDashboardRbacStore({ adapter });
  const initial = await store.read();
  assert.ok(initial.ok);
  assert.equal(initial.version, 'v1');

  version = 'v2';
  stored = { schemaVersion: 1, roles: [newerRole], assignments: [] } satisfies DashboardRbacState;
  const staleWrite = await store.replace({ schemaVersion: 1, roles: [firstRole], assignments: [] });
  assert.equal(staleWrite.ok, false);
  if (!staleWrite.ok) assert.equal(staleWrite.error, 'conflict');
  const refreshed = await store.read();
  assert.ok(refreshed.ok);
  assert.deepEqual(refreshed.state.roles.map((item) => item.id), ['role-newer-00001']);
});

test('durable store failures are surfaced as unavailable without writing a fallback file', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-rbac-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const target = path.join(dir, 'rbac.json');
  const adapter = {
    async loadCollection() { throw new Error('database unavailable'); },
    async saveIfVersion() { throw new Error('database unavailable'); },
  };
  const store = createDashboardRbacStore({ adapter, filePath: target });
  assert.deepEqual(await store.read(), { ok: false, error: 'unavailable' });
  assert.deepEqual(await store.replace({ schemaVersion: 1, roles: [], assignments: [] }), { ok: false, error: 'unavailable' });
  assert.equal(fs.existsSync(target), false);
});

test('local file adapter persists valid RBAC state atomically and reports filesystem failure', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-rbac-file-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const filePath = path.join(dir, 'dashboard-rbac.json');
  const store = createDashboardRbacStore({ filePath });
  const created = role(['users.view']);
  assert.ok(created);
  const saved = await store.replace({ schemaVersion: 1, roles: [created], assignments: [] });
  assert.ok(saved.ok);
  const reloaded = await createDashboardRbacStore({ filePath }).read();
  assert.ok(reloaded.ok);
  assert.deepEqual(reloaded.state.roles, [created]);

  const invalidPath = path.join(dir, 'missing-parent', 'rbac.json');
  fs.mkdirSync(invalidPath, { recursive: true });
  const brokenStore = createDashboardRbacStore({ filePath: invalidPath });
  const failedSave = await brokenStore.replace({ schemaVersion: 1, roles: [], assignments: [] });
  assert.equal(failedSave.ok, false);
  if (!failedSave.ok) assert.equal(failedSave.error, 'unavailable');
});
