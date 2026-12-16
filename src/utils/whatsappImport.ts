/**
 * WhatsApp report-message parser (Arabic-first).
 *
 * Supported inputs (all legitimate, user-provided or official-API):
 *  1. Pasted messages / exported chat .txt (WhatsApp "Export chat").
 *  2. Messages delivered by the official WhatsApp Business Platform
 *     webhook (server stores them; the client parses with this same code).
 * Reading a WhatsApp group directly is NOT possible without the official
 * Business API / an approved number — see docs/whatsapp-import.md. No
 * unofficial automation libraries are used.
 *
 * The parser is conservative: anything it cannot confidently extract is
 * left blank and flagged `needsReview` so a human approves before saving.
 */
import type { ReportRecord } from './reportLogic';

export interface ParsedWhatsAppReport {
  /** Raw message text, kept for the review screen and import log. */
  rawText: string;
  senderName?: string;
  sentAt?: string;
  draft: {
    contractor: string;
    reportType: string;
    location: string;
    workOrder: string;
    operationDate: string;
    operationStartTime: string;
    assignmentDate: string;
    assignmentTime: string;
    reportIssue: string;
    assignmentIssue: string;
  };
  /** 0..1 — how much of the expected shape was confidently extracted. */
  confidence: number;
  missingFields: string[];
  needsReview: boolean;
}

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
export function normalizeDigits(text: string): string {
  return text.replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)));
}

const TYPE_KEYWORDS: Array<{ type: string; keywords: string[] }> = [
  { type: 'تسرب مياه', keywords: ['تسرب', 'تسريب', 'انفجار ماسورة', 'كسر ماسورة', 'كسر خط'] },
  { type: 'انسداد', keywords: ['انسداد', 'مسدود', 'طفح', 'فيضان صرف'] },
  { type: 'ضعف مياه', keywords: ['ضعف مياه', 'ضعف المياه', 'انقطاع مياه', 'انقطاع المياه', 'لا توجد مياه'] },
  { type: 'عداد', keywords: ['عداد', 'قراءة عداد', 'تغيير عداد'] },
  { type: 'صيانة', keywords: ['صيانة', 'إصلاح', 'اصلاح', 'تركيب'] },
  { type: 'حفرية', keywords: ['حفرية', 'حفر', 'ردم'] },
];

function fieldValue(text: string, labels: string[]): string {
  for (const label of labels) {
    const re = new RegExp(`${label}\\s*[:：\\-]\\s*([^\\n،,؛|]+)`, 'i');
    const match = text.match(re);
    if (match?.[1]?.trim()) return match[1].trim();
  }
  return '';
}

function parseTime(text: string, labels: string[]): string {
  const scoped = labels.length ? fieldValue(text, labels) : text;
  const match = normalizeDigits(scoped).match(/(\d{1,2})[:.](\d{2})\s*(ص|م|AM|PM)?/i);
  if (!match) return '';
  let hour = Number(match[1]);
  const minute = match[2];
  const meridiem = (match[3] || '').toUpperCase();
  if ((meridiem === 'م' || meridiem === 'PM') && hour < 12) hour += 12;
  if ((meridiem === 'ص' || meridiem === 'AM') && hour === 12) hour = 0;
  if (hour > 23) return '';
  return `${String(hour).padStart(2, '0')}:${minute}`;
}

function parseDate(text: string): string {
  const normalized = normalizeDigits(text);
  const iso = normalized.match(/(20\d{2})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  }
  const dmy = normalized.match(/(\d{1,2})[-/](\d{1,2})[-/](20\d{2})/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return '';
}

export function parseWhatsAppMessage(
  rawText: string,
  meta?: { senderName?: string; sentAt?: string }
): ParsedWhatsAppReport {
  const text = (rawText || '').trim();
  const normalized = normalizeDigits(text);

  const workOrder =
    fieldValue(normalized, ['أمر العمل', 'امر العمل', 'رقم البلاغ', 'بلاغ رقم', 'WO', 'Work Order']) ||
    normalized.match(/\b(?:WO|CCB)[-\s]?(\d{3,})\b/i)?.[0] ||
    normalized.match(/(?:رقم|#)\s*(\d{5,})/)?.[1] ||
    '';
  const location = fieldValue(text, ['الموقع', 'المنطقة', 'الحي', 'القرية', 'المدينة', 'المكان']);
  const contractor = fieldValue(text, ['المقاول', 'الشركة', 'الجهة المنفذة', 'المنفذ']);
  let reportType = fieldValue(text, ['نوع البلاغ', 'النوع', 'التصنيف']);
  if (!reportType) {
    const hit = TYPE_KEYWORDS.find((entry) =>
      entry.keywords.some((keyword) => text.includes(keyword))
    );
    reportType = hit?.type || '';
  }
  const reportIssue =
    fieldValue(text, ['المشكلة', 'وصف البلاغ', 'الوصف', 'التفاصيل']) ||
    text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.includes(':') && !line.includes('：'))
      .join(' ')
      .slice(0, 300);
  const assignmentIssue = fieldValue(text, ['مشكلة الإسناد', 'سبب التأخير', 'المبرر']);
  const sentDate = meta?.sentAt ? parseDate(meta.sentAt) : '';
  const operationDate = parseDate(fieldValue(normalized, ['تاريخ العملية', 'التاريخ']) || normalized) || sentDate;
  const assignmentDate = parseDate(fieldValue(normalized, ['تاريخ الإسناد'])) || operationDate;
  const operationStartTime =
    parseTime(text, ['وقت العملية', 'وقت البدء', 'وقت الاستلام', 'الاستلام']) ||
    (meta?.sentAt ? parseTime(meta.sentAt, []) : '');
  const assignmentTime = parseTime(text, ['وقت الإسناد', 'الإسناد', 'وقت التكليف']);

  const draft = {
    contractor,
    reportType,
    location,
    workOrder: workOrder.trim(),
    operationDate,
    operationStartTime,
    assignmentDate,
    assignmentTime,
    reportIssue: reportIssue.trim(),
    assignmentIssue,
  };
  const checks: Array<[string, boolean]> = [
    ['workOrder', Boolean(draft.workOrder)],
    ['location', Boolean(draft.location)],
    ['reportType', Boolean(draft.reportType)],
    ['operationDate', Boolean(draft.operationDate)],
    ['operationStartTime', Boolean(draft.operationStartTime)],
    ['assignmentTime', Boolean(draft.assignmentTime)],
  ];
  const found = checks.filter(([, ok]) => ok).length;
  const confidence = Math.round((found / checks.length) * 100) / 100;
  const missingFields = checks.filter(([, ok]) => !ok).map(([name]) => name);
  return {
    rawText: text,
    senderName: meta?.senderName,
    sentAt: meta?.sentAt,
    draft,
    confidence,
    missingFields,
    // Anything missing a work order or location, or mostly unparsed,
    // must be reviewed by a human before it becomes a report.
    needsReview: !draft.workOrder || !draft.location || confidence < 0.66,
  };
}

/**
 * Split pasted/exported chat text into messages. Handles WhatsApp export
 * headers ("[12/12/2026, 9:41 AM] Name: ...", "12/12/2026, 9:41 - Name: ...")
 * and plain blocks separated by blank lines or --- lines.
 */
export function splitWhatsAppExport(text: string): Array<{
  senderName?: string;
  sentAt?: string;
  body: string;
}> {
  const lines = (text || '').replace(/\r\n/g, '\n').split('\n');
  const headerRe =
    /^\[?(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4})[،,]?\s+(\d{1,2}:\d{2}(?::\d{2})?\s*(?:ص|م|AM|PM)?)\]?\s*(?:-|–)?\s*([^:：]{1,60})[:：]\s*(.*)$/i;
  const messages: Array<{ senderName?: string; sentAt?: string; body: string }> = [];
  let current: { senderName?: string; sentAt?: string; body: string } | null = null;
  for (const line of lines) {
    const match = line.match(headerRe);
    if (match) {
      if (current && current.body.trim()) messages.push(current);
      current = {
        senderName: match[3].trim(),
        sentAt: `${match[1]} ${match[2]}`,
        body: match[4] || '',
      };
    } else if (current) {
      current.body += `\n${line}`;
    } else if (line.trim()) {
      current = { body: line };
    }
  }
  if (current && current.body.trim()) messages.push(current);

  if (messages.length <= 1 && !(text || '').match(headerRe)) {
    // Plain paste: blocks separated by blank lines / --- are separate reports.
    const blocks = (text || '')
      .split(/\n\s*(?:-{3,}|={3,})\s*\n|\n{2,}/)
      .map((block) => block.trim())
      .filter(Boolean);
    if (blocks.length > 1) return blocks.map((body) => ({ body }));
  }
  return messages.filter((m) => m.body.trim());
}

export function parseWhatsAppImportText(text: string): ParsedWhatsAppReport[] {
  return splitWhatsAppExport(text).map((message) =>
    parseWhatsAppMessage(message.body, {
      senderName: message.senderName,
      sentAt: message.sentAt,
    })
  );
}

/** Convert an approved parsed draft into a full report record. */
export function parsedToReportRecord(
  parsed: ParsedWhatsAppReport,
  operator: { name: string; phone: string }
): ReportRecord {
  const now = new Date();
  const operationDate = parsed.draft.operationDate || now.toISOString().slice(0, 10);
  const monthYear = `${operationDate.slice(5, 7)}-${operationDate.slice(0, 4)}`;
  const delay = (() => {
    if (!parsed.draft.operationStartTime || !parsed.draft.assignmentTime) return 0;
    const [oh, om] = parsed.draft.operationStartTime.split(':').map(Number);
    const [ah, am] = parsed.draft.assignmentTime.split(':').map(Number);
    let diff = ah * 60 + am - (oh * 60 + om);
    if (diff < 0) diff += 24 * 60;
    return diff;
  })();
  return {
    id: `wa_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    contractor: parsed.draft.contractor,
    reportType: parsed.draft.reportType,
    location: parsed.draft.location,
    workOrder: parsed.draft.workOrder,
    operationDate,
    operationStartTime: parsed.draft.operationStartTime,
    whatsappReceivedTime: parsed.draft.operationStartTime,
    assignmentDate: parsed.draft.assignmentDate || operationDate,
    assignmentTime: parsed.draft.assignmentTime,
    reportIssue: parsed.draft.reportIssue,
    assignmentDelayMinutes: delay,
    assignmentIssue: parsed.draft.assignmentIssue,
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear,
    createdAt: now.toISOString(),
    operatorName: operator.name || undefined,
    operatorPhone: operator.phone || undefined,
  };
}

export const WHATSAPP_FORMAT_EXAMPLE_AR = `بلاغ جديد
أمر العمل: WO-12345
الموقع: الروضة
نوع البلاغ: تسرب مياه
المقاول: شركة المثال
وقت الاستلام: 08:10
وقت الإسناد: 08:20
المشكلة: تسرب من خط رئيسي قرب المدرسة`;

export const WHATSAPP_FORMAT_EXAMPLE_EN = `New report
Work Order: WO-12345
Location: Al Rawdah
Type: Water leak
Contractor: Example Co.
Received: 08:10
Assigned: 08:20
Issue: Leak on the main line near the school`;


/** Supervisor command words that mean "register this as a report". */
const REGISTER_COMMAND =
  /(?:^|\n)\s*(?:سجّ?لها|سجلها|سجّ?ل|سجل|تسجيل|register(?:\s+it)?)\s*[:：]?\s*/i;

export function stripRegisterCommand(text: string): { text: string; commanded: boolean } {
  const match = REGISTER_COMMAND.exec(text || '');
  if (!match) return { text, commanded: false };
  return {
    text: (text.slice(0, match.index) + '\n' + text.slice(match.index + match[0].length)).trim(),
    commanded: true,
  };
}
