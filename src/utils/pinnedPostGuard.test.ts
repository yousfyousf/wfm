import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  decidePinnedGuardAction,
  isDefaultWelcomePost,
  snapshotFromPost,
  WELCOME_PINNED_POST_DEFAULT_TEXT,
  WELCOME_PINNED_POST_ID,
  type PinnedPostSnapshot,
} from './pinnedPostGuard';

const defaultPost = {
  id: WELCOME_PINNED_POST_ID,
  title: '',
  text: WELCOME_PINNED_POST_DEFAULT_TEXT,
  authorName: 'إدارة نظام المتابعة',
  isPinned: true,
};
const editedPost = {
  id: WELCOME_PINNED_POST_ID,
  title: 'عنوان المالك',
  text: 'نص عدّله المالك',
  imageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
  authorName: 'إدارة نظام المتابعة',
  isPinned: true,
};
const savedEdit: PinnedPostSnapshot = snapshotFromPost(editedPost, '2026-12-16T18:00:00.000Z');

test('client default text matches server WELCOME_PINNED_POST_TEXT exactly', () => {
  const serverSource = readFileSync(
    new URL('../../server/socialStore.ts', import.meta.url),
    'utf8'
  );
  const match = /WELCOME_PINNED_POST_TEXT\s*=\s*\n?\s*'([^']+)'/.exec(serverSource);
  assert.ok(match, 'server constant not found');
  assert.equal(match[1], WELCOME_PINNED_POST_DEFAULT_TEXT);
});

test('isDefaultWelcomePost only matches the untouched factory post', () => {
  assert.equal(isDefaultWelcomePost(defaultPost), true);
  assert.equal(isDefaultWelcomePost(editedPost), false);
  assert.equal(isDefaultWelcomePost({ ...defaultPost, title: 'عنوان' }), false);
  assert.equal(isDefaultWelcomePost({ ...defaultPost, id: 'other' }), false);
  assert.equal(isDefaultWelcomePost(null), false);
});

test('decidePinnedGuardAction: push only over factory default with a saved edit', () => {
  assert.equal(decidePinnedGuardAction(savedEdit, defaultPost), 'push');
  assert.equal(decidePinnedGuardAction(null, defaultPost), 'none');
  assert.equal(
    decidePinnedGuardAction(snapshotFromPost(defaultPost), defaultPost),
    'none'
  );
});

test('decidePinnedGuardAction: never resurrect owner deletion, never overwrite server edit', () => {
  assert.equal(decidePinnedGuardAction(savedEdit, null), 'none');
  assert.equal(decidePinnedGuardAction(savedEdit, undefined), 'none');
  assert.equal(
    decidePinnedGuardAction({ ...savedEdit, deleted: true }, defaultPost),
    'none'
  );
  const newerServerEdit = { ...editedPost, text: 'تعديل أحدث من جهاز آخر' };
  assert.equal(decidePinnedGuardAction(savedEdit, newerServerEdit), 'save-current');
  assert.equal(decidePinnedGuardAction(null, editedPost), 'save-current');
  assert.equal(decidePinnedGuardAction(savedEdit, editedPost), 'none');
});
