import assert from 'node:assert/strict';
import test from 'node:test';
import {
  mergeVoiceSearchHistories,
  mergeVoiceSearchHistoryMaps,
  normalizeVoiceSearchHistory,
  normalizeVoiceSearchHistoryMap,
} from './voiceSearchHistoryStore.js';

test('normalizes speech history while rejecting malformed and unsafe entries', () => {
  const normalized = normalizeVoiceSearchHistory([
    { id: 'ok', text: 'بحث عن العداد', createdAt: '2026-12-20T00:00:00.000Z' },
    { id: 'empty', text: '  ', createdAt: '2026-12-20T00:00:00.000Z' },
    { id: 'bad-date', text: 'نص', createdAt: 'no-date' },
    { id: '__proto__', text: 'نص', createdAt: '2026-12-20T00:00:00.000Z' },
  ]);
  assert.deepEqual(normalized.map((item) => item.id), ['ok']);
});

test('merge keeps newest duplicate versions, preserves distinct phrases, and caps at 20', () => {
  const base = Array.from({ length: 20 }, (_, index) => ({
    id: `phrase-${index}`,
    text: `نص ${index}`,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
  }));
  const duplicate = { id: 'phrase-19', text: 'النص الأحدث', createdAt: '2026-01-01T01:00:00.000Z' };
  const newest = { id: 'phrase-20', text: 'عبارة جديدة', createdAt: '2026-01-01T01:01:00.000Z' };
  const merged = mergeVoiceSearchHistories(base, [duplicate, newest]);
  assert.equal(merged.length, 20);
  assert.equal(merged.find((item) => item.id === 'phrase-19')?.text, 'النص الأحدث');
  assert.equal(merged[0].id, 'phrase-20');
  assert.equal(merged.some((item) => item.id === 'phrase-0'), false);
});

test('history map normalization and merge keep users isolated and reject unsafe keys', () => {
  const result = mergeVoiceSearchHistoryMaps(
    { 'account-a': [{ id: 'a1', text: 'أ', createdAt: '2026-12-20T00:00:00.000Z' }] },
    { 'account-b': [{ id: 'b1', text: 'ب', createdAt: '2026-12-20T00:00:00.000Z' }] }
  );
  assert.deepEqual(Object.keys(result).sort(), ['account-a', 'account-b']);
  assert.equal(result['account-a'][0].text, 'أ');
  assert.equal(result['account-b'][0].text, 'ب');
  const badKeyMap = Object.fromEntries([
    ['__proto__', []],
    ['x'.repeat(121), []],
  ]);
  assert.deepEqual(normalizeVoiceSearchHistoryMap(badKeyMap), {});
});
