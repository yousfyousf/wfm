import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const viewSource = readFileSync(new URL('./PostsFeedView.tsx', import.meta.url), 'utf8');

test('opening a previously loaded comments panel always requests a fresh snapshot', () => {
  const toggleStart = viewSource.indexOf('const toggleComments =');
  const toggleEnd = viewSource.indexOf('const handleSubmitComment =', toggleStart);
  assert.ok(toggleStart >= 0, 'comments toggle handler exists');
  assert.ok(toggleEnd > toggleStart, 'comments toggle handler ends before comment submission');

  const toggleHandler = viewSource.slice(toggleStart, toggleEnd);
  assert.match(toggleHandler, /if\s*\(next\)\s*\{\s*void loadCommentsForPost\(postId\);\s*\}/);
  assert.doesNotMatch(toggleHandler, /commentsByPost\[postId\]/);
  assert.match(
    viewSource,
    /setCommentsByPost\(\(prev\) => \(\{ \.\.\.prev, \[postId\]: res\.comments \}\)\)/,
    'successful refresh replaces the cached snapshot for that post'
  );
});
