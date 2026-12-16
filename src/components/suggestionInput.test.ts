import test from 'node:test';
import assert from 'node:assert/strict';
import { filterSuggestionValues } from './SuggestionInput';
import { DEFAULT_REPORT_TYPES } from '../utils/reportLogic';

test('report type suggestions are exactly the five fixed types, in order', () => {
  assert.deepEqual(DEFAULT_REPORT_TYPES, [
    'تسرب عداد',
    'تسرب شبكة المياه',
    'تسرب من توصيلة منزلية',
    'انقطاع مياه',
    'خدمات البيئة',
  ]);
});

test('empty field shows the whole fixed list; typing filters it', () => {
  assert.deepEqual(
    filterSuggestionValues(DEFAULT_REPORT_TYPES, ''),
    DEFAULT_REPORT_TYPES
  );
  assert.deepEqual(filterSuggestionValues(DEFAULT_REPORT_TYPES, 'تسرب'), [
    'تسرب عداد',
    'تسرب شبكة المياه',
    'تسرب من توصيلة منزلية',
  ]);
  assert.deepEqual(filterSuggestionValues(DEFAULT_REPORT_TYPES, 'بيئة'), [
    'خدمات البيئة',
  ]);
  // A value already equal to a suggestion reopens with every choice.
  assert.deepEqual(
    filterSuggestionValues(DEFAULT_REPORT_TYPES, 'انقطاع مياه'),
    DEFAULT_REPORT_TYPES
  );
  // Old/free-typed types are never suggested back.
  assert.deepEqual(filterSuggestionValues(DEFAULT_REPORT_TYPES, 'طفح'), []);
});
