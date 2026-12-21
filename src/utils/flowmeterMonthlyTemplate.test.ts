import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FLOWMETER_MONTHLY_REGIONS,
  addFlowmeterRegion,
  deleteFlowmeterRegions,
  findSharedMeterLastReading,
  flowmeterSharedMeterGroups,
  setFlowmeterRegionsMeter,
  normalizeFlowmeterRegions,
  resolveAutomaticBeforeReading,
  resolveFlowmeterRegions,
  canDeleteBoard,
  canHideReportsBoard,
  computeCodeIndicator,
  computeRegionIndicators,
  daysInMonth,
  flowmeterQuantity,
  monthDayDates,
  parseCodeTemplateDefinition,
  validateCodeTemplateDefinition,
  CODE_TEMPLATE_EXAMPLE,
} from './flowmeterMonthlyTemplate';

test('reference regions: 37 exact rows', () => {
  assert.equal(FLOWMETER_MONTHLY_REGIONS.length, 37);
  assert.equal(FLOWMETER_MONTHLY_REGIONS[0].name, 'الغزالة المخطط الشمالي');
  assert.equal(FLOWMETER_MONTHLY_REGIONS[36].name, 'السليمي FS');
  assert.equal(new Set(FLOWMETER_MONTHLY_REGIONS.map((r) => r.name)).size, 37);
});

test('month day generation handles leap years and invalid months', () => {
  assert.equal(daysInMonth(2026, 12), 31);
  assert.equal(daysInMonth(2024, 2), 29);
  assert.equal(daysInMonth(2026, 2), 28);
  assert.equal(daysInMonth(2026, 13), 0);
  const dates = monthDayDates(2026, 12);
  assert.equal(dates.length, 31);
  assert.equal(dates[0], '2026-12-01');
  assert.equal(dates[30], '2026-12-31');
});

test('quantity is after minus before and null when incomplete', () => {
  assert.equal(flowmeterQuantity({ before: 100, after: 145 }), 45);
  assert.equal(flowmeterQuantity({ before: 100, after: 90 }), -10);
  assert.equal(flowmeterQuantity({ before: null, after: 90 }), null);
  assert.equal(flowmeterQuantity(undefined), null);
});

test('region indicators: total, average, max day, completion, last reading', () => {
  const dates = monthDayDates(2026, 12);
  const ind = computeRegionIndicators(
    {
      '2026-12-01': { before: 100, after: 130 },
      '2026-12-02': { before: 130, after: 175 },
      '2026-12-03': { before: 175, after: null },
    },
    dates
  );
  assert.equal(ind.total, 75);
  assert.equal(ind.dailyAverage, 37.5);
  assert.deepEqual(ind.maxDay, { date: '2026-12-02', quantity: 45 });
  assert.equal(ind.filledDays, 2);
  assert.equal(ind.completionPercent, 6);
  assert.deepEqual(ind.lastReading, { date: '2026-12-02', value: 175 });
});

test('last board cannot be deleted; reports board needs another template', () => {
  assert.equal(canDeleteBoard(['workspace'], 'workspace'), false);
  assert.equal(canDeleteBoard(['workspace', 'tpl1'], 'workspace'), true);
  assert.equal(canDeleteBoard(['workspace', 'tpl1'], 'missing'), false);
  assert.equal(canHideReportsBoard(0), false);
  assert.equal(canHideReportsBoard(1), true);
  assert.equal(canHideReportsBoard(5), true);
});

test('code template definition: valid example parses', () => {
  const outcome = parseCodeTemplateDefinition(CODE_TEMPLATE_EXAMPLE);
  assert.equal(outcome.ok, true);
  assert.equal(outcome.definition?.columns.length, 3);
  assert.equal(outcome.definition?.rows.length, 3);
  assert.equal(outcome.definition?.indicators.length, 3);
  assert.equal(outcome.definition?.page?.sections.length, 4);
  assert.deepEqual(outcome.definition?.page?.sections.map((x) => x.type), ['indicators', 'chart', 'text', 'table']);
});

test('code template definition: strict validation errors', () => {
  assert.equal(parseCodeTemplateDefinition('not json').ok, false);
  assert.equal(validateCodeTemplateDefinition({ columns: [] }).ok, false);
  const badType = validateCodeTemplateDefinition({
    name: 'x',
    columns: [{ name: 'a', type: 'script' }],
  });
  assert.equal(badType.ok, false);
  assert.ok(badType.errors.some((e) => e.includes('غير مدعوم')));
  const badIndicator = validateCodeTemplateDefinition({
    name: 'x',
    columns: [{ name: 'a', type: 'number' }],
    indicators: [{ column: 'missing', kind: 'sum' }],
  });
  assert.equal(badIndicator.ok, false);
  const dup = validateCodeTemplateDefinition({
    name: 'x',
    columns: [
      { name: 'a', type: 'number' },
      { name: 'a', type: 'text' },
    ],
  });
  assert.equal(dup.ok, false);
});

test('code indicators compute correctly', () => {
  assert.equal(computeCodeIndicator([10, null, 20], 'sum', 3), 30);
  assert.equal(computeCodeIndicator([10, null, 20], 'average', 3), 15);
  assert.equal(computeCodeIndicator([10, null, 20], 'max', 3), 20);
  assert.equal(computeCodeIndicator([10, null, 20], 'completion', 3), 67);
});

test('reading form validation: required fields and valid date', async () => {
  const { validateFlowmeterReadingForm } = await import('./flowmeterMonthlyTemplate');
  assert.ok(validateFlowmeterReadingForm({ region: '', date: '', before: '', after: '' }).length >= 4);
  assert.deepEqual(
    validateFlowmeterReadingForm({ region: 'الغزالة FS', date: '2026-12-05', before: '100', after: '145' }),
    []
  );
  assert.ok(validateFlowmeterReadingForm({ region: 'الغزالة FS', date: '2026-02-30', before: '-1', after: 'x' }).length >= 3);
  assert.ok(validateFlowmeterReadingForm({ region: 'منطقة غير موجودة', date: '2026-12-05', before: '1', after: '2' }).length >= 1);
});

test('upsert/list/delete readings share the monthly data used by table and export', async () => {
  const { upsertFlowmeterReading, listFlowmeterReadings, deleteFlowmeterReading } =
    await import('./flowmeterMonthlyTemplate');
  const first = upsertFlowmeterReading({}, 'الروضة FS', '2026-12-02', { before: 100, after: 130 });
  assert.equal(first.replaced, false);
  const second = upsertFlowmeterReading(first.data, 'الروضة FS', '2026-12-02', { before: 100, after: 140 });
  assert.equal(second.replaced, true);
  const third = upsertFlowmeterReading(second.data, 'الغزالة FS', '2026-12-03', { before: 500, after: 560 });
  const list = listFlowmeterReadings(third.data);
  assert.equal(list.length, 2);
  assert.equal(list[0].region, 'الغزالة FS');
  assert.equal(list[0].quantity, 60);
  assert.equal(list[1].quantity, 40);
  const afterDelete = deleteFlowmeterReading(third.data, 'الروضة FS', '2026-12-02');
  assert.equal(listFlowmeterReadings(afterDelete).length, 1);
});

test('listFlowmeterReadings orders most recently added first for last-5 view', async () => {
  const { upsertFlowmeterReading, listFlowmeterReadings } = await import('./flowmeterMonthlyTemplate');
  let data = {};
  for (let i = 1; i <= 7; i++) {
    data = upsertFlowmeterReading(data, 'الروضة FS', `2026-12-0${i}`, { before: i * 10, after: i * 10 + 5, updatedAt: 1000 + i }).data;
  }
  const list = listFlowmeterReadings(data);
  assert.equal(list.length, 7);
  assert.deepEqual(list.slice(0, 5).map((r) => r.date), ['2026-12-07', '2026-12-06', '2026-12-05', '2026-12-04', '2026-12-03']);
});


test('code template page layout: strict chart/section validation', () => {
  const base = {
    name: 'x',
    columns: [{ id: 'n', name: 'قيمة', type: 'number' }, { id: 't', name: 'نص', type: 'text' }],
    rows: ['أ'],
    indicators: [],
  };
  assert.equal(validateCodeTemplateDefinition({ ...base, page: { sections: [{ id: 'c', type: 'chart', chart: { kind: 'bar', column: 'نص' } }] } }).ok, false);
  assert.equal(validateCodeTemplateDefinition({ ...base, page: { sections: [{ id: 'c', type: 'chart', chart: { kind: 'radar', column: 'قيمة' } }] } }).ok, false);
  assert.equal(validateCodeTemplateDefinition({ ...base, page: { sections: [{ id: 'a', type: 'table' }, { id: 'a', type: 'text', text: 'hi' }] } }).ok, false);
  assert.equal(validateCodeTemplateDefinition({ ...base, page: { theme: 'neon', sections: [{ id: 'a', type: 'table' }] } }).ok, false);
  const ok = validateCodeTemplateDefinition({ ...base, page: { theme: 'violet', sections: [{ id: 'c', type: 'chart', span: 2, chart: { kind: 'pie', column: 'قيمة' } }] } });
  assert.equal(ok.ok, true);
  assert.equal(ok.definition?.page?.theme, 'violet');
});

test('bulk delete removes only selected readings and reports the count', async () => {
  const { deleteFlowmeterReadings, listFlowmeterReadings } =
    await import('./flowmeterMonthlyTemplate');
  const data = {
    'الروضة FS': {
      '2026-12-01': { before: 100, after: 130 },
      '2026-12-02': { before: 130, after: 175 },
    },
    'الغزالة FS': { '2026-12-01': { before: 500, after: 560 } },
  };
  const result = deleteFlowmeterReadings(data, [
    { region: 'الروضة FS', date: '2026-12-01' },
    { region: 'الغزالة FS', date: '2026-12-01' },
    { region: 'الغزالة FS', date: '2026-12-01' },
    { region: 'غير موجودة', date: '2026-12-01' },
  ]);
  assert.equal(result.deleted, 2);
  const remaining = listFlowmeterReadings(result.data);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].date, '2026-12-02');
  assert.equal(data['الروضة FS']['2026-12-01'].after, 130); // original untouched
});

test('bulk edit sets/deltas before, after and quantity atomically', async () => {
  const { bulkEditFlowmeterReadings, listFlowmeterReadings } =
    await import('./flowmeterMonthlyTemplate');
  const data = {
    'الروضة FS': {
      '2026-12-01': { before: 100, after: 130 },
      '2026-12-02': { before: 130, after: 175 },
    },
    'الغزالة FS': { '2026-12-01': { before: 500, after: null } },
  };
  const targets = [
    { region: 'الروضة FS', date: '2026-12-01' },
    { region: 'الروضة FS', date: '2026-12-02' },
  ];
  const setQty = bulkEditFlowmeterReadings(data, targets, {
    quantity: { mode: 'set', value: 50 },
  }, 999);
  assert.deepEqual(setQty.errors, []);
  assert.equal(setQty.updated, 2);
  assert.deepEqual(
    listFlowmeterReadings(setQty.data).filter((r) => r.region === 'الروضة FS').map((r) => r.quantity),
    [50, 50]
  );
  const delta = bulkEditFlowmeterReadings(data, targets, {
    before: { mode: 'delta', value: -10 },
    after: { mode: 'set', value: 200 },
  });
  assert.deepEqual(delta.errors, []);
  assert.equal(delta.data['الروضة FS']['2026-12-01'].before, 90);
  assert.equal(delta.data['الروضة FS']['2026-12-02'].after, 200);
  // Negative result aborts everything, original data returned unchanged
  const bad = bulkEditFlowmeterReadings(data, targets, {
    before: { mode: 'delta', value: -1000 },
  });
  assert.ok(bad.errors.length >= 1);
  assert.equal(bad.updated, 0);
  assert.equal(bad.data, data);
  // Quantity delta needs an existing after value
  const partial = bulkEditFlowmeterReadings(
    data,
    [{ region: 'الغزالة FS', date: '2026-12-01' }],
    { quantity: { mode: 'delta', value: 5 } }
  );
  assert.ok(partial.errors.length >= 1);
  assert.equal(partial.data, data);
  // No edit chosen is an error, not a silent no-op
  assert.ok(bulkEditFlowmeterReadings(data, targets, {}).errors.length >= 1);
});


test('places: add a region/city, reject duplicates and empty names', () => {
  const added = addFlowmeterRegion(FLOWMETER_MONTHLY_REGIONS, '  حي النرجس  ', 'Al Narjis');
  assert.deepEqual(added.errors, []);
  assert.equal(added.regions.length, 38);
  assert.deepEqual(added.regions[37], { city: 'Al Narjis', name: 'حي النرجس', meter: 'own' });
  assert.deepEqual(added.changed, ['حي النرجس']);
  // duplicate (even with different spacing/case) and empty are rejected, list unchanged
  const dup = addFlowmeterRegion(added.regions, 'حي النرجس');
  assert.equal(dup.errors.length, 1);
  assert.equal(dup.regions.length, 38);
  assert.equal(addFlowmeterRegion(added.regions, '   ').errors.length, 1);
  assert.ok(addFlowmeterRegion(FLOWMETER_MONTHLY_REGIONS, 'الغزالة FS').errors.length >= 1);
});

test('places: delete several regions at once, keep at least one', () => {
  const names = [FLOWMETER_MONTHLY_REGIONS[0].name, FLOWMETER_MONTHLY_REGIONS[1].name, 'غير موجود'];
  const result = deleteFlowmeterRegions(FLOWMETER_MONTHLY_REGIONS, names);
  assert.deepEqual(result.errors, []);
  assert.equal(result.regions.length, 35);
  assert.deepEqual(result.changed, names.slice(0, 2));
  assert.ok(!result.regions.some((r) => names.includes(r.name)));
  // deleting everything is refused and changes nothing
  const all = deleteFlowmeterRegions(
    FLOWMETER_MONTHLY_REGIONS,
    FLOWMETER_MONTHLY_REGIONS.map((r) => r.name)
  );
  assert.equal(all.errors.length, 1);
  assert.equal(all.regions.length, 37);
  assert.equal(deleteFlowmeterRegions(FLOWMETER_MONTHLY_REGIONS, []).errors.length, 1);
});

test('places: resolve defaults to the 37 builtin and normalizes stored lists', () => {
  assert.equal(resolveFlowmeterRegions(null).length, 37);
  assert.equal(resolveFlowmeterRegions(undefined).length, 37);
  assert.equal(resolveFlowmeterRegions([]).length, 37);
  const custom = resolveFlowmeterRegions([{ city: 'X', name: 'مكان أ' }]);
  assert.deepEqual(custom, [{ city: 'X', name: 'مكان أ', meter: 'own' }]);
  assert.equal(normalizeFlowmeterRegions('nope'), null);
  assert.deepEqual(
    normalizeFlowmeterRegions([
      { name: ' مكان أ ' },
      { name: 'مكان أ' },
      { name: '' },
      'junk',
      { city: 'Y', name: 'مكان ب' },
    ]),
    [
      { city: '', name: 'مكان أ', meter: 'own' },
      { city: 'Y', name: 'مكان ب', meter: 'own' },
    ]
  );
});


test('meter states from the user image: shared groups, none, own', () => {
  const byName = new Map(FLOWMETER_MONTHLY_REGIONS.map((r) => [r.name, r]));
  assert.equal(FLOWMETER_MONTHLY_REGIONS.filter((r) => r.meter === 'shared').length, 19);
  assert.deepEqual(
    FLOWMETER_MONTHLY_REGIONS.filter((r) => r.meter === 'none').map((r) => r.name),
    ['الغزالة المهاش', 'القاعية']
  );
  assert.equal(FLOWMETER_MONTHLY_REGIONS.filter((r) => r.meter === 'own').length, 16);
  assert.deepEqual(flowmeterSharedMeterGroups(FLOWMETER_MONTHLY_REGIONS), [
    'الغزالة', 'الوسيطاء', 'الهويدى', 'أرينبه والعوشزيه', 'السليمي',
  ]);
  // أرينبه والعوشزيه الأربعة على نفس الفلوميتر
  for (const name of ['ارينبه المنخفضة', 'ارينبه المرتفعة', 'العوشزيه المنخفضة', 'العوشزيه المرتفعة']) {
    assert.equal(byName.get(name)?.meterGroup, 'أرينبه والعوشزيه');
  }
});

test('shared meter: before comes from last after on the same meter (Arinbah example)', () => {
  const data = {
    '2026-12': {
      // الأحد: أرينبه المرتفعة أغلقت على 500
      'ارينبه المرتفعة': { '2026-12-13': { before: 420, after: 500, updatedAt: 1 } },
      'العوشزيه المنخفضة': { '2026-12-12': { before: 300, after: 420, updatedAt: 1 } },
      // قراءة مستقبلية لا تُستخدم، ومكان بفلوميتر خاص لا يدخل المجموعة
      'ارينبه المنخفضة': { '2026-12-20': { before: 500, after: 900, updatedAt: 2 } },
      'القصير غضور': { '2026-12-13': { before: 1, after: 9999, updatedAt: 3 } },
    },
  };
  // الاثنين: أرينبه المنخفضة تأخذ «بعد» المرتفعة في «قبل»
  assert.deepEqual(
    findSharedMeterLastReading(data, FLOWMETER_MONTHLY_REGIONS, 'ارينبه المنخفضة', '2026-12-14'),
    { region: 'ارينبه المرتفعة', date: '2026-12-13', after: 500 }
  );
  // own / none places get no auto-before
  assert.equal(findSharedMeterLastReading(data, FLOWMETER_MONTHLY_REGIONS, 'القصير غضور', '2026-12-14'), null);
  assert.equal(findSharedMeterLastReading(data, FLOWMETER_MONTHLY_REGIONS, 'القاعية', '2026-12-14'), null);
  // editing the same place/day does not chain from its own after
  assert.deepEqual(
    findSharedMeterLastReading(data, FLOWMETER_MONTHLY_REGIONS, 'ارينبه المرتفعة', '2026-12-13'),
    { region: 'العوشزيه المنخفضة', date: '2026-12-12', after: 420 }
  );
});

test('shared meter chain follows reading date, not the time an old record was edited', () => {
  const group = FLOWMETER_MONTHLY_REGIONS.find((r) => r.name === 'ارينبه المنخفضة')?.meterGroup;
  assert.ok(group);
  const regions = FLOWMETER_MONTHLY_REGIONS.map((region) =>
    ['ارينبه المنخفضة', 'ارينبه المرتفعة'].includes(region.name)
      ? { ...region, meter: 'shared' as const, meterGroup: group }
      : region,
  );
  const data = {
    '2026-05': {
      'ارينبه المرتفعة': { '2026-05-10': { before: 100, after: 150, updatedAt: 9999 } },
      // Added later by date, but its updatedAt is earlier; date remains authoritative.
      'ارينبه المنخفضة': { '2026-05-15': { before: 150, after: 210, updatedAt: 1000 } },
      // Future readings are excluded for a new 15 May entry.
      'العوشزيه المنخفضة': { '2026-05-20': { before: 210, after: 300, updatedAt: 20000 } },
    },
  };
  assert.deepEqual(
    findSharedMeterLastReading(data, regions, 'ارينبه المنخفضة', '2026-05-15'),
    { region: 'ارينبه المرتفعة', date: '2026-05-10', after: 150 },
  );
});

test('shared meter does not guess between different readings on the same latest date', () => {
  const group = FLOWMETER_MONTHLY_REGIONS.find((r) => r.name === 'ارينبه المنخفضة')?.meterGroup;
  assert.ok(group);
  const regions = FLOWMETER_MONTHLY_REGIONS.map((region) =>
    ['ارينبه المنخفضة', 'ارينبه المرتفعة', 'العوشزيه المنخفضة'].includes(region.name)
      ? { ...region, meter: 'shared' as const, meterGroup: group }
      : region,
  );
  const data = {
    '2026-05': {
      'ارينبه المرتفعة': { '2026-05-10': { before: 100, after: 150, updatedAt: 9999 } },
      'العوشزيه المنخفضة': { '2026-05-10': { before: 150, after: 160, updatedAt: 1000 } },
    },
  };
  assert.equal(findSharedMeterLastReading(data, regions, 'ارينبه المنخفضة', '2026-05-15'), null);
});

test('automatic before follows selected meter without carrying stale values or overwriting manual edits', () => {
  assert.equal(resolveAutomaticBeforeReading('', null, 500, false), '500');
  assert.equal(resolveAutomaticBeforeReading('500', '500', 725, false), '725');
  assert.equal(resolveAutomaticBeforeReading('500', '500', null, false), '');
  assert.equal(resolveAutomaticBeforeReading('600', '500', null, false), '600');
  assert.equal(resolveAutomaticBeforeReading('500', '500', 725, true), '500');
  assert.equal(resolveAutomaticBeforeReading('500', '500', null, true), '500');
});

test('link places to a shared meter / own / none, and add with meter state', () => {
  const linked = setFlowmeterRegionsMeter(
    FLOWMETER_MONTHLY_REGIONS,
    ['القصير غضور', 'المستجده'],
    'shared',
    'مجموعة جديدة'
  );
  assert.deepEqual(linked.errors, []);
  assert.ok(linked.regions.filter((r) => r.meterGroup === 'مجموعة جديدة').length === 2);
  assert.equal(setFlowmeterRegionsMeter(FLOWMETER_MONTHLY_REGIONS, ['القصير غضور'], 'shared', ' ').errors.length, 1);
  const none = setFlowmeterRegionsMeter(linked.regions, ['القصير غضور'], 'none');
  assert.equal(none.regions.find((r) => r.name === 'القصير غضور')?.meter, 'none');
  assert.equal(none.regions.find((r) => r.name === 'القصير غضور')?.meterGroup, undefined);
  const added = addFlowmeterRegion(FLOWMETER_MONTHLY_REGIONS, 'حي جديد', '', {
    meter: 'shared',
    meterGroup: 'الغزالة',
  });
  assert.equal(added.regions[37].meterGroup, 'الغزالة');
  assert.equal(
    addFlowmeterRegion(FLOWMETER_MONTHLY_REGIONS, 'حي آخر', '', { meter: 'shared' }).errors.length,
    1
  );
  // stored custom list round-trips meter state; shared without group degrades to own
  assert.deepEqual(normalizeFlowmeterRegions([{ name: 'أ', meter: 'shared', meterGroup: 'س' }]), [
    { city: '', name: 'أ', meter: 'shared', meterGroup: 'س' },
  ]);
  assert.deepEqual(normalizeFlowmeterRegions([{ name: 'أ', meter: 'shared' }]), [
    { city: '', name: 'أ', meter: 'own' },
  ]);
});
