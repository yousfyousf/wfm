import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { exportReportsToExcelBlob } from './excelExport';
import {
  exportCodeTemplateToExcelBlob,
  exportFlowmeterMonthlyToExcelBlob,
} from './flowmeterMonthlyExcel';
import { normalizeFloatingCellAnchors, parseFloatingAnchors } from './excelImageAnchor';
import type { ReportRecord } from './reportLogic';

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function drawingXmls(blob: Blob): Promise<string[]> {
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const paths = Object.keys(zip.files).filter((f) =>
    /^xl\/drawings\/drawing\d+\.xml$/i.test(f)
  );
  const xmls: string[] = [];
  for (const p of paths) xmls.push(await zip.file(p)!.async('string'));
  return xmls;
}

function assertFloatingCellAnchors(xmls: string[], expectedCount: number) {
  assert.ok(xmls.length > 0, 'expected at least one drawing part');
  const all = xmls.join('\n');
  assert.equal(all.includes('oneCellAnchor'), false, 'no fixed-size oneCellAnchor');
  assert.equal(all.includes('creationId'), false);
  assert.equal(all.includes('<a:ext cx="0" cy="0"/>'), false, 'non-zero extents');
  const anchors = xmls.flatMap((x) => parseFloatingAnchors(x));
  assert.equal(anchors.length, expectedCount);
  for (const a of anchors) {
    assert.equal(a.editAs, 'twoCell', 'move and size with cells');
    assert.equal(a.toCol, a.fromCol, 'both corners inside the same cell column');
    assert.equal(a.toRow, a.fromRow, 'both corners inside the same cell row');
  }
  return anchors;
}

function makeReport(overrides: Partial<ReportRecord>): ReportRecord {
  return {
    id: 'r-1',
    contractor: 'مقاول',
    reportType: 'تسرب',
    location: 'حي النرجس',
    workOrder: 'WO-1',
    operationDate: '01-12-2026',
    operationStartTime: '08:00',
    whatsappReceivedTime: '',
    assignmentDate: '01-12-2026',
    assignmentTime: '08:10',
    reportIssue: '',
    assignmentDelayMinutes: 10,
    assignmentIssue: '',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear: '12-2026',
    createdAt: '2026-12-01T08:00:00.000Z',
    ...overrides,
  } as ReportRecord;
}

test('report before/after + custom image columns export as floating twoCellAnchor', async () => {
  const blob = await exportReportsToExcelBlob(
    [
      makeReport({
        beforeImageDataUrl: PNG,
        afterImageDataUrl: PNG,
        customValues: { site_photo: PNG },
      }),
    ],
    [{ id: 'site_photo', name: 'صورة الموقع', type: 'image' }],
    { mode: 'selected_month', selectedMonth: '12-2026' }
  );
  const anchors = assertFloatingCellAnchors(await drawingXmls(blob), 3);
  // data row is Excel row 2 -> zero-based row 1 for every image
  assert.ok(anchors.every((a) => a.fromRow === 1));
});

test('flowmeter monthly reading photo exports as floating twoCellAnchor', async () => {
  const blob = await exportFlowmeterMonthlyToExcelBlob({
    year: 2026,
    month: 12,
    regions: [{ city: 'الغزالة', name: 'المخطط الشمالي' }],
    data: {
      'المخطط الشمالي': {
        '2026-12-01': { before: 100, after: 140 },
      },
    } as never,
    photos: { 'المخطط الشمالي': PNG },
  });
  assertFloatingCellAnchors(await drawingXmls(blob), 1);
});

test('code template image column exports as floating twoCellAnchor', async () => {
  const blob = await exportCodeTemplateToExcelBlob({
    definition: {
      name: 'قالب تجريبي',
      rows: ['منطقة أ'],
      columns: [
        { id: 'qty', name: 'الكمية', type: 'number' },
        { id: 'photo', name: 'الصورة', type: 'image' },
      ],
      indicators: [],
    } as never,
    values: { 'منطقة أ': { qty: '5', photo: PNG } },
  });
  const anchors = assertFloatingCellAnchors(await drawingXmls(blob), 1);
  assert.equal(anchors[0].fromCol, 2);
  assert.equal(anchors[0].fromRow, 1);
});

test('normalizeFloatingCellAnchors converts fixed oneCellAnchor to twoCell', async () => {
  const zip = new JSZip();
  zip.file(
    'xl/drawings/drawing1.xml',
    '<?xml version="1.0"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
      '<xdr:oneCellAnchor><xdr:from><xdr:col>3</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>4</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>' +
      '<xdr:ext cx="952500" cy="952500"/><xdr:pic><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></a:xfrm></xdr:spPr></xdr:pic></xdr:oneCellAnchor></xdr:wsDr>'
  );
  const raw = await zip.generateAsync({ type: 'arraybuffer' });
  const out = await JSZip.loadAsync(await normalizeFloatingCellAnchors(raw));
  const xml = await out.file('xl/drawings/drawing1.xml')!.async('string');
  assertFloatingCellAnchors([xml], 1);
  const [anchor] = parseFloatingAnchors(xml);
  assert.equal(anchor.fromCol, 3);
  assert.equal(anchor.fromRow, 4);
});

test('no-drawing export returns exactly the ZIP bytes, not the Node Buffer pool', async () => {
  // Simulate ExcelJS writeBuffer() on Node: a Buffer view into a shared
  // 64KB pool with garbage around the actual ZIP bytes.
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types/>');
  const zipBytes = await zip.generateAsync({ type: 'uint8array' });
  const pool = new Uint8Array(65536).fill(0x58);
  pool.set(zipBytes, 4096);
  const pooledView = pool.subarray(4096, 4096 + zipBytes.length);
  const out = new Uint8Array(await normalizeFloatingCellAnchors(pooledView));
  assert.equal(out.length, zipBytes.length);
  assert.deepEqual([...out.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04]); // PK\x03\x04 at offset 0
  assert.deepEqual(out, zipBytes);
});

test('summary export without images is a strict ZIP from byte 0 to EOF', async () => {
  const blob = await exportReportsToExcelBlob([makeReport({})], [], {
    mode: 'selected_month',
    selectedMonth: '12-2026',
    exportFormat: 'summary',
    language: 'ar',
  });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  // End-of-central-directory record must end exactly at EOF (no pool padding).
  const eocd = bytes.length - 22;
  assert.deepEqual([...bytes.slice(eocd, eocd + 4)], [0x50, 0x4b, 0x05, 0x06]);
  assert.equal(bytes[eocd + 20] | (bytes[eocd + 21] << 8), 0); // comment length
});

test('exported file uses only old-Excel-compatible image parts', async () => {
  const blob = await exportReportsToExcelBlob(
    [makeReport({ beforeImageDataUrl: PNG, afterImageDataUrl: PNG })],
    [],
    { mode: 'selected_month', selectedMonth: '12-2026' }
  );
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const names = Object.keys(zip.files);
  const media = names.filter((n) => n.startsWith('xl/media/') && !n.endsWith('/'));
  assert.ok(media.length >= 2);
  for (const m of media) {
    assert.match(m, /\.(png|jpe?g)$/i, `compatible media type: ${m}`);
  }
  // لا ميزات حديثة: لا صور داخل خلية (richData/cellImages) ولا WebP
  assert.equal(names.some((n) => /richData|cellImages/i.test(n)), false);
  assert.equal(names.some((n) => /\.webp$/i.test(n)), false);
  const contentTypes = await zip.file('[Content_Types].xml')!.async('string');
  assert.equal(/webp/i.test(contentTypes), false);
  assertFloatingCellAnchors(await drawingXmls(blob), 2);
});
