import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allTemplateLabelTexts,
  findTemplateLabelLeaks,
  resolveTemplateLabels,
  type TemplateKind,
} from './templateLabels';

test('each template labels are leak-free in Arabic and English', () => {
  for (const kind of ['reports', 'flowmeter', 'custom'] as TemplateKind[]) {
    for (const isEn of [false, true]) {
      assert.deepEqual(
        findTemplateLabelLeaks(allTemplateLabelTexts(kind, isEn), kind),
        [],
        `${kind} isEn=${isEn}`
      );
    }
  }
});

test('flowmeter labels speak readings/areas, reports labels speak reports', () => {
  const flow = resolveTemplateLabels('flowmeter');
  assert.equal(flow.saveNew, 'حفظ القراءة');
  assert.match(flow.tableTitle, /قراءات الفلوميتر/);
  assert.match(flow.emptyHint, /منطقة.*قبل\/بعد.*كمية/);
  assert.equal(resolveTemplateLabels('reports').saveNew, 'حفظ البلاغ');
  assert.equal(resolveTemplateLabels('custom').noun, 'سجل');
});

test('findTemplateLabelLeaks catches cross-template terms', () => {
  assert.ok(findTemplateLabelLeaks(['حفظ البلاغ'], 'flowmeter').length > 0);
  assert.ok(findTemplateLabelLeaks(['نوع البلاغ: تسرب عداد'], 'flowmeter').length > 0);
  assert.ok(findTemplateLabelLeaks(['صورة قراءة المنطقة'], 'reports').length > 0);
  assert.deepEqual(findTemplateLabelLeaks(['حفظ القراءة'], 'flowmeter'), []);
});
