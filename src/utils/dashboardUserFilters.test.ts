import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countDashboardUserRows,
  filterDashboardUserRows,
  getSyncOnlyDashboardUsers,
  type DashboardUserFilterRow,
} from './dashboardUserFilters';

const defaultProgram = 'Tracking System';

const workspace = (patch: Partial<DashboardUserFilterRow>): DashboardUserFilterRow => ({
  userKey: 'workspace-1',
  deviceId: 'device-1',
  operatorName: 'أحمد',
  operatorPhone: '+966501234567',
  programName: defaultProgram,
  isBanned: false,
  ...patch,
});

const request = (patch: Partial<DashboardUserFilterRow>): DashboardUserFilterRow => ({
  userKey: 'request-1',
  deviceId: 'device-2',
  operatorName: 'سارة',
  operatorPhone: '0559876543',
  isBanned: false,
  ...patch,
});

const options = (patch: Partial<Parameters<typeof filterDashboardUserRows>[1]> = {}) => ({
  search: '',
  status: 'all' as const,
  program: 'ALL',
  defaultProgram,
  ...patch,
});

test('sync-only users are deduplicated against workspaces by key or phone', () => {
  const workspaces = [workspace({ userKey: 'same-key' }), workspace({ userKey: 'workspace-phone', operatorPhone: '0501234567' })];
  const requests = [
    request({ userKey: 'same-key' }),
    request({ userKey: 'different-key', operatorPhone: '+966501234567' }),
    request({ userKey: 'only-request', operatorPhone: '0550000000' }),
  ];
  assert.deepEqual(getSyncOnlyDashboardUsers(requests, workspaces).map((row) => row.userKey), ['only-request']);
});

test('search filters sync-only user cards instead of leaving unrelated requests visible', () => {
  const users = [request({ userKey: 'sara', operatorName: 'سارة خالد' }), request({ userKey: 'khalid', operatorName: 'خالد علي' })];
  assert.deepEqual(filterDashboardUserRows(users, options({ search: 'سارة' })).map((row) => row.userKey), ['sara']);
  assert.deepEqual(filterDashboardUserRows(users, options({ search: '0550000000' })).map((row) => row.userKey), []);
});

test('active and banned filters and counters include unique sync-only users', () => {
  const workspaces = [workspace({ userKey: 'active' }), workspace({ userKey: 'banned', isBanned: true })];
  const syncOnly = [request({ userKey: 'pending', isBanned: false }), request({ userKey: 'banned-sync', isBanned: true })];
  assert.deepEqual(filterDashboardUserRows(syncOnly, options({ status: 'banned' })).map((row) => row.userKey), ['banned-sync']);
  assert.deepEqual(filterDashboardUserRows(syncOnly, options({ status: 'active' })).map((row) => row.userKey), ['pending']);
  assert.deepEqual(countDashboardUserRows(workspaces, syncOnly), { all: 4, active: 2, banned: 2 });
});

test('sync-only rows use the default program for program filtering', () => {
  const syncOnly = [request({ userKey: 'legacy' }), request({ userKey: 'other', programName: 'Other Program' })];
  assert.deepEqual(filterDashboardUserRows(syncOnly, options({ program: defaultProgram })).map((row) => row.userKey), ['legacy']);
});
