import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LOCAL_BUILTIN_TEMPLATES,
  mergeGalleryWithBuiltins,
} from './builtinTemplates';
import { DEFAULT_REPORT_TYPES } from './reportLogic';

test('gallery always lists customer + meter-search built-ins even when fetch fails', () => {
  const merged = mergeGalleryWithBuiltins([]);
  assert.deepEqual(
    merged.map((t) => t.id).sort(),
    ['builtin_customer_info_meters', 'builtin_meter_search']
  );
  assert.ok(merged.every((t) => t.isActive));
});

test('server gallery wins per id and owner deletions hide built-ins', () => {
  const server = [{ ...LOCAL_BUILTIN_TEMPLATES[0], name: 'اسم من الخادم' }];
  const merged = mergeGalleryWithBuiltins(server, ['builtin_meter_search']);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].name, 'اسم من الخادم');
});

test('report type cards use exactly Youssef five fixed labels', () => {
  assert.deepEqual(DEFAULT_REPORT_TYPES, [
    'تسرب عداد',
    'تسرب شبكة المياه',
    'تسرب من توصيلة منزلية',
    'انقطاع مياه',
    'خدمات البيئة',
  ]);
});
