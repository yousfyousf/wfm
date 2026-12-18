import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isDailyExportDue,
  previousDayIso,
  reportsForDate,
  riyadhParts,
} from './dailyWhatsAppExport.js';
import type { ReportRecord } from '../src/utils/reportLogic.js';

test('riyadh time and previous day', () => {
  // 2026-12-16T23:30Z = 2026-12-17 02:30 in Riyadh
  const parts = riyadhParts(new Date('2026-12-16T23:30:00Z'));
  assert.equal(parts.date, '2026-12-17');
  assert.equal(parts.hour, 2);
  assert.equal(previousDayIso(parts.date), '2026-12-16');
});

test('due only after chosen hour, once per day, when enabled', () => {
  const at230 = new Date('2026-12-16T23:30:00Z');
  assert.equal(
    isDailyExportDue({ now: at230, enabled: true, hour: 2, minute: 0 }).due,
    true
  );
  assert.equal(
    isDailyExportDue({ now: at230, enabled: true, hour: 3, minute: 0 }).due,
    false
  );
  assert.equal(
    isDailyExportDue({ now: at230, enabled: false, hour: 2, minute: 0 }).due,
    false
  );
  assert.equal(
    isDailyExportDue({
      now: at230,
      enabled: true,
      hour: 2,
      minute: 0,
      lastRunForDate: '2026-12-16',
    }).due,
    false
  );
});

test('reports filtered to previous day and deduped', () => {
  const base = {
    contractor: 'أ', reportType: 'تسرب', location: 'الروضة', operationDate: '2026-12-16',
    operationStartTime: '08:00', whatsappReceivedTime: '08:00', assignmentTime: '08:10',
    reportIssue: '', assignmentDelayMinutes: 10, assignmentIssue: '',
    beforeImageDataUrl: '', beforeImageName: '', afterImageDataUrl: '', afterImageName: '',
    monthYear: '12-2026', createdAt: '2026-12-16T08:10:00',
  } as Partial<ReportRecord>;
  const rows = [
    { ...base, id: '1', workOrder: 'WO-1', assignmentDate: '2026-12-16' },
    { ...base, id: '1', workOrder: 'WO-1', assignmentDate: '2026-12-16' },
    { ...base, id: '2', workOrder: 'WO-2', assignmentDate: '2026-12-15' },
  ] as ReportRecord[];
  assert.equal(reportsForDate(rows, '2026-12-16').length, 1);
});

test('month-to-date window covers 1st through previous day', async () => {
  const { monthToDateRange, reportsInRange } = await import('./dailyWhatsAppExport.js');
  // Dawn of the 15th covers 1-14; dawn of the 30th covers 1-29.
  assert.deepEqual(monthToDateRange('2026-12-14'), { from: '2026-12-01', to: '2026-12-14' });
  assert.deepEqual(monthToDateRange('2026-12-29'), { from: '2026-12-01', to: '2026-12-29' });
  // Dawn of Jan 1 covers all of December.
  assert.deepEqual(monthToDateRange('2026-12-31'), { from: '2026-12-01', to: '2026-12-31' });
  const mk = (id: string, day: string) =>
    ({
      id, workOrder: `WO-${id}`, assignmentDate: day, operationDate: day,
      assignmentTime: '08:10',
    }) as ReportRecord;
  const rows = [
    mk('a', '2026-11-30'),
    mk('b', '2026-12-01'),
    mk('c', '2026-12-14'),
    mk('d', '2026-12-15'),
  ];
  const range = monthToDateRange('2026-12-14');
  assert.deepEqual(
    reportsInRange(rows, range.from, range.to).map((r) => r.id),
    ['b', 'c']
  );
});

test('month-end export: due dawn of 1st for the completed month', async () => {
  const { isMonthlyExportDue, previousMonthYear, fullMonthFilename } =
    await import('./dailyWhatsAppExport.js');
  // 2026-12-31T23:30Z = 2027-01-01 02:30 Riyadh -> December complete.
  const jan1 = new Date('2026-12-31T23:30:00Z');
  assert.equal(previousMonthYear('2027-01-01'), '12-2026');
  assert.deepEqual(
    isMonthlyExportDue({ now: jan1, enabled: true, hour: 2, minute: 0 }),
    { due: true, monthYear: '12-2026' }
  );
  // Not due mid-month, not due when disabled, not twice.
  assert.equal(
    isMonthlyExportDue({ now: new Date('2026-12-15T23:30:00Z'), enabled: true, hour: 2, minute: 0 }).due,
    false
  );
  assert.equal(
    isMonthlyExportDue({ now: jan1, enabled: false, hour: 2, minute: 0 }).due,
    false
  );
  assert.equal(
    isMonthlyExportDue({ now: jan1, enabled: true, hour: 2, minute: 0, lastRunForMonth: '12-2026' }).due,
    false
  );
  assert.equal(fullMonthFilename('12-2026'), 'تقرير الشهر الكامل - ديسمبر 2026.xlsx');
});

test('scheduled daily/monthly exports: dd-mm-yyyy + ISO mixed, assignment ascending from the 1st', async () => {
  const { buildDailySummaryExcel, buildFullMonthExcel, reportsInRange } = await import(
    './dailyWhatsAppExport.js'
  );
  const ExcelJS = (await import('exceljs')).default;
  const mk = (id: string, assignmentDate: string, assignmentTime = '08:10') =>
    ({
      id,
      workOrder: `WO-${id}`,
      contractor: 'مقاول',
      reportType: 'تسرب',
      location: 'حي',
      operationDate: assignmentDate,
      operationStartTime: '08:00',
      whatsappReceivedTime: '',
      assignmentDate,
      assignmentTime,
      reportIssue: '',
      assignmentDelayMinutes: 10,
      assignmentIssue: '',
      beforeImageDataUrl: '',
      beforeImageName: '',
      afterImageDataUrl: '',
      afterImageName: '',
      monthYear: '12-2026',
      createdAt: '2026-12-20T08:00:00.000Z',
    }) as ReportRecord;
  const rows = [
    mk('14', '14-12-2026'),
    mk('03', '2026-12-03'),
    mk('01', '01-12-2026'),
    mk('02b', '02-12-2026', '11:00'),
    mk('02a', '2026-12-02', '08:05'),
    mk('30nov', '30-11-2026'),
  ];
  assert.deepEqual(
    reportsInRange(rows, '2026-12-01', '2026-12-14').map((r) => r.id),
    ['01', '02a', '02b', '03', '14']
  );
  const readOrders = async (buffer: Buffer) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    let woCol = 0;
    let headerRow = 0;
    ws.eachRow((row, rowNumber) => {
      row.eachCell((cell, colNumber) => {
        if (String(cell.value || '').includes('أمر العمل')) {
          headerRow = rowNumber;
          woCol = colNumber;
        }
      });
    });
    const orders: string[] = [];
    for (let r = headerRow + 1; r <= ws.rowCount; r += 1) {
      const value = String(ws.getRow(r).getCell(woCol).value || '').trim();
      if (value.startsWith('WO-')) orders.push(value);
    }
    return orders;
  };
  const daily = await buildDailySummaryExcel(rows, '2026-12-14');
  // Strict OOXML/ZIP framing: real Excel rejects pool garbage around the ZIP.
  assert.deepEqual([...daily.buffer.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  assert.deepEqual(
    [...daily.buffer.subarray(daily.buffer.length - 22, daily.buffer.length - 18)],
    [0x50, 0x4b, 0x05, 0x06]
  );
  assert.deepEqual(await readOrders(daily.buffer), ['WO-01', 'WO-02a', 'WO-02b', 'WO-03', 'WO-14']);
  const monthly = await buildFullMonthExcel(rows, '12-2026');
  assert.deepEqual(await readOrders(monthly.buffer), ['WO-01', 'WO-02a', 'WO-02b', 'WO-03', 'WO-14']);
});

test('audit 2.0.77: daily export keeps previous-month operation + same-id different work order, DD-MM-YYYY name', async () => {
  const { buildDailySummaryExcel, reportsInRange } = await import('./dailyWhatsAppExport.js');
  const ExcelJS = (await import('exceljs')).default;
  const base = {
    contractor: 'مقاول', reportType: 'تسرب عداد', location: 'حي',
    operationStartTime: '08:00', whatsappReceivedTime: '', assignmentTime: '08:10',
    reportIssue: '', assignmentDelayMinutes: 10, assignmentIssue: '',
    beforeImageDataUrl: '', beforeImageName: '', afterImageDataUrl: '', afterImageName: '',
    createdAt: '2026-12-20T08:00:00.000Z',
  } as Partial<ReportRecord>;
  const rows = [
    // Assigned 01-12 (in range) but operation/monthYear in November.
    { ...base, id: 'dup', workOrder: 'WO-A', operationDate: '30-11-2026', assignmentDate: '01-12-2026', monthYear: '11-2026' },
    // Same id, different work order: a second real report.
    { ...base, id: 'dup', workOrder: 'WO-B', operationDate: '02-12-2026', assignmentDate: '02-12-2026', monthYear: '12-2026' },
    // Exact duplicate of the first: dropped.
    { ...base, id: 'dup', workOrder: 'WO-A', operationDate: '30-11-2026', assignmentDate: '01-12-2026', monthYear: '11-2026' },
  ] as ReportRecord[];
  assert.deepEqual(reportsInRange(rows, '2026-12-01', '2026-12-14').map((r) => r.workOrder), ['WO-A', 'WO-B']);
  const daily = await buildDailySummaryExcel(rows, '2026-12-14');
  assert.equal(daily.filename, 'متابعة البلاغات اليومية - 14-12-2026.xlsx');
  assert.equal(daily.count, 2);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(daily.buffer as unknown as ArrayBuffer);
  const text = wb.worksheets[0].getSheetValues().flat().join('|');
  assert.ok(text.includes('WO-A'), text);
  assert.ok(text.includes('WO-B'), text);
});
