export type ComposioReportSyncAction =
  | {
      ok: true;
      toolSlug: 'SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL';
      argumentsPayload: { channel: string; text: string };
    }
  | { ok: false; statusCode: 400 | 403; error: string };

/** Resolve the only supported report-summary sync action without performing I/O. */
export function resolveComposioReportSyncAction(params: {
  toolkitSlug: string;
  target: string;
  subject: string;
  summaryText: string;
}): ComposioReportSyncAction {
  const toolkitSlug = String(params.toolkitSlug || '')
    .trim()
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();

  if (/^(?:google|gmail)/.test(toolkitSlug)) {
    return {
      ok: false,
      statusCode: 403,
      error: 'تكاملات Google متوقفة مؤقتاً بعد تعذر التحقق من ربط الحساب.',
    };
  }

  if (toolkitSlug === 'github') {
    return {
      ok: false,
      statusCode: 400,
      error: 'تكامل GitHub متاح ضمن الأدوات العامة، لكنه لا يرسل تقارير. مزامنة الملخصات السريعة متاحة عبر Slack فقط.',
    };
  }

  if (toolkitSlug !== 'slack') {
    return {
      ok: false,
      statusCode: 400,
      error: 'المزامنة السريعة لملخصات التقارير متاحة عبر Slack فقط؛ تبقى التكاملات الأخرى متاحة في أدوات Composio العامة.',
    };
  }

  const target = String(params.target || '').trim().slice(0, 200);
  if (!target) {
    return {
      ok: false,
      statusCode: 400,
      error: 'يرجى إدخال معرف أو اسم قناة Slack (مثال: #general).',
    };
  }

  const subject = String(params.subject || 'ملخص البلاغات الميدانية — BalaghatTracker').slice(0, 200);
  const summaryText = String(params.summaryText || '').slice(0, 15000);
  return {
    ok: true,
    toolSlug: 'SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL',
    argumentsPayload: {
      channel: target,
      text: `*${subject}*\n\n${summaryText}`,
    },
  };
}
