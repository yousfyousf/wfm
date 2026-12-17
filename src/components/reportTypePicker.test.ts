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
