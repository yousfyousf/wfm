import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import {
  customerImportLanes,
  parseCustomerBufferWithFallbacks,
  parseCustomerFilesFast,
} from './excelImportPool';
import { finishBackgroundJob, listBackgroundJobs, startBackgroundJob, updateBackgroundJob } from './backgroundJobs';

const HEADER = ['ACCOUNT ID', 'CUSTOMER NAME', 'METER ID', 'METER STATUS', 'WATER SA STATUS'];

async function customerXlsx(rows: number, dataSheetSecond = false): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  if (dataSheetSecond) {
    const cover = workbook.addWorksheet('Cover');
    cover.addRow(['Customer Information Details']);
    cover.addRow(['Execution Date: 08/08/2026']);
  }
  const ws = workbook.addWorksheet('CustomerInfoHAYAT');
  ws.addRow(['Customer Information Details']);
  ws.addRow(['Execution Date: 08/08/2026']);
  ws.addRow([`Total Records : ${rows}`]);
  ws.addRow(HEADER);
  for (let i = 0; i < rows; i++) {
    ws.addRow([String(100000 + i), `عميل ${i}`, String(30000000 + i), 'ON', 'Active']);
  }
  const buffer = await workbook.xlsx.writeBuffer();
  return buffer as ArrayBuffer;
}

function customerXls(rows: number): ArrayBuffer {
  const data: unknown[][] = [
    ['Customer Information Details'],
    ['Execution Date: 08/08/2026'],
    HEADER,
  ];
  for (let i = 0; i < rows; i++) {
    data.push([String(200000 + i), `عميل ${i}`, String(40000000 + i), 'ON', 'Active']);
  }
  const ws = XLSX.utils.aoa_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'CustomerInfoHAYAT');
  const out = XLSX.write(wb, { bookType: 'xls', type: 'array' }) as ArrayBuffer;
  return out;
}

test('customerImportLanes bounds parallelism by file size', () => {
  assert.equal(customerImportLanes([2e6, 2e6, 2e6], 20, 8), 3);
  assert.equal(customerImportLanes(new Array(63).fill(2e6), 20, 8), 6);
  assert.equal(customerImportLanes(new Array(10).fill(20e6), 20, 8), 2);
  assert.equal(customerImportLanes([1e6], 20, 8), 1);
});

test('data sheet need not be first (cover sheet before it)', async () => {
  const parsed = await parseCustomerBufferWithFallbacks(await customerXlsx(50, true), 'cover.xlsx');
  assert.equal(parsed.records.length, 50);
  assert.equal(parsed.executionDate, '08/08/2026');
});

test('legacy .xls customer file parses via fallback', async () => {
  const parsed = await parseCustomerBufferWithFallbacks(customerXls(40), 'old.xls');
  assert.equal(parsed.records.length, 40);
  assert.equal(parsed.records[0].accountId, '200000');
});

test('3 files: xlsx + cover-sheet xlsx + xls all succeed', async () => {
  const files = [
    new File([await customerXlsx(300)], 'a.xlsx'),
    new File([await customerXlsx(300, true)], 'b.xlsx'),
    new File([customerXls(300)], 'c.xls'),
  ];
  const outcome = await parseCustomerFilesFast(files);
  assert.equal(outcome.failures.length, 0, JSON.stringify(outcome.failures));
  assert.equal(outcome.snapshots.length, 3);
  assert.deepEqual(outcome.snapshots.map((s) => s.snapshot.records.length), [300, 300, 300]);
});

test('one corrupt file is named and does not kill the batch', async () => {
  const files = [
    new File([await customerXlsx(20)], 'good1.xlsx'),
    new File([new Uint8Array([1, 2, 3, 4, 5])], 'broken.xlsx'),
    new File([await customerXlsx(20)], 'good2.xlsx'),
  ];
  const outcome = await parseCustomerFilesFast(files);
  assert.equal(outcome.snapshots.length, 2);
  assert.equal(outcome.failures.length, 1);
  assert.equal(outcome.failures[0].name, 'broken.xlsx');
  assert.match(outcome.failures[0].error, /broken\.xlsx/);
});

test('errored background job does not fake full progress', () => {
  startBackgroundJob('test-import', 'استيراد', 3);
  updateBackgroundJob('test-import', 2);
  finishBackgroundJob('test-import', 'تعذّرت قراءة ملف', true);
  const job = listBackgroundJobs().find((j) => j.id === 'test-import');
  assert.equal(job?.done, 2);
  assert.equal(job?.status, 'error');
});
