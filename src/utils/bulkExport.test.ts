import test from 'node:test';
import assert from 'node:assert/strict';
import { buildUtf8CsvBlob, escapeCsvCell } from './bulkExport';

test('escapeCsvCell neutralizes CSV formula injection (= + - @ at cell start)', () => {
  assert.equal(escapeCsvCell('=2+5'), "'=2+5");
  assert.equal(escapeCsvCell('+2+5'), "'+2+5");
  assert.equal(escapeCsvCell('-2+5'), "'-2+5");
  assert.equal(escapeCsvCell('@SUM(A1:A9)'), "'@SUM(A1:A9)");
  assert.equal(escapeCsvCell('  =cmd'), "'  =cmd");
  assert.equal(escapeCsvCell('\t=cmd'), "'\t=cmd");
  // Ordinary values untouched; quoting still applied when needed.
  assert.equal(escapeCsvCell('تسرب عداد'), 'تسرب عداد');
  assert.equal(escapeCsvCell('a=b'), 'a=b');
  assert.equal(escapeCsvCell('=a,b'), `"'=a,b"`);
  assert.equal(escapeCsvCell('say "hi"'), '"say ""hi"""');
  assert.equal(escapeCsvCell(null), '');
  assert.equal(escapeCsvCell(42), '42');
});

test('buildUtf8CsvBlob neutralizes formula cells in headers and rows', async () => {
  const blob = buildUtf8CsvBlob(['=header', 'name'], [['@evil', 'ok']]);
  const text = await blob.text();
  assert.ok(text.includes("'=header"));
  assert.ok(text.includes("'@evil"));
  assert.ok(!/(^|,)=header/.test(text));
});
