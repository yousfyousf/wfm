import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const settingsSource = readFileSync(new URL('./AppearanceModal.tsx', import.meta.url), 'utf8');
const excelSource = readFileSync(new URL('./ExcelSpecView.tsx', import.meta.url), 'utf8');

test('program, domain, and template customization is only linked from Excel formatting, not Settings', () => {
  assert.doesNotMatch(settingsSource, /settings-modal-program-customizer-btn/);
  assert.doesNotMatch(settingsSource, /Program Name, Domain & Template|تخصيص اسم البرنامج والمجال والقالب/);
  assert.match(excelSource, /data-testid="excel-hub-open-program-customizer-btn"/);
  assert.match(excelSource, /Program, Domain & Template|تخصيص اسم البرنامج والمجال والقالب/);
});
