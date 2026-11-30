import ExcelJS from 'exceljs';
import {
  calculateAssignmentMinutes,
  createCustomColumn,
  extractMonthYear,
  getTodayDDMMYYYY,
  normalizeArabicDigits,
  parseDateDDMMYYYY,
  parseMonthYearFromSheetName,
  parseTimeHHMM,
  type CustomColumn,
  type ReportRecord,
} from './reportLogic';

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
      'الحي',
      'الحي / الموقع',
      'الحي/الموقع',
      'الموقع / الحي',
      'الموقع/الحي',
      'اسم الحي',
      'العنوان',
      'location',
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
    patterns: ['مشكلة الإسناد', 'مشكلة الاسناد', 'سبب التأخير', 'assignment issue'],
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
    norm.includes('موقع') ||
    norm.includes('منطقه') ||
    norm.includes('الحي') ||
    norm.includes('حي') ||
    norm.includes('عنوان') ||
    norm.includes('location')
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
  if (norm.includes('مشكله') && norm.includes('اسناد')) {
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

export interface ExcelImportOptions {
  requireDelayReason?: boolean;
  maxDelayThreshold?: number;
}

export async function parseExcelWorkbookBuffer(
  data: ArrayBuffer | Uint8Array,
  existingColumns: CustomColumn[] = [],
  existingReports: ReportRecord[] = [],
  options?: ExcelImportOptions
): Promise<ExcelImportResult> {
  const workbook = new ExcelJS.Workbook();
  const loadTarget =
    data instanceof Uint8Array ? new Uint8Array(data).buffer : data;
  await workbook.xlsx.load(
    loadTarget as Parameters<typeof workbook.xlsx.load>[0]
  );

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

  for (const ws of workbook.worksheets) {
    let headerRowNumber = 1;
    let bestScore = -1;
    const maxScan = Math.min(40, ws.rowCount);
    for (let r = 1; r <= maxScan; r += 1) {
      const row = ws.getRow(r);
      let score = 0;
      const seenKeys = new Set<StandardFieldKey>();
      row.eachCell((cell) => {
        const matched = matchStandardHeader(formatCellAsText(cell.value));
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
      headerRow.eachCell((cell, colNumber) => {
        const headerName = formatCellAsText(cell.value);
        if (!headerName) return;
        const std = matchStandardHeader(headerName);
        if (std) {
          if (!stdColIndex.has(std)) {
            stdColIndex.set(std, colNumber);
          }
        } else {
          // Match only explicitly existing custom columns; never auto-add extra columns
          const existingMatch = allCustomCols.find(
            (c) => normalizeHeaderText(c.name) === normalizeHeaderText(headerName)
          );
          if (existingMatch) {
            customColIndex.set(colNumber, existingMatch);
          }
        }
      });

      if (!stdColIndex.has('workOrder') && lastValidHeaderTemplate?.stdColIndex.has('workOrder')) {
        const inheritedWoCol = lastValidHeaderTemplate.stdColIndex.get('workOrder');
        if (inheritedWoCol) stdColIndex.set('workOrder', inheritedWoCol);
      }

      if (stdColIndex.size >= 2) {
        lastValidHeaderTemplate = {
          stdColIndex: new Map(stdColIndex),
          customColIndex: new Map(customColIndex),
        };
      }
    }

    const beforeColIdx = stdColIndex.get('beforeImage');
    const afterColIdx = stdColIndex.get('afterImage');
    const rowImages = new Map<string, string>();
    for (const imgPlacement of ws.getImages()) {
      const imgIdNum = Number(imgPlacement.imageId);
      const imgData = workbook.getImage(imgIdNum);
      if (!imgData || !imgData.buffer) continue;
      const row1 = Math.floor(imgPlacement.range.tl.nativeRow) + 1;
      const col1 = Math.floor(imgPlacement.range.tl.nativeCol) + 1;
      const ext = imgData.extension === 'png' ? 'png' : 'jpeg';
      const base64 = arrayBufferToBase64(imgData.buffer as ArrayBuffer | Uint8Array);
      rowImages.set(`${row1}:${col1}`, `data:image/${ext};base64,${base64}`);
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
        const val = formatCellAsText(row.getCell(colNumber).value);
        if (val) {
          customValues[customCol.id] = val;
          hasCustomVal = true;
        }
      }

      const beforeImageDataUrl = beforeColIdx
        ? rowImages.get(`${r}:${beforeColIdx}`) || ''
        : '';
      const afterImageDataUrl = afterColIdx
        ? rowImages.get(`${r}:${afterColIdx}`) || ''
        : '';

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

      // Skip any blank row OR any row where the CCB / CCW (work order) cell is empty
      if (isCompletelyBlank || !rawWorkOrderText.trim()) {
        skippedRows += 1;
        continue;
      }

      const issues: ExcelImportIssue[] = [];

      const suggestedContractor = rawContractor || 'الخريف';
      if (!rawContractor) {
        issues.push({
          field: 'contractor',
          label: 'المقاول',
          rawValue: '',
          reason: 'اسم المقاول غير موجود في هذا الصف',
          suggestedValue: suggestedContractor,
        });
      }

      const suggestedReportType = rawReportType || 'تسرب عداد';
      if (!rawReportType) {
        issues.push({
          field: 'reportType',
          label: 'نوع البلاغ',
          rawValue: '',
          reason: 'نوع البلاغ غير محدد في هذا الصف',
          suggestedValue: suggestedReportType,
        });
      }

      const suggestedLocation = rawLocation || 'حائل';
      if (!rawLocation) {
        issues.push({
          field: 'location',
          label: 'الموقع',
          rawValue: '',
          reason: 'الموقع غير محدد في هذا الصف',
          suggestedValue: suggestedLocation,
        });
      }

      const cleanDigits = rawWorkOrderText.replace(/\D/g, '');
      let suggestedWorkOrder = cleanDigits;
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

      const suggestedOpStart = rawOpStart.parsed || '08:00';
      if (!rawOpStart.parsed) {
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
      if (rawWaTime.rawText && !rawWaTime.parsed) {
        issues.push({
          field: 'whatsappReceivedTime',
          label: 'وقت الاستلام بالواتساب',
          rawValue: rawWaTime.rawText,
          reason: `صيغة وقت الواتساب "${rawWaTime.rawText}" غير صالحة (المطلوب HH:MM)`,
          suggestedValue: '',
        });
      }

      const suggestedAssignDate = rawAssignDate.parsed || suggestedOpDate;
      if (!rawAssignDate.parsed) {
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
      if (!rawAssignTime.parsed) {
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

      const duplicateMatch = suggestedWorkOrder
        ? existingByWorkOrder.get(suggestedWorkOrder)
        : undefined;
      const intraFileDup = suggestedWorkOrder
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

      if (suggestedWorkOrder && !intraFileDup) {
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
      const assignmentDelayMinutes =
        computedDelay !== null
          ? computedDelay
          : Number.isFinite(rawDelayNum)
          ? Math.round(rawDelayNum)
          : 0;

      const effectiveThreshold =
        options?.maxDelayThreshold && options.maxDelayThreshold > 0
          ? options.maxDelayThreshold
          : 15;
      if (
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

  return {
    records: cleanRecords,
    reviewRows,
    newCustomColumns,
    skippedRows,
    sheetCount: workbook.worksheets.length,
    sheetSummaries,
    hasIssues: reviewRows.some((item) => item.issues.length > 0),
  };
}
