import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeExportFilename } from './chartExport';

test('normalizeExportFilename sanitizes illegal characters, keeps or appends extension, and falls back when blank', () => {
  assert.equal(
    normalizeExportFilename('تقرير_نوفمبر', 'default_chart', 'png'),
    'تقرير_نوفمبر.png'
  );
  assert.equal(
    normalizeExportFilename('تقرير_نوفمبر.png', 'default_chart', 'png'),
    'تقرير_نوفمبر.png'
  );
  assert.equal(
    normalizeExportFilename('ملف/غير:صالح*؟', 'fallback_name', 'xlsx'),
    'ملف-غير-صالح-؟.xlsx'
  );
  assert.equal(
    normalizeExportFilename('   ', 'default_backup', 'sql'),
    'default_backup.sql'
  );
  assert.equal(
    normalizeExportFilename('chart_image.jpg', 'default_chart', 'jpeg'),
    'chart_image.jpg'
  );
});
