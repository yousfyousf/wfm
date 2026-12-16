import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addTombstone,
  clearTombstone,
  filterTombstoned,
  filterTombstonedSchemas,
  DELETED_CUSTOM_COLUMNS_KEY,
  DELETED_TEMPLATE_TABS_KEY,
} from './deletionTombstones';
import {
  createPreUpgradeBackup,
  restoreMissingKeysFromPreUpgradeBackup,
  PRE_UPGRADE_BACKUP_KEY,
} from './appStorage';

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    get length() {
      return map.size;
    },
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

test('deleted template does not return after restart from stale IDB/sync lists', () => {
  const storage = fakeStorage();
  const tabs = [
    { id: 'tpl-flow', name: 'الفلوميتر' },
    { id: 'tpl-keep', name: 'يبقى' },
  ];
  // المستخدم حذف القالب ثم أغلق البرنامج قبل اكتمال كتابة IDB
  addTombstone(DELETED_TEMPLATE_TABS_KEY, 'tpl-flow', 'الفلوميتر', storage);
  // إعادة تشغيل: قائمة IDB/المزامنة القديمة ما زالت تحمل القالب المحذوف
  const afterRestart = filterTombstoned(tabs, DELETED_TEMPLATE_TABS_KEY, storage);
  assert.deepEqual(
    afterRestart.map((t) => t.id),
    ['tpl-keep']
  );
  const schemas = filterTombstonedSchemas(
    { 'tpl-flow': { a: 1 }, 'tpl-keep': { b: 2 } },
    storage
  );
  assert.deepEqual(Object.keys(schemas), ['tpl-keep']);

  // إعادة إضافة صريحة تمسح الشاهد فيعود القالب بقرار المستخدم
  clearTombstone(DELETED_TEMPLATE_TABS_KEY, 'tpl-flow', storage);
  assert.equal(
    filterTombstoned(tabs, DELETED_TEMPLATE_TABS_KEY, storage).length,
    2
  );
});

test('deleted custom column edit does not return from stale merge', () => {
  const storage = fakeStorage();
  addTombstone(DELETED_CUSTOM_COLUMNS_KEY, 'col-1', 'عمود محذوف', storage);
  const merged = filterTombstoned(
    [
      { id: 'col-1', name: 'عمود محذوف' },
      { id: 'col-2', name: 'عمود باقي' },
      { id: 'col-3', name: 'عمود محذوف' },
    ],
    DELETED_CUSTOM_COLUMNS_KEY,
    storage
  );
  assert.deepEqual(
    merged.map((c) => c.id),
    ['col-2']
  );
});

test('pre-upgrade backup preserves user data and restores only missing keys', () => {
  const storage = fakeStorage({
    balaghat_reports_v1: '[{"id":"r1"}]',
    balaghat_applied_template_tabs_v1: '[{"id":"tpl-1"}]',
    balaghat_excel_table_style_v2: '{"headerColor":"#123456"}',
    other_app_key: 'keep-me-out',
  });
  const backup = createPreUpgradeBackup('2.0.30', '2.0.31', storage);
  assert.equal(backup.created, true);
  assert.ok(storage.map.has(PRE_UPGRADE_BACKUP_KEY));
  const parsed = JSON.parse(storage.map.get(PRE_UPGRADE_BACKUP_KEY)!);
  assert.equal(parsed.data.balaghat_reports_v1, '[{"id":"r1"}]');
  assert.equal(parsed.data.other_app_key, undefined);

  // محاكاة تحديث فقد بعض المفاتيح وغيّر أخرى: يُستعاد المفقود فقط
  storage.map.delete('balaghat_applied_template_tabs_v1');
  storage.map.set('balaghat_excel_table_style_v2', '{"headerColor":"#abcdef"}');
  storage.map.delete('balaghat_reports_v1');
  const restored = restoreMissingKeysFromPreUpgradeBackup(storage);
  assert.ok(restored.includes('balaghat_applied_template_tabs_v1'));
  assert.equal(
    storage.map.get('balaghat_applied_template_tabs_v1'),
    '[{"id":"tpl-1"}]'
  );
  // الحالي لا يُكتب فوقه، والبلاغات لا تُستعاد تلقائياً (حماية القفل)
  assert.equal(
    storage.map.get('balaghat_excel_table_style_v2'),
    '{"headerColor":"#abcdef"}'
  );
  assert.equal(storage.map.has('balaghat_reports_v1'), false);
});
