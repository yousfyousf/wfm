#!/usr/bin/env node
/**
 * Isolated, synthetic XLSX import/export benchmark for WFM.
 * No production files are modified. XLSX fixtures are generated in a temporary
 * directory, then parsed in fresh Node processes so per-case RSS is observable.
 * Run from the repository root: node --import tsx experiments/excel-import-benchmark/bench.mjs
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { readFileSync as readFileSyncFs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { Worker } from 'node:worker_threads';
import { File } from 'node:buffer';
import { performance } from 'node:perf_hooks';
import { forEachXlsxSheet } from '../../src/utils/fastXlsx.ts';
import { parseCustomerSheets } from '../../src/utils/customerWorkbookParse.ts';
import { exportReportsToExcelBlob } from '../../src/utils/excelExport.ts';
import { normalizeFloatingCellAnchors } from '../../src/utils/excelImageAnchor.ts';

const SCRIPT = fileURLToPath(import.meta.url);
const HERE = path.dirname(SCRIPT);
const OUT = path.join(HERE, 'results.json');
const EXCEL_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';

const HEADERS = [
  'ACCOUNT ID', 'CUSTOMER NAME', 'METER ID', 'METER STATUS', 'WATER SA STATUS',
  'BRANCH NAME', 'STREET NAME', 'DISTRICT NAME', 'CUSTOMER CLASS', 'PREMISE TYPE',
  'LAST METER READ', 'LAST METER READ DATE', 'DAILY AVERAGE', 'NO OF WATER SA',
  'WATER SA CLASS', 'NO OF SEWER SA', 'SEWER SA STATUS', 'SEWER SA CLASS',
  'SMART METER', 'CURRENT BALANCE', 'DUE AMOUNT', 'LAST METER CHANGE DATE',
  'ACTIVE HIGH BILL COMPLAINT', 'WATER PAYMENT ARRANGMENT', 'XYZ',
  ...Array.from({ length: 32 }, (_, i) => `CUSTOM FIELD ${String(i + 26).padStart(2, '0')}`),
];

function mb(bytes) { return Number((bytes / 1024 / 1024).toFixed(2)); }
function escXml(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function colName(index0) {
  let n = index0 + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function makeRowValues(i, rows) {
  const values = Array(57).fill('');
  values[0] = String(10000000 + i);
  values[1] = `عميل تجريبي ${i + 1}`;
  values[2] = String(30000000 + i);
  values[3] = i % 20 === 0 ? 'OFF' : 'ON';
  values[4] = i % 25 === 0 ? 'Pending' : 'Active';
  values[5] = `فرع ${i % 8 + 1}`;
  values[6] = `شارع ${i % 120 + 1}`;
  values[7] = `حي ${i % 50 + 1}`;
  values[8] = i % 3 === 0 ? 'RESIDENTIAL' : 'COMMERCIAL';
  values[9] = i % 2 === 0 ? 'VILLA' : 'BUILDING';
  values[10] = String(1000 + (i % 50000));
  values[11] = '18/12/2026';
  values[12] = Number(((i % 1000) + 0.25).toFixed(2));
  values[13] = i % 4;
  values[14] = 'WATER';
  values[15] = i % 3;
  values[16] = i % 30 === 0 ? 'Pending' : 'Active';
  values[17] = 'SEWER';
  values[18] = i % 4 === 0 ? 'N' : 'Y';
  values[19] = Number(((i * 1.37) % 5000).toFixed(2));
  values[20] = Number(((i * 0.73) % 3000).toFixed(2));
  values[21] = '01/06/2025';
  values[22] = i % 31 === 0 ? 'Yes' : 'No';
  values[23] = i % 7 === 0 ? 'Arrangement' : 'No';
  values[24] = `24.${(i % 90) + 1}.${(i % 80) + 10}`;
  // Seven additional unique fields make ~10 unique shared strings per row
  // (similar to the ~63k shared strings noted for the 6,440-row project file).
  for (let c = 25; c < 32; c += 1) values[c] = `F${c + 1}-${i + 1}`;
  for (let c = 32; c < 57; c += 1) values[c] = `VALUE-${c}-${i % 17}`;
  return values;
}

async function createFixture(filePath, recordCount) {
  const sharedMap = new Map();
  const sharedItems = [];
  const getSharedIndex = (value) => {
    const text = String(value);
    const old = sharedMap.get(text);
    if (old !== undefined) return old;
    const index = sharedItems.length;
    sharedMap.set(text, index);
    sharedItems.push(`<si><t xml:space="preserve">${escXml(text)}</t></si>`);
    return index;
  };
  const xmlCell = (rowNumber, colIndex, value) => {
    const ref = `${colName(colIndex)}${rowNumber}`;
    if (typeof value === 'number' && Number.isFinite(value)) {
      return `<c r="${ref}"><v>${value}</v></c>`;
    }
    return `<c r="${ref}" t="s"><v>${getSharedIndex(value)}</v></c>`;
  };
  const xmlRow = (rowNumber, values) => `<row r="${rowNumber}">${values.map((v, c) => xmlCell(rowNumber, c, v)).join('')}</row>`;
  const rowsXml = [];
  rowsXml.push(xmlRow(1, ['Customer Information Details']));
  rowsXml.push(xmlRow(2, ['Execution Date: 18/12/2026']));
  rowsXml.push(xmlRow(3, [`Total Records: ${recordCount.toLocaleString('en-US')}`]));
  rowsXml.push(xmlRow(4, HEADERS));
  for (let i = 0; i < recordCount; i += 1) rowsXml.push(xmlRow(i + 5, makeRowValues(i, recordCount)));

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${EXCEL_NS}"><sheetData>${rowsXml.join('')}</sheetData></worksheet>`;
  const sharedXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="${EXCEL_NS}" count="${sharedItems.length}" uniqueCount="${sharedItems.length}">${sharedItems.join('')}</sst>`;
  const zip = new JSZip();
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${PKG_REL_NS}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  zip.file('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="${EXCEL_NS}" xmlns:r="${REL_NS}"><sheets><sheet name="CustomerInfoHAYAT" sheetId="1" r:id="rId1"/></sheets></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${PKG_REL_NS}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`);
  zip.file('xl/sharedStrings.xml', sharedXml);
  zip.file('xl/worksheets/sheet1.xml', sheetXml);
  const output = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  await writeFile(filePath, output);
  return {
    records: recordCount,
    columns: HEADERS.length,
    sharedStrings: sharedItems.length,
    worksheetXmlBytes: Buffer.byteLength(sheetXml),
    sharedStringsXmlBytes: Buffer.byteLength(sharedXml),
    compressedXlsxBytes: output.length,
    fileName: path.basename(filePath),
  };
}

function normalizeCell(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== 'object') return value;
  if (Array.isArray(value.richText)) return value.richText.map((part) => part.text || '').join('');
  if ('result' in value) return normalizeCell(value.result);
  if ('text' in value) return value.text;
  if ('hyperlink' in value) return value.text || value.hyperlink;
  return value;
}

function digestParsed(parsed) {
  const hash = createHash('sha256');
  hash.update(`${parsed.headers.length}|${parsed.records.length}|${parsed.executionDate || ''}\n`);
  for (const record of parsed.records) {
    hash.update(`${record.key}\0${record.accountId}\0${record.meterId}\0${record.customerName}\n`);
    for (const header of parsed.headers) hash.update(`${record.raw[header] ?? ''}\0`);
    hash.update('\n');
  }
  return hash.digest('hex');
}

async function buildReportRecords(count) {
  return Array.from({ length: count }, (_, i) => {
    const day = String(i % 28 + 1).padStart(2, '0');
    const hour = String(i % 24).padStart(2, '0');
    return {
      id: `benchmark-${i + 1}`,
      contractor: 'الخريف',
      reportType: i % 2 ? 'تسرب شبكة المياه' : 'تسرب عداد',
      location: `حائل-${i % 37 + 1}`,
      workOrder: String(15000000000000 + i),
      operationDate: `${day}-12-2026`,
      operationStartTime: `${hour}:15`,
      whatsappReceivedTime: `${hour}:20`,
      assignmentDate: `${day}-12-2026`,
      assignmentTime: `${hour}:30`,
      reportIssue: i % 13 === 0 ? 'ضغط منخفض' : '',
      assignmentDelayMinutes: 15,
      assignmentIssue: i % 17 === 0 ? 'تأخر وصول' : '',
      beforeImageDataUrl: '',
      beforeImageName: '',
      afterImageDataUrl: '',
      afterImageName: '',
      monthYear: '12-2026',
      createdAt: '2026-12-18T08:00:00.000Z',
      customValues: {},
    };
  });
}

async function childMain() {
  const mode = process.argv[3];
  const param = process.argv[4];
  const outputPath = process.argv[5];
  let inputBuffer;
  let reportRecords;
  let ExcelJSModule;
  if (mode === 'fast-import' || mode === 'exceljs-import' || mode === 'normalize-only') inputBuffer = await readFile(param);
  if (mode === 'exceljs-import' || mode.startsWith('export-')) {
    const imported = await import('exceljs');
    ExcelJSModule = imported.default ?? imported;
  }
  if (mode.startsWith('export-')) reportRecords = await buildReportRecords(Number(param));
  if (globalThis.gc) globalThis.gc();
  const before = process.memoryUsage();
  const ready = {
    baselineRssBytes: before.rss,
    baselineHeapUsedBytes: before.heapUsed,
    mode,
  };
  process.stdout.write(`READY ${JSON.stringify(ready)}\n`);
  process.stdin.resume();
  await new Promise((resolve) => process.stdin.once('data', resolve));
  process.stdin.pause();

  let result;
  const start = performance.now();
  if (mode === 'fast-import') {
    let parsed = null;
    let parseRowsMs = 0;
    let worksheetReadMs = 0;
    const parseStart = performance.now();
    await forEachXlsxSheet(inputBuffer, (sheet) => {
      worksheetReadMs = performance.now() - parseStart;
      const rowsStart = performance.now();
      parsed = parseCustomerSheets([sheet], path.basename(param));
      parseRowsMs += performance.now() - rowsStart;
      return true;
    });
    const totalMs = performance.now() - start;
    if (!parsed) throw new Error('Fast parser did not find a customer worksheet');
    const digestStart = performance.now();
    const digest = digestParsed(parsed);
    result = {
      mode,
      records: parsed.records.length,
      columns: parsed.headers.length,
      worksheetReadMs: Number(worksheetReadMs.toFixed(2)),
      customerRowsMs: Number(parseRowsMs.toFixed(2)),
      totalMs: Number(totalMs.toFixed(2)),
      digest,
      digestMs: Number((performance.now() - digestStart).toFixed(2)),
    };
  } else if (mode === 'exceljs-import') {
    const workbook = new ExcelJSModule.Workbook();
    const loadStart = performance.now();
    await workbook.xlsx.load(inputBuffer);
    const workbookLoadMs = performance.now() - loadStart;
    const gridStart = performance.now();
    const sheets = workbook.worksheets.map((worksheet) => {
      const rows = [];
      worksheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
        while (rows.length < rowNumber) rows.push([]);
        rows[rowNumber - 1] = row.values.slice(1).map(normalizeCell);
      });
      return { name: worksheet.name, rows };
    });
    const gridMs = performance.now() - gridStart;
    const rowsStart = performance.now();
    const parsed = parseCustomerSheets(sheets, path.basename(param));
    const customerRowsMs = performance.now() - rowsStart;
    const digestStart = performance.now();
    const digest = digestParsed(parsed);
    result = {
      mode,
      records: parsed.records.length,
      columns: parsed.headers.length,
      workbookLoadMs: Number(workbookLoadMs.toFixed(2)),
      worksheetMaterializationMs: Number(gridMs.toFixed(2)),
      customerRowsMs: Number(customerRowsMs.toFixed(2)),
      totalMs: Number((performance.now() - start).toFixed(2)),
      digest,
      digestMs: Number((performance.now() - digestStart).toFixed(2)),
    };
  } else if (mode === 'normalize-only') {
    const normalized = await normalizeFloatingCellAnchors(inputBuffer);
    result = {
      mode,
      inputBytes: inputBuffer.byteLength,
      outputBytes: normalized.byteLength,
      totalMs: Number((performance.now() - start).toFixed(2)),
      drawingsExpected: false,
    };
  } else if (mode === 'parallel-import') {
    const concurrency = Number(param);
    const fileCount = 6;
    const assignments = Array.from({ length: concurrency }, () => []);
    for (let index = 0; index < fileCount; index += 1) {
      assignments[index % concurrency].push({
        index,
        inputPath: outputPath,
        fileName: path.basename(outputPath),
      });
    }
    const workerUrl = new URL('./import-worker.mjs', import.meta.url);
    const parsedResults = Array(fileCount);
    const threadPromises = assignments.map((tasks) => new Promise((resolve, reject) => {
      const worker = new Worker(workerUrl, {
        workerData: { tasks },
        execArgv: ['--import', 'tsx'],
      });
      worker.on('message', (message) => {
        if (message?.done) resolve();
        else if (message?.ok) parsedResults[message.index] = message.result;
        else reject(new Error(message?.error || 'worker parse failed'));
      });
      worker.once('error', reject);
    }));
    await Promise.all(threadPromises);
    result = {
      mode,
      concurrency,
      files: parsedResults.length,
      recordsPerFile: parsedResults.map((parsed) => parsed.records.length),
      columns: parsedResults[0]?.headers.length ?? 0,
      totalMs: Number((performance.now() - start).toFixed(2)),
      fullResultsStructuredClonedToCoordinator: true,
    };
  } else if (mode === 'export-summary' || mode === 'export-detailed') {
    let blob = await exportReportsToExcelBlob(reportRecords, [], {
      mode: 'all_single_sheet',
      selectedMonth: '12-2026',
      exportFormat: mode === 'export-summary' ? 'summary' : 'detailed',
      rowsAlreadyScoped: true,
    });
    result = {
      mode,
      records: reportRecords.length,
      format: mode.slice('export-'.length),
      outputBytes: blob.size,
      totalMs: Number((performance.now() - start).toFixed(2)),
    };
    if (outputPath) {
      const bytes = await blob.arrayBuffer();
      await writeFile(outputPath, new Uint8Array(bytes));
    }
    blob = null;
  } else {
    throw new Error(`Unknown child mode: ${mode}`);
  }
  const after = process.memoryUsage();
  if (globalThis.gc) globalThis.gc();
  const afterGc = process.memoryUsage();
  result.baselineRssBytes = before.rss;
  result.rssAfterBytes = after.rss;
  result.heapUsedAfterBytes = after.heapUsed;
  result.heapUsedAfterGcBytes = afterGc.heapUsed;
  result.externalAfterBytes = after.external;
  result.maxRssHighWaterBytes = process.resourceUsage().maxRSS * 1024;
  process.stdout.write(`RESULT ${JSON.stringify(result)}\n`);
}

function readProcRss(pid) {
  try {
    const text = readFileSyncFs(`/proc/${pid}/status`, 'utf8');
    const current = text.match(/^VmRSS:\s+(\d+)\s+kB/m);
    const high = text.match(/^VmHWM:\s+(\d+)\s+kB/m);
    return {
      currentBytes: current ? Number(current[1]) * 1024 : 0,
      highBytes: high ? Number(high[1]) * 1024 : 0,
    };
  } catch {
    return { currentBytes: 0, highBytes: 0 };
  }
}

async function runChild(mode, param, extraArg) {
  const args = ['--expose-gc', '--import', 'tsx', SCRIPT, '--child', mode, String(param)];
  if (extraArg) args.push(String(extraArg));
  const child = spawn(process.execPath, args, {
    cwd: path.resolve(HERE, '../..'),
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  let lineBuffer = '';
  let ready = null;
  let result = null;
  let peakRssBytes = 0;
  let peakHwmBytes = 0;
  let baselineHighWaterBytes = 0;
  let sampleTimer;
  const sample = () => {
    const mem = readProcRss(child.pid);
    peakRssBytes = Math.max(peakRssBytes, mem.currentBytes);
    peakHwmBytes = Math.max(peakHwmBytes, mem.highBytes);
  };
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
    lineBuffer += chunk;
    let newline;
    while ((newline = lineBuffer.indexOf('\n')) >= 0) {
      const line = lineBuffer.slice(0, newline).trim();
      lineBuffer = lineBuffer.slice(newline + 1);
      if (line.startsWith('READY ')) {
        ready = JSON.parse(line.slice(6));
        sample();
        baselineHighWaterBytes = readProcRss(child.pid).highBytes || peakHwmBytes;
        sampleTimer = setInterval(sample, 15);
        child.stdin.write('GO\n');
      } else if (line.startsWith('RESULT ')) {
        result = JSON.parse(line.slice(7));
      }
    }
  });
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const code = await new Promise((resolve) => child.once('close', resolve));
  if (sampleTimer) clearInterval(sampleTimer);
  sample();
  if (code !== 0) throw new Error(`Child ${mode} exited ${code}: ${stderr || stdout}`);
  if (!ready || !result) throw new Error(`Child ${mode} did not return results: ${stderr || stdout}`);
  const observedPeakHwmBytes = Math.max(peakHwmBytes, result.maxRssHighWaterBytes);
  return {
    ...result,
    baselineHeapUsedBytes: ready.baselineHeapUsedBytes,
    baselineHighWaterBytes,
    observedPeakRssBytes: observedPeakHwmBytes,
    observedPeakCurrentRssBytes: peakRssBytes,
    incrementalPeakRssBytes: Math.max(0, observedPeakHwmBytes - baselineHighWaterBytes),
    stderr: stderr || undefined,
  };
}

async function main() {
  const tempDir = await mkdtemp(path.join(tmpdir(), 'wfm-xlsx-bench-'));
  try {
    const [fixture6440, fixture9000] = await Promise.all([
      createFixture(path.join(tempDir, 'customer-6440x57.xlsx'), 6440),
      createFixture(path.join(tempDir, 'customer-9000x57.xlsx'), 9000),
    ]);
    const fixture6440Path = path.join(tempDir, fixture6440.fileName);
    const fixture9000Path = path.join(tempDir, fixture9000.fileName);
    const detailedExportPath = path.join(tempDir, 'reports-9000-detailed.xlsx');
    const { customerImportLanes } = await import('../../src/utils/excelImportPool.ts');
    const { estimateXlsxXmlUncompressedBytes } = await import('../../src/utils/xlsxZipEstimate.ts');
    const xlsxFile = new File([await readFile(fixture9000Path)], fixture9000.fileName);
    const expandedXmlBytes = await estimateXlsxXmlUncompressedBytes(xlsxFile);
    if (expandedXmlBytes === null) throw new Error('Could not read XLSX XML sizes from the generated ZIP directory');
    const sixFileSizes = Array(6).fill(fixture9000.compressedXlsxBytes);
    const sixFileXmlSizes = Array(6).fill(expandedXmlBytes);
    const policyConcurrency = customerImportLanes(sixFileSizes, 12, 8, sixFileXmlSizes);
    const cases = [];
    cases.push({ workload: 'customer-import-6440x57-fast', fixture: fixture6440, ...await runChild('fast-import', fixture6440Path) });
    cases.push({ workload: 'customer-import-6440x57-exceljs-reference', fixture: fixture6440, ...await runChild('exceljs-import', fixture6440Path) });
    cases.push({ workload: 'customer-import-9000x57-fast', fixture: fixture9000, ...await runChild('fast-import', fixture9000Path) });
    cases.push({ workload: 'customer-import-6-way-parallel-9000x57', ...await runChild('parallel-import', 6, fixture9000Path) });
    cases.push({ workload: `customer-import-policy-${policyConcurrency}-lanes-6files-9000x57`, ...await runChild('parallel-import', policyConcurrency, fixture9000Path) });
    cases.push({ workload: 'reports-export-9000-summary', ...await runChild('export-summary', 9000) });
    cases.push({ workload: 'reports-export-9000-detailed', ...await runChild('export-detailed', 9000, detailedExportPath) });
    cases.push({ workload: 'no-image-export-normalization-pass', ...await runChild('normalize-only', detailedExportPath) });

    const fast6440 = cases.find((x) => x.workload === 'customer-import-6440x57-fast');
    const exceljs6440 = cases.find((x) => x.workload === 'customer-import-6440x57-exceljs-reference');
    const parity = {
      comparedWorkload: 'synthetic customer import 6,440×57',
      sameRecordCount: fast6440.records === exceljs6440.records,
      sameColumns: fast6440.columns === exceljs6440.columns,
      sameDigest: fast6440.digest === exceljs6440.digest,
      fastDigest: fast6440.digest,
      exceljsDigest: exceljs6440.digest,
    };
    if (!parity.sameRecordCount || !parity.sameColumns || !parity.sameDigest) {
      throw new Error(`Import result parity failed: ${JSON.stringify(parity)}`);
    }

    const os = await import('node:os');
    const batchSizes = Array(63).fill(fixture9000.compressedXlsxBytes);
    const batchXmlSizes = Array(63).fill(expandedXmlBytes);
    const deviceProfiles = [
      { label: '8 GiB', cores: 12, deviceMemoryGb: 8 },
      { label: '4 GiB', cores: 12, deviceMemoryGb: 4 },
      { label: '2 GiB', cores: 12, deviceMemoryGb: 2 },
      { label: 'memory telemetry missing', cores: 12, deviceMemoryGb: undefined },
    ];
    const lanePolicy = {
      sameSizeFilesInBatch: batchSizes.length,
      compressedBytesPerFile: fixture9000.compressedXlsxBytes,
      exactXmlUncompressedBytesPerFile: expandedXmlBytes,
      lanesByDeviceProfile: deviceProfiles.map((profile) => ({
        label: profile.label,
        cores: profile.cores,
        lanes: customerImportLanes(batchSizes, profile.cores, profile.deviceMemoryGb, batchXmlSizes),
      })),
      sixFileBenchmarkLanesFor8GiBProfile: policyConcurrency,
      sixWayStressWasAboveHostParallelism: 6 > (os.availableParallelism?.() ?? os.cpus().length),
    };
    const output = {
      title: 'WFM isolated XLSX import/export benchmark',
      generatedAt: new Date().toISOString(),
      environment: {
        node: process.version,
        platform: `${process.platform}-${process.arch}`,
        cpu: os.cpus()[0]?.model ?? 'unknown',
        availableParallelism: os.availableParallelism?.() ?? os.cpus().length,
      },
      dataNotes: {
        synthetic: true,
        customer6440: '6,440 data rows × 57 columns, geometry from comments in src/utils/fastXlsx.ts; values are generated and do not contain user/customer data.',
        customer9000: '9,000 data rows × 57 columns, stress size from project comments; values are generated and do not contain user/customer data.',
        reportExport: '9,000 generated ReportRecord entries, no images; summary and detailed export paths. The final normalization call is also timed separately against the exact detailed XLSX output.',
        baseline: 'ExcelJS full-workbook load + row materialization + the same parseCustomerSheets conversion; not a retained production fallback timing claim.',
        memory: 'Fresh child process per case. Parent samples Linux /proc RSS and VmHWM every 15 ms after prepared input/records are ready; incremental peak is relative to that process high-water baseline. Both parallel cases use the same six 9,000×57 files and send full parsed CustomerRecord arrays to the coordinator via structured clone. The six-way case is a stress baseline; the policy case uses the lane count selected from exact ZIP XML metadata. These Node worker_threads results approximate browser Web Workers rather than browser telemetry.',
      },
      fixtures: [fixture6440, fixture9000],
      lanePolicy,
      parity,
      cases,
    };
    await writeFile(OUT, `${JSON.stringify(output, null, 2)}\n`);
    console.log(`Wrote ${OUT}`);
    console.log(JSON.stringify({ parity, cases: cases.map(({ workload, totalMs, worksheetReadMs, customerRowsMs, workbookLoadMs, worksheetMaterializationMs, outputBytes, incrementalPeakRssBytes, observedPeakRssBytes, records, columns }) => ({ workload, totalMs, worksheetReadMs, customerRowsMs, workbookLoadMs, worksheetMaterializationMs, outputBytes, incrementalPeakRssBytes, observedPeakRssBytes, records, columns })) }, null, 2));
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

if (process.argv[2] === '--child') {
  await childMain();
} else {
  await main();
}
