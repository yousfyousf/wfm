import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('./FlowmeterMonthlyTemplateView.tsx', import.meta.url), 'utf8');

test('flowmeter view localizes management, import, bulk editing, tables, and charts', () => {
  assert.match(source, /const \{ language, dir \} = useLanguage\(\)/);
  assert.match(source, /dir=\{dir\} lang=\{language\}/);

  for (const [arabic, english] of [
    ['اسم المكان الجديد *', 'New location name *'],
    ['نفس الفلوميتر (مشترك)', 'Shared flowmeter'],
    ['دمج (موصى به):', 'Merge (recommended):'],
    ['استبدال الشهر كله:', 'Replace entire month:'],
    ['تعديل المحدد معاً', 'Edit selected together'],
    ['تعيين قيمة للكل', 'Set one value for all'],
    ['إجمالي الشهر', 'Monthly total'],
    ['تحليل وتنبيهات تلقائية', 'Automatic insights and alerts'],
  ]) {
    assert.ok(source.includes(arabic), `Arabic source label exists: ${arabic}`);
    assert.ok(source.includes(english), `English source label exists: ${english}`);
  }

  assert.match(source, /tr\('قبل', 'Before'\)/);
  assert.match(source, /tr\('بعد', 'After'\)/);
  assert.match(source, /tr\('لا توجد قراءات في هذا الشهر بعد؛/);
});

test('flowmeter user-entered location names and reading values remain data, not translation keys', () => {
  assert.match(source, /\{region\.name\}/);
  assert.match(source, /\{r\.region\}/);
  assert.match(source, /Number\(formAfter\) - Number\(formBefore\)/);
});
