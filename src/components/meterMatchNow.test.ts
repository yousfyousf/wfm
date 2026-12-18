import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const view = readFileSync(new URL('./MeterSearchView.tsx', import.meta.url), 'utf8');

test('later matching is a permanent button, not only a post-upload prompt', () => {
  assert.match(view, /data-testid="meter-match-now"/);
  assert.match(view, /اعمل مطابقة دلوقتي/);
  // Button works on every registered-but-unmatched entry, any time.
  assert.match(view, /unmatchedRegistry/);
  assert.match(view, /matchableNow/);
  // Enabled whenever anything is registered: re-running also surfaces
  // GPS-coordinate proposals for already-matched photos.
  assert.match(view, /disabled=\{registry\.entries\.length === 0\}/);
  // No matching customer yet: photos stay registered, plain message.
  assert.match(view, /الصور محفوظة في قائمة العدادات/);
});
