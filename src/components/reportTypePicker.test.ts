import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_REPORT_TYPES } from '../utils/reportLogic';

test('report type picker offers exactly the five fixed types as icon cards filling the exact text value', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'src/components/ReportTypePicker.tsx'), 'utf-8');
  assert.deepEqual([...DEFAULT_REPORT_TYPES], [
    'تسرب عداد',
    'تسرب شبكة المياه',
    'تسرب من توصيلة منزلية',
    'انقطاع مياه',
    'خدمات البيئة',
  ]);
  for (const t of DEFAULT_REPORT_TYPES) assert.ok(src.includes(`'${t}'`), t);
  assert.ok(src.includes('onClick={() => onChange(reportType)}'));
  assert.ok(src.includes('aria-checked={selected}'));
  const form = fs.readFileSync(path.join(process.cwd(), 'src/components/ReportForm.tsx'), 'utf-8');
  assert.ok(form.includes('<ReportTypePicker'));
  assert.ok(form.includes('onChange({ reportType: v })'));
  assert.ok(!form.includes('id="field-report-type"'));
});

test('report type cards sit in a full-width row above the field grid, not squeezed between fields (Youssef 2026-12-18 00:59)', () => {
  const form = fs.readFileSync(path.join(process.cwd(), 'src/components/ReportForm.tsx'), 'utf-8');
  const rowIdx = form.indexOf('data-testid="report-type-row"');
  const pickerIdx = form.indexOf('<ReportTypePicker');
  const gridIdx = form.indexOf('grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4', rowIdx);
  assert.ok(rowIdx > -1 && pickerIdx > rowIdx, 'picker is inside the full-width row');
  assert.ok(gridIdx > pickerIdx, 'row is above the fields grid');
  assert.equal(form.split('<ReportTypePicker').length - 1, 1);
});

test('each report type icon depicts its type: leaking meter, leaking network, house connection, water cut, sewer (not leaf/gauge)', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'src/components/ReportTypePicker.tsx'), 'utf-8');
  for (const icon of ['leaking-meter', 'leaking-network', 'leaking-house-connection', 'water-cut', 'sewer']) {
    assert.ok(src.includes(`data-icon="${icon}"`), icon);
  }
  assert.ok(src.includes("'خدمات البيئة': SewerIcon"), 'sewer icon for خدمات البيئة');
  assert.ok(src.includes("'تسرب عداد': LeakingMeterIcon"), 'leaking meter icon');
  assert.ok(!src.includes('Leaf'), 'no leaf icon');
  assert.ok(!src.includes('Gauge'), 'no speed-gauge icon');
});
