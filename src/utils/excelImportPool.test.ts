import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import {
  customerImportLanes,
  importWorkerCount,
  parseCustomerBufferWithFallbacks,
  parseCustomerFilesFast,
} from './excelImportPool';
import { estimateXlsxXmlUncompressedBytes } from './xlsxZipEstimate';
import { parseCustomerSheets, parseCustomerWorkbookFast } from './customerWorkbookParse';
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

test('customerImportLanes combines compressed and exact expanded XML sizes', () => {
  const manySmallFiles = new Array(63).fill(2_506_420);
  const smallXml = new Array(63).fill(4 * 1024 * 1024);
  const measuredXml = new Array(63).fill(21_896_672);
  assert.equal(customerImportLanes([2e6, 2e6, 2e6], 20, 8, [1e6, 1e6, 1e6]), 3);
  assert.equal(customerImportLanes(manySmallFiles, 12, 8, smallXml), 6);
  assert.equal(customerImportLanes(manySmallFiles, 12, 8, measuredXml), 2);
  assert.equal(customerImportLanes(manySmallFiles, 12, 4, measuredXml), 1);
  assert.equal(customerImportLanes(manySmallFiles, 12, 2, measuredXml), 1);
  assert.equal(customerImportLanes(manySmallFiles, 12, undefined, measuredXml), 1);
  assert.equal(customerImportLanes(new Array(10).fill(20 * 1024 * 1024), 12, 8, new Array(10).fill(1e6)), 2);
  assert.equal(customerImportLanes(manySmallFiles, 12, 8), 1, 'missing ZIP metadata uses sequential fallback');
  assert.equal(customerImportLanes(manySmallFiles, 12, 8, [null, ...smallXml.slice(1)]), 1);
  assert.equal(customerImportLanes(manySmallFiles, 12, 8, smallXml.slice(1)), 1);
  assert.equal(customerImportLanes([NaN], 12, 8, [1e6]), 1);
  assert.equal(customerImportLanes([1e6], 20, 8, [1e6]), 1);
});

test('XLSX XML estimate exactly sums standard ZIP directory sizes and rejects unsupported inputs', async () => {
  const buffer = await customerXlsx(25);
  const file = new File([buffer], 'customers.xlsx');
  const estimated = await estimateXlsxXmlUncompressedBytes(file);
  const zip = await JSZip.loadAsync(buffer);
  let expected = 0;
  for (const [name, entry] of Object.entries(zip.files)) {
    if (!entry.dir && /\.(?:xml|rels)$/i.test(name)) {
      expected += (await entry.async('uint8array')).byteLength;
    }
  }
  assert.equal(estimated, expected);
  assert.equal(await estimateXlsxXmlUncompressedBytes(new File([customerXls(5)], 'legacy.xls')), null);
  assert.equal(await estimateXlsxXmlUncompressedBytes(new File([new Uint8Array([1, 2, 3])], 'broken.xlsx')), null);

  const zip64Eocd = new Uint8Array(22);
  const view = new DataView(zip64Eocd.buffer);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(8, 0xffff, true);
  view.setUint16(10, 0xffff, true);
  view.setUint32(12, 0xffffffff, true);
  view.setUint32(16, 0xffffffff, true);
  assert.equal(await estimateXlsxXmlUncompressedBytes(new File([zip64Eocd], 'zip64.xlsx')), null);
});

test('Excel worker count never forces parallel workers on single-core or 2GB devices', () => {
  assert.equal(importWorkerCount(1, 2), 1);
  assert.equal(importWorkerCount(8, 2), 1);
  assert.equal(importWorkerCount(1, 16), 1);
  assert.equal(customerImportLanes(new Array(10).fill(1e6), 8, 2, new Array(10).fill(1e6)), 1);
});

test('Excel worker count scales within CPU and memory bounds, with a conservative unknown-RAM cap', () => {
  assert.equal(importWorkerCount(8, 4), 2);
  assert.equal(importWorkerCount(16, 8), 6);
  assert.equal(importWorkerCount(32, 16), 8);
  assert.equal(importWorkerCount(16), 2);
  assert.equal(importWorkerCount(undefined, undefined), 2);
});

test('data sheet need not be first (cover sheet before it)', async () => {
  const parsed = await parseCustomerBufferWithFallbacks(await customerXlsx(50, true), 'cover.xlsx');
  assert.equal(parsed.records.length, 50);
  assert.equal(parsed.executionDate, '08/08/2026');
});

test('fast customer parser matches ExcelJS row-materialization results', async () => {
  const buffer = await customerXlsx(45, true);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const sheets = workbook.worksheets.map((worksheet) => {
    const rows: unknown[][] = [];
    worksheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      while (rows.length < rowNumber) rows.push([]);
      rows[rowNumber - 1] = (row.values as unknown[]).slice(1);
    });
    return { name: worksheet.name, rows };
  });
  const reference = parseCustomerSheets(sheets, 'parity.xlsx');
  const fast = await parseCustomerWorkbookFast(buffer, 'parity.xlsx');
  assert.deepEqual(fast, reference);
});

test('legacy .xls customer file parses via fallback', async () => {
  const parsed = await parseCustomerBufferWithFallbacks(customerXls(40), 'old.xls');
  assert.equal(parsed.records.length, 40);
  assert.equal(parsed.records[0].accountId, '200000');
});

test('3 files: xlsx + cover-sheet xlsx + xls all succeed in source order', async () => {
  const files = [
    new File([await customerXlsx(300)], 'a.xlsx'),
    new File([await customerXlsx(300, true)], 'b.xlsx'),
    new File([customerXls(300)], 'c.xls'),
  ];
  const outcome = await parseCustomerFilesFast(files);
  assert.equal(outcome.failures.length, 0, JSON.stringify(outcome.failures));
  assert.equal(outcome.snapshots.length, 3);
  assert.deepEqual(outcome.snapshots.map((s) => s.index), [0, 1, 2]);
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
