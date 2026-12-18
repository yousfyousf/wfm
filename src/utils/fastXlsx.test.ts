import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { readXlsxFast, parseSheetXml, excelSerialToIso } from './fastXlsx';
import { extractMeterNumbers, isValidMeterNumber, scanValueForMeters, type MeterIndexEntry } from './meterIndex';
import { analyticsNounsForTemplate } from './analyticsLabels';

test('fast xlsx: shared strings, inline, numbers, dates, entities', async () => {
  const zip = new JSZip();
  zip.file('xl/workbook.xml', '<?xml version="1.0"?><workbook xmlns:r="urn:x"><sheets><sheet name="بيانات" sheetId="1" r:id="rId1"/></sheets></workbook>');
  zip.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>');
  zip.file('xl/sharedStrings.xml', '<?xml version="1.0"?><sst><si><t>ACCOUNT ID</t></si><si><t>عميل &amp; ابن</t></si></sst>');
  zip.file('xl/styles.xml', '<?xml version="1.0"?><styleSheet><numFmts><numFmt numFmtId="83" formatCode="m/d/yyyy"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="83"/></cellXfs></styleSheet>');
  zip.file('xl/worksheets/sheet1.xml', `<?xml version="1.0"?><worksheet><sheetData>
    <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>METER ID</t></is></c></row>
    <row r="2"><c r="A2"><v>37810012</v></c><c r="B2" t="s"><v>1</v></c><c r="C2" s="1"><v>45931</v></c><c r="D2"/><c r="E2"><f>1+2</f><v>3</v></c></row>
  </sheetData></worksheet>`);
  const buf = await zip.generateAsync({ type: 'arraybuffer' });
  const sheets = await readXlsxFast(buf);
  assert.equal(sheets[0].name, 'بيانات');
  assert.deepEqual(sheets[0].rows[0], ['ACCOUNT ID', 'METER ID']);
  assert.equal(sheets[0].rows[1][0], 37810012);
  assert.equal(sheets[0].rows[1][1], 'عميل & ابن');
  assert.equal(sheets[0].rows[1][2], excelSerialToIso(45931));
  assert.equal(sheets[0].rows[1][4], 3);
});

test('parseSheetXml keeps column alignment with gaps', () => {
  const rows = parseSheetXml('<sheetData><row r="1"><c r="C1" t="str"><v>x</v></c></row></sheetData>', [], []);
  assert.deepEqual(rows[0], ['', '', 'x']);
});

test('meter numbers are exactly 8 digits', () => {
  assert.equal(isValidMeterNumber('10785052'), true);
  assert.equal(isValidMeterNumber('1078505'), false);
  assert.equal(isValidMeterNumber('107850521'), false);
  assert.deepEqual(extractMeterNumbers('عداد 10785052 عند البيت'), ['10785052']);
  assert.deepEqual(extractMeterNumbers('تاريخ 20261218 وجوال 0531889459'), []);
  assert.deepEqual(extractMeterNumbers('10785052.jpeg'), ['10785052']);
});

test('universal meter scan finds report meters with source', () => {
  const index = new Map<string, MeterIndexEntry>();
  scanValueForMeters(
    [{ reportType: 'تسرب عداد', location: 'الغزالة', beforeImageName: '10785052.jpeg', operatorPhone: '0531889459' }],
    'البلاغات المسجلة', index,
  );
  assert.equal(index.get('10785052')?.sources[0].source, 'البلاغات المسجلة');
  assert.equal(index.has('05318894'), false);
});

test('analytics nouns follow the template', () => {
  assert.equal(analyticsNounsForTemplate('meter_search', 'بحث العدادات').pluralAr, 'العدادات');
  assert.equal(analyticsNounsForTemplate('meter_search', 'بحث العدادات').singularAr, 'عداد');
  assert.equal(analyticsNounsForTemplate('customer_info', 'بيانات العملاء والعدادات').pluralAr, 'العملاء');
  assert.equal(analyticsNounsForTemplate(undefined, 'لوحة البلاغات الرئيسية').pluralAr, 'البلاغات');
  assert.equal(analyticsNounsForTemplate('flowmeter_monthly', 'كميات').pluralAr, 'القراءات');
});
