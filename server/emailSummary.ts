import nodemailer from 'nodemailer';

export interface EmailSummaryEnv {
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_SECURE?: string;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  SMTP_FROM?: string;
}

export interface SendEmailSummaryInput {
  recipient?: unknown;
  subject?: unknown;
  body?: unknown;
  html?: unknown;
  /** Optional file attachments (e.g. the daily Excel). Server-built only. */
  attachments?: Array<{ filename: string; content: Buffer }>;
}

export interface SendEmailSummaryOutcome {
  ok: boolean;
  configured: boolean;
  provider?: 'smtp' | 'resend';
  statusCode: number;
  message: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REQUEST_TIMEOUT_MS = 12_000;

export function isValidEmailAddress(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 254) return false;
  return EMAIL_REGEX.test(trimmed);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildRtlEmailHtml(subject: string, textBody: string): string {
  const safeSubject = escapeHtml(subject);
  const safeLines = textBody
    .split('\n')
    .map((line) => escapeHtml(line))
    .join('<br/>');
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8"><title>${safeSubject}</title></head>
<body style="font-family: Tahoma, Arial, sans-serif; background:#f8fafc; padding:24px; color:#0f172a; direction:rtl; text-align:right;">
  <div style="max-width:640px; margin:0 auto; background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; overflow:hidden;">
    <div style="background:#1E3A5F; color:#ffffff; padding:16px 20px; font-weight:bold; font-size:16px;">
      ${safeSubject}
    </div>
    <div style="padding:20px; font-size:14px; line-height:1.8;">
      ${safeLines}
    </div>
  </div>
</body>
</html>`;
}

export function createEmailSummarySender(deps?: {
  getEnv?: () => EmailSummaryEnv;
  fetchImpl?: typeof fetch;
  createTransport?: typeof nodemailer.createTransport;
}) {
  const getEnv = deps?.getEnv ?? (() => process.env as EmailSummaryEnv);
  const fetchImpl = deps?.fetchImpl ?? fetch;
  const createTransport = deps?.createTransport ?? nodemailer.createTransport;

  const sendSummaryEmail = async (
    input: SendEmailSummaryInput
  ): Promise<SendEmailSummaryOutcome> => {
    const recipient = typeof input.recipient === 'string' ? input.recipient.trim() : '';
    if (!isValidEmailAddress(recipient)) {
      return {
        ok: false,
        configured: true,
        statusCode: 400,
        message: 'عنوان البريد الإلكتروني المستلم غير صالح.',
      };
    }

    const rawSubject =
      typeof input.subject === 'string' && input.subject.trim()
        ? input.subject.trim()
        : 'ملخص البلاغات المتأخرة اليومي';
    const subject = rawSubject.replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ').slice(0, 200);

    const rawBody =
      typeof input.body === 'string' && input.body.trim()
        ? input.body.trim()
        : 'ملخص البلاغات المتأخرة من نظام المتابعة.';
    const body = rawBody.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').slice(0, 12_000);
    // Security guard: always generate HTML server-side via buildRtlEmailHtml so user input is escaped.
    const html = buildRtlEmailHtml(subject, body);

    const env = getEnv();
    const resendKey = (env.RESEND_API_KEY || '').trim();
    const smtpHost = (env.SMTP_HOST || '').trim();
    const smtpUser = (env.SMTP_USER || '').trim();
    const smtpPass = (env.SMTP_PASS || '').trim();

    if (resendKey) {
      const fromAddress =
        (env.EMAIL_FROM || env.SMTP_FROM || '').trim() ||
        'Balaghat Tracker <onboarding@resend.dev>';
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        const res = await fetchImpl('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromAddress,
            to: [recipient],
            subject,
            text: body,
            html,
            ...(input.attachments?.length
              ? {
                  attachments: input.attachments.map((attachment) => ({
                    filename: attachment.filename,
                    content: attachment.content.toString('base64'),
                  })),
                }
              : {}),
          }),
          signal: controller.signal,
        });

        if (!res.ok) {
          const errPayload = (await res.json().catch(() => ({}))) as {
            message?: string;
          };
          return {
            ok: false,
            configured: true,
            provider: 'resend',
            statusCode: 502,
            message: `فشل الإرسال عبر مزود البريد (HTTP ${res.status})${
              errPayload.message ? `: ${errPayload.message}` : ''
            }`,
          };
        }

        return {
          ok: true,
          configured: true,
          provider: 'resend',
          statusCode: 200,
          message: `تم إرسال البريد الإلكتروني بنجاح إلى ${recipient}.`,
        };
      } catch (err) {
        return {
          ok: false,
          configured: true,
          provider: 'resend',
          statusCode: 502,
          message: `تعذر الاتصال بخدمة البريد: ${
            err instanceof Error ? err.message : 'unknown error'
          }`,
        };
      } finally {
        clearTimeout(timer);
      }
    }

    if (smtpHost && smtpUser && smtpPass) {
      const port = Number(env.SMTP_PORT || 587) || 587;
      const secure =
        env.SMTP_SECURE !== undefined
          ? env.SMTP_SECURE === 'true' || env.SMTP_SECURE === '1'
          : port === 465;
      const fromAddress = (env.SMTP_FROM || env.EMAIL_FROM || smtpUser).trim();

      try {
        const transporter = createTransport({
          host: smtpHost,
          port,
          secure,
          auth: {
            user: smtpUser,
            pass: smtpPass,
          },
          connectionTimeout: REQUEST_TIMEOUT_MS,
          greetingTimeout: REQUEST_TIMEOUT_MS,
          socketTimeout: REQUEST_TIMEOUT_MS,
        });
        await transporter.sendMail({
          from: fromAddress,
          to: recipient,
          subject,
          text: body,
          html,
          ...(input.attachments?.length
            ? {
                attachments: input.attachments.map((attachment) => ({
                  filename: attachment.filename,
                  content: attachment.content,
                })),
              }
            : {}),
        });
        return {
          ok: true,
          configured: true,
          provider: 'smtp',
          statusCode: 200,
          message: `تم إرسال البريد الإلكتروني عبر SMTP بنجاح إلى ${recipient}.`,
        };
      } catch (err) {
        return {
          ok: false,
          configured: true,
          provider: 'smtp',
          statusCode: 502,
          message: `فشل الإرسال عبر SMTP: ${
            err instanceof Error ? err.message : 'unknown error'
          }`,
        };
      }
    }

    return {
      ok: false,
      configured: false,
      statusCode: 503,
      message:
        'خدمة إرسال البريد التلقائي غير مضبوطة على الخادم (SMTP أو RESEND_API_KEY غير مضافين). يمكنك الإرسال فوراً عبر برنامج البريد على جهازك أو نسخ نص التقرير.',
    };
  };

  return {
    sendSummaryEmail,
  };
}
