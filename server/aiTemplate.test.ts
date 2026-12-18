import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeAiTemplateDraft, createTemplateWithAiServer } from './aiTemplate.js';

test('ai template draft sanitizes columns and types', () => {
  const d = sanitizeAiTemplateDraft({
    name: 'صيانة',
    description: 'x',
    columns: [
      { name: 'الموقع', type: 'text' },
      { name: 'الموقع', type: 'number' },
      { name: 'التاريخ', type: 'date' },
      { name: 'غريب', type: 'evil' },
      { name: '' },
    ],
  });
  assert.equal(d?.columns.length, 3);
  assert.equal(d?.columns[2].type, 'text');
  assert.equal(sanitizeAiTemplateDraft({ columns: [] }), null);
});

test('ai template without keys or input fails in Arabic, never throws', async () => {
  const empty = await createTemplateWithAiServer({ getAiVisionKeys: () => [], description: '', headers: [] });
  assert.equal(empty.ok, false);
  const noKey = await createTemplateWithAiServer({
    getAiVisionKeys: () => [],
    description: 'قالب صيانة',
    headers: ['الموقع'],
  });
  assert.equal(noKey.ok, false);
  assert.match(noKey.error || '', /مفتاح/);
});
