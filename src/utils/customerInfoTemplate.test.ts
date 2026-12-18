import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCustomerRows,
  customerIndicators,
  customerAlerts,
  diffCustomerRecords,
  mergeCustomerImport,
  mergeCustomerImportCounted,
  parseLooseDate,
  stoppedReadingMeters,
  filterCustomerRecords,
  duplicateCustomerGroups,
  dedupeCustomersKeepNewest,
  detectGenericCustomerMapping,
  parseGenericCustomerRows,
  applyGenericCustomerImport,
  customerQualityScore,
  isArchivedCustomer,
  customersWithoutMobile,
  customerMonthlyAchievement,
  customerExcelPlaceColumns,
  customerExcelRow,
} from './customerInfoTemplate';

const HEADERS = ['ACCOUNT ID', 'CUSTOMER NAME', 'STREET NAME', 'BRANCH NAME', 'DISTRICT NAME', 'CUSTOMER CLASS', 'METER ID', 'METER STATUS', 'LAST METER READ', 'DAILY AVERAGE', 'NO OF WATER SA', 'WATER SA STATUS', 'NO OF SEWER SA', 'SEWER SA STATUS', 'SMART METER', 'CURRENT BALANCE', 'DUE AMOUNT', 'LAST METER CHANGE DATE', 'PREMISE TYPE'];

function sheet(data: string[][]): unknown[][] {
  return [
    ['Customer Information Details'],
    ['Execution Date: 01/10/2025'],
    [`Total Records : ${data.length}`],
    HEADERS,
    ...data,
  ];
}

const row = (over: Partial<Record<string, string>> = {}): string[] => {
  const base: Record<string, string> = {
    'ACCOUNT ID': '0037810012', 'CUSTOMER NAME': 'عميل أ', 'STREET NAME': 'شارع 1', 'BRANCH NAME': 'الغزالة',
    'DISTRICT NAME': 'الغزالة', 'CUSTOMER CLASS': 'RES', 'METER ID': 'M100', 'METER STATUS': 'ON',
    'LAST METER READ': '2025-09-30 08:00:00', 'DAILY AVERAGE': '1.5', 'NO OF WATER SA': '1',
    'WATER SA STATUS': 'Active', 'NO OF SEWER SA': '1', 'SEWER SA STATUS': 'Pending Start',
    'SMART METER': 'Y', 'CURRENT BALANCE': '100', 'DUE AMOUNT': '0', 'LAST METER CHANGE DATE': '', 'PREMISE TYPE': 'Home',
  };
  return HEADERS.map((h) => over[h] ?? base[h] ?? '');
};

test('customer template: header auto-detect after preamble, indicators and alerts', () => {
  const parsed = parseCustomerRows(sheet([
    row(),
    row({ 'ACCOUNT ID': '0037810013', 'METER ID': 'M100', 'METER STATUS': 'OFF', 'WATER SA STATUS': 'Pending Start', 'SEWER SA STATUS': 'Active', 'LAST METER READ': '2023-01-01 00:00:00' }),
    row({ 'ACCOUNT ID': '0037810014', 'METER ID': '', 'METER STATUS': '', 'WATER SA STATUS': '', 'SEWER SA STATUS': '', 'SMART METER': 'N', 'LAST METER READ': '' }),
  ]));
  assert.equal(parsed.records.length, 3);
  assert.equal(parsed.executionDate, '01/10/2025');
  const ind = customerIndicators(parsed.records);
  assert.equal(ind.waterActive, 1);
  assert.equal(ind.sewerActive, 1);
  assert.equal(ind.metersOn, 1);
  assert.equal(ind.metersOff, 1);
  assert.equal(ind.noMeterId, 1);
  assert.equal(ind.duplicateMeterIds, 1);
  const alerts = customerAlerts(parsed.records, parsed.executionDate);
  assert.equal(alerts.staleRead30.length, 1);
  assert.equal(alerts.duplicateMeters.length, 2);
});

test('customer template: smart diff transitions/spikes and merge preserves photos + manual', () => {
  const prev = parseCustomerRows(sheet([row()])).records;
  prev[0].photos = { meter: 'data:image/jpeg;base64,AAA' };
  const manual = { ...prev[0], key: 'manual:1', accountId: '', manual: true };
  const next = parseCustomerRows(sheet([
    row({ 'WATER SA STATUS': 'Stopped', 'SEWER SA STATUS': 'Active', 'METER STATUS': 'OFF', 'METER ID': 'M200', 'DAILY AVERAGE': '9', 'CURRENT BALANCE': '250' }),
    row({ 'ACCOUNT ID': '0037810099', 'METER ID': 'M300' }),
  ])).records;
  const diff = diffCustomerRecords([...prev, manual], next);
  assert.equal(diff.added.length, 1);
  assert.equal(diff.waterTransitions[0].to, 'Stopped');
  assert.equal(diff.sewerTransitions[0].to, 'Active');
  assert.equal(diff.meterTransitions[0].to, 'OFF');
  assert.equal(diff.meterReplaced[0].to, 'M200');
  assert.equal(diff.dailyAverageSpikes.length, 1);
  assert.ok(diff.indicatorDelta.some((d) => d.labelAr === 'Water Active'));
  const merged = mergeCustomerImport([...prev, manual], next);
  assert.equal(merged.find((r) => r.key === '37810012')?.photos.meter, 'data:image/jpeg;base64,AAA');
  assert.ok(merged.some((r) => r.key === 'manual:1'), 'manual record survives import');
});

test('customer template: instant search tolerates leading zeros and duplicate meter shows all', () => {
  const records = parseCustomerRows(sheet([
    row(),
    row({ 'ACCOUNT ID': '0037810013' }),
    row({ 'ACCOUNT ID': '0099999999', 'METER ID': 'M999', 'CUSTOMER NAME': 'عميل آخر' }),
  ])).records;
  assert.equal(filterCustomerRecords(records, { query: '37810012' }).length, 1);
  assert.equal(filterCustomerRecords(records, { query: '0037810012' }).length, 1);
  assert.equal(filterCustomerRecords(records, { query: 'M100' }).length, 2, 'duplicate meter: both accounts shown');
  assert.equal(filterCustomerRecords(records, { query: 'آخر' }).length, 1);
  assert.equal(filterCustomerRecords(records, { waterStatus: 'Active', meterStatus: 'ON' }).length, 3);
});

test('coordinate import: varied headers, matching, duplicates/invalid, manual conflict not overwritten', async () => {
  const { parseCoordinateRows, applyCoordinateImport, parseXyz } = await import('./customerInfoTemplate');
  assert.deepEqual(parseXyz('26.5 41.2'), { lat: 26.5, lng: 41.2, source: 'file' });
  const records = parseCustomerRows(sheet([row(), row({ 'ACCOUNT ID': '0037810013', 'METER ID': 'M101' })])).records;
  records[1].coords = { lat: 26.1, lng: 41.1, source: 'manual' };
  const parsed = parseCoordinateRows([
    ['Meter', 'REMARKS', 'latitude', 'longitude', 'data', 'note'],
    ['M100', '', '26.51', '41.21', 'GIS', 'updated'],
    ['M101', '', '26.99', '41.99', 'GIS', 'updated'],
    ['M100', '', '26.52', '41.22', 'GIS', 'updated'],
    ['M404', '', '26.5', '41.2', 'CS', 'not registered'],
    ['M500', '', '999', '41.2', 'CS', 'Dummy'],
  ]);
  const { records: next, summary } = applyCoordinateImport(records, parsed.coords, parsed.invalid);
  assert.equal(summary.matched, 1);
  assert.equal(summary.notInCustomers, 1);
  assert.equal(summary.duplicates, 1);
  assert.equal(summary.invalid, 1);
  assert.equal(summary.conflicts.length, 1);
  assert.equal(next[0].coords?.lat, 26.51);
  assert.equal(next[1].coords?.lat, 26.1, 'manual coordinate preserved');
});

test('diff-only writes: identical re-import changes nothing; photos/manual coords untouchable, status updates', async () => {
  const { mergeCustomerImportCounted, buildCustomerTimeline, buildTimelinePresentationHtml } = await import('./customerInfoTemplate');
  const prev = parseCustomerRows(sheet([row(), row({ 'ACCOUNT ID': '0037810013', 'METER ID': 'M101' })])).records;
  prev[0].photos = { meter: 'data:image/jpeg;base64,AAA', panel: 'data:image/jpeg;base64,BBB', location: 'data:image/jpeg;base64,CCC' };
  prev[0].coords = { lat: 26.1, lng: 41.1, source: 'manual' };
  const same = parseCustomerRows(sheet([row(), row({ 'ACCOUNT ID': '0037810013', 'METER ID': 'M101' })])).records;
  const countedSame = mergeCustomerImportCounted(prev, same);
  assert.equal(countedSame.changed, 0);
  assert.equal(countedSame.unchanged, 2);
  assert.equal(countedSame.records[0], prev[0], 'unchanged record object reused (no rewrite)');
  const changedFile = parseCustomerRows(sheet([
    row({ 'METER STATUS': 'OFF', 'XYZ': '27.0 42.0' } as any),
    row({ 'ACCOUNT ID': '0037810013', 'METER ID': 'M101' }),
  ])).records;
  const counted = mergeCustomerImportCounted(prev, changedFile);
  assert.equal(counted.changed, 1);
  assert.equal(counted.records[0].meterStatus, 'OFF', 'meter status updates from file');
  assert.equal(counted.records[0].photos.meter, 'data:image/jpeg;base64,AAA');
  assert.equal(counted.records[0].coords?.lat, 26.1, 'manual coordinate never overwritten');
  const timeline = buildCustomerTimeline([
    { label: 'b.xlsx', executionDate: '01/11/2025', records: changedFile },
    { label: 'a.xlsx', executionDate: '01/10/2025', records: prev },
  ]);
  assert.equal(timeline[0].label, 'a.xlsx');
  assert.equal(timeline[1].diffFromPrevious?.meterTransitions.length, 1);
  // Presentation export: slides ordered by Execution Date inside files.
  const html = buildTimelinePresentationHtml(timeline);
  assert.ok(html.includes('ما حصل من فترة لفترة'));
  assert.ok(html.indexOf('01/10/2025') < html.indexOf('01/11/2025'));
  assert.ok(html.includes('الخلاصة'));
  assert.equal((html.match(/class="slide/g) || []).length, 4);
});

test('history, missing photos, suspicious coords, follow-up (no Pending), upload guard', async () => {
  const { customerHistory, missingPhotoRecords, suspiciousCoordinateRecords, followUpPriority, uploadGuardWarnings } =
    await import('./customerInfoTemplate');
  const a = parseCustomerRows(sheet([row()])).records;
  const b = parseCustomerRows(sheet([row({ 'METER STATUS': 'OFF', 'LAST METER READ': '2020-01-01 00:00:00' })])).records;
  const snaps = [
    { label: 'a.xlsx', executionDate: '01/10/2025', importedAt: '2025-10-01T00:00:00Z', records: a },
    { label: 'b.xlsx', executionDate: '01/11/2025', importedAt: '2025-11-01T00:00:00Z', records: b },
  ];
  assert.equal(customerHistory(snaps, a[0].key).length, 2);
  assert.equal(missingPhotoRecords(a).length, 1);
  const far = a.map((r) => ({ ...r, coords: { lat: 10, lng: 10, source: 'file' as const } }));
  const many = [...far, ...Array.from({ length: 6 }, (_, i) => ({ ...a[0], key: `k${i}`, meterId: `MX${i}`, coords: { lat: 26.5, lng: 41.2, source: 'file' as const } }))];
  assert.ok(suspiciousCoordinateRecords(many).length >= 6);
  const follow = followUpPriority(b, '01/11/2025');
  assert.ok(!follow.some((f) => f.reasons.some((x) => x.includes('Pending'))));
  const warnings = uploadGuardWarnings(
    { executionDate: '01/11/2025', records: a },
    { executionDate: '01/10/2025', records: b }
  );
  assert.ok(warnings.some((w) => w.includes('أقدم')));
});

test('supplementary identity import fills missing only, conflicts reported, manual protected', async () => {
  const { parseSupplementaryRows, applySupplementaryImport, identityCompleteness } = await import('./customerInfoTemplate');
  const records = parseCustomerRows(sheet([row(), row({ 'ACCOUNT ID': '0037810013', 'METER ID': 'M101' })])).records;
  records[1].nationalId = '111'; records[1].identityManual = true;
  const parsed = parseSupplementaryRows([
    ['رقم الساعة الجديد', 'رقم بطاقة الاحوال', 'رقم الهاتف الاول', 'تاريخ الميلاد', 'احداثيات X', 'احداثيات Y', 'رقم الحساب من customer info'],
    ['M100', '222', '0500000000', '1990-01-01', '26.5', '41.2', '37810012'],
    ['M101', '999', '0511111111', '', '', '', ''],
    ['M404', '333', '', '', '', '', ''],
  ]);
  const { records: next, summary } = applySupplementaryImport(records, parsed);
  assert.equal(summary.matched, 2);
  assert.equal(summary.notInCustomers, 1);
  assert.equal(next[0].nationalId, '222');
  assert.equal(next[0].coords?.lat, 26.5);
  assert.equal(next[1].nationalId, '111', 'manual identity never overwritten');
  assert.ok(summary.conflicts.some((c) => c.field === 'nationalId'));
  assert.equal(identityCompleteness(next).nationalId, 2);
});

test('readings file: consumption, backward/anomaly, unknown meters never created; street manual protected', async () => {
  const { parseReadingRows, applyReadingsImport, analyzeMeterReadings, mergeCustomerImportCounted } =
    await import('./customerInfoTemplate');
  const records = parseCustomerRows(sheet([row()])).records;
  records[0].street = 'شارع معدّل يدويًا'; records[0].streetManual = true;
  const reimport = parseCustomerRows(sheet([row({ 'STREET NAME': 'شارع الملف', 'METER STATUS': 'OFF' })])).records;
  const merged = mergeCustomerImportCounted(records, reimport).records;
  assert.equal(merged[0].street, 'شارع معدّل يدويًا');
  assert.equal(merged[0].meterStatus, 'OFF');
  const parsed = parseReadingRows([
    ['رقم العداد', 'القراءة', 'تاريخ القراءة'],
    ['M100', '100', '2025-09-01'],
    ['M100', '130', '2025-10-01'],
    ['M100', '125', '2025-11-01'],
    ['M404', '50', '2025-10-01'],
  ]);
  const applied = applyReadingsImport(records, {}, parsed.readings, parsed.invalid);
  assert.equal(applied.summary.matchedMeters, 1);
  assert.equal(applied.summary.unmatchedMeters, 1);
  assert.equal(applied.analyses[0].totalConsumption, 30);
  assert.equal(applied.analyses[0].consumed, true);
  assert.ok(applied.analyses[0].anomalies.some((x) => x.includes('راجعة')));
  assert.equal(analyzeMeterReadings([{ date: '2025-09-01', value: 100 }, { date: '2025-10-01', value: 100 }]).consumed, false);
});

test('swapped coords corrected into Saudi everywhere; manual untouched', async () => {
  const { parseXyz, parseCoordinateRows, applyCoordinateImport, repairSwappedCustomerCoords, parseSupplementaryRows } =
    await import('./customerInfoTemplate');
  // XYZ as lng,lat (another country) -> corrected + flagged.
  assert.deepEqual(parseXyz('41.1424 27.1327'), { lat: 27.1327, lng: 41.1424, source: 'file', corrected: true });
  assert.deepEqual(parseXyz('27.1327 41.1424'), { lat: 27.1327, lng: 41.1424, source: 'file' });
  // Coordinate import with reversed columns.
  const parsed = parseCoordinateRows([
    ['Meter', 'latitude', 'longitude'],
    ['M100', '41.1424', '27.1327'],
  ]);
  assert.equal(parsed.coords[0].lat, 27.1327);
  assert.equal(parsed.coords[0].corrected, true);
  const records = parseCustomerRows(sheet([row()])).records;
  records[0].meterId = 'M100';
  const applied = applyCoordinateImport(records, parsed.coords, parsed.invalid);
  assert.equal(applied.summary.corrected, 1);
  assert.equal(applied.records[0].coords?.lat, 27.1327);
  assert.equal(applied.records[0].coords?.corrected, true);
  // Stored swapped non-manual repaired; manual confirmed untouched.
  const stored = parseCustomerRows(sheet([row(), row({ 'ACCOUNT ID': '2' })])).records;
  stored[0].coords = { lat: 41.1424, lng: 27.1327, source: 'file' };
  stored[1].coords = { lat: 41.1424, lng: 27.1327, source: 'manual' };
  const repaired = repairSwappedCustomerCoords(stored);
  assert.equal(repaired.repaired, 1);
  assert.equal(repaired.records[0].coords?.lat, 27.1327);
  assert.equal(repaired.records[0].coords?.corrected, true);
  assert.equal(repaired.records[1].coords?.lat, 41.1424, 'manual never auto-corrected');
  // Supplementary X/Y reversed.
  const supp = parseSupplementaryRows([
    ['رقم الساعة الجديد', 'احداثيات X', 'احداثيات Y'],
    ['M100', '41.1424', '27.1327'],
  ]);
  assert.equal(supp[0].lat, 27.1327);
  assert.equal(supp[0].corrected, true);
});

test('newest file by in-file Execution Date always shows on persons', async () => {
  const { ensureLatestFileApplied, compareExecutionDates, emptyCustomerInfoState } =
    await import('./customerInfoTemplate');
  const oldRecords = parseCustomerRows(sheet([row({ 'CUSTOMER NAME': 'قديم' })])).records;
  const newRecords = parseCustomerRows(sheet([row({ 'CUSTOMER NAME': 'جديد', 'METER STATUS': 'OFF' })])).records;
  newRecords[0].photos = {};
  oldRecords[0].photos = { meter: 'data:image/jpeg;base64,xx' };
  const state = {
    ...emptyCustomerInfoState(),
    records: oldRecords,
    executionDate: '01/10/2025',
    sourceName: 'old.xlsx',
    snapshots: [
      { label: 'new.xlsx', executionDate: '01/10/2026', importedAt: '2026-10-02T00:00:00Z', records: newRecords },
      { label: 'old.xlsx', executionDate: '01/10/2025', importedAt: '2025-10-02T00:00:00Z', records: oldRecords },
    ],
  };
  const { state: next, applied } = ensureLatestFileApplied(state);
  assert.equal(applied, true);
  assert.equal(next.executionDate, '01/10/2026');
  assert.equal(next.records[0].customerName, 'جديد');
  assert.equal(next.records[0].meterStatus, 'OFF');
  assert.equal(next.records[0].photos.meter, 'data:image/jpeg;base64,xx', 'photos survive');
  assert.equal(compareExecutionDates('01/10/2025', '01/10/2026') < 0, true);
  assert.equal(ensureLatestFileApplied(next).applied, false, 'already newest: no re-apply');
});

test('stopped-reading meters export list: months stopped, longest first', async () => {
  const { stoppedReadingMeters } = await import('./customerInfoTemplate');
  const records = parseCustomerRows(sheet([
    row({ 'ACCOUNT ID': '1', 'METER ID': '11111111', 'LAST METER READ': '2025-01-01', 'METER STATUS': 'ON' }),
    row({ 'ACCOUNT ID': '2', 'METER ID': '22222222', 'LAST METER READ': '2026-09-20', 'METER STATUS': 'ON' }),
    row({ 'ACCOUNT ID': '3', 'METER ID': '33333333', 'LAST METER READ': '', 'METER STATUS': 'ON', 'SMART METER': 'Y' }),
    row({ 'ACCOUNT ID': '4', 'METER ID': '44444444', 'LAST METER READ': '2025-06-01', 'METER STATUS': 'ON' }),
  ])).records;
  const stopped = stoppedReadingMeters(records, '01/10/2026');
  assert.deepEqual(stopped.map((x) => x.record.meterId), ['33333333', '11111111', '44444444']);
  assert.equal(stopped[1].daysStopped, 638);
  assert.equal(stopped[1].monthsStopped, 21);
  assert.match(stopped[0].reason, /ذكي/);
});

test('replaced meters 1/2/3 fill in order per account with dates, preserved', async () => {
  const { mergeCustomerImportCounted } = await import('./customerInfoTemplate');
  let records = parseCustomerRows(sheet([row({ 'METER ID': '10000001' })])).records;
  const swap = (meter: string, date: string) => {
    const imported = parseCustomerRows(sheet([row({ 'METER ID': meter })])).records;
    records = mergeCustomerImportCounted(records, imported, date).records;
  };
  swap('10000002', '01/10/2026');
  assert.deepEqual(records[0].replacedMeters, [{ meterId: '10000001', replacedAt: '01/10/2026' }]);
  swap('10000003', '01/11/2026');
  swap('10000004', '01/12/2026');
  assert.deepEqual(records[0].replacedMeters?.map((x) => x.meterId),
    ['10000001', '10000002', '10000003']);
  assert.deepEqual(records[0].replacedMeters?.map((x) => x.replacedAt),
    ['01/10/2026', '01/11/2026', '01/12/2026']);
  // Re-import same meter: history preserved, no duplicate entry.
  swap('10000004', '01/01/2027');
  assert.equal(records[0].replacedMeters?.length, 3);
  // No cap at three (Youssef 2026-12-18): columns keep growing.
  swap('10000005', '01/02/2027');
  swap('10000006', '01/03/2027');
  assert.deepEqual(records[0].replacedMeters?.map((x) => x.meterId),
    ['10000001', '10000002', '10000003', '10000004', '10000005']);
  const { replacedMeterColumnCount } = await import('./customerInfoTemplate');
  assert.equal(replacedMeterColumnCount(records), 5);
  assert.equal(replacedMeterColumnCount([]), 3);
  // Search finds a replaced meter number.
  assert.equal(filterCustomerRecords(records, { query: '10000002' }).length, 1);
});

test('bulk edit filtered selection + supplementary match by unique name only', async () => {
  const { bulkEditCustomerRecords, parseSupplementaryRows, applySupplementaryImport } =
    await import('./customerInfoTemplate');
  const records = parseCustomerRows(sheet([
    row({ 'ACCOUNT ID': '1', 'CUSTOMER NAME': 'محمد أحمد علي', 'DISTRICT NAME': 'حي قديم' }),
    row({ 'ACCOUNT ID': '2', 'CUSTOMER NAME': 'محمد أحمد علي', 'DISTRICT NAME': 'حي قديم' }),
    row({ 'ACCOUNT ID': '3', 'CUSTOMER NAME': 'سارة خالد حسن', 'DISTRICT NAME': 'حي قديم' }),
  ])).records;
  const bulk = bulkEditCustomerRecords(records, new Set([records[0].key, records[2].key]), 'district', 'حي واحد');
  assert.equal(bulk.changed, 2);
  assert.equal(bulk.records[0].district, 'حي واحد');
  assert.equal(bulk.records[1].district, 'حي قديم');
  const parsed = parseSupplementaryRows([
    ['اسم العميل', 'رقم بطاقة الاحوال', 'رقم الهاتف الاول'],
    ['سارة خالد حسن', '1112223334', '0500000001'],
    ['محمد أحمد علي', '9998887776', '0500000002'],
  ]);
  const applied = applySupplementaryImport(bulk.records, parsed);
  assert.equal(applied.summary.matchedByName, 1);
  assert.equal(applied.records[2].nationalId, '1112223334');
  assert.equal(applied.records[2].mobile, '0500000001');
  assert.equal(applied.summary.ambiguousNames.length, 1);
  assert.equal(applied.records[0].nationalId, undefined, 'ambiguous name never guessed');
});

test('latest file summary: average/total quantity + debtors count and amount', async () => {
  const { latestFileSummary } = await import('./customerInfoTemplate');
  const records = parseCustomerRows(sheet([
    row({ 'ACCOUNT ID': '1', 'DAILY AVERAGE': '2.5', 'CURRENT BALANCE': '100.25' }),
    row({ 'ACCOUNT ID': '2', 'DAILY AVERAGE': '3.5', 'CURRENT BALANCE': '0' }),
    row({ 'ACCOUNT ID': '3', 'DAILY AVERAGE': '', 'CURRENT BALANCE': '50' }),
  ])).records;
  const sum = latestFileSummary(records, '01/10/2026');
  assert.equal(sum.executionDate, '01/10/2026');
  assert.equal(sum.totalDailyQuantity, 6);
  assert.equal(sum.averageDailyQuantity, 3);
  assert.equal(sum.debtorsCount, 2);
  assert.equal(sum.debtorsTotal, 150.25);
});

test('duplicate account: detected in import/indicators/alerts/diff, manual conflict, merge by choice keeps data', async () => {
  const {
    normalizeAccountId, duplicateAccountGroups, findAccountConflict, mergeDuplicateAccountGroup,
  } = await import('./customerInfoTemplate');
  assert.equal(normalizeAccountId(' 0037810012.0 '), '37810012');
  assert.equal(normalizeAccountId(''), '');
  // Same account twice in one file (leading zeros differ) + a unique one.
  const parsed = parseCustomerRows(sheet([
    row({ 'ACCOUNT ID': '0037810012', 'METER ID': 'M100' }),
    row({ 'ACCOUNT ID': '37810012', 'METER ID': 'M200', 'CUSTOMER NAME': 'عميل ب', 'CURRENT BALANCE': '' }),
    row({ 'ACCOUNT ID': '0037810013', 'METER ID': 'M300' }),
    row({ 'ACCOUNT ID': '', 'METER ID': 'M400' }),
    row({ 'ACCOUNT ID': '', 'METER ID': 'M500' }),
  ]));
  assert.equal(parsed.records.length, 5, 'nothing silently deleted at parse');
  const groups = duplicateAccountGroups(parsed.records);
  assert.equal(groups.length, 1, 'blank accounts are not duplicates of each other');
  assert.equal(groups[0].accountId, '37810012');
  assert.equal(groups[0].records.length, 2);
  assert.equal(customerIndicators(parsed.records).duplicateAccountIds, 1);
  assert.equal(customerAlerts(parsed.records, parsed.executionDate).duplicateAccounts.length, 1);
  assert.equal(diffCustomerRecords([], parsed.records).duplicateAccounts.length, 1, 'incoming file duplicates shown before approval');
  // Manual add/edit guard: another key with same account conflicts, self does not.
  const conflict = findAccountConflict(parsed.records, { key: 'manual:new', accountId: '037810012' });
  assert.ok(conflict);
  assert.equal(findAccountConflict(parsed.records.filter((r) => r.key !== parsed.records[1].key), { key: conflict!.key, accountId: '37810012' }), null);
  assert.equal(findAccountConflict(parsed.records, { key: 'manual:new', accountId: '' }), null);
  // Merge by choice: keep first, twin's photo/manual coords/identity fold in, twin returned for trash.
  parsed.records[1].photos = { panel: 'data:image/jpeg;base64,BBB' };
  parsed.records[1].coords = { lat: 27.1, lng: 41.1, source: 'manual' };
  parsed.records[1].nationalId = '1234567890';
  parsed.records[1].identityManual = true;
  const merged = mergeDuplicateAccountGroup(parsed.records, '37810012', parsed.records[0].key)!;
  assert.equal(merged.records.length, 4);
  assert.equal(merged.removed.length, 1);
  assert.equal(merged.kept.photos.panel, 'data:image/jpeg;base64,BBB');
  assert.equal(merged.kept.coords?.source, 'manual');
  assert.equal(merged.kept.nationalId, '1234567890');
  assert.ok(merged.kept.replacedMeters?.some((x) => x.meterId === 'M200'), 'twin meter preserved as replaced');
  assert.equal(duplicateAccountGroups(merged.records).length, 0);
  assert.equal(mergeDuplicateAccountGroup(parsed.records, '37810013', parsed.records[2].key), null, 'unique account: no merge');
});

test('timeline shows latest two periods, expandable; search anything; multi-column bulk edit', async () => {
  const { visibleTimelineEntries, bulkEditCustomerRecordsMulti } = await import('./customerInfoTemplate');
  assert.deepEqual(visibleTimelineEntries([1, 2, 3, 4, 5], 2), [4, 5], 'latest two only');
  assert.deepEqual(visibleTimelineEntries([1, 2, 3, 4, 5], 4), [2, 3, 4, 5], 'expand older');
  assert.deepEqual(visibleTimelineEntries([1, 2, 3], 99), [1, 2, 3], 'show all');
  const records = parseCustomerRows(sheet([
    row({ 'ACCOUNT ID': '0037810012', 'CUSTOMER NAME': 'إبراهيم الشمري', 'DISTRICT NAME': 'الغزالة', 'STREET NAME': 'شارع الملك فهد', 'WATER SA STATUS': 'Active' }),
    row({ 'ACCOUNT ID': '2', 'CUSTOMER NAME': 'سارة', 'DISTRICT NAME': 'حي آخر', 'WATER SA STATUS': 'Stopped' }),
  ])).records;
  records[0].mobile = '0501234567';
  // Search by anything, multi-word AND, Arabic folding, Arabic digits.
  assert.equal(filterCustomerRecords(records, { query: 'ابراهيم الغزاله' }).length, 1);
  assert.equal(filterCustomerRecords(records, { query: 'الملك active' }).length, 1);
  assert.equal(filterCustomerRecords(records, { query: '٠٥٠١٢٣٤' }).length, 1);
  assert.equal(filterCustomerRecords(records, { query: 'ابراهيم stopped' }).length, 0);
  const multi = bulkEditCustomerRecordsMulti(
    records, new Set([records[0].key, records[1].key]),
    { district: 'حي واحد', street: 'شارع واحد', meterStatus: 'ON' }
  );
  assert.equal(multi.changed, 2);
  assert.deepEqual(multi.changedFields, ['district', 'street', 'meterStatus']);
  assert.equal(multi.records[0].district, 'حي واحد');
  assert.equal(multi.records[0].street, 'شارع واحد');
  assert.equal(multi.records[0].streetManual, true);
  assert.equal(multi.records[1].meterStatus, 'ON');
});

test('audit 2.0.77: parseLooseDate is calendar-valid and converts Excel serials', () => {
  assert.equal(parseLooseDate('31/02/2026'), null);
  assert.equal(parseLooseDate('2026-02-31'), null);
  assert.equal(parseLooseDate('29/02/2024'), Date.UTC(2024, 1, 29));
  assert.equal(parseLooseDate('46023'), Date.UTC(2026, 0, 1));
  assert.equal(parseLooseDate('99999'), null);
  assert.equal(parseLooseDate('12345'), null);
});

test('audit 2.0.77: stopped threshold is >=90 in both list and alert', () => {
  const records = parseCustomerRows(sheet([
    row({ 'LAST METER READ': '2025-07-03' }),
  ])).records;
  // 2025-07-03 -> 2025-10-01 is exactly 90 days.
  assert.equal(stoppedReadingMeters(records, '01/10/2025').length, 1);
  assert.equal(customerAlerts(records, '01/10/2025').staleRead90, 1);
});

test('audit 2.0.77: 00123 vs 123 is same customer in diff and merge (no added+removed)', () => {
  const prev = parseCustomerRows(sheet([row({ 'ACCOUNT ID': '00123', 'METER ID': 'M1' })])).records;
  prev[0].key = '00123'; // legacy stored key spelling
  prev[0].photos = { meter: 'data:image/jpeg;base64,AAA' };
  const next = parseCustomerRows(sheet([row({ 'ACCOUNT ID': '123', 'METER ID': 'M1' })])).records;
  const diff = diffCustomerRecords(prev, next);
  assert.equal(diff.added.length, 0);
  assert.equal(diff.removed.length, 0);
  assert.equal(diff.meterReplaced.length, 0);
  const merged = mergeCustomerImportCounted(prev, next, '01/10/2025');
  assert.equal(merged.records.length, 1);
  assert.equal(merged.records[0].key, '00123');
  assert.equal(merged.records[0].photos.meter, 'data:image/jpeg;base64,AAA');
  assert.equal(merged.unchanged, 1);
});

test('audit 2.0.77: swapping duplicate-account rows invents no replaced meters', () => {
  const prev = parseCustomerRows(sheet([
    row({ 'ACCOUNT ID': '00123', 'METER ID': 'M1', 'CUSTOMER NAME': 'أ' }),
    row({ 'ACCOUNT ID': '123', 'METER ID': 'M2', 'CUSTOMER NAME': 'ب' }),
  ])).records;
  const next = parseCustomerRows(sheet([
    row({ 'ACCOUNT ID': '123', 'METER ID': 'M2', 'CUSTOMER NAME': 'ب' }),
    row({ 'ACCOUNT ID': '00123', 'METER ID': 'M1', 'CUSTOMER NAME': 'أ' }),
  ])).records;
  const diff = diffCustomerRecords(prev, next);
  assert.equal(diff.added.length, 0);
  assert.equal(diff.removed.length, 0);
  assert.equal(diff.meterReplaced.length, 0);
  const merged = mergeCustomerImport(prev, next, '01/10/2025');
  assert.ok(merged.every((r) => !r.replacedMeters?.length));
});

test('dedupe account/meter: keep newest update, meter stays on newest customer, previous in history', () => {
  const recs = parseCustomerRows(sheet([
    row({ 'ACCOUNT ID': '100', 'METER ID': '12345678', 'CUSTOMER NAME': 'قديم', 'LAST METER READ': '2025-01-01 08:00:00' }),
    row({ 'ACCOUNT ID': '200', 'METER ID': '12345678', 'CUSTOMER NAME': 'جديد', 'LAST METER READ': '2025-06-01 08:00:00' }),
    row({ 'ACCOUNT ID': '300', 'METER ID': '87654321', 'CUSTOMER NAME': 'أ' }),
    row({ 'ACCOUNT ID': '0300', 'METER ID': '11111111', 'CUSTOMER NAME': 'أ مكرر' }),
  ])).records;
  // same meter on two customers + same account twice = two groups
  const groups = duplicateCustomerGroups(recs);
  assert.equal(groups.length, 2);
  const meterGroup = groups.find((g) => g.reason === 'meter')!;
  assert.equal(meterGroup.records[0].customerName, 'جديد');
  const result = dedupeCustomersKeepNewest(recs);
  assert.equal(result.records.length, 2);
  assert.equal(result.removed.length, 2);
  const kept = result.records.find((r) => r.meterId === '12345678')!;
  assert.equal(kept.customerName, 'جديد');
  assert.equal(kept.meterHistory?.[0].customerName, 'قديم');
  assert.equal(kept.meterHistory?.[0].accountId, '100');
});

test('export groups: meter ON/OFF, water/sewer Active or not, complete/incomplete (2026-12-18)', async () => {
  const { customerExportGroups, isCustomerDataComplete } = await import('./customerInfoTemplate');
  const base = parseCustomerRows(sheet([row({})])).records[0];
  const complete = {
    ...base, accountId: '1', customerName: 'أ', meterId: '10000001', district: 'الغزالة',
    street: 'شارع 1', coords: { lat: 26.7, lng: 41.4, source: 'manual' as const },
    mobile: '05', nationalId: '10', birthDate: '1999-01-01',
    meterStatus: 'ON', waterSaStatus: 'Active', sewerSaStatus: 'Stopped',
  };
  const incomplete = { ...complete, accountId: '2', mobile: '', meterStatus: 'OFF', waterSaStatus: '', sewerSaStatus: 'Active' };
  assert.equal(isCustomerDataComplete(complete), true);
  assert.equal(isCustomerDataComplete(incomplete), false);
  const groups = Object.fromEntries(customerExportGroups([complete, incomplete]).map((g) => [g.id, g.records.length]));
  assert.deepEqual(groups, {
    'meter-on': 1, 'meter-off': 1,
    'water-active': 1, 'water-not-active': 1,
    'sewer-active': 1, 'sewer-not-active': 1,
    complete: 1, incomplete: 1,
  });
});

test('generic any-design Excel: Arabic headers + value-shape meter, applied onto existing', () => {
  const rows: unknown[][] = [
    ['تقرير عشوائي', '', '', '', ''],
    ['رقم الحساب', 'الاسم', 'الحي', 'كود', 'الجوال'],
    ['00123', 'أحمد علي', 'النزهة', '10850003', '0551234567'],
    ['124', 'سارة محمد', 'الروضة', '88579563', '0557654321'],
    ['', 'اسم فقط', '', '', ''],
  ];
  const mapping = detectGenericCustomerMapping(rows);
  assert.ok(mapping);
  assert.equal(mapping!.headerRow, 1);
  assert.equal(mapping!.columns.meterId, 3);
  assert.equal(mapping!.source.meterId, 'values');
  const parsed = parseGenericCustomerRows(rows, mapping!);
  const base = parseCustomerRows(sheet([row({ 'ACCOUNT ID': '123', 'CUSTOMER NAME': 'أحمد علي', 'METER ID': '99999999' })])).records[0];
  const existing = [{ ...base, street: 'شارع يدوي', streetManual: true, district: '', photos: { meter: 'p' } }];
  const { records, summary } = applyGenericCustomerImport(existing, parsed.rows);
  assert.equal(summary.matched, 1);
  assert.equal(summary.added, 1);
  assert.equal(summary.skipped, 1);
  assert.equal(summary.conflicts, 1); // meter differs — kept existing, reported
  const ahmed = records.find((r) => r.accountId === '123')!;
  assert.equal(ahmed.meterId, '99999999');
  assert.equal(ahmed.street, 'شارع يدوي');
  assert.equal(ahmed.district, 'النزهة');
  assert.equal(ahmed.mobile, '0551234567');
  assert.equal(ahmed.photos.meter, 'p');
  assert.equal(records.find((r) => r.accountId === '124')!.meterId, '88579563');
});

test('audit 17:13 customer quality/archive/no-mobile/monthly achievement', () => {
  const recs = parseCustomerRows(sheet([
    row(),
    row({ 'ACCOUNT ID': '2', 'METER ID': 'M200', 'WATER SA STATUS': 'Canceled' }),
    row({ 'ACCOUNT ID': '3', 'METER ID': 'M300', 'WATER SA STATUS': 'Active', 'SEWER SA STATUS': 'Closed' }),
  ])).records;
  recs[0].mobile = '0551234567'; recs[0].nationalId = '123'; recs[0].coords = { lat: 26.7, lng: 41.4, source: 'manual' };
  recs[0].photos = { meter: 'a', panel: 'b', location: 'c' };
  assert.equal(isArchivedCustomer(recs[1]), true);
  assert.equal(isArchivedCustomer(recs[2]), false); // active water stays visible
  assert.equal(customersWithoutMobile(recs).length, 2);
  const q = customerQualityScore(recs);
  assert.ok(q.percent > 0 && q.percent <= 100);
  assert.equal(q.components.length, 5);
  assert.equal(customerQualityScore([]).percent, 0);
  const now = new Date(2026, 11, 18);
  const ach = customerMonthlyAchievement([
    { at: '2026-12-02T10:00:00', who: 'يوسف أحمد', what: 'إضافة صورة عداد لحساب 1' },
    { at: '2026-12-03T10:00:00', who: 'يوسف أحمد', what: 'تصحيح إحداثيات حساب 1' },
    { at: '2026-11-03T10:00:00', who: 'يوسف أحمد', what: 'إضافة صورة عداد لحساب 2' },
  ], now);
  assert.deepEqual([ach.photosAdded, ach.coordsCorrected], [1, 1]);
  const diff = diffCustomerRecords(recs, recs.map((r, i) => i === 0 ? { ...r, currentBalance: 250 } : r));
  assert.equal(diff.balanceChanged, 1);
  assert.deepEqual([diff.balanceChanges[0].from, diff.balanceChanges[0].to], [100, 250]);
});

test('excel export carries map district/street naming, not only raw cells', () => {
  const parsed = parseCustomerRows(sheet([row()]));
  const rec = { ...parsed.records[0], district: 'حي المخطط', street: 'شارع الملك فهد', districtManual: true, streetManual: true };
  // original headers already have DISTRICT/STREET: current values win
  assert.deepEqual(customerExcelPlaceColumns(HEADERS), []);
  const out = customerExcelRow(rec, HEADERS, []);
  assert.equal(out[HEADERS.indexOf('DISTRICT NAME')], 'حي المخطط');
  assert.equal(out[HEADERS.indexOf('STREET NAME')], 'شارع الملك فهد');
  assert.equal(out[HEADERS.indexOf('BRANCH NAME')], 'الغزالة');
  // file without place columns: appended الحي/الشارع columns carry them
  const bare = ['ACCOUNT ID', 'METER ID'];
  assert.deepEqual(customerExcelPlaceColumns(bare), ['district', 'street']);
  assert.deepEqual(customerExcelRow(rec, bare, ['district', 'street']).slice(2), ['حي المخطط', 'شارع الملك فهد']);
});
