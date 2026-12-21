import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { applyLanguageToDocument } from '../utils/i18n';

const source = (name: string) =>
  readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');

test('community pages bind Arabic/English selection to RTL/LTR direction', () => {
  const cases = [
    {
      file: 'PostsFeedView.tsx',
      direction: /dir=\{isRtl \? 'rtl' : 'ltr'\}/,
      english: "isEn ? 'Posts Feed' : 'البوستات'",
    },
    {
      file: 'InternalChatView.tsx',
      direction: /dir=\{isRtl \? 'rtl' : 'ltr'\}/,
      english: "isEn ? 'Create group' : 'إنشاء مجموعة'",
    },
    {
      file: 'CommunityNotesView.tsx',
      direction: /dir=\{isRtl \? 'rtl' : 'ltr'\}/,
      english: "language === 'en' ? 'Notes Workspace' : 'الملاحظات السريعة'",
    },
    {
      file: 'CommunityGames.tsx',
      direction: /dir=\{isEn \? 'ltr' : 'rtl'\}/,
      english: "isEn ? 'Community games' : 'ألعاب المجتمع'",
    },
  ];

  for (const item of cases) {
    const view = source(item.file);
    assert.match(view, /useLanguage\(\)|isEn: boolean/, `${item.file} reads or receives the language`);
    assert.match(view, item.direction, `${item.file} binds layout direction to language`);
    assert.ok(view.includes(item.english), `${item.file} includes both English and Arabic UI labels`);
  }
});

test('Arabic and English document language changes set RTL and LTR respectively', () => {
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const testDocument = { documentElement: { lang: '', dir: '' } };
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: testDocument,
  });

  try {
    applyLanguageToDocument('ar');
    assert.equal(testDocument.documentElement.lang, 'ar');
    assert.equal(testDocument.documentElement.dir, 'rtl');

    applyLanguageToDocument('en');
    assert.equal(testDocument.documentElement.lang, 'en');
    assert.equal(testDocument.documentElement.dir, 'ltr');
  } finally {
    if (originalDocument) {
      Object.defineProperty(globalThis, 'document', originalDocument);
    } else {
      Reflect.deleteProperty(globalThis, 'document');
    }
  }
});

test('user-authored community content keeps automatic text direction', () => {
  for (const file of ['PostsFeedView.tsx', 'InternalChatView.tsx', 'CommunityNotesView.tsx']) {
    assert.match(source(file), /dir="auto"/, `${file} preserves the natural direction of user content`);
  }
});

test('group-creation errors render inside the form with localized fallback text', () => {
  const view = source('InternalChatView.tsx');
  const formStart = view.indexOf('<form onSubmit={handleCreateGroup}');
  const formEnd = view.indexOf('</form>', formStart);
  assert.ok(formStart >= 0, 'group creation form exists');
  assert.ok(formEnd > formStart, 'group creation form closes after its contents');

  const groupForm = view.slice(formStart, formEnd);
  assert.match(groupForm, /data-testid="chat-create-group-error"/);
  assert.match(groupForm, /role="alert"/);
  assert.match(view, /setGroupCreateError\(toUserFacingError\(result\.error,/);
  assert.match(view, /Could not create the group\./);
  assert.match(view, /تعذر إنشاء المجموعة\./);
  assert.match(view, /catch \(err\)/);
});
