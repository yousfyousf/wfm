import type * as ExcelJS from 'exceljs';
import {loadExcelJS} from './exceljsLazy';
import JSZip from 'jszip';
import {
  calculateAssignmentMinutes,
  createCustomColumn,
  extractMonthYear,
  getTodayDDMMYYYY,
  isAssignmentIssueAlias,
  normalizeArabicDigits,
  parseDateDDMMYYYY,
  parseMonthYearFromSheetName,
  parseTimeHHMM,
  type CustomColumn,
  type ReportRecord,
} from './reportLogic';
import {
  FLOWMETER_PHOTO_CUSTOM_KEY,
  FLOWMETER_READING_CUSTOM_KEY,
  isFlowmeterTemplate,
} from './flowmeterLogic';
import { inferCustomColumnTypeFromHeader } from './templateSchema';

export type ImportIssueField =
  | 'contractor'
  | 'reportType'
  | 'location'
  | 'workOrder'
  | 'operationDate'
  | 'operationStartTime'
  | 'whatsappReceivedTime'
  | 'assignmentDate'
  | 'assignmentTime'
  | 'assignmentIssue'
  | 'duplicate';

export interface ExcelImportIssue {
  field: ImportIssueField;
  label: string;
  rawValue: string;
  reason: string;
  suggestedValue: string;
}

export interface ExcelImportRowReview {
  rowKey: string;
  sheetName: string;
  sheetMonthYear?: string;
  rowNumber: number;
  rawRecord: ReportRecord;
  suggestedRecord: ReportRecord;
  issues: ExcelImportIssue[];
  duplicateTargetId?: string;
  duplicateSource?: 'existing' | 'file';
}

export interface ImportedSheetSummary {
  sheetName: string;
  monthYear: string;
  rowCount: number;
}

export interface ExcelImportResult {
  records: ReportRecord[];
  reviewRows: ExcelImportRowReview[];
  newCustomColumns: CustomColumn[];
  skippedRows: number;
  sheetCount: number;
  sheetSummaries: ImportedSheetSummary[];
  hasIssues: boolean;
  embeddedImagesCount: number;
  imageSyncWarnings: string[];
}

type StandardFieldKey =
  | 'seq'
  | 'contractor'
  | 'reportType'
  | 'location'
  | 'workOrder'
  | 'operationDate'
  | 'operationStartTime'
  | 'whatsappReceivedTime'
  | 'assignmentDate'
  | 'assignmentTime'
  | 'reportIssue'
  | 'delayMinutes'
  | 'assignmentIssue'
  | 'beforeImage'
  | 'afterImage';

const HEADER_ALIASES: Array<{ key: StandardFieldKey; patterns: string[] }> = [
  { key: 'seq', patterns: ['م', 'ت', 'تسلسل', '#'] },
  { key: 'contractor', patterns: ['المقاول', 'اسم المقاول', 'contractor'] },
  { key: 'reportType', patterns: ['نوع البلاغ', 'البلاغ', 'النوع', 'report type'] },
  {
    key: 'location',
    patterns: [
      'الموقع',
      'المنطقة',
      'المدينة',
      'القرية',
      'المدينة / القرية',
      'القرية / المدينة',
      'الحي',
      'الحي / الموقع',
      'الحي/الموقع',
      'الموقع / الحي',
      'الموقع/الحي',
      'اسم الحي',
      'العنوان',
      'location',
      'city',
      'village',
    ],
  },
  {
    key: 'workOrder',
    patterns: [
      'ccb',
      'ccw',
      'رقم ccb',
      'رقم ccw',
      'رقم ال ccb',
      'رقم ال ccw',
      'كود ccb',
      'كود ccw',
      'ccb no',
      'ccb number',
      'ccw no',
      'ccw number',
      'امر العمل ccb',
      'امر العمل ccw',
      'العمليه ccb',
      'العمليه ccw',
      'ccb امر العمل',
      'ccw امر العمل',
      'أمر العمل \\ العملية',
      'امر العمل \\ العملية',
      'أمر العمل / العملية',
      'أمر العمل',
      'امر العمل',
      'رقم أمر العمل',
      'رقم الامر',
      'امر الشغل',
      'رقم الطلب',
      'المرجع',
      'رقم الشكوى',
      'رقم العملية',
      'رقم البلاغ',
      'العملية',
      'work order',
      'wo',
    ],
  },
  {
    key: 'operationDate',
    patterns: [
      'تاريخ العملية',
      'تاريخ البلاغ',
      'التاريخ',
      'تاريخ',
      'اليوم',
      'تاريخ التسجيل',
      'التاريخ الميلادي',
      'operation date',
    ],
  },
  {
    key: 'operationStartTime',
    patterns: [
      'وقت بدء العملية',
      'وقت بدا العمليه',
      'وقت البدء',
      'وقت البداية',
      'بداية التشغيل',
      'وقت بداية التشغيل',
      'وقت التسجيل',
      'start time',
    ],
  },
  {
    key: 'whatsappReceivedTime',
    patterns: [
      'وقت الاستلام بالواتساب',
      'وقت الاستلام بالواتس اب',
      'وقت الاستلام واتساب',
      'الواتساب',
      'وقت الواتساب',
      'وقت الواتس آب',
      'وقت الواتس',
      'الواتس آب',
      'whatsapp',
    ],
  },
  { key: 'assignmentDate', patterns: ['تاريخ الإسناد', 'تاريخ الاسناد', 'assignment date'] },
  {
    key: 'assignmentTime',
    patterns: ['وقت إسناد العملية', 'وقت اسناد العمليه', 'وقت الإسناد', 'وقت الاسناد', 'assignment time'],
  },
  { key: 'reportIssue', patterns: ['مشكلة البلاغ', 'المشكلة', 'report issue'] },
  {
    key: 'delayMinutes',
    patterns: [
      'التسجيل&للاسناد',
      'التسجيل & للإسناد',
      'التسجيل&للإسناد',
      'التسجيل والاسناد',
      'التأخير (دقائق)',
      'التاخير (دقائق)',
      'مدة التأخير',
      'التأخير',
    ],
  },
  {
    key: 'assignmentIssue',
    patterns: [
      'مشكلة الإسناد',
      'مشكلة الاسناد',
      'سبب تأخير الإسناد',
      'سبب تأخير الاسناد',
      'سبب تاخير الإسناد',
      'سبب تاخير الاسناد',
      'سبب التأخير',
      'مبرر التأخير',
      'delay reason',
      'assignment issue',
    ],
  },
  { key: 'beforeImage', patterns: ['صورة قبل', 'قبل', 'before'] },
  { key: 'afterImage', patterns: ['صورة بعد', 'بعد', 'after'] },
];

function normalizeHeaderText(raw: string): string {
  return normalizeArabicDigits(raw || '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[*:\\/|،,;؛\-_]+/g, ' ')
    .replace(/\bال\s+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function matchStandardHeader(headerText: string): StandardFieldKey | null {
  const norm = normalizeHeaderText(headerText);
  if (!norm) return null;

  // 1) Exact match against normalized pattern
  for (const entry of HEADER_ALIASES) {
    for (const pattern of entry.patterns) {
      if (normalizeHeaderText(pattern) === norm) {
        return entry.key;
      }
    }
  }

  // 2) Smart token & phrase matching using column header label (never column letters)
  if (
    /\bccb\b|\bccw\b/.test(norm) ||
    norm.includes('امر العمل') ||
    norm.includes('رقم العمل') ||
    norm.includes('رقم العمليه') ||
    norm.includes('رقم البلاغ') ||
    norm.includes('work order')
  ) {
    return 'workOrder';
  }
  if (norm.includes('مقاول') || norm.includes('contractor')) {
    return 'contractor';
  }
  if (norm.includes('نوع البلاغ') || norm.includes('نوع العمل') || norm.includes('report type')) {
    return 'reportType';
  }
  if (
    !norm.includes('صوره') &&
    !norm.includes('photo') &&
    !norm.includes('image') &&
    (norm.includes('موقع') ||
      norm.includes('منطقه') ||
      norm.includes('الحي') ||
      norm.includes('حي') ||
      norm.includes('عنوان') ||
      norm.includes('location'))
  ) {
    return 'location';
  }
  if (norm.includes('واتساب') || norm.includes('واتس اب') || norm.includes('whatsapp')) {
    return 'whatsappReceivedTime';
  }
  if (
    norm.includes('تسجيل') &&
    norm.includes('اسناد') &&
    !norm.includes('تاريخ') &&
    !norm.includes('مشكله')
  ) {
    return 'delayMinutes';
  }
  if (
    !norm.includes('تاريخ') &&
    !norm.includes('وقت') &&
    !norm.includes('تسجيل') &&
    norm.includes('اسناد') &&
    (norm.includes('مشكله') || norm.includes('سبب') || norm.includes('تاخير') || norm.includes('مبرر'))
  ) {
    return 'assignmentIssue';
  }
  if (norm.includes('مشكله') || norm.includes('report issue')) {
    return 'reportIssue';
  }
  if (norm.includes('تاريخ') && norm.includes('اسناد')) {
    return 'assignmentDate';
  }
  if (
    norm.includes('تاريخ') &&
    (norm.includes('عمليه') || norm.includes('بلاغ') || norm.includes('تسجيل') || norm.includes('ميلاد'))
  ) {
    return 'operationDate';
  }
  if ((norm.includes('وقت') || norm.includes('ساعه')) && norm.includes('اسناد')) {
    return 'assignmentTime';
  }
  if (
    (norm.includes('وقت') || norm.includes('بداي')) &&
    (norm.includes('بدء') || norm.includes('بدا') || norm.includes('عمليه') || norm.includes('تشغيل') || norm.includes('تسجيل'))
  ) {
    return 'operationStartTime';
  }
  if (norm.includes('صوره') && norm.includes('قبل')) {
    return 'beforeImage';
  }
  if (norm.includes('صوره') && norm.includes('بعد')) {
    return 'afterImage';
  }
  if (norm === 'تسلسل' || norm === 'مسلسل' || norm === 'رقم م') {
    return 'seq';
  }

  return null;
}

function unwrapCellValue(val: ExcelJS.CellValue): unknown {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') {
    if (val instanceof Date) return val;
    if ('result' in val && val.result !== undefined) {
      return val.result;
    }
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((part) => part.text).join('');
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text;
    }
    if ('hyperlink' in val && typeof val.hyperlink === 'string') {
      return val.hyperlink;
    }
  }
  return val;
}

function formatCellAsText(val: ExcelJS.CellValue): string {
  const unwrapped = unwrapCellValue(val);
  if (unwrapped === null || unwrapped === undefined) return '';
  if (typeof unwrapped === 'number') {
    if (Number.isInteger(unwrapped)) {
      return unwrapped.toLocaleString('en-US', { useGrouping: false });
    }
    return String(unwrapped);
  }
  if (unwrapped instanceof Date) {
    return formatDateToDDMMYYYY(unwrapped);
  }
  return normalizeArabicDigits(String(unwrapped)).trim();
}

function formatDateToDDMMYYYY(dt: Date): string {
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = String(dt.getUTCFullYear());
  return `${dd}-${mm}-${yyyy}`;
}

function tryParseExcelDate(
  val: ExcelJS.CellValue,
  sheetMonthYear?: string
): {
  parsed: string;
  rawText: string;
} {
  const unwrapped = unwrapCellValue(val);
  if (unwrapped instanceof Date && !Number.isNaN(unwrapped.getTime())) {
    const formatted = formatDateToDDMMYYYY(unwrapped);
    return { parsed: formatted, rawText: formatted };
  }
  if (typeof unwrapped === 'number') {
    if (unwrapped > 20000 && unwrapped < 90000) {
      const utcMs = Math.round((unwrapped - 25569) * 86400 * 1000);
      const formatted = formatDateToDDMMYYYY(new Date(utcMs));
      return { parsed: formatted, rawText: String(unwrapped) };
    }
    if (
      sheetMonthYear &&
      Number.isInteger(unwrapped) &&
      unwrapped >= 1 &&
      unwrapped <= 31
    ) {
      const candidate = `${String(unwrapped).padStart(2, '0')}-${sheetMonthYear}`;
      if (parseDateDDMMYYYY(candidate)) {
        return { parsed: candidate, rawText: String(unwrapped) };
      }
    }
  }
  const str = normalizeArabicDigits(String(unwrapped ?? '')).trim();
  if (!str) return { parsed: '', rawText: '' };
  if (parseDateDDMMYYYY(str)) return { parsed: str, rawText: str };

  const ymd = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(str);
  if (ymd) {
    const candidate = `${ymd[3].padStart(2, '0')}-${ymd[2].padStart(2, '0')}-${ymd[1]}`;
    if (parseDateDDMMYYYY(candidate)) return { parsed: candidate, rawText: str };
  }
  const dmySlash = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(str);
  if (dmySlash) {
    const candidate = `${dmySlash[1].padStart(2, '0')}-${dmySlash[2].padStart(2, '0')}-${dmySlash[3]}`;
    if (parseDateDDMMYYYY(candidate)) return { parsed: candidate, rawText: str };
  }
  const dmyShortYear = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})$/.exec(str);
  if (dmyShortYear) {
    const candidate = `${dmyShortYear[1].padStart(2, '0')}-${dmyShortYear[2].padStart(2, '0')}-20${dmyShortYear[3]}`;
    if (parseDateDDMMYYYY(candidate)) return { parsed: candidate, rawText: str };
  }
  if (sheetMonthYear) {
    const [, sYear] = sheetMonthYear.split('-');
    const dmOnly = /^(\d{1,2})[-/.](\d{1,2})$/.exec(str);
    if (dmOnly && sYear) {
      const candidate = `${dmOnly[1].padStart(2, '0')}-${dmOnly[2].padStart(2, '0')}-${sYear}`;
      if (parseDateDDMMYYYY(candidate)) return { parsed: candidate, rawText: str };
    }
    const dayOnly = /^(\d{1,2})$/.exec(str);
    if (dayOnly) {
      const candidate = `${dayOnly[1].padStart(2, '0')}-${sheetMonthYear}`;
      if (parseDateDDMMYYYY(candidate)) return { parsed: candidate, rawText: str };
    }
  }
  return { parsed: '', rawText: str };
}

function tryParseExcelTime(val: ExcelJS.CellValue): {
  parsed: string;
  rawText: string;
} {
  const unwrapped = unwrapCellValue(val);
  if (unwrapped instanceof Date && !Number.isNaN(unwrapped.getTime())) {
    const hh = String(unwrapped.getUTCHours()).padStart(2, '0');
    const mm = String(unwrapped.getUTCMinutes()).padStart(2, '0');
    return { parsed: `${hh}:${mm}`, rawText: `${hh}:${mm}` };
  }
  if (typeof unwrapped === 'number' && unwrapped >= 0 && unwrapped < 1) {
    const totalMinutes = Math.round(unwrapped * 24 * 60);
    const hh = String(Math.floor(totalMinutes / 60) % 24).padStart(2, '0');
    const mm = String(totalMinutes % 60).padStart(2, '0');
    return { parsed: `${hh}:${mm}`, rawText: String(unwrapped) };
  }
  const str = normalizeArabicDigits(String(unwrapped ?? '')).trim();
  if (!str) return { parsed: '', rawText: '' };
  if (parseTimeHHMM(str)) return { parsed: str, rawText: str };

  const hms = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(str);
  if (hms) {
    const hh = hms[1].padStart(2, '0');
    const mm = hms[2];
    if (parseTimeHHMM(`${hh}:${mm}`)) {
      return { parsed: `${hh}:${mm}`, rawText: str };
    }
  }
  return { parsed: '', rawText: str };
}

function arrayBufferToBase64(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

function resolveImageExtension(rawExt?: string): 'png' | 'jpeg' | 'webp' | 'gif' {
  const lower = String(rawExt || '').toLowerCase().replace('.', '');
  if (lower === 'png') return 'png';
  if (lower === 'webp') return 'webp';
  if (lower === 'gif') return 'gif';
  return 'jpeg';
}

const MAX_IMPORTED_SYNC_IMAGE_LEN = 240_000;

export async function compressEmbeddedImageDataUrl(
  dataUrl: string,
  maxSide = 960,
  maxLength = MAX_IMPORTED_SYNC_IMAGE_LEN
): Promise<{ dataUrl: string; compressed: boolean; oversized: boolean }> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) {
    return { dataUrl: '', compressed: false, oversized: false };
  }
  if (dataUrl.length <= maxLength) {
    return { dataUrl, compressed: false, oversized: false };
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return {
      dataUrl,
      compressed: false,
      oversized: dataUrl.length > 260_000,
    };
  }
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('image_decode_failed'));
      el.src = dataUrl;
    });
    let width = img.naturalWidth || img.width || maxSide;
    let height = img.naturalHeight || img.height || maxSide;
    if (width > maxSide || height > maxSide) {
      const ratio = Math.min(maxSide / width, maxSide / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { dataUrl, compressed: false, oversized: dataUrl.length > 260_000 };
    }
    ctx.drawImage(img, 0, 0, width, height);
    let quality = 0.78;
    let out = canvas.toDataURL('image/jpeg', quality);
    while (out.length > maxLength && quality > 0.32) {
      quality = Math.max(0.3, quality - 0.14);
      out = canvas.toDataURL('image/jpeg', quality);
    }
    if (out.length > maxLength) {
      const small = document.createElement('canvas');
      small.width = Math.max(64, Math.round(width * 0.65));
      small.height = Math.max(64, Math.round(height * 0.65));
      const sCtx = small.getContext('2d');
      if (sCtx) {
        sCtx.drawImage(canvas, 0, 0, small.width, small.height);
        out = small.toDataURL('image/jpeg', 0.65);
      }
    }
    return {
      dataUrl: out,
      compressed: true,
      oversized: out.length > 260_000,
    };
  } catch {
    return {
      dataUrl,
      compressed: false,
      oversized: dataUrl.length > 260_000,
    };
  }
}

async function extractDispImgMapFromXlsx(
  buffer: ArrayBuffer | Uint8Array
): Promise<Map<string, string>> {
  const dispMap = new Map<string, string>();
  try {
    const zip = await JSZip.loadAsync(buffer);
    const cellImagesFile = zip.file('xl/cellimages.xml');
    const relsFile = zip.file('xl/_rels/cellimages.xml.rels');
    if (!cellImagesFile || !relsFile) return dispMap;

    const [cellXml, relsXml] = await Promise.all([
      cellImagesFile.async('string'),
      relsFile.async('string'),
    ]);

    const rIdToTarget = new Map<string, string>();
    const relMatches = relsXml.matchAll(/<Relationship\b[^>]*>/gi);
    for (const m of relMatches) {
      const tag = m[0];
      const idMatch = /\bId="([^"]+)"/i.exec(tag);
      const targetMatch = /\bTarget="([^"]+)"/i.exec(tag);
      if (idMatch && targetMatch) {
        const cleanTarget = targetMatch[1].replace(/^\/+/, '').replace(/^\.\.\//, 'xl/');
        rIdToTarget.set(idMatch[1], cleanTarget.startsWith('xl/') ? cleanTarget : `xl/${cleanTarget}`);
      }
    }

    const picBlocks = cellXml.matchAll(/<etc:cellImage>[\s\S]*?<\/etc:cellImage>/gi);
    for (const block of picBlocks) {
      const xml = block[0];
      const nameMatch = /\bname="(ID_[A-Za-z0-9_-]+)"/i.exec(xml);
      const embedMatch = /\br:embed="([^"]+)"/i.exec(xml);
      if (!nameMatch || !embedMatch) continue;
      const targetPath = rIdToTarget.get(embedMatch[1]);
      if (!targetPath) continue;
      const mediaFile = zip.file(targetPath);
      if (!mediaFile) continue;
      const bytes = await mediaFile.async('uint8array');
      const ext = resolveImageExtension(targetPath.split('.').pop());
      const base64 = arrayBufferToBase64(bytes);
      dispMap.set(nameMatch[1], `data:image/${ext};base64,${base64}`);
    }
  } catch {
    // non-WPS/standard workbooks simply ignore
  }
  return dispMap;
}

export interface ExcelImportOptions {
  requireDelayReason?: boolean;
  maxDelayThreshold?: number;
  templateMode?: 'complaints' | 'flexible' | 'flowmeter';
  programNameHint?: string;
  /** User-configured display titles for built-in columns (e.g. from Excel Formatting) so exported sheets round-trip smartly. */
  columnTitles?: Record<string, string>;
  /** Names of custom columns permanently deleted by the user so re-importing older files never resurrects them. */
  deletedColumnNames?: string[];
}

const CORE_LABEL_TO_STD_KEY: Record<string, StandardFieldKey> = {
  'المقاول': 'contractor',
  'نوع البلاغ': 'reportType',
  'الموقع': 'location',
  'أمر العمل \\ العملية': 'workOrder',
  'تاريخ العملية': 'operationDate',
  'وقت بدء العملية': 'operationStartTime',
  'وقت الاستلام بالواتساب': 'whatsappReceivedTime',
  'تاريخ الإسناد': 'assignmentDate',
  'وقت إسناد العملية': 'assignmentTime',
  'مشكلة البلاغ': 'reportIssue',
  'التسجيل&للاسناد': 'delayMinutes',
  'مشكلة الإسناد': 'assignmentIssue',
  'صورة قبل': 'beforeImage',
  'صورة بعد': 'afterImage',
};

export async function parseExcelWorkbookBuffer(
  data: ArrayBuffer | Uint8Array,
  existingColumns: CustomColumn[] = [],
  existingReports: ReportRecord[] = [],
  options?: ExcelImportOptions
): Promise<ExcelImportResult> {
  const ExcelJSModule = await loadExcelJS();
  const workbook = new ExcelJSModule.Workbook();
  const loadTarget =
    data instanceof Uint8Array ? new Uint8Array(data).buffer : data;
  await workbook.xlsx.load(
    loadTarget as Parameters<typeof workbook.xlsx.load>[0]
  );

  const dispImgMap = await extractDispImgMapFromXlsx(loadTarget);
  const imageSyncWarnings: string[] = [];
  let embeddedImagesCount = 0;
  let oversizedImagesCount = 0;

  const reviewRows: ExcelImportRowReview[] = [];
  const allCustomCols = [...existingColumns];
  const newCustomColumns: CustomColumn[] = [];
  const sheetSummaries: ImportedSheetSummary[] = [];
  let skippedRows = 0;
  const fallbackToday = getTodayDDMMYYYY();

  const existingByWorkOrder = new Map<string, ReportRecord>();
  for (const r of existingReports) {
    if (r.workOrder) {
      existingByWorkOrder.set(r.workOrder.trim(), r);
    }
  }

  const seenInWorkbook = new Map<string, { sheetName: string; rowNumber: number }>();
  let lastValidHeaderTemplate: {
    stdColIndex: Map<StandardFieldKey, number>;
    customColIndex: Map<number, CustomColumn>;
  } | null = null;

  const customTitleToStdKey = new Map<string, StandardFieldKey>();
  if (options?.columnTitles && typeof options.columnTitles === 'object') {
    for (const [coreKey, titleVal] of Object.entries(options.columnTitles)) {
      const mappedStd = CORE_LABEL_TO_STD_KEY[coreKey];
      if (!mappedStd || !titleVal) continue;
      const normTitle = normalizeHeaderText(titleVal);
      if (normTitle) customTitleToStdKey.set(normTitle, mappedStd);
    }
  }
  const deletedColNorms = new Set<string>(
    (options?.deletedColumnNames || [])
      .map((n) => normalizeHeaderText(n))
      .filter(Boolean)
  );
  const resolveSmartStandardHeader = (headerText: string): StandardFieldKey | null => {
    const norm = normalizeHeaderText(headerText);
    if (!norm) return null;
    const fromCustomTitle = customTitleToStdKey.get(norm);
    if (fromCustomTitle) return fromCustomTitle;
    return matchStandardHeader(headerText);
  };

  for (const ws of workbook.worksheets) {
    let headerRowNumber = 1;
    let bestScore = -1;
    const maxScan = Math.min(40, ws.rowCount);
    for (let r = 1; r <= maxScan; r += 1) {
      const row = ws.getRow(r);
      let score = 0;
      const seenKeys = new Set<StandardFieldKey>();
      row.eachCell((cell) => {
        const matched = resolveSmartStandardHeader(formatCellAsText(cell.value));
        if (matched && !seenKeys.has(matched)) {
          seenKeys.add(matched);
          score += matched === 'workOrder' ? 2 : 1;
        }
      });
      if (score > bestScore) {
        bestScore = score;
        headerRowNumber = r;
      }
    }

    let stdColIndex = new Map<StandardFieldKey, number>();
    let customColIndex = new Map<number, CustomColumn>();
    let dataStartRow = headerRowNumber + 1;
    let sheetHeaderTexts: string[] = [];

    if (bestScore <= 0) {
      if (lastValidHeaderTemplate && ws.rowCount >= 1) {
        // Sheet has no repeated header row: inherit column layout from previous sheet and read from row 1
        stdColIndex = new Map(lastValidHeaderTemplate.stdColIndex);
        customColIndex = new Map(lastValidHeaderTemplate.customColIndex);
        dataStartRow = 1;
      } else {
        continue;
      }
    } else {
      const headerRow = ws.getRow(headerRowNumber);
      headerRow.eachCell((cell) => {
        const txt = formatCellAsText(cell.value);
        if (txt) sheetHeaderTexts.push(txt);
      });
    }

    const sheetIsFlowmeter =
      options?.templateMode === 'flowmeter' ||
      isFlowmeterTemplate({
        programName: options?.programNameHint,
        templateName: ws.name,
        customColumns: allCustomCols,
      }) ||
      sheetHeaderTexts.some((h) =>
        /فولوميتر|كمية المياه|توزيع المياه|قراءة العداد|قراءة الفولوميتر|القراءة الحالية|flowmeter|water distribution/i.test(
          h
        )
      );
    const isFlexibleSheet =
      sheetIsFlowmeter || options?.templateMode === 'flexible';

    if (bestScore > 0) {
      const headerRow = ws.getRow(headerRowNumber);
      headerRow.eachCell((cell, colNumber) => {
        const headerName = formatCellAsText(cell.value);
        if (!headerName) return;

        if (
          sheetIsFlowmeter &&
          /قراءة العداد|قراءة الفولوميتر|القراءة الحالية|قراءة|reading|flowmeter/i.test(
            headerName
          )
        ) {
          let fmCol = allCustomCols.find(
            (c) => c.id === FLOWMETER_READING_CUSTOM_KEY
          );
          if (!fmCol) {
            fmCol = {
              id: FLOWMETER_READING_CUSTOM_KEY,
              name: headerName,
              type: 'number',
            };
            allCustomCols.push(fmCol);
            newCustomColumns.push(fmCol);
          }
          customColIndex.set(colNumber, fmCol);
          return;
        }

        if (
          sheetIsFlowmeter &&
          /صورة القراءة|صورة العداد|صورة الفولوميتر/i.test(headerName)
        ) {
          let fmPhotoCol = allCustomCols.find(
            (c) => c.id === FLOWMETER_PHOTO_CUSTOM_KEY
          );
          if (!fmPhotoCol) {
            fmPhotoCol = {
              id: FLOWMETER_PHOTO_CUSTOM_KEY,
              name: headerName,
              type: 'image',
            };
            allCustomCols.push(fmPhotoCol);
            newCustomColumns.push(fmPhotoCol);
          }
          customColIndex.set(colNumber, fmPhotoCol);
          return;
        }

        // Smart match: user-configured columnTitles and built-in standard columns
        // (including 'سبب تأخير الإسناد') always map cleanly to the core field
        // instead of duplicating as a custom column.
        const normHeader = normalizeHeaderText(headerName);
        const stdFromTitle = customTitleToStdKey.get(normHeader);
        if (stdFromTitle) {
          if (!stdColIndex.has(stdFromTitle)) {
            stdColIndex.set(stdFromTitle, colNumber);
          }
          return;
        }
        const stdFirst = matchStandardHeader(headerName);
        if (stdFirst === 'assignmentIssue' || isAssignmentIssueAlias(headerName)) {
          if (!stdColIndex.has('assignmentIssue')) {
            stdColIndex.set('assignmentIssue', colNumber);
          }
          return;
        }
        // Respect permanently deleted custom columns (never resurrect them on import)
        if (normHeader && deletedColNorms.has(normHeader)) {
          return;
        }
        // Explicit existing custom columns take priority over fuzzy standard matching
        const existingMatch = allCustomCols.find(
          (c) => normalizeHeaderText(c.name) === normHeader
        );
        if (existingMatch) {
          customColIndex.set(colNumber, existingMatch);
          return;
        }
        if (stdFirst) {
          if (!stdColIndex.has(stdFirst)) {
            stdColIndex.set(stdFirst, colNumber);
          }
          return;
        }

        if (isFlexibleSheet) {
          const created = createCustomColumn(
            headerName,
            allCustomCols,
            inferCustomColumnTypeFromHeader(headerName)
          );
          if (created.column) {
            allCustomCols.push(created.column);
            newCustomColumns.push(created.column);
            customColIndex.set(colNumber, created.column);
          }
        }
      });

      if (!stdColIndex.has('workOrder') && lastValidHeaderTemplate?.stdColIndex.has('workOrder')) {
        const inheritedWoCol = lastValidHeaderTemplate.stdColIndex.get('workOrder');
        if (inheritedWoCol) stdColIndex.set('workOrder', inheritedWoCol);
      }

      if (stdColIndex.size >= 2 || (isFlexibleSheet && (stdColIndex.size + customColIndex.size) >= 2)) {
        lastValidHeaderTemplate = {
          stdColIndex: new Map(stdColIndex),
          customColIndex: new Map(customColIndex),
        };
      }
    }

    const beforeColIdx = stdColIndex.get('beforeImage');
    const afterColIdx = stdColIndex.get('afterImage');
    const customImageColSet = new Set<number>();
    for (const [colNum, customCol] of customColIndex.entries()) {
      if (customCol.type === 'image') {
        customImageColSet.add(colNum);
      }
    }

    const rowColImages = new Map<string, string>();
    const rowFallbackImages = new Map<number, string[]>();

    for (const imgPlacement of ws.getImages()) {
      const imgIdNum = Number(imgPlacement.imageId);
      const imgData = workbook.getImage(imgIdNum);
      if (!imgData || !imgData.buffer) continue;

      const tlObj = imgPlacement.range?.tl as { nativeRow?: number; nativeCol?: number; row?: number; col?: number } | undefined;
      const brObj = (imgPlacement.range as { br?: { nativeRow?: number; nativeCol?: number; row?: number; col?: number } })?.br;
      const tlRow = Number(tlObj?.nativeRow ?? tlObj?.row ?? 0);
      const tlCol = Number(tlObj?.nativeCol ?? tlObj?.col ?? 0);
      const brRowRaw = brObj?.nativeRow ?? brObj?.row;
      const brColRaw = brObj?.nativeCol ?? brObj?.col;

      const effectiveRow0 =
        typeof brRowRaw === 'number' && brRowRaw > tlRow
          ? tlRow + (brRowRaw - tlRow) * 0.45
          : tlRow + 0.15;
      const effectiveCol0 =
        typeof brColRaw === 'number' && brColRaw > tlCol
          ? tlCol + (brColRaw - tlCol) * 0.45
          : tlCol + 0.15;

      const row1 = Math.max(1, Math.floor(effectiveRow0) + 1);
      const col1 = Math.max(1, Math.floor(effectiveCol0) + 1);
      const ext = resolveImageExtension(imgData.extension);
      const base64 = arrayBufferToBase64(imgData.buffer as ArrayBuffer | Uint8Array);
      const rawDataUrl = `data:image/${ext};base64,${base64}`;
      const compressed = await compressEmbeddedImageDataUrl(rawDataUrl);
      if (compressed.oversized) {
        oversizedImagesCount += 1;
      }
      const finalDataUrl = compressed.dataUrl;
      if (!finalDataUrl) continue;

      rowColImages.set(`${row1}:${col1}`, finalDataUrl);
      const isMappedSpecificCol =
        col1 === beforeColIdx ||
        col1 === afterColIdx ||
        customImageColSet.has(col1);
      if (!isMappedSpecificCol) {
        const list = rowFallbackImages.get(row1) || [];
        list.push(finalDataUrl);
        rowFallbackImages.set(row1, list);
      }
    }

    const sheetMonthYear = parseMonthYearFromSheetName(ws.name);
    const sheetDefaultDate = sheetMonthYear
      ? `01-${sheetMonthYear}`
      : fallbackToday;
    let rowsInThisSheet = 0;

    for (let r = dataStartRow; r <= ws.rowCount; r += 1) {
      const row = ws.getRow(r);
      const getVal = (key: StandardFieldKey): ExcelJS.CellValue => {
        const c = stdColIndex.get(key);
        return c ? row.getCell(c).value : null;
      };

      const resolveDispImgCell = async (cellVal: ExcelJS.CellValue): Promise<string> => {
        const text = formatCellAsText(cellVal);
        const match = /DISPIMG\s*\(\s*["']?(ID_[A-Za-z0-9_-]+)["']?/i.exec(text);
        if (!match) return '';
        const raw = dispImgMap.get(match[1]);
        if (!raw) return '';
        const comp = await compressEmbeddedImageDataUrl(raw);
        if (comp.oversized) oversizedImagesCount += 1;
        return comp.dataUrl;
      };

      const rawContractor = formatCellAsText(getVal('contractor'));
      const rawReportType = formatCellAsText(getVal('reportType'));
      const rawLocation = formatCellAsText(getVal('location'));
      const rawWorkOrderText = formatCellAsText(getVal('workOrder'));
      const rawOpDate = tryParseExcelDate(getVal('operationDate'), sheetMonthYear);
      const rawOpStart = tryParseExcelTime(getVal('operationStartTime'));
      const rawWaTime = tryParseExcelTime(getVal('whatsappReceivedTime'));
      const rawAssignDate = tryParseExcelDate(
        getVal('assignmentDate'),
        sheetMonthYear
      );
      const rawAssignTime = tryParseExcelTime(getVal('assignmentTime'));
      const reportIssue = formatCellAsText(getVal('reportIssue'));
      const assignmentIssue = formatCellAsText(getVal('assignmentIssue'));

      const customValues: Record<string, string> = {};
      let hasCustomVal = false;
      for (const [colNumber, customCol] of customColIndex.entries()) {
        if (customCol.type === 'image') {
          const cellImg =
            rowColImages.get(`${r}:${colNumber}`) ||
            (await resolveDispImgCell(row.getCell(colNumber).value));
          if (cellImg) {
            customValues[customCol.id] = cellImg;
            hasCustomVal = true;
            embeddedImagesCount += 1;
            continue;
          }
        }
        const val = formatCellAsText(row.getCell(colNumber).value);
        if (val && !/^=?DISPIMG\s*\(/i.test(val)) {
          customValues[customCol.id] = val;
          hasCustomVal = true;
        }
      }

      const unmappedForRow = rowFallbackImages.get(r) || [];
      let beforeImageDataUrl = beforeColIdx
        ? rowColImages.get(`${r}:${beforeColIdx}`) ||
          (await resolveDispImgCell(row.getCell(beforeColIdx).value))
        : '';
      let afterImageDataUrl = afterColIdx
        ? rowColImages.get(`${r}:${afterColIdx}`) ||
          (await resolveDispImgCell(row.getCell(afterColIdx).value))
        : '';

      if (!beforeImageDataUrl && unmappedForRow.length > 0) {
        beforeImageDataUrl = unmappedForRow[0];
      }
      if (!afterImageDataUrl && unmappedForRow.length > (beforeColIdx ? 0 : 1)) {
        const nextIdx = beforeColIdx ? 0 : 1;
        if (unmappedForRow[nextIdx] && unmappedForRow[nextIdx] !== beforeImageDataUrl) {
          afterImageDataUrl = unmappedForRow[nextIdx];
        }
      }
      if (beforeImageDataUrl) embeddedImagesCount += 1;
      if (afterImageDataUrl) embeddedImagesCount += 1;

      const isCompletelyBlank =
        !rawContractor &&
        !rawReportType &&
        !rawLocation &&
        !rawWorkOrderText &&
        !rawOpDate.rawText &&
        !rawOpStart.rawText &&
        !rawAssignDate.rawText &&
        !rawAssignTime.rawText &&
        !reportIssue &&
        !assignmentIssue &&
        !hasCustomVal &&
        !beforeImageDataUrl &&
        !afterImageDataUrl;

      // Skip blank rows; in strict complaints mode also skip rows where CCB / CCW (work order) is empty
      if (isCompletelyBlank || (!isFlexibleSheet && !rawWorkOrderText.trim())) {
        skippedRows += 1;
        continue;
      }

      const issues: ExcelImportIssue[] = [];

      const suggestedContractor = rawContractor || 'الخريف';
      if (!rawContractor && !isFlexibleSheet) {
        issues.push({
          field: 'contractor',
          label: 'المقاول',
          rawValue: '',
          reason: 'اسم المقاول غير موجود في هذا الصف',
          suggestedValue: suggestedContractor,
        });
      }

      const suggestedReportType =
        rawReportType || (sheetIsFlowmeter ? 'قراءة الفولوميتر' : 'تسرب عداد');
      if (!rawReportType && !isFlexibleSheet) {
        issues.push({
          field: 'reportType',
          label: 'نوع البلاغ',
          rawValue: '',
          reason: 'نوع البلاغ غير محدد في هذا الصف',
          suggestedValue: suggestedReportType,
        });
      }

      const suggestedLocation = rawLocation || (sheetIsFlowmeter ? 'الغزالة' : 'حائل');
      if (!rawLocation) {
        issues.push({
          field: 'location',
          label: 'الموقع',
          rawValue: '',
          reason: 'الموقع غير محدد في هذا الصف',
          suggestedValue: suggestedLocation,
        });
      }

      const suggestedOpDate = rawOpDate.parsed || sheetDefaultDate;
      if (!rawOpDate.parsed) {
        issues.push({
          field: 'operationDate',
          label: 'تاريخ العملية',
          rawValue: rawOpDate.rawText,
          reason: rawOpDate.rawText
            ? `صيغة التاريخ "${rawOpDate.rawText}" غير معروفة (المطلوب DD-MM-YYYY)`
            : 'تاريخ العملية فارغ',
          suggestedValue: suggestedOpDate,
        });
      }

      const cleanDigits = rawWorkOrderText.replace(/\D/g, '');
      let suggestedWorkOrder = isFlexibleSheet
        ? rawWorkOrderText.trim() ||
          `${sheetIsFlowmeter ? 'FM' : 'TPL'}-${suggestedOpDate.replace(/-/g, '')}-${r}`
        : cleanDigits;
      if (!isFlexibleSheet) {
        if (!rawWorkOrderText) {
          suggestedWorkOrder = '';
          issues.push({
            field: 'workOrder',
            label: 'أمر العمل \\ العملية',
            rawValue: '',
            reason: 'رقم أمر العمل فارغ (المطلوب 14 خانة)',
            suggestedValue: '',
          });
        } else if (cleanDigits.length !== 14) {
          if (cleanDigits.length > 0 && cleanDigits.length < 14) {
            suggestedWorkOrder = cleanDigits.padStart(14, '0');
          } else if (cleanDigits.length > 14) {
            suggestedWorkOrder = cleanDigits.slice(0, 14);
          } else {
            suggestedWorkOrder = '';
          }
          issues.push({
            field: 'workOrder',
            label: 'أمر العمل \\ العملية',
            rawValue: rawWorkOrderText,
            reason:
              cleanDigits.length === 0
                ? `القيمة "${rawWorkOrderText}" لا تحتوي على أرقام صالحة (المطلوب 14 رقم)`
                : `رقم أمر العمل يتكون من ${cleanDigits.length} خانة والمطلوب 14 خانة`,
            suggestedValue: suggestedWorkOrder,
          });
        } else if (cleanDigits !== rawWorkOrderText) {
          issues.push({
            field: 'workOrder',
            label: 'أمر العمل \\ العملية',
            rawValue: rawWorkOrderText,
            reason: 'يحتوي رقم أمر العمل على رموز أو مسافات زائدة',
            suggestedValue: cleanDigits,
          });
        }
      }

      const suggestedOpStart = rawOpStart.parsed || '08:00';
      if (!rawOpStart.parsed && !isFlexibleSheet) {
        issues.push({
          field: 'operationStartTime',
          label: 'وقت بدء العملية',
          rawValue: rawOpStart.rawText,
          reason: rawOpStart.rawText
            ? `صيغة الوقت "${rawOpStart.rawText}" غير صالحة (المطلوب HH:MM)`
            : 'وقت بدء العملية فارغ',
          suggestedValue: suggestedOpStart,
        });
      }

      const suggestedWaTime = rawWaTime.parsed;
      if (rawWaTime.rawText && !rawWaTime.parsed && !isFlexibleSheet) {
        issues.push({
          field: 'whatsappReceivedTime',
          label: 'وقت الاستلام بالواتساب',
          rawValue: rawWaTime.rawText,
          reason: `صيغة وقت الواتساب "${rawWaTime.rawText}" غير صالحة (المطلوب HH:MM)`,
          suggestedValue: '',
        });
      }

      const suggestedAssignDate = rawAssignDate.parsed || suggestedOpDate;
      if (!rawAssignDate.parsed && !isFlexibleSheet) {
        issues.push({
          field: 'assignmentDate',
          label: 'تاريخ الإسناد',
          rawValue: rawAssignDate.rawText,
          reason: rawAssignDate.rawText
            ? `صيغة تاريخ الإسناد "${rawAssignDate.rawText}" غير معروفة`
            : 'تاريخ الإسناد فارغ',
          suggestedValue: suggestedAssignDate,
        });
      }

      const suggestedAssignTime = rawAssignTime.parsed || suggestedOpStart;
      if (!rawAssignTime.parsed && !isFlexibleSheet) {
        issues.push({
          field: 'assignmentTime',
          label: 'وقت إسناد العملية',
          rawValue: rawAssignTime.rawText,
          reason: rawAssignTime.rawText
            ? `صيغة وقت الإسناد "${rawAssignTime.rawText}" غير صالحة (المطلوب HH:MM)`
            : 'وقت إسناد العملية فارغ',
          suggestedValue: suggestedAssignTime,
        });
      }

      const duplicateMatch =
        !isFlexibleSheet && suggestedWorkOrder
          ? existingByWorkOrder.get(suggestedWorkOrder)
          : undefined;
      const intraFileDup =
        !isFlexibleSheet && suggestedWorkOrder
          ? seenInWorkbook.get(suggestedWorkOrder)
          : undefined;
      let duplicateSource: 'existing' | 'file' | undefined;

      if (duplicateMatch) {
        duplicateSource = 'existing';
        issues.push({
          field: 'duplicate',
          label: 'تكرار CCB موجود مسبقاً',
          rawValue: suggestedWorkOrder,
          reason: `رقم CCB / أمر العمل ${suggestedWorkOrder} مسجل مسبقاً (${duplicateMatch.location} · ${duplicateMatch.operationDate}) ولا يمكن إضافته أكثر من مرة`,
          suggestedValue: 'تحديث السجل الموجود أو تجاهل الصف',
        });
      } else if (intraFileDup) {
        duplicateSource = 'file';
        issues.push({
          field: 'duplicate',
          label: 'تكرار CCB داخل الملف',
          rawValue: suggestedWorkOrder,
          reason: `رقم CCB / أمر العمل ${suggestedWorkOrder} مكرر داخل الملف (ورد سابقاً في ${intraFileDup.sheetName} · صف ${intraFileDup.rowNumber}) ولا يمكن إضافته أكثر من مرة`,
          suggestedValue: 'تجاهل الصف المكرر أو تغيير رقم CCB',
        });
      }

      if (suggestedWorkOrder && !intraFileDup && !isFlexibleSheet) {
        seenInWorkbook.set(suggestedWorkOrder, {
          sheetName: ws.name,
          rowNumber: r,
        });
      }

      const computedDelay = calculateAssignmentMinutes(
        suggestedOpDate,
        suggestedOpStart,
        suggestedAssignDate,
        suggestedAssignTime
      );
      const rawDelayNum = Number(unwrapCellValue(getVal('delayMinutes')));
      const assignmentDelayMinutes = sheetIsFlowmeter
        ? 0
        : computedDelay !== null
        ? computedDelay
        : Number.isFinite(rawDelayNum)
        ? Math.round(rawDelayNum)
        : 0;

      const effectiveThreshold =
        options?.maxDelayThreshold && options.maxDelayThreshold > 0
          ? options.maxDelayThreshold
          : 15;
      if (
        !sheetIsFlowmeter &&
        options?.requireDelayReason &&
        assignmentDelayMinutes > effectiveThreshold &&
        !assignmentIssue.trim()
      ) {
        issues.push({
          field: 'assignmentIssue',
          label: `سبب تجاوز ${effectiveThreshold} دقيقة (التسجيل&للاسناد)`,
          rawValue: '',
          reason: `مدة التسجيل & للإسناد (${assignmentDelayMinutes} دقيقة) تجاوزت ${effectiveThreshold} دقيقة — لماذا تأخر الإسناد؟`,
          suggestedValue: '',
        });
      }

      if (sheetIsFlowmeter && beforeImageDataUrl && !customValues[FLOWMETER_PHOTO_CUSTOM_KEY]) {
        customValues[FLOWMETER_PHOTO_CUSTOM_KEY] = beforeImageDataUrl;
      } else if (
        sheetIsFlowmeter &&
        customValues[FLOWMETER_PHOTO_CUSTOM_KEY] &&
        !beforeImageDataUrl
      ) {
        beforeImageDataUrl = customValues[FLOWMETER_PHOTO_CUSTOM_KEY];
      }

      const monthYear =
        extractMonthYear(suggestedOpDate) ||
        sheetMonthYear ||
        extractMonthYear(fallbackToday);

      const baseId = `imp-${Date.now()}-${reviewRows.length}-${Math.random()
        .toString(36)
        .slice(2, 6)}`;

      const rawRecord: ReportRecord = {
        id: baseId,
        contractor: rawContractor,
        reportType: rawReportType,
        location: rawLocation,
        workOrder: rawWorkOrderText,
        operationDate: rawOpDate.parsed || rawOpDate.rawText,
        operationStartTime: rawOpStart.parsed || rawOpStart.rawText,
        whatsappReceivedTime: rawWaTime.parsed || rawWaTime.rawText,
        assignmentDate: rawAssignDate.parsed || rawAssignDate.rawText,
        assignmentTime: rawAssignTime.parsed || rawAssignTime.rawText,
        reportIssue,
        assignmentDelayMinutes,
        assignmentIssue,
        beforeImageDataUrl,
        beforeImageName: beforeImageDataUrl ? 'صورة_مستوردة_قبل.jpg' : '',
        afterImageDataUrl,
        afterImageName: afterImageDataUrl ? 'صورة_مستوردة_بعد.jpg' : '',
        monthYear,
        createdAt: new Date().toISOString(),
        customValues,
      };

      const suggestedRecord: ReportRecord = {
        ...rawRecord,
        contractor: suggestedContractor,
        reportType: suggestedReportType,
        location: suggestedLocation,
        workOrder: suggestedWorkOrder,
        operationDate: suggestedOpDate,
        operationStartTime: suggestedOpStart,
        whatsappReceivedTime: suggestedWaTime,
        assignmentDate: suggestedAssignDate,
        assignmentTime: suggestedAssignTime,
      };

      rowsInThisSheet += 1;
      reviewRows.push({
        rowKey: `${ws.name}:${r}:${baseId}`,
        sheetName: ws.name,
        sheetMonthYear: sheetMonthYear || monthYear,
        rowNumber: r,
        rawRecord,
        suggestedRecord,
        issues,
        duplicateTargetId: duplicateMatch?.id,
        duplicateSource,
      });
    }

    if (rowsInThisSheet > 0) {
      sheetSummaries.push({
        sheetName: ws.name,
        monthYear:
          sheetMonthYear ||
          reviewRows[reviewRows.length - 1]?.suggestedRecord.monthYear ||
          '',
        rowCount: rowsInThisSheet,
      });
    }
  }

  const cleanRecords = reviewRows
    .filter((item) => item.issues.length === 0)
    .map((item) => item.suggestedRecord);

  if (oversizedImagesCount > 0) {
    imageSyncWarnings.push(
      `تم رصد ${oversizedImagesCount} صورة مدمجة بحجم كبير تتجاوز حد المزامنة الفورية — تم الاحتفاظ بجميع السجلات وقد تُستثنى الصور الكبيرة عند الرفع السحابي.`
    );
  }

  return {
    records: cleanRecords,
    reviewRows,
    newCustomColumns,
    skippedRows,
    sheetCount: workbook.worksheets.length,
    sheetSummaries,
    hasIssues: reviewRows.some((item) => item.issues.length > 0),
    embeddedImagesCount,
    imageSyncWarnings,
  };
}
