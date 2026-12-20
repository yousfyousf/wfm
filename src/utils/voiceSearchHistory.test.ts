import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendVoiceSearchTranscript,
  mergeVoiceSearchHistories,
  normalizeVoiceSearchHistory,
  MAX_VOICE_SEARCH_HISTORY,
} from './voiceSearchHistory.ts';

test('speech transcript history sanitizes input, rejects invalid records, and keeps the newest 20', () => {
  const records = Array.from({ length: 25 }, (_, index) => ({
    id: `phrase-${index}`,
    text: `  عبارة  ${index}\nبحث  `,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
  }));
  records.push({ id: 'bad', text: '', createdAt: 'invalid' });
  const normalized = normalizeVoiceSearchHistory(records);
  assert.equal(normalized.length, MAX_VOICE_SEARCH_HISTORY);
  assert.equal(normalized[0].id, 'phrase-24');
  assert.equal(normalized.at(-1)?.id, 'phrase-5');
  assert.equal(normalized[0].text, 'عبارة 24 بحث');
});

test('merging sync copies deduplicates by id and keeps its newer revision', () => {
  const oldCopy = { id: 'same', text: 'قديم', createdAt: '2026-01-01T00:00:00.000Z' };
  const newCopy = { id: 'same', text: 'محدّث', createdAt: '2026-01-02T00:00:00.000Z' };
  const merged = mergeVoiceSearchHistories([oldCopy], [newCopy]);
  assert.deepEqual(merged, [newCopy]);
});

test('appending a recognized phrase creates a bounded text-only history entry', () => {
  const now = new Date('2026-01-03T12:00:00.000Z');
  const history = appendVoiceSearchTranscript([], '  ابحث عن العداد ١٢٣\nفي الحي ', now);
  assert.equal(history.length, 1);
  assert.equal(history[0].text, 'ابحث عن العداد ١٢٣ في الحي');
  assert.equal(history[0].createdAt, now.toISOString());
  assert.match(history[0].id, /^voice_/);
  assert.equal('audio' in history[0], false);
});
