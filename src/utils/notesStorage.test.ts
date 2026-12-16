import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addChecklistItemToNote,
  appendBulletToContent,
  countMatchesInNote,
  createEmptyNote,
  mergeCloudAndLocalNotes,
  sortAndFilterNotes,
  splitTextWithMatches,
  toggleChecklistItemInNote,
} from './notesStorage.ts';
import { detectNewCommunityItems } from './communityNotifications.ts';

test('notesStorage creates, pins, checks checklist items, inserts bullets, searches, and merges cloud/local safely', () => {
  const n1 = createEmptyNote('sky');
  n1.title = 'فحص مضخات الشمال';
  n1.content = appendBulletToContent('');
  n1.content += 'متابعة الضغط';
  n1.updatedAt = '2026-12-07T08:00:00.000Z';

  let n2 = createEmptyNote('emerald');
  n2.title = 'مهام الوردية المسائية';
  n2.pinned = true;
  n2.updatedAt = '2026-12-07T07:00:00.000Z';
  n2 = addChecklistItemToNote(n2, 'مراجعة أمر عمل WO-105');
  assert.equal(n2.checklist.length, 1);
  assert.equal(n2.checklist[0].checked, false);

  n2 = toggleChecklistItemInNote(n2, n2.checklist[0].id);
  assert.equal(n2.checklist[0].checked, true);

  // Pinned note sorts first even with older timestamp
  const sorted = sortAndFilterNotes([n1, n2], '');
  assert.equal(sorted[0].id, n2.id);
  assert.equal(sorted[1].id, n1.id);

  // Search matches checklist text
  const foundByChecklist = sortAndFilterNotes([n1, n2], 'WO-105');
  assert.equal(foundByChecklist.length, 1);
  assert.equal(foundByChecklist[0].id, n2.id);

  // Cloud merge prefers newer updatedAt while preserving offline-only notes
  const newerN1 = {
    ...n1,
    content: 'محدث من السحابة',
    updatedAt: '2026-12-07T10:00:00.000Z',
  };
  const merged = mergeCloudAndLocalNotes([n1, n2], [newerN1]);
  assert.equal(merged.length, 2);
  assert.equal(merged.find((x) => x.id === n1.id)?.content, 'محدث من السحابة');

  // A deleted note never resurrects from a stale local or cloud copy.
  const afterDelete = mergeCloudAndLocalNotes([n1, n2], [newerN1], [n1.id]);
  assert.equal(afterDelete.length, 1);
  assert.equal(afterDelete[0].id, n2.id);
});

test('splitTextWithMatches splits text into match chunks safely with case-insensitivity and special characters', () => {
  const text = 'فحص ضغط شبكة المياه WO-105 في القطاع';
  const chunks = splitTextWithMatches(text, 'شبكة wo-105');
  assert.equal(chunks.some((c) => c.match && c.text === 'شبكة'), true);
  assert.equal(chunks.some((c) => c.match && c.text === 'WO-105'), true);
  assert.equal(chunks.some((c) => !c.match && c.text.includes('فحص ضغط')), true);

  // Empty query returns whole text without match
  const emptyChunks = splitTextWithMatches(text, '   ');
  assert.equal(emptyChunks.length, 1);
  assert.equal(emptyChunks[0].match, false);
  assert.equal(emptyChunks[0].text, text);

  // Escapes regex specials safely
  const regexText = 'Total [amount] is (100) + 20$';
  const regexChunks = splitTextWithMatches(regexText, '[amount] (100)');
  assert.equal(regexChunks.some((c) => c.match && c.text === '[amount]'), true);
  assert.equal(regexChunks.some((c) => c.match && c.text === '(100)'), true);
});

test('countMatchesInNote tallies occurrences across title, content, and checklist items', () => {
  let note = createEmptyNote('amber');
  note.title = 'بلاغ ضغط المياه';
  note.content = 'متابعة ضغط الشبكة مع المقاول. ضغط مرتفع';
  note = addChecklistItemToNote(note, 'إعادة قياس ضغط العداد');
  note = addChecklistItemToNote(note, 'مراجعة المحبس الرئيسي');

  const counts = countMatchesInNote(note, 'ضغط');
  assert.equal(counts.titleMatches, 1);
  assert.equal(counts.contentMatches, 2);
  assert.equal(counts.checklistMatches, 1);
  assert.equal(counts.total, 4);

  const zeroCounts = countMatchesInNote(note, 'غير_موجود');
  assert.equal(zeroCounts.total, 0);
});

test('detectNewCommunityItems suppresses initial baseline spam and notifies only genuinely new posts and unread messages', () => {
  const seenPostIds = new Set<string>();
  const seenThreadSignatures = new Map<string, string>();
  const ownKeys = new Set<string>(['phone:0500000001']);

  const baseline = detectNewCommunityItems({
    posts: [
      {
        id: 'p1',
        authorKey: 'phone:0509999999',
        authorName: 'خالد',
        text: 'منشور قديم',
        createdAt: '2026-12-07T05:00:00.000Z',
      },
    ],
    threads: [
      {
        peerKey: 'phone:0509999999',
        peerName: 'خالد',
        lastMessageText: 'أهلاً',
        lastMessageAt: '2026-12-07T05:00:00.000Z',
        unreadCount: 1,
      },
    ],
    ownKeys,
    seenPostIds,
    seenThreadSignatures,
    isBaseline: true,
    language: 'ar',
  });
  assert.equal(baseline.notifications.length, 0);
  assert.equal(baseline.unreadPostsDelta, 0);

  const next = detectNewCommunityItems({
    posts: [
      {
        id: 'p1',
        authorKey: 'phone:0509999999',
        authorName: 'خالد',
        text: 'منشور قديم',
        createdAt: '2026-12-07T05:00:00.000Z',
      },
      {
        id: 'p2_self',
        authorKey: 'phone:0500000001',
        authorName: 'أنا',
        text: 'منشوري',
        createdAt: '2026-12-07T06:00:00.000Z',
      },
      {
        id: 'p3_other',
        authorKey: 'phone:0508888888',
        authorName: 'محمد',
        text: 'بلاغ عاجل جديد',
        createdAt: '2026-12-07T06:01:00.000Z',
      },
    ],
    threads: [
      {
        peerKey: 'phone:0509999999',
        peerName: 'خالد',
        lastMessageText: 'رسالة جديدة الآن',
        lastMessageAt: '2026-12-07T06:02:00.000Z',
        unreadCount: 2,
      },
    ],
    ownKeys,
    seenPostIds,
    seenThreadSignatures,
    isBaseline: false,
    language: 'ar',
  });

  assert.equal(next.unreadPostsDelta, 1);
  assert.equal(next.notifications.length, 2);
  assert.equal(next.notifications[0].kind, 'post');
  assert.equal(next.notifications[1].kind, 'message');
});
