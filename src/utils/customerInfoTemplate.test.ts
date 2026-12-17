import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCustomerRows,
  customerIndicators,
  customerAlerts,
  diffCustomerRecords,
  mergeCustomerImport,
  filterCustomerRecords,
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
  assert.equal(merged.find((r) => r.key === '0037810012')?.photos.meter, 'data:image/jpeg;base64,AAA');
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
  const { mergeCustomerImportCounted, buildCustomerTimeline } = await import('./customerInfoTemplate');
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
});
