import {
  FLOWMETER_MONTHLY_REGIONS,
  FLOWMETER_MONTHLY_TEMPLATE_ID,
} from '../src/utils/flowmeterMonthlyTemplate.js';

/**
 * Supervisor WhatsApp commands (sent to the linked business number):
 *   سجل قراءة فلوميتر
 *   المنطقة: الروضة الجديدة
 *   قبل: 1000
 *   بعد: 1250
 *   التاريخ: 2026-12-16
 * or compact: «سجل قراءة الروضة الجديدة قبل 1000 بعد 1250 تاريخ 16/12/2026»
 * and «سجل بلاغ …» (parsed by the existing report importer).
 * Parsing never guesses: missing/invalid fields are reported back so the
 * supervisor can complete them; negative readings/quantities are rejected.
 */

export function normalizeArabicForMatch(raw: string): string {
  return String(raw || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[إأآا]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function isFlowmeterCommand(text: string): boolean {
  const t = normalizeArabicForMatch(text);
  const mentionsReading =
    t.includes('فلوميتر') || t.includes('قراءه') || t.includes('قراءة') || t.includes('كميه');
  const hasBeforeAfter = /(^|\s)قبل(\s|:|$)/.test(t) && /(^|\s)بعد(\s|:|$)/.test(t);
  const commanded = /(سجل|تسجيل|اضف|أضف|ادخل|أدخل)/.test(t);
  return (mentionsReading && (commanded || hasBeforeAfter)) || (commanded && hasBeforeAfter);
}

export function isReportCommand(text: string): boolean {
  const t = normalizeArabicForMatch(text);
  return /(سجل|تسجيل|اضف|أضف)\s*(بلاغ|البلاغ)/.test(t) || t.startsWith('بلاغ جديد');
}

export interface FlowmeterCommandData {
  region: string;
  before: number;
  after: number;
  quantity: number;
  date: string; // YYYY-MM-DD
}

export interface FlowmeterCommandParse {
  ok: boolean;
  data?: FlowmeterCommandData;
  missing: string[];
  errors: string[];
  /** Canonical region suggestions when the typed region is unknown. */
  regionSuggestions: string[];
}

function matchRegion(rawRegion: string): { region?: string; suggestions: string[] } {
  const wanted = normalizeArabicForMatch(rawRegion);
  if (!wanted) return { suggestions: [] };
  const exact = FLOWMETER_MONTHLY_REGIONS.find(
    (r) => normalizeArabicForMatch(r.name) === wanted
  );
  if (exact) return { region: exact.name, suggestions: [] };
  const partial = FLOWMETER_MONTHLY_REGIONS.filter((r) => {
    const name = normalizeArabicForMatch(r.name);
    return name.includes(wanted) || wanted.includes(name);
  });
  if (partial.length === 1) return { region: partial[0].name, suggestions: [] };
  const wantedTokens = new Set(wanted.split(' ').filter((w) => w.length > 2));
  const scored = FLOWMETER_MONTHLY_REGIONS.map((r) => {
    const tokens = normalizeArabicForMatch(r.name).split(' ');
    const score = tokens.filter((tok) => wantedTokens.has(tok)).length;
    return { name: r.name, score };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((x) => x.name);
  return {
    suggestions: partial.length > 1 ? partial.slice(0, 3).map((r) => r.name) : scored,
  };
}

function parseCommandDate(raw: string, todayIso: string): string | null {
  const t = normalizeArabicForMatch(raw);
  if (!t) return null;
  if (t.includes('اليوم')) return todayIso;
  if (t.includes('امس') || t.includes('أمس')) {
    const d = new Date(`${todayIso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  }
  const iso = t.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  const dmy = t.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  let y = 0;
  let m = 0;
  let d = 0;
  if (iso) {
    y = Number(iso[1]);
    m = Number(iso[2]);
    d = Number(iso[3]);
  } else if (dmy) {
    d = Number(dmy[1]);
    m = Number(dmy[2]);
    y = Number(dmy[3]);
  } else {
    return null;
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function labelValue(text: string, labels: string[]): string {
  for (const label of labels) {
    const re = new RegExp(
      `(?:^|\\n)\\s*${label}\\s*[:：]\\s*([^\\n]+)`,
      'i'
    );
    const match = re.exec(text);
    if (match?.[1]?.trim()) return match[1].trim();
  }
  return '';
}

function numberAfterLabel(normalized: string, label: string): number | null {
  const re = new RegExp(`(?:^|\\s)${label}\\s*[:：]?\\s*(-?\\d+(?:[.,]\\d+)?)`);
  const match = re.exec(normalized);
  if (!match) return null;
  const value = Number(match[1].replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

export function parseFlowmeterCommand(
  text: string,
  opts?: { todayIso?: string }
): FlowmeterCommandParse {
  const todayIso =
    opts?.todayIso || new Date().toISOString().slice(0, 10);
  const normalized = normalizeArabicForMatch(text);
  const missing: string[] = [];
  const errors: string[] = [];

  // Region: explicit label, else text between قراءة/فلوميتر and قبل.
  let rawRegion = labelValue(text, ['المنطقة', 'الموقع', 'المدينة', 'القرية', 'اسم المنطقة']);
  if (!rawRegion) {
    const compact = normalized.match(
      /(?:قراءه|فلوميتر|كميه)\s+(.+?)\s+قبل(?:\s|:|$)/
    );
    if (compact?.[1]) {
      rawRegion = compact[1]
        .replace(/^(سجل|تسجيل|اضف|ادخل)\s+/, '')
        .trim();
    }
  }
  let region = '';
  let regionSuggestions: string[] = [];
  if (!rawRegion) {
    missing.push('المنطقة');
  } else {
    const matched = matchRegion(rawRegion);
    region = matched.region || '';
    regionSuggestions = matched.suggestions;
    if (!region) {
      errors.push(
        `المنطقة «${rawRegion}» غير موجودة في قائمة مناطق قالب القراءة (37 منطقة)` +
          (regionSuggestions.length
            ? `؛ هل تقصد: ${regionSuggestions.join('، ')}؟`
            : '؛ أعد إرسال الاسم كما هو في القالب.')
      );
    }
  }

  const before = numberAfterLabel(normalized, 'قبل');
  const after = numberAfterLabel(normalized, 'بعد');
  if (before === null) missing.push('قراءة قبل');
  if (after === null) missing.push('قراءة بعد');
  if (before !== null && before < 0) {
    errors.push(`قراءة قبل سالبة (${before}) — القراءات لا يمكن أن تكون سالبة، صحّح الرقم وأعد الإرسال.`);
  }
  if (after !== null && after < 0) {
    errors.push(`قراءة بعد سالبة (${after}) — القراءات لا يمكن أن تكون سالبة، صحّح الرقم وأعد الإرسال.`);
  }
  let quantity: number | null = null;
  if (before !== null && after !== null && before >= 0 && after >= 0) {
    quantity = Math.round((after - before) * 1000) / 1000;
    if (quantity < 0) {
      errors.push(
        `الكمية المحسوبة سالبة (${quantity}) لأن قراءة بعد (${after}) أقل من قراءة قبل (${before}) — راجع الرقمين وأعد الإرسال، لم يتم التسجيل.`
      );
    }
  }

  const rawDate =
    labelValue(text, ['التاريخ', 'تاريخ القراءة', 'تاريخ']) ||
    (normalized.match(/(?:تاريخ\s*[:：]?\s*)?(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4})/)?.[1] ?? '') ||
    (normalized.includes('اليوم') ? 'اليوم' : normalized.includes('امس') ? 'أمس' : '');
  let date = '';
  if (!rawDate) {
    missing.push('التاريخ');
  } else {
    date = parseCommandDate(rawDate, todayIso) || '';
    if (!date) errors.push(`التاريخ «${rawDate}» غير صالح؛ أرسله بصيغة 2026-12-16 أو 16/12/2026.`);
  }

  if (missing.length > 0 || errors.length > 0 || before === null || after === null || quantity === null) {
    return { ok: false, missing, errors, regionSuggestions };
  }
  return {
    ok: true,
    missing,
    errors,
    regionSuggestions,
    data: { region, before, after, quantity, date },
  };
}

export const FLOWMETER_COMMAND_EXAMPLE = `سجل قراءة فلوميتر
المنطقة: الروضة الجديدة
قبل: 1000
بعد: 1250
التاريخ: 2026-12-16`;

export function flowmeterCommandHelpText(parse: FlowmeterCommandParse): string {
  const lines: string[] = [];
  if (parse.missing.length > 0) {
    lines.push(`لم يتم تسجيل القراءة؛ البيانات الناقصة: ${parse.missing.join('، ')}.`);
  }
  for (const error of parse.errors) lines.push(error);
  lines.push(`أعد الإرسال بالصيغة التالية:\n${FLOWMETER_COMMAND_EXAMPLE}`);
  return lines.join('\n');
}

/** Deterministic id: re-sending the same region+date can never duplicate. */
export function flowmeterCommandRecordId(data: FlowmeterCommandData): string {
  const regionKey = normalizeArabicForMatch(data.region).replace(/\s+/g, '_');
  return `wa_flow_${data.date}_${regionKey}`.slice(0, 80);
}

export interface ExistingFlowmeterRecordLike {
  id?: string;
  location?: string;
  operationDate?: string;
  customValues?: Record<string, string>;
}

export function findDuplicateFlowmeterRecord(
  existing: ExistingFlowmeterRecordLike[],
  data: FlowmeterCommandData
): ExistingFlowmeterRecordLike | null {
  const wantedRegion = normalizeArabicForMatch(data.region);
  return (
    existing.find(
      (r) =>
        r &&
        normalizeArabicForMatch(r.location || '') === wantedRegion &&
        String(r.operationDate || '').slice(0, 10) === data.date &&
        Boolean(r.customValues?.flowmeter_reading_before || r.customValues?.flowmeter_reading)
    ) || null
  );
}

/**
 * Workspace template-report record carrying the reading into the reading
 * template (customValues keys match the template columns قبل/بعد/الكمية).
 * The client merges these into the monthly flowmeter grid on sync.
 */
export function buildFlowmeterWorkspaceRecord(
  data: FlowmeterCommandData,
  opts: { operatorName?: string; operatorPhone?: string; nowIso?: string }
): Record<string, unknown> {
  const nowIso = opts.nowIso || new Date().toISOString();
  return {
    id: flowmeterCommandRecordId(data),
    contractor: '',
    reportType: 'قراءة فلوميتر',
    location: data.region,
    workOrder: '',
    operationDate: data.date,
    operationStartTime: '',
    whatsappReceivedTime: '',
    assignmentDate: data.date,
    assignmentTime: '',
    reportIssue: 'قراءة فلوميتر مسجلة بأمر واتساب من المشرف',
    assignmentDelayMinutes: 0,
    assignmentIssue: '',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    customValues: {
      flowmeter_reading_before: String(data.before),
      flowmeter_reading: String(data.after),
      flowmeter_quantity: String(data.quantity),
      flowmeter_source: 'whatsapp_command',
    },
    monthYear: data.date.slice(0, 7),
    createdAt: nowIso,
    updatedAt: nowIso,
    operatorName: opts.operatorName || 'المشرف (واتساب)',
    operatorPhone: opts.operatorPhone || '',
    programName: 'قراءة الفلوميتر + الكمية',
  };
}

export { FLOWMETER_MONTHLY_TEMPLATE_ID };

/**
 * Chat chatter must not become pending imports or supervisor alerts.
 * A message is report-shaped when it carries a work-order marker, or a
 * location label together with a type/time marker, or an explicit
 * register command. Incomplete-but-report-shaped messages still flow
 * through and land in review with a failure alert, as intended.
 */
export function looksLikeReportMessage(rawText: string): boolean {
  const text = (rawText || '').trim();
  if (!text) return false;
  if (/(?:أمر العمل|امر العمل|رقم البلاغ|بلاغ رقم|work\s*order)/i.test(text)) return true;
  if (/\b(?:WO|CCB)[-\s]?\d{3,}\b/i.test(text)) return true;
  if (/^\s*(?:سجّ?ل\s+بلاغ|تسجيل\s+بلاغ)/.test(text)) return true;
  // Flowmeter commands from a group are never executed (unverified
  // sender) but must reach review + supervisor alert, not be dropped.
  if (/فلوميتر/.test(text) && /(?:قبل|بعد)\s*[:：-]?\s*\d/.test(text)) return true;
  const hasLocation = /(?:الموقع|المنطقة|الحي|القرية|المدينة|المكان)\s*[:：-]/.test(text);
  const hasTypeOrTime =
    /(?:نوع البلاغ|النوع|التصنيف|وقت الاستلام|وقت الإسناد|الاستلام|الإسناد)\s*[:：-]/.test(text) ||
    /(?:تسرب|تسريب|انسداد|طفح|ضعف مياه|ضعف المياه|انقطاع مياه|عداد|حفرية)/.test(text);
  return hasLocation && hasTypeOrTime;
}
