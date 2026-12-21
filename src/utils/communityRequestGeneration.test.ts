import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendCommunityMessageIfCurrent,
  createCommunityRequestGeneration,
  createKeyedCommunityRequestGeneration,
  mergeLatestCommunityMessagesIfCurrent,
  prependCommunityMessagesIfCurrent,
  type CommunityMessageLike,
} from './communityRequestGeneration';

interface TestMessage extends CommunityMessageLike {
  createdAt: string;
  text: string;
}

const message = (id: string, text = id): TestMessage => ({
  id,
  text,
  createdAt: '2026-12-21T10:00:00.000Z',
});

test('community request generations reject responses superseded by a newer request', () => {
  const requests = createCommunityRequestGeneration();
  const first = requests.next();
  const second = requests.next();
  assert.equal(requests.isCurrent(first), false);
  assert.equal(requests.isCurrent(second), true);
});

test('community request generations reject pending responses after scope is closed', () => {
  const requests = createCommunityRequestGeneration();
  const pending = requests.next();
  requests.invalidate();
  assert.equal(requests.isCurrent(pending), false);
  const reopened = requests.next();
  assert.equal(requests.isCurrent(reopened), true);
});

test('keyed comment requests keep only the latest refresh current per post', () => {
  const requests = createKeyedCommunityRequestGeneration();
  const firstForPostA = requests.next('post-a');
  const secondForPostA = requests.next('post-a');
  const requestForPostB = requests.next('post-b');

  assert.equal(requests.isCurrent('post-a', firstForPostA), false);
  assert.equal(requests.isCurrent('post-a', secondForPostA), true);
  assert.equal(requests.isCurrent('post-b', requestForPostB), true);
});

test('a comment refresh made stale by a local comment edit or deletion cannot overwrite it', () => {
  const requests = createKeyedCommunityRequestGeneration();
  const pendingRefresh = requests.next('post-a');

  requests.invalidate('post-a');

  assert.equal(requests.isCurrent('post-a', pendingRefresh), false);
  const nextRefresh = requests.next('post-a');
  assert.equal(requests.isCurrent('post-a', nextRefresh), true);
});

test('a late older-page response after switching conversations is not prepended to the new conversation', async () => {
  const requests = createCommunityRequestGeneration();
  const requestGeneration = requests.current();
  let messages = [message('old-conversation-tail')];
  const pendingRequest = Promise.resolve([message('old-conversation-older')]).then((older) => {
    messages = prependCommunityMessagesIfCurrent(requests, requestGeneration, messages, older);
  });

  requests.next();
  messages = [message('new-conversation-message')];
  await pendingRequest;

  assert.deepEqual(messages.map(({ id }) => id), ['new-conversation-message']);
});

test('a late send response after switching conversations is not appended to the new conversation', async () => {
  const requests = createCommunityRequestGeneration();
  const requestGeneration = requests.current();
  let messages = [message('old-conversation-message')];
  const pendingRequest = Promise.resolve(message('late-send')).then((sent) => {
    messages = appendCommunityMessageIfCurrent(requests, requestGeneration, messages, sent);
  });

  requests.next();
  messages = [message('new-conversation-message')];
  await pendingRequest;

  assert.deepEqual(messages.map(({ id }) => id), ['new-conversation-message']);
});

test('a late poll response after switching conversations is not merged into the new conversation', async () => {
  const requests = createCommunityRequestGeneration();
  const requestGeneration = requests.current();
  let messages = [message('old-conversation-message')];
  const pendingRequest = Promise.resolve([message('late-poll')]).then((latest) => {
    messages = mergeLatestCommunityMessagesIfCurrent(requests, requestGeneration, messages, latest);
  });

  requests.next();
  messages = [message('new-conversation-message')];
  await pendingRequest;

  assert.deepEqual(messages.map(({ id }) => id), ['new-conversation-message']);
});

test('current message pages are prepended, sent messages appended, and poll results deduplicated', () => {
  const requests = createCommunityRequestGeneration();
  const generation = requests.next();
  const existing = message('existing');
  const older = prependCommunityMessagesIfCurrent(requests, generation, [existing], [message('older'), existing]);
  const sent = appendCommunityMessageIfCurrent(requests, generation, older, message('sent'));
  const merged = mergeLatestCommunityMessagesIfCurrent(requests, generation, sent, [existing, message('latest')]);

  assert.deepEqual(merged.map(({ id }) => id), ['older', 'existing', 'sent', 'latest']);
});
