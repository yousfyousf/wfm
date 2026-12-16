import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRtlEmailHtml,
  createEmailSummarySender,
  isValidEmailAddress,
} from './emailSummary';

test('validates email addresses and builds RTL HTML email body safely', () => {
  assert.equal(isValidEmailAddress('admin@example.com'), true);
  assert.equal(isValidEmailAddress('invalid-email'), false);
  assert.equal(isValidEmailAddress(''), false);

  const html = buildRtlEmailHtml('تقرير <اختبار>', 'السطر الأول\nالسطر الثاني');
  assert.match(html, /dir="rtl"/);
  assert.match(html, /&lt;اختبار&gt;/);
  assert.match(html, /السطر الأول<br\/>السطر الثاني/);
});

test('returns configured: false (503) when neither SMTP nor RESEND_API_KEY is configured', async () => {
  const sender = createEmailSummarySender({
    getEnv: () => ({}),
  });
  const outcome = await sender.sendSummaryEmail({
    recipient: 'admin@example.com',
    subject: 'ملخص اليوم',
    body: 'تفاصيل البلاغات',
  });
  assert.equal(outcome.ok, false);
  assert.equal(outcome.configured, false);
  assert.equal(outcome.statusCode, 503);
});

test('sends via Resend API when RESEND_API_KEY is configured', async () => {
  let capturedAuth = '';
  let capturedTo: string[] = [];
  const sender = createEmailSummarySender({
    getEnv: () => ({
      RESEND_API_KEY: 're_test_123',
      EMAIL_FROM: 'noreply@example.com',
    }),
    fetchImpl: (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      capturedAuth = headers.Authorization || '';
      const parsed = JSON.parse(String(init?.body || '{}')) as { to?: string[] };
      capturedTo = parsed.to || [];
      return new Response(JSON.stringify({ id: 'email_1' }), { status: 200 });
    }) as typeof fetch,
  });

  const outcome = await sender.sendSummaryEmail({
    recipient: 'supervisor@example.com',
    subject: 'ملخص يومي',
    body: 'محتوى الملخص',
  });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.provider, 'resend');
  assert.equal(capturedAuth, 'Bearer re_test_123');
  assert.deepEqual(capturedTo, ['supervisor@example.com']);
});

test('sends via SMTP transport when SMTP credentials are configured', async () => {
  let sentOptions: Record<string, unknown> | null = null;
  const sender = createEmailSummarySender({
    getEnv: () => ({
      SMTP_HOST: 'smtp.gmail.com',
      SMTP_PORT: '587',
      SMTP_USER: 'sender@gmail.com',
      SMTP_PASS: 'app-password',
    }),
    createTransport: (() => ({
      sendMail: async (opts: Record<string, unknown>) => {
        sentOptions = opts;
        return { messageId: 'msg-1' };
      },
    })) as unknown as typeof import('nodemailer').createTransport,
  });

  const outcome = await sender.sendSummaryEmail({
    recipient: 'target@example.com',
    subject: 'تقرير متأخر',
    body: 'نص التقرير',
  });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.provider, 'smtp');
  assert.equal((sentOptions as Record<string, unknown> | null)?.to, 'target@example.com');
  assert.equal((sentOptions as Record<string, unknown> | null)?.from, 'sender@gmail.com');
});

test('sends Excel attachment via Resend as base64', async () => {
  let parsed: { attachments?: Array<{ filename: string; content: string }> } = {};
  const sender = createEmailSummarySender({
    getEnv: () => ({ RESEND_API_KEY: 're_test', EMAIL_FROM: 'noreply@example.com' }),
    fetchImpl: (async (_url: RequestInfo | URL, init?: RequestInit) => {
      parsed = JSON.parse(String(init?.body || '{}')) as typeof parsed;
      return new Response(JSON.stringify({ id: 'email_2' }), { status: 200 });
    }) as typeof fetch,
  });
  const outcome = await sender.sendSummaryEmail({
    recipient: 'supervisor@example.com',
    subject: 'متابعة البلاغات اليومية',
    body: 'مرفق تقرير اليوم',
    attachments: [{ filename: 'daily.xlsx', content: Buffer.from('xlsx') }],
  });
  assert.equal(outcome.ok, true);
  assert.equal(parsed.attachments?.[0]?.filename, 'daily.xlsx');
  assert.equal(parsed.attachments?.[0]?.content, Buffer.from('xlsx').toString('base64'));
});
