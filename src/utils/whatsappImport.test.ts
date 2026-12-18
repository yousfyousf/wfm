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
      'نوع البلاغ: تسرب شبكة المياه',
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
  assert.equal(parsed.draft.reportType, 'تسرب شبكة المياه');
  assert.equal(parsed.reportTypeGuessed, false);
  assert.equal(parsed.draft.assignmentIssue, 'ازدحام الطريق');
  assert.equal(parsed.needsReview, false);
  const record = parsedToReportRecord(parsed, { name: 'يوسف', phone: '0500000000' });
  assert.equal(record.assignmentDelayMinutes, 30);
  assert.equal(record.monthYear, '12-2026');
});

test('free-form message is flagged for review, type inferred from keywords', () => {
  const parsed = parseWhatsAppMessage('يوجد انسداد في الشارع الرئيسي ويحتاج تدخل سريع');
  assert.equal(parsed.draft.reportType, 'خدمات البيئة');
  assert.equal(parsed.reportTypeGuessed, true);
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

test('audit 2.0.77: guessed type stays within the five and always needs review; ambiguous stays blank', () => {
  const guessed = parseWhatsAppMessage([
    'أمر العمل: WO-77', 'الموقع: الغزالة', 'يوجد تسرب عداد واضح',
    'التاريخ: 2026-12-15', 'وقت الاستلام: 08:10', 'وقت الإسناد: 08:20',
  ].join('\n'));
  assert.equal(guessed.draft.reportType, 'تسرب عداد');
  assert.equal(guessed.reportTypeGuessed, true);
  assert.equal(guessed.needsReview, true);
  const ambiguous = parseWhatsAppMessage('يوجد تسرب مياه في الشارع ويحتاج صيانة وحفرية');
  assert.equal(ambiguous.draft.reportType, '');
  const statedOutside = parseWhatsAppMessage('نوع البلاغ: تسرب مياه\nالموقع: الغزالة');
  assert.equal(statedOutside.draft.reportType, '');
});

test('audit 2.0.77: assignment delay uses date+time, no blind +1440 wrap', () => {
  const nextDay = parseWhatsAppMessage([
    'أمر العمل: WO-78', 'الموقع: الغزالة', 'نوع البلاغ: انقطاع مياه',
    'تاريخ العملية: 2026-12-15', 'وقت الاستلام: 23:50',
    'تاريخ الإسناد: 2026-12-16', 'وقت الإسناد: 00:10',
  ].join('\n'));
  assert.equal(parsedToReportRecord(nextDay, { name: 'يوسف', phone: '05' }).assignmentDelayMinutes, 20);
  const sameDayEarlier = parseWhatsAppMessage([
    'أمر العمل: WO-79', 'الموقع: الغزالة', 'نوع البلاغ: انقطاع مياه',
    'تاريخ العملية: 2026-12-15', 'وقت الاستلام: 10:00',
    'تاريخ الإسناد: 2026-12-15', 'وقت الإسناد: 09:00',
  ].join('\n'));
  assert.equal(parsedToReportRecord(sameDayEarlier, { name: 'يوسف', phone: '05' }).assignmentDelayMinutes, -60);
});
