import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countFlowmeterPhotos,
  countFlowmeterReadings,
  flowmeterIdbKey,
  flowmeterLegacyKey,
  loadFlowmeterStored,
  isEmptyFlowmeterState,
  mergeFlowmeterStates,
  normalizeFlowmeterState,
  relievePreUpgradeBackup,
  saveFlowmeterStored,
  type FlowmeterAsyncKv,
  type FlowmeterLsLike,
  type FlowmeterStoredState,
} from './flowmeterStorage';
import {
  createPreUpgradeBackup,
  PRE_UPGRADE_BACKUP_KEY,
  IDB_PRE_UPGRADE_BACKUP_KEY,
} from './appStorage';

/** localStorage وهمي بحصة صارمة يرمي QuotaExceededError عند الامتلاء. */
class FakeLs implements FlowmeterLsLike {
  map = new Map<string, string>();
  constructor(private quotaChars: number) {}
  get length() {
    return this.map.size;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    const total =
      [...this.map.entries()].reduce(
        (sum, [key, val]) => sum + (key === k ? 0 : key.length + val.length),
        0
      ) +
      k.length +
      v.length;
    if (total > this.quotaChars) {
      const err = new Error('quota');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  usedChars() {
    return [...this.map.entries()].reduce((s, [k, v]) => s + k.length + v.length, 0);
  }
}

class FakeKv implements FlowmeterAsyncKv {
  map = new Map<string, unknown>();
  failPut = false;
  corruptOnGet = false;
  async get(key: string) {
    const v = this.map.get(key);
    if (this.corruptOnGet && v && typeof v === 'object') {
      return { data: {}, photos: {} };
    }
    return v === undefined ? null : structuredClone(v);
  }
  async put(key: string, value: unknown) {
    if (this.failPut) return false;
    this.map.set(key, structuredClone(value));
    return true;
  }
}

const photo = (chars: number) => `data:image/jpeg;base64,${'A'.repeat(chars)}`;

function bigState(months: number, photoChars: number): FlowmeterStoredState {
  const state: FlowmeterStoredState = { data: {}, photos: {} };
  for (let m = 1; m <= months; m += 1) {
    const monthKey = `2026-${String(m).padStart(2, '0')}`;
    state.data[monthKey] = {
      'الدارة FS': {
        [`${monthKey}-01`]: { before: 100 * m, after: 100 * m + 25, updatedAt: 1000 + m },
        [`${monthKey}-02`]: { before: 200 * m, after: 200 * m + 40, updatedAt: 2000 + m },
      },
    };
    state.photos[monthKey] = { 'الدارة FS': photo(photoChars) };
  }
  return state;
}

test('quota-full localStorage: readings recovered, migrated to IDB, space freed, new saves work', async () => {
  const tabId = 'tab-1';
  const legacyKey = flowmeterLegacyKey(tabId);
  const state = bigState(6, 120_000); // ~720k chars of photos + readings
  const raw = JSON.stringify(state);
  // نسخة ما قبل الترقية القديمة تكرر المفتاح الضخم + بلاغات: الحصة ممتلئة
  const backup = JSON.stringify({
    fromVersion: '2.0.32',
    toVersion: '2.0.33',
    data: { [legacyKey]: raw, balaghat_reports_v1: '[{"id":"r1"}]' },
  });
  const ls = new FakeLs(1_450_000);
  ls.map.set('balaghat_reports_v1', '[{"id":"r1"}]');
  ls.map.set(legacyKey, raw);
  ls.map.set(PRE_UPGRADE_BACKUP_KEY, backup);
  assert.ok(ls.usedChars() > 1_400_000, 'الحصة شبه ممتلئة قبل الإصلاح');
  assert.throws(() => ls.setItem('balaghat_new_photo', photo(120_000)), /quota/);

  const kv = new FakeKv();
  const loaded = await loadFlowmeterStored(tabId, { ls, kv });
  assert.equal(countFlowmeterReadings(loaded.state), 12);
  assert.equal(countFlowmeterPhotos(loaded.state), 6);
  assert.equal(loaded.migrated, true);
  assert.ok(loaded.freedChars > 1_350_000, `حُررت مساحة كبيرة: ${loaded.freedChars}`);
  // المفتاح القديم صار علامة صغيرة، والنسخة الاحتياطية نُقلت إلى IDB قابلة للاسترجاع
  assert.ok((ls.getItem(legacyKey) || '').length < 300);
  assert.equal(ls.getItem(PRE_UPGRADE_BACKUP_KEY), null);
  assert.equal(kv.map.get(IDB_PRE_UPGRADE_BACKUP_KEY), backup);
  assert.ok(ls.usedChars() < 10_000);

  // حفظ جديد أكبر من الحصة القديمة كلها ينجح الآن في IndexedDB
  const bigger = bigState(12, 400_000);
  const saved = await saveFlowmeterStored(tabId, bigger, { ls, kv });
  assert.deepEqual(saved, { ok: true, via: 'idb' });
  const reloaded = await loadFlowmeterStored(tabId, { ls, kv });
  assert.equal(countFlowmeterReadings(reloaded.state), 24);
  assert.equal(countFlowmeterPhotos(reloaded.state), 12);
});

test('readings showing zero: orphan tab key and backup-only month are recovered once, deletions stay deleted', async () => {
  const tabId = 'tab-new';
  const ls = new FakeLs(5_000_000);
  const kv = new FakeKv();
  // المفتاح الحالي فارغ/علامة، والبيانات تحت معرّف تبويب قديم + شهر في النسخة الاحتياطية فقط
  const orphan = bigState(2, 1000);
  ls.map.set(flowmeterLegacyKey('tab-old'), JSON.stringify(orphan));
  const backupOnly: FlowmeterStoredState = {
    data: { '2025-12': { 'الدارة FS': { '2025-12-31': { before: 1, after: 9 } } } },
    photos: {},
  };
  ls.map.set(
    PRE_UPGRADE_BACKUP_KEY,
    JSON.stringify({
      data: { [flowmeterLegacyKey('tab-old')]: JSON.stringify(backupOnly) },
    })
  );

  const loaded = await loadFlowmeterStored(tabId, { ls, kv });
  assert.equal(countFlowmeterReadings(loaded.state), 5);
  assert.ok(loaded.recoveredFrom.length > 0);
  assert.equal(loaded.migrated, true);

  // حذف قراءة ثم إعادة تحميل: لا تعود من النسخة الاحتياطية/اليتيم
  const afterDelete = structuredClone(loaded.state);
  delete afterDelete.data['2025-12'];
  assert.equal((await saveFlowmeterStored(tabId, afterDelete, { ls, kv })).ok, true);
  const reloaded = await loadFlowmeterStored(tabId, { ls, kv });
  assert.equal(reloaded.state.data['2025-12'], undefined);
  assert.equal(countFlowmeterReadings(reloaded.state), 4);
});

test('migration failure keeps the localStorage original byte-identical and still shows data', async () => {
  const tabId = 'tab-1';
  const legacyKey = flowmeterLegacyKey(tabId);
  const raw = JSON.stringify(bigState(3, 50_000));
  for (const mode of ['failPut', 'corruptOnGet'] as const) {
    const ls = new FakeLs(5_000_000);
    ls.map.set(legacyKey, raw);
    const kv = new FakeKv();
    kv[mode] = true;
    const loaded = await loadFlowmeterStored(tabId, { ls, kv });
    assert.equal(loaded.migrated, false, mode);
    assert.equal(countFlowmeterReadings(loaded.state), 6, mode);
    assert.equal(ls.getItem(legacyKey), raw, `الأصل لم يُمس (${mode})`);
  }
});

test('empty state never overwrites existing readings unless explicitly allowed', async () => {
  const tabId = 'tab-1';
  const ls = new FakeLs(5_000_000);
  const kv = new FakeKv();
  const state = bigState(1, 1000);
  assert.equal((await saveFlowmeterStored(tabId, state, { ls, kv })).ok, true);
  const refused = await saveFlowmeterStored(tabId, { data: {}, photos: {} }, { ls, kv });
  assert.equal(refused.ok, false);
  assert.equal(refused.refusedEmptyOverwrite, true);
  const loaded = await loadFlowmeterStored(tabId, { ls, kv });
  assert.equal(countFlowmeterReadings(loaded.state), 2);
  const allowed = await saveFlowmeterStored(
    tabId,
    { data: {}, photos: {} },
    { ls, kv, allowEmpty: true }
  );
  assert.equal(allowed.ok, true);
});

test('IDB unavailable: falls back to localStorage after safely pruning a duplicate backup', async () => {
  const tabId = 'tab-1';
  const legacyKey = flowmeterLegacyKey(tabId);
  const ls = new FakeLs(900_000);
  const reports = '[{"id":"r1"}]';
  ls.map.set('balaghat_reports_v1', reports);
  // نسخة احتياطية مكررة حرفياً من قيم موجودة: حذفها لا يفقد شيئاً
  ls.map.set(
    PRE_UPGRADE_BACKUP_KEY,
    JSON.stringify({ data: { balaghat_reports_v1: reports, filler: 'x'.repeat(600_000) } })
  );
  ls.map.set('filler', 'x'.repeat(600_000));
  const kv = new FakeKv();
  kv.failPut = true;
  const state = bigState(1, 200_000);
  const saved = await saveFlowmeterStored(tabId, state, { ls, kv });
  assert.deepEqual(saved, { ok: true, via: 'localStorage' });
  assert.equal(ls.getItem(PRE_UPGRADE_BACKUP_KEY), null);
  assert.equal(ls.getItem('filler'), 'x'.repeat(600_000), 'الأصل باقٍ');
  assert.equal(countFlowmeterReadings(JSON.parse(ls.getItem(legacyKey)!)), 2);
});

test('relievePreUpgradeBackup keeps a sole-copy backup when IDB transfer fails', async () => {
  const ls = new FakeLs(5_000_000);
  const backup = JSON.stringify({ data: { balaghat_gone_v1: 'sole-copy' } });
  ls.map.set(PRE_UPGRADE_BACKUP_KEY, backup);
  const kv = new FakeKv();
  kv.failPut = true;
  const result = await relievePreUpgradeBackup({ ls, kv });
  assert.equal(result.removed, false);
  assert.equal(ls.getItem(PRE_UPGRADE_BACKUP_KEY), backup);
});

test('merge: newer updatedAt wins conflicts, union keeps everything else', () => {
  const primary: FlowmeterStoredState = {
    data: { '2026-01': { R: { '2026-01-01': { before: 10, after: 20, updatedAt: 5 } } } },
    photos: { '2026-01': { R: 'p-primary' } },
  };
  const secondary: FlowmeterStoredState = {
    data: {
      '2026-01': {
        R: {
          '2026-01-01': { before: 1, after: 2, updatedAt: 9 },
          '2026-01-02': { before: 3, after: 4 },
        },
      },
    },
    photos: { '2026-01': { S: 'p-secondary' } },
  };
  const merged = mergeFlowmeterStates(primary, secondary);
  assert.equal(merged.data['2026-01'].R['2026-01-01'].before, 1);
  assert.equal(merged.data['2026-01'].R['2026-01-02'].after, 4);
  assert.deepEqual(merged.photos['2026-01'], { S: 'p-secondary', R: 'p-primary' });
});

test('createPreUpgradeBackup no longer duplicates huge values into localStorage', () => {
  const ls = new FakeLs(5_000_000);
  const legacyKey = flowmeterLegacyKey('tab-1');
  ls.map.set(legacyKey, JSON.stringify(bigState(4, 200_000))); // ~800k chars
  ls.map.set('balaghat_settings_v1', '{"theme":"dark"}');
  const result = createPreUpgradeBackup('2.0.33', '2.0.34', ls);
  assert.equal(result.created, true);
  assert.ok(result.keys.includes(legacyKey));
  const parsed = JSON.parse(ls.getItem(PRE_UPGRADE_BACKUP_KEY)!);
  assert.equal(parsed.data[legacyKey], undefined, 'القيمة الضخمة ليست في نسخة localStorage');
  assert.deepEqual(parsed.oversizedKeys, [legacyKey]);
  assert.equal(parsed.data.balaghat_settings_v1, '{"theme":"dark"}');
  assert.ok((ls.getItem(PRE_UPGRADE_BACKUP_KEY) || '').length < 1000);
  assert.ok(flowmeterIdbKey('tab-1').includes('tab-1'));
});


test('custom places persist, newest list wins merges, deleted places never resurrect', () => {
  const custom: FlowmeterStoredState = {
    data: {},
    photos: {},
    regions: [{ city: '', name: 'حي النرجس', meter: 'own' }],
    regionsUpdatedAt: 2000,
  };
  // normalize round-trips the custom list
  assert.deepEqual(normalizeFlowmeterState(JSON.parse(JSON.stringify(custom))), custom);
  // a places-only customization is a real state worth saving (not "empty")
  assert.equal(isEmptyFlowmeterState(custom), false);
  assert.equal(isEmptyFlowmeterState({ data: {}, photos: {} }), true);
  // older copy with the default-ish longer list must not resurrect deleted places
  const older: FlowmeterStoredState = {
    data: {},
    photos: {},
    regions: [
      { city: '', name: 'حي النرجس' },
      { city: '', name: 'مكان محذوف' },
    ],
    regionsUpdatedAt: 1000,
  };
  assert.deepEqual(mergeFlowmeterStates(custom, older).regions, custom.regions);
  assert.deepEqual(mergeFlowmeterStates(older, custom).regions, custom.regions);
  // customized beats never-customized, and readings still merge by union
  const withReading: FlowmeterStoredState = {
    data: { '2026-12': { 'حي النرجس': { '2026-12-01': { before: 1, after: 4 } } } },
    photos: {},
  };
  const merged = mergeFlowmeterStates(withReading, custom);
  assert.deepEqual(merged.regions, custom.regions);
  assert.equal(merged.data['2026-12']['حي النرجس']['2026-12-01'].after, 4);
});
