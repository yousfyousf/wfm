import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseWhatsAppImportText,
  parseWhatsAppMessage,
  parsedToReportRecord,
  splitWhatsAppExport,
} from './whatsappImport';

test('parses a structured Arabic report message confidently', () => {
  const parsed = parseWhatsAppMessage(
    [
      'بلاغ جديد',
      'أمر العمل: WO-12345',
      'الموقع: الروضة',
      'نوع البلاغ: تسرب مياه',
      'المقاول: شركة المثال',
      'التاريخ: 2026-12-15',
      'وقت الاستلام: 08:10',
      'وقت الإسناد: 08:40',
      'المشكلة: تسرب من خط رئيسي',
      'سبب التأخير: ازدحام الطريق',
    ].join('\n')
  );
  assert.equal(parsed.draft.workOrder, 'WO-12345');
  assert.equal(parsed.draft.location, 'الروضة');
  assert.equal(parsed.draft.reportType, 'تسرب مياه');
  assert.equal(parsed.draft.assignmentIssue, 'ازدحام الطريق');
  assert.equal(parsed.needsReview, false);
  const record = parsedToReportRecord(parsed, { name: 'يوسف', phone: '0500000000' });
  assert.equal(record.assignmentDelayMinutes, 30);
  assert.equal(record.monthYear, '12-2026');
});

test('free-form message is flagged for review, type inferred from keywords', () => {
  const parsed = parseWhatsAppMessage('يوجد انسداد في الشارع الرئيسي ويحتاج تدخل سريع');
  assert.equal(parsed.draft.reportType, 'انسداد');
  assert.equal(parsed.needsReview, true);
  assert.ok(parsed.missingFields.includes('workOrder'));
});

test('splits WhatsApp exported chat with headers and multiline bodies', () => {
  const exported = [
    '[15/12/2026, 8:10 AM] أحمد: أمر العمل: WO-111',
    'الموقع: الغزالة',
    '[15/12/2026, 9:00 AM] سارة: أمر العمل: WO-222',
    'الموقع: الروضة',
  ].join('\n');
  const messages = splitWhatsAppExport(exported);
  assert.equal(messages.length, 2);
  assert.equal(messages[0].senderName, 'أحمد');
  const parsed = parseWhatsAppImportText(exported);
  assert.equal(parsed[0].draft.workOrder, 'WO-111');
  assert.equal(parsed[1].draft.location, 'الروضة');
  assert.equal(parsed[0].draft.operationDate, '2026-12-15');
});

test('plain paste blocks separated by blank lines become separate reports', () => {
  const parsed = parseWhatsAppImportText(
    'أمر العمل: WO-1\nالموقع: الروضة\n\nأمر العمل: WO-2\nالموقع: الغزالة'
  );
  assert.equal(parsed.length, 2);
  assert.equal(parsed[1].draft.workOrder, 'WO-2');
});

test('stripRegisterCommand removes سجّلها command word', async () => {
  const { stripRegisterCommand } = await import('./whatsappImport');
  const a = stripRegisterCommand('سجّلها\nأمر العمل: WO-9\nالموقع: الروضة');
  assert.equal(a.commanded, true);
  assert.ok(!a.text.includes('سجّلها'));
  assert.ok(a.text.includes('WO-9'));
  const b = stripRegisterCommand('أمر العمل: WO-9');
  assert.equal(b.commanded, false);
});
