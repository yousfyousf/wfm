import {
  classifyAlertDelayTier,
  type AlertDelaySeverityTier,
  type CustomAlertSoundType,
} from './alertAudio';
import { collectSuggestions, filterRankedSuggestions } from './cellSuggestions';

export type { AlertDelaySeverityTier, CustomAlertSoundType };

export const DEFAULT_CONTRACTORS = ['الخريف'];

/**
 * Fixed report-type suggestions — exactly these five, in this order.
 * The نوع البلاغ cell is never auto-filled and its suggestion list never
 * grows from previously saved reports.
 */
export const DEFAULT_REPORT_TYPES = [
  'تسرب عداد',
  'تسرب شبكة المياه',
  'تسرب من توصيلة منزلية',
  'انقطاع مياه',
  'خدمات البيئة',
];

export const DEFAULT_LOCATIONS = [
  'حائل',
  'الشملي',
  'الشنان',
  'الحائط',
  'موقق',
  'الودي',
  'الغزالة',
];

export const DEFAULT_REPORT_ISSUES: string[] = [];

export const DEFAULT_ASSIGNMENT_ISSUES: string[] = [];

export const EXCEL_COLUMNS = [
  'م',
  'المقاول',
  'نوع البلاغ',
  'الموقع',
  'أمر العمل \\ العملية',
  'تاريخ العملية',
  'وقت بدء العملية',
  'وقت الاستلام بالواتساب',
  'تاريخ الإسناد',
  'وقت إسناد العملية',
  'مشكلة البلاغ',
  'التسجيل&للاسناد',
  'مشكلة الإسناد',
  'صورة قبل',
  'صورة بعد',
] as const;

export type CustomColumnType = 'text' | 'image' | 'date' | 'number' | 'time';

export const CUSTOM_COLUMN_TYPE_LABELS: Record<CustomColumnType, string> = {
  text: 'نص',
  image: 'صورة',
  date: 'تاريخ (DD-MM-YYYY)',
  number: 'رقم',
  time: 'وقت (HH:MM)',
};

export interface TemplateConfig {
  id: string;
  name: string;
  description?: string;
  type: 'reports' | 'water_quantities' | 'custom';
  columns: string[];
  customColumns: CustomColumn[];
  columnTitles: Record<string, string>;
  hiddenColumns: string[];
  columnOrder: string[];
  kpis: KPIConfig[];
}

export interface KPIConfig {
  id: string;
  label: string;
  type: 'count' | 'average' | 'percentage' | 'sum';
  field: string;
  condition?: string;
}

export const DEFAULT_LOCATIONS_37 = [
  'حائل', 'الشملي', 'الشنان', 'الحائط', 'موقق', 'الودي', 'الغزالة',
  'إسكان الغزالة', 'الغزالة المخطط الشمالي', 'الغزالة الإسكان',
  'الغزالة المخطط الغربي والشرقي والعوده', 'الغزالة المهاش', 'الغزالة FS',
  'بقعاء', 'سميراء', 'السليمي', 'الروضة', 'الحليفة', 'قفار', 'السبعان',
  'فيد', 'الأجفر', 'تربة', 'جبة', 'الخطة', 'بزاخة', 'ساحوت', 'وسيطاء الحفن',
  'النيصية', 'السفن', 'عريجاء', 'عقدة', 'مشار', 'توارن', 'نقبين', 'تاروت', 'الثمامي'
];

export const DEFAULT_TEMPLATES: TemplateConfig[] = [
  {
    id: 'balaghat',
    name: 'لوحة البلاغات',
    type: 'reports',
    columns: [...EXCEL_COLUMNS],
    customColumns: [],
    columnTitles: {},
    hiddenColumns: [],
    columnOrder: [...EXCEL_COLUMNS],
    kpis: [
      { id: 'total', label: 'إجمالي البلاغات', type: 'count', field: 'id' },
      { id: 'avg_delay', label: 'متوسط التأخير', type: 'average', field: 'assignmentDelayMinutes' },
    ]
  },
  {
    id: 'water_quantities',
    name: 'كمية المياه الموزعة بالغزالة',
    type: 'water_quantities',
    columns: ['التاريخ', 'الموقع', 'صوره الفولمياتر', 'قرائة الفلومياتر', 'الكمية المستهلكه', 'TOTAL'],
    customColumns: [],
    columnTitles: {},
    hiddenColumns: [],
    columnOrder: ['التاريخ', 'الموقع', 'صوره الفولمياتر', 'قرائة الفلومياتر', 'الكمية المستهلكه', 'TOTAL'],
    kpis: [
      { id: 'total_qty', label: 'إجمالي الكمية', type: 'sum', field: 'consumption' },
    ]
  }
];

export function normalizeCustomColumnType(raw?: unknown): CustomColumnType {
  if (
    raw === 'image' ||
    raw === 'date' ||
    raw === 'number' ||
    raw === 'time' ||
    raw === 'text'
  ) {
    return raw;
  }
  return 'text';
}

export interface CustomColumn {
  id: string;
  name: string;
  type?: CustomColumnType;
}

export const BASE_EXCEL_SPEC_COLUMNS = EXCEL_COLUMNS;

export interface ColumnMeta {
  key: string;
  title: string;
  isCustom: boolean;
  customId?: string;
  customType?: CustomColumnType;
}

export function getColumnTitle(
  colKey: string,
  columnTitles: Record<string, string> = {},
  customColumns: CustomColumn[] = []
): string {
  if (columnTitles && columnTitles[colKey]) {
    return columnTitles[colKey];
  }
  const custom = customColumns.find((c) => c.id === colKey || c.name === colKey);
  if (custom) return custom.name;
  return colKey;
}

export function resolveAllColumns(
  columnOrder: string[] = [],
  columnTitles: Record<string, string> = {},
  customColumns: CustomColumn[] = [],
  hiddenColumns: string[] = [],
  baseColumns?: string[]
): ColumnMeta[] {
  const hiddenSet = new Set(hiddenColumns.filter(Boolean));
  const baseKeys: string[] = baseColumns && baseColumns.length ? [...baseColumns] : [...EXCEL_COLUMNS];
  const result: ColumnMeta[] = [];
  const handledKeys = new Set<string>();

  for (const item of columnOrder) {
    if (!item) continue;
    if (baseKeys.includes(item)) {
      if (!handledKeys.has(item)) {
        handledKeys.add(item);
        if (!hiddenSet.has(item)) {
          result.push({
            key: item,
            title: (columnTitles && columnTitles[item]) || item,
            isCustom: false,
          });
        }
      }
    } else {
      const custom = customColumns.find((c) => c.id === item || c.name === item);
      if (custom && !handledKeys.has(custom.id)) {
        handledKeys.add(custom.id);
        if (!hiddenSet.has(custom.id) && !hiddenSet.has(custom.name)) {
          result.push({
            key: custom.id,
            title: (columnTitles && columnTitles[custom.id]) || custom.name,
            isCustom: true,
            customId: custom.id,
            customType: normalizeCustomColumnType(custom.type),
          });
        }
      }
    }
  }

  for (const b of baseKeys) {
    if (!handledKeys.has(b)) {
      handledKeys.add(b);
      if (!hiddenSet.has(b)) {
        result.push({
          key: b,
          title: (columnTitles && columnTitles[b]) || b,
          isCustom: false,
        });
      }
    }
  }

  for (const c of customColumns) {
    if (!handledKeys.has(c.id)) {
      handledKeys.add(c.id);
      if (!hiddenSet.has(c.id) && !hiddenSet.has(c.name)) {
        result.push({
          key: c.id,
          title: (columnTitles && columnTitles[c.id]) || c.name,
          isCustom: true,
          customId: c.id,
          customType: normalizeCustomColumnType(c.type),
        });
      }
    }
  }

  // Prevent duplicate headers in both the UI table and exported Excel sheets:
  // built-in columns always win over custom columns sharing the same normalized title,
  // and duplicate assignment-issue aliases (e.g. 'سبب تأخير الإسناد') are never emitted.
  const hasBaseAssignmentIssue = baseKeys.includes('مشكلة الإسناد');
  const coreTitleNorms = new Set<string>();
  for (const col of result) {
    if (!col.isCustom) {
      const tNorm = normalizeAliasLabel(col.title);
      const kNorm = normalizeAliasLabel(col.key);
      if (tNorm) coreTitleNorms.add(tNorm);
      if (kNorm) coreTitleNorms.add(kNorm);
    }
  }
  const seenCustomTitleNorms = new Set<string>();
  return result.filter((col) => {
    if (!col.isCustom) return true;
    if (hasBaseAssignmentIssue && (isAssignmentIssueAlias(col.title) || isAssignmentIssueAlias(col.key))) {
      return false;
    }
    const rawCustom = customColumns.find((c) => c.id === col.customId);
    if (hasBaseAssignmentIssue && rawCustom && isAssignmentIssueAlias(rawCustom.name)) {
      return false;
    }
    const tNorm = normalizeAliasLabel(col.title);
    if (tNorm && (coreTitleNorms.has(tNorm) || seenCustomTitleNorms.has(tNorm))) {
      return false;
    }
    if (tNorm) seenCustomTitleNorms.add(tNorm);
    return true;
  });
}

export const ESSENTIAL_MOBILE_COLUMN_KEYS = new Set<string>([
  'م',
  'المقاول',
  'نوع البلاغ',
  'الموقع',
  'أمر العمل \\ العملية',
  'التسجيل&للاسناد',
]);

export function filterColumnsForCompactView(
  columns: ColumnMeta[],
  compactModeEnabled: boolean,
  customCollapsedKeys: string[] = []
): {
  visibleColumns: ColumnMeta[];
  secondaryColumns: ColumnMeta[];
  collapsedCount: number;
} {
  const secondaryColumns = columns.filter(
    (col) => !ESSENTIAL_MOBILE_COLUMN_KEYS.has(col.key)
  );
  const manualCollapsedSet = new Set(customCollapsedKeys.filter(Boolean));

  const visibleColumns = columns.filter((col) => {
    if (ESSENTIAL_MOBILE_COLUMN_KEYS.has(col.key)) {
      return !manualCollapsedSet.has(col.key);
    }
    if (compactModeEnabled) return false;
    return !manualCollapsedSet.has(col.key);
  });

  // Never allow collapsing all columns accidentally
  const finalVisible = visibleColumns.length > 0 ? visibleColumns : columns.slice(0, 4);
  const collapsedCount = Math.max(0, columns.length - finalVisible.length);

  return {
    visibleColumns: finalVisible,
    secondaryColumns,
    collapsedCount,
  };
}

export interface ReportRecord {
  id: string;
  templateId?: string;
  contractor: string;
  reportType: string;
  location: string;
  workOrder: string;
  operationDate: string;
  operationStartTime: string;
  whatsappReceivedTime: string;
  assignmentDate: string;
  assignmentTime: string;
  reportIssue: string;
  assignmentDelayMinutes: number;
  assignmentIssue: string;
  beforeImageDataUrl: string;
  beforeImageName: string;
  afterImageDataUrl: string;
  afterImageName: string;
  monthYear: string;
  createdAt: string;
  updatedAt?: string;
  operatorName?: string;
  operatorPhone?: string;
  updatedByName?: string;
  updatedByPhone?: string;
  customValues?: Record<string, string>;
  // For water quantities
  readingBefore?: number;
  readingAfter?: number;
  consumption?: number;
  programName?: string;
  columnTitles?: Record<string, string>;
}

export interface ReportDraft {
  contractor: string;
  reportType: string;
  location: string;
  workOrder: string;
  operationDate: string;
  operationStartTime: string;
  whatsappReceivedTime: string;
  assignmentDate: string;
  assignmentTime: string;
  reportIssue: string;
  assignmentIssue: string;
  beforeImageDataUrl: string;
  beforeImageName: string;
  afterImageDataUrl: string;
  afterImageName: string;
  customValues?: Record<string, string>;
  programName?: string;
  columnTitles?: Record<string, string>;
}

export type AlertPriorityLevel = 'high' | 'medium' | 'low';

export interface CustomTypeAlertRule {
  id: string;
  reportType: string;
  priority: AlertPriorityLevel;
  soundEnabled: boolean;
  visualAlert: boolean;
  soundType: CustomAlertSoundType;
}

export const DEFAULT_CUSTOM_TYPE_ALERTS: CustomTypeAlertRule[] = [
  {
    id: 'rule_network_break',
    reportType: 'كسر في الشبكة',
    priority: 'high',
    soundEnabled: true,
    visualAlert: true,
    soundType: 'urgent_bell',
  },
  {
    id: 'rule_meter_leak',
    reportType: 'تسرب عداد',
    priority: 'medium',
    soundEnabled: true,
    visualAlert: true,
    soundType: 'subtle_chime',
  },
  {
    id: 'rule_water_outage',
    reportType: 'انقطاع مياه',
    priority: 'high',
    soundEnabled: true,
    visualAlert: true,
    soundType: 'urgent_bell',
  },
  {
    id: 'rule_valve_fault',
    reportType: 'عطل محبس',
    priority: 'low',
    soundEnabled: true,
    visualAlert: true,
    soundType: 'soft_ping',
  },
];

export interface OneDriveSettings {
  excelFilename: string;
  alertsEnabled: boolean;
  dailyReminderEnabled: boolean;
  maxDelayMinutesThreshold: number;
  approachingMinutesWindow: number;
  autoBackupEnabled?: boolean;
  autoBackupMode?: 'local_folder';
  autoBackupLocalDir?: string;
  lastAutoBackupDate?: string;
  lastAutoBackupStatus?: string;
  browserDailyNotificationEnabled?: boolean;
  browserDailyNotificationTime?: string;
  lastBrowserDailyNotificationDate?: string;
  osPushNotificationsEnabled?: boolean;
  emailSummaryEnabled?: boolean;
  emailSummaryRecipient?: string;
  lastEmailSummaryDate?: string;
  googleDriveWebhookUrl?: string;
  customTypeAlerts?: CustomTypeAlertRule[];
  criticalAudioAlertsEnabled?: boolean;
  criticalAlertSoundType?: CustomAlertSoundType;
  criticalRepeatEnabled?: boolean;
  alertAudioVolume?: number;
}


export function normalizeWindowsPath(dirPath: string): string {
  if (!dirPath || typeof dirPath !== 'string') return '';
  let cleaned = dirPath.trim();
  if (/^[A-Za-z]:[\\\/]/.test(cleaned)) {
    cleaned = cleaned.replace(/\//g, '\\').replace(/\\\\+/g, '\\');
  } else {
    cleaned = cleaned.replace(/\\/g, '/').replace(/\/+/g, '/');
  }
  if (cleaned.length > 3 && (cleaned.endsWith('\\') || cleaned.endsWith('/'))) {
    cleaned = cleaned.slice(0, -1);
  }
  return cleaned;
}

export const ARABIC_MONTH_NAMES = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
] as const;

export const ARABIC_WEEKDAYS_SHORT = [
  'أحد',
  'إثنين',
  'ثلاثاء',
  'أربعاء',
  'خميس',
  'جمعة',
  'سبت',
] as const;

export function formatDateDDMMYYYY(
  year: number,
  monthZeroBased: number,
  day: number
): string {
  const dt = new Date(year, monthZeroBased, day);
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = String(dt.getFullYear());
  return `${dd}-${mm}-${yyyy}`;
}

export interface CalendarGridCell {
  dateStr: string;
  day: number;
  inCurrentMonth: boolean;
}

export function buildCalendarMonthGrid(
  year: number,
  monthZeroBased: number
): CalendarGridCell[] {
  const firstOfMonth = new Date(year, monthZeroBased, 1);
  const startWeekday = firstOfMonth.getDay(); // 0 = Sunday
  const daysInMonth = new Date(year, monthZeroBased + 1, 0).getDate();
  const totalCells = Math.ceil((startWeekday + daysInMonth) / 7) * 7;

  const cells: CalendarGridCell[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    const dayOffset = i - startWeekday + 1;
    const cellDate = new Date(year, monthZeroBased, dayOffset);
    cells.push({
      dateStr: formatDateDDMMYYYY(
        cellDate.getFullYear(),
        cellDate.getMonth(),
        cellDate.getDate()
      ),
      day: cellDate.getDate(),
      inCurrentMonth:
        cellDate.getFullYear() === year &&
        cellDate.getMonth() === monthZeroBased,
    });
  }
  return cells;
}

export function getTodayDDMMYYYY(now: Date = new Date()): string {
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = String(now.getFullYear());
  return `${dd}-${mm}-${yyyy}`;
}

export function getYesterdayDDMMYYYY(now: Date = new Date()): string {
  const d = new Date(now.getTime());
  d.setDate(d.getDate() - 1);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = String(d.getFullYear());
  return `${dd}-${mm}-${yyyy}`;
}

export function parseDateDDMMYYYY(value: string): Date | null {
  const cleaned = value.trim();
  const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(cleaned);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const dt = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (
    dt.getFullYear() !== year ||
    dt.getMonth() !== month - 1 ||
    dt.getDate() !== day
  ) {
    return null;
  }
  return dt;
}

export function parseTimeHHMM(value: string): { hour: number; minute: number } | null {
  const cleaned = value.trim();
  const match = /^(\d{2}):(\d{2})$/.exec(cleaned);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

/**
 * Parse a report date in any format that actually occurs in stored data:
 * dd-mm-yyyy (the app's canonical form), d-m-yyyy, dd/mm/yyyy, dd.mm.yyyy,
 * dd-mm-yy, yyyy-mm-dd / yyyy/mm/dd (WhatsApp intake + scheduled
 * exports), ISO datetimes, and Arabic-Indic digits. Returns null for
 * anything else or impossible dates (31-02-2026).
 */
export function parseReportDateFlexible(value?: string | null): Date | null {
  const clean = normalizeArabicDigits(String(value || '')).trim();
  if (!clean) return null;
  const datePart = clean.split(/[T ]/)[0];
  const make = (year: number, month: number, day: number): Date | null => {
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const dt = new Date(year, month - 1, day, 0, 0, 0, 0);
    return dt.getFullYear() === year && dt.getMonth() === month - 1 && dt.getDate() === day
      ? dt
      : null;
  };
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(datePart);
  if (m) return make(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(datePart);
  if (m) return make(Number(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})$/.exec(datePart);
  if (m) return make(2000 + Number(m[3]), Number(m[2]), Number(m[1]));
  return null;
}

/** Parse HH:MM / H:MM / HH:MM:SS, with optional ص/م or AM/PM. Minutes or null. */
export function parseReportTimeFlexible(value?: string | null): number | null {
  const clean = normalizeArabicDigits(String(value || '')).trim();
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(ص|م|am|pm)?$/i.exec(clean);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2]);
  if (minute > 59) return null;
  const meridiem = (m[4] || '').toLowerCase();
  if (meridiem === 'م' || meridiem === 'pm') {
    if (hour < 12) hour += 12;
  } else if (meridiem === 'ص' || meridiem === 'am') {
    if (hour === 12) hour = 0;
  }
  if (hour > 23) return null;
  return hour * 60 + minute;
}

function reportDateTimeMs(dateValue?: string, timeValue?: string): number | null {
  const dt = parseReportDateFlexible(dateValue);
  if (!dt) return null;
  const minutes = parseReportTimeFlexible(timeValue);
  return dt.getTime() + (minutes ?? 0) * 60_000;
}

/**
 * Excel-export order (v2.0.36): assignment date/time ascending — 1 December
 * first, then in order — never "most recently added first". Falls back to
 * operation date/time, then createdAt; dateless rows keep their relative
 * order at the end. Stable and non-mutating; shape/columns untouched.
 */
export function sortReportsByAssignmentDateAsc<T extends ReportRecord>(
  reports: readonly T[]
): T[] {
  return reports
    .map((rec, index) => ({
      rec,
      index,
      assignmentMs: reportDateTimeMs(rec.assignmentDate, rec.assignmentTime),
      operationMs: reportDateTimeMs(rec.operationDate, rec.operationStartTime),
      createdMs: rec.createdAt ? Date.parse(rec.createdAt) : NaN,
    }))
    .sort((a, b) => {
      const aKey = a.assignmentMs ?? a.operationMs;
      const bKey = b.assignmentMs ?? b.operationMs;
      if (aKey !== null && bKey !== null && aKey !== bKey) return aKey - bKey;
      if (aKey === null && bKey !== null) return 1;
      if (aKey !== null && bKey === null) return -1;
      if (
        a.operationMs !== null &&
        b.operationMs !== null &&
        a.operationMs !== b.operationMs
      ) {
        return a.operationMs - b.operationMs;
      }
      const aCreated = Number.isNaN(a.createdMs) ? null : a.createdMs;
      const bCreated = Number.isNaN(b.createdMs) ? null : b.createdMs;
      if (aCreated !== null && bCreated !== null && aCreated !== bCreated) {
        return aCreated - bCreated;
      }
      return a.index - b.index;
    })
    .map((entry) => entry.rec);
}

export function calculateAssignmentMinutes(
  opDate: string,
  opTime: string,
  assignDate: string,
  assignTime: string
): number | null {
  const d1 = parseReportDateFlexible(opDate);
  const t1 = parseTimeHHMM(opTime) ?? (() => { const m = parseReportTimeFlexible(opTime); return m === null ? null : { hour: Math.floor(m / 60), minute: m % 60 }; })();
  const d2 = parseReportDateFlexible(assignDate);
  const t2 = parseTimeHHMM(assignTime) ?? (() => { const m = parseReportTimeFlexible(assignTime); return m === null ? null : { hour: Math.floor(m / 60), minute: m % 60 }; })();
  if (!d1 || !t1 || !d2 || !t2) return null;

  const startMs = new Date(
    d1.getFullYear(),
    d1.getMonth(),
    d1.getDate(),
    t1.hour,
    t1.minute,
    0,
    0
  ).getTime();
  const endMs = new Date(
    d2.getFullYear(),
    d2.getMonth(),
    d2.getDate(),
    t2.hour,
    t2.minute,
    0,
    0
  ).getTime();

  const diffMins = Math.round((endMs - startMs) / 60000);
  return diffMins;
}

/**
 * Recompute the stored assignment-delay for a record from its four source
 * fields (operation date/time + assignment date/time). Fixes legacy records
 * that were saved with a stale or zeroed delay before the midnight-crossing
 * fix. Falls back to the stored value (never negative) when the source
 * fields are missing or unparseable, so we never destroy real data.
 */
export function recomputeReportDelayMinutes(rec: {
  operationDate?: string;
  operationStartTime?: string;
  assignmentDate?: string;
  assignmentTime?: string;
  assignmentDelayMinutes?: number;
}): number {
  const fresh = calculateAssignmentMinutes(
    rec.operationDate ?? '',
    rec.operationStartTime ?? '',
    rec.assignmentDate ?? '',
    rec.assignmentTime ?? ''
  );
  if (fresh !== null) return fresh;
  const stored = Number(rec.assignmentDelayMinutes) || 0;
  return stored > 0 ? stored : 0;
}

/**
 * Return a normalized copy of a single report record whose delay column
 * was recomputed from its source fields, or the same reference when the
 * value already matches (keeps unchanged lists allocation-free).
 */
export function normalizeReportRecord(rec: ReportRecord): ReportRecord {
  const fixed = recomputeReportDelayMinutes(rec);
  if (fixed === rec.assignmentDelayMinutes) return rec;
  return { ...rec, assignmentDelayMinutes: fixed };
}

/**
 * Normalize a list of report records in place of trusting the stored delay
 * value. Rebuilds the array only when at least one value actually changes.
 */
export function normalizeReportRecords(list: ReportRecord[]): ReportRecord[] {
  let changed = false;
  const result = list.map((rec) => {
    if (!rec || typeof rec !== 'object') return rec;
    const normalized = normalizeReportRecord(rec);
    if (normalized !== rec) changed = true;
    return normalized;
  });
  return changed ? result : list;
}

export function extractMonthYear(dateStr: string): string {
  const dt = parseDateDDMMYYYY(dateStr);
  if (!dt) return '';
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = String(dt.getFullYear());
  return `${mm}-${yyyy}`;
}

/**
 * Canonical month key YYYY-MM from any stored month/date shape:
 * reports carry monthYear as MM-YYYY, templates as YYYY-MM, and dates
 * as DD-MM-YYYY or YYYY-MM-DD. All month comparisons must go through
 * this so the two conventions never silently miss each other
 * (audit 2.0.77). Returns '' when unparseable.
 */
export function normalizeMonthKey(value?: string | null): string {
  const clean = normalizeArabicDigits(String(value || '')).trim();
  if (!clean) return '';
  let m = /^(\d{4})[-\/.](\d{1,2})(?:[-\/.]\d{1,2})?$/.exec(clean);
  if (m) {
    const mm = Number(m[2]);
    return mm >= 1 && mm <= 12 ? `${m[1]}-${String(mm).padStart(2, '0')}` : '';
  }
  m = /^(\d{1,2})[-\/.](\d{4})$/.exec(clean);
  if (m) {
    const mm = Number(m[1]);
    return mm >= 1 && mm <= 12 ? `${m[2]}-${String(mm).padStart(2, '0')}` : '';
  }
  const dt = parseReportDateFlexible(clean);
  if (!dt) return '';
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

/** Month key of a record: its monthYear (either convention), else its dates. */
export function recordMonthKey(
  rec: Pick<ReportRecord, 'monthYear' | 'operationDate' | 'assignmentDate'>
): string {
  return (
    normalizeMonthKey(rec.monthYear) ||
    normalizeMonthKey(rec.operationDate) ||
    normalizeMonthKey(rec.assignmentDate)
  );
}

export function sameMonthKey(a?: string | null, b?: string | null): boolean {
  const ka = normalizeMonthKey(a);
  return Boolean(ka) && ka === normalizeMonthKey(b);
}

/** True when the report carries at least one calendar-valid date. */
export function hasValidReportDate(
  rec: Pick<ReportRecord, 'operationDate' | 'assignmentDate'>
): boolean {
  return Boolean(
    parseReportDateFlexible(rec.operationDate) ||
      parseReportDateFlexible(rec.assignmentDate)
  );
}

/**
 * SLA classification (audit 2.0.77), one rule everywhere:
 * - delayed: delay exceeds the threshold;
 * - on time: a calendar-valid date AND delay within threshold — an
 *   undated report is never counted «ضمن المدة»;
 * - otherwise unknown (undated, delay within threshold).
 * Negative delays classify as on time; averages clamp them to 0 via
 * clampDelayForAverage.
 */
export function classifyReportDelay(
  rec: Pick<ReportRecord, 'operationDate' | 'assignmentDate' | 'assignmentDelayMinutes'>,
  thresholdMinutes: number
): 'onTime' | 'delayed' | 'unknown' {
  const delay = Number(rec.assignmentDelayMinutes) || 0;
  if (delay > thresholdMinutes) return 'delayed';
  return hasValidReportDate(rec) ? 'onTime' : 'unknown';
}

export function clampDelayForAverage(delay: unknown): number {
  const n = Number(delay);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

/** Compliance rate; null (shown «—») when there are no reports at all. */
export function complianceRate(onTimeCount: number, total: number): number | null {
  return total > 0 ? Math.round((onTimeCount / total) * 100) : null;
}

export function sortMonthYearsDesc(months: string[]): string[] {
  return [...months].sort((a, b) =>
    normalizeMonthKey(b).localeCompare(normalizeMonthKey(a)) || b.localeCompare(a)
  );
}

export function sortMonthYearsAsc(months: string[]): string[] {
  return [...months].sort((a, b) =>
    normalizeMonthKey(a).localeCompare(normalizeMonthKey(b)) || a.localeCompare(b)
  );
}

export function normalizeArabicDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
}

const SHEET_MONTH_ALIASES: Array<{ month: number; names: string[] }> = [
  { month: 1, names: ['يناير', 'كانون الثاني', 'january', 'jan'] },
  { month: 2, names: ['فبراير', 'شباط', 'february', 'feb'] },
  { month: 3, names: ['مارس', 'اذار', 'آذار', 'march', 'mar'] },
  { month: 4, names: ['ابريل', 'أبريل', 'نيسان', 'april', 'apr'] },
  { month: 5, names: ['مايو', 'ايار', 'أيار', 'may'] },
  { month: 6, names: ['يونيو', 'يونيه', 'حزيران', 'june', 'jun'] },
  { month: 7, names: ['يوليو', 'يوليه', 'تموز', 'july', 'jul'] },
  { month: 8, names: ['اغسطس', 'أغسطس', 'اب', 'آب', 'august', 'aug'] },
  { month: 9, names: ['سبتمبر', 'ايلول', 'أيلول', 'september', 'sep', 'sept'] },
  { month: 10, names: ['اكتوبر', 'أكتوبر', 'تشرين الاول', 'تشرين الأول', 'october', 'oct'] },
  { month: 11, names: ['نوفمبر', 'تشرين الثاني', 'november', 'nov'] },
  { month: 12, names: ['ديسمبر', 'كانون الاول', 'كانون الأول', 'december', 'dec'] },
];

export function parseMonthYearFromSheetName(
  sheetName: string,
  fallbackYear: number = new Date().getFullYear()
): string {
  const normalized = normalizeArabicDigits(sheetName || '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .trim();
  if (!normalized) return '';

  // 1) MM-YYYY, MM/YYYY, MM_YYYY, MM.YYYY
  const mmyyyy = /(?:^|[^\d])(0?[1-9]|1[0-2])\s*[-/_. ]\s*((?:19|20)\d{2})(?:$|[^\d])/.exec(
    normalized
  );
  if (mmyyyy) {
    return `${String(Number(mmyyyy[1])).padStart(2, '0')}-${mmyyyy[2]}`;
  }

  // 2) YYYY-MM, YYYY/MM, YYYY_MM
  const yyyymm = /(?:^|[^\d])((?:19|20)\d{2})\s*[-/_. ]\s*(0?[1-9]|1[0-2])(?:$|[^\d])/.exec(
    normalized
  );
  if (yyyymm) {
    return `${String(Number(yyyymm[2])).padStart(2, '0')}-${yyyymm[1]}`;
  }

  // Extract explicit 4-digit or 2-digit year if present anywhere
  const explicitYear4 = /\b((?:19|20)\d{2})\b/.exec(normalized);
  const resolvedYear = explicitYear4 ? Number(explicitYear4[1]) : fallbackYear;

  // 3) Arabic or English month names
  const lower = normalized.toLowerCase();
  for (const entry of SHEET_MONTH_ALIASES) {
    for (const alias of entry.names) {
      const normAlias = alias.replace(/[أإآ]/g, 'ا').toLowerCase();
      if (lower.includes(normAlias)) {
        return `${String(entry.month).padStart(2, '0')}-${resolvedYear}`;
      }
    }
  }

  // 4) MM-YY or MM/YY (e.g. 11-26)
  const mmyy = /(?:^|[^\d])(0?[1-9]|1[0-2])\s*[-/_.]\s*(\d{2})(?:$|[^\d])/.exec(
    normalized
  );
  if (mmyy) {
    return `${String(Number(mmyy[1])).padStart(2, '0')}-20${mmyy[2]}`;
  }

  // 5) "شهر 11", "بلاغات شهر 5", "صفحة 1", "ورقة 2", "شيت 3", or standalone "11" / "01"
  const shahrNum =
    /(?:^|\s)(?:(?:بلاغات|تقرير|بيان|سجل|كشف)\s+)?(?:شهر|صفح[ةه]|ورق[ةه]|شيت|ملف|month|sheet|page)?\s*(0?[1-9]|1[0-2])(?:\s*[-/_ ]\s*((?:19|20)\d{2}))?\s*$/i.exec(
      normalized
    );
  if (shahrNum) {
    const yearFromMatch = shahrNum[2] ? Number(shahrNum[2]) : resolvedYear;
    return `${String(Number(shahrNum[1])).padStart(2, '0')}-${yearFromMatch}`;
  }

  return '';
}

export function formatArabicMonthLabel(monthYear: string): string {
  const key = normalizeMonthKey(monthYear);
  if (!key) return monthYear;
  const monthName = ARABIC_MONTH_NAMES[Number(key.slice(5, 7)) - 1];
  return monthName ? `${monthName} ${key.slice(0, 4)}` : monthYear;
}

export function getDelayReasonRequirement(
  draft: Pick<
    ReportDraft,
    | 'operationDate'
    | 'operationStartTime'
    | 'assignmentDate'
    | 'assignmentTime'
    | 'assignmentIssue'
  >,
  thresholdMinutes: number = 15
): { required: boolean; delayMinutes: number | null; threshold: number } {
  const effectiveThreshold = thresholdMinutes > 0 ? thresholdMinutes : 15;
  const delayMinutes = calculateAssignmentMinutes(
    draft.operationDate,
    draft.operationStartTime,
    draft.assignmentDate,
    draft.assignmentTime
  );
  const required =
    delayMinutes !== null &&
    delayMinutes > effectiveThreshold &&
    !draft.assignmentIssue.trim();
  return { required, delayMinutes, threshold: effectiveThreshold };
}

export function validateReportDraft(
  draft: ReportDraft,
  options?: {
    requireDelayReason?: boolean;
    maxDelayThreshold?: number;
    flexibleWorkOrder?: boolean;
    columnTitles?: Record<string, string>;
  }
): string[] {
  const errors: string[] = [];
  const titles = options?.columnTitles || {};
  const contractorTitle = titles['المقاول'] || 'المقاول';
  const reportTypeTitle = titles['نوع البلاغ'] || 'نوع البلاغ';
  const locationTitle = titles['الموقع'] || 'الموقع';
  const workOrderTitle = titles['أمر العمل \\ العملية'] || 'أمر العمل \\ العملية';

  if (!draft.contractor.trim()) {
    errors.push(`يرجى إدخال ${contractorTitle}.`);
  }
  if (!draft.reportType.trim()) {
    errors.push(`يرجى اختيار أو كتابة ${reportTypeTitle}.`);
  }
  if (!draft.location.trim()) {
    errors.push(`يرجى إدخال ${locationTitle}.`);
  }

  const wo = draft.workOrder.trim();
  if (!wo) {
    errors.push(`يرجى إدخال رقم ${workOrderTitle}.`);
  } else if (!options?.flexibleWorkOrder) {
    if (!/^\d+$/.test(wo)) {
      errors.push('رقم أمر العمل \\ العملية يجب أن يحتوي على أرقام فقط.');
    } else if (wo.length !== 14) {
      errors.push(`رقم أمر العمل \\ العملية يجب أن يتكون من 14 خانة (الحالي: ${wo.length}).`);
    }
  }

  if (!parseDateDDMMYYYY(draft.operationDate)) {
    errors.push('صيغة تاريخ العملية يجب أن تكون DD-MM-YYYY.');
  }
  if (!parseTimeHHMM(draft.operationStartTime)) {
    errors.push('صيغة وقت بدء العملية يجب أن تكون 24 ساعة HH:MM.');
  }
  if (draft.whatsappReceivedTime.trim() && !parseTimeHHMM(draft.whatsappReceivedTime)) {
    errors.push('صيغة وقت الاستلام بالواتساب يجب أن تكون 24 ساعة HH:MM.');
  }
  if (!parseDateDDMMYYYY(draft.assignmentDate)) {
    errors.push('صيغة تاريخ الإسناد يجب أن تكون DD-MM-YYYY.');
  }
  if (!parseTimeHHMM(draft.assignmentTime)) {
    errors.push('صيغة وقت إسناد العملية يجب أن تكون 24 ساعة HH:MM.');
  }

  if (options?.requireDelayReason) {
    const req = getDelayReasonRequirement(
      draft,
      options.maxDelayThreshold ?? 15
    );
    if (req.required && req.delayMinutes !== null) {
      errors.push(
        `مدة التسجيل & للإسناد (${req.delayMinutes} دقيقة) تجاوزت ${req.threshold} دقيقة — يجب توضيح سبب التأخير (${titles['مشكلة الإسناد'] || 'مشكلة الإسناد'}).`
      );
    }
  }

  return errors;
}

export function findDuplicateWorkOrder(
  workOrder: string,
  existingReports: ReportRecord[],
  excludeReportId?: string | null
): ReportRecord | undefined {
  const clean = normalizeArabicDigits(workOrder || '').trim();
  if (!clean) return undefined;
  return existingReports.find(
    (rec) => rec.id !== excludeReportId && rec.workOrder.trim() === clean
  );
}

export type DelayStatusFilter = 'all' | 'exceeded' | 'on_time';

export interface ReportFilterOptions {
  contractor?: string;
  contractors?: string[];
  reportType?: string;
  delayStatus?: DelayStatusFilter;
  maxDelayThreshold?: number;
  minDelayMinutes?: number | null;
  maxDelayMinutes?: number | null;
  dateFrom?: string;
  dateTo?: string;
}

function parseFlexibleDateBoundaryMs(raw?: string, endOfDay: boolean = false): number | null {
  const clean = (raw || '').trim();
  if (!clean) return null;

  let dt: Date | null = null;
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(clean);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]) - 1;
    const day = Number(isoMatch[3]);
    const candidate = new Date(year, month, day);
    if (
      candidate.getFullYear() === year &&
      candidate.getMonth() === month &&
      candidate.getDate() === day
    ) {
      dt = candidate;
    }
  } else {
    dt = parseDateDDMMYYYY(clean);
  }

  if (!dt) return null;
  if (endOfDay) {
    dt.setHours(23, 59, 59, 999);
  } else {
    dt.setHours(0, 0, 0, 0);
  }
  return dt.getTime();
}

export function matchesReportAttributes(
  rec: ReportRecord,
  options?: ReportFilterOptions
): boolean {
  if (!options) return true;

  // Multi-select contractors support with backward-compatible single contractor fallback
  if (Array.isArray(options.contractors) && options.contractors.length > 0) {
    const activeContractors = options.contractors
      .map((c) => c.trim())
      .filter((c) => c && c !== 'ALL');
    if (activeContractors.length > 0) {
      const recContractor = rec.contractor.trim().toLowerCase();
      const matchesAny = activeContractors.some(
        (c) => c.toLowerCase() === recContractor
      );
      if (!matchesAny) return false;
    }
  } else {
    const contractor = (options.contractor || '').trim();
    if (contractor && contractor !== 'ALL' && rec.contractor.trim() !== contractor) {
      return false;
    }
  }

  const reportType = (options.reportType || '').trim();
  if (reportType && reportType !== 'ALL' && rec.reportType.trim() !== reportType) {
    return false;
  }

  // Advanced delay range slider evaluation (min and max minutes)
  const delay = Number(rec.assignmentDelayMinutes) || 0;
  if (typeof options.minDelayMinutes === 'number' && !Number.isNaN(options.minDelayMinutes)) {
    if (delay < options.minDelayMinutes) return false;
  }
  if (typeof options.maxDelayMinutes === 'number' && !Number.isNaN(options.maxDelayMinutes)) {
    if (delay > options.maxDelayMinutes) return false;
  }

  const delayStatus = options.delayStatus || 'all';
  if (delayStatus !== 'all') {
    const threshold =
      typeof options.maxDelayThreshold === 'number' && options.maxDelayThreshold > 0
        ? options.maxDelayThreshold
        : 15;
    const cls = classifyReportDelay(rec, threshold);
    if (delayStatus === 'exceeded' && cls !== 'delayed') return false;
    if (delayStatus === 'on_time' && cls !== 'onTime') return false;
  }
  const fromMs = parseFlexibleDateBoundaryMs(options.dateFrom, false);
  const toMs = parseFlexibleDateBoundaryMs(options.dateTo, true);
  if (fromMs !== null || toMs !== null) {
    const recDate = parseReportDateFlexible(rec.operationDate) || (rec.createdAt ? new Date(rec.createdAt) : null);
    if (!recDate || Number.isNaN(recDate.getTime())) {
      return false;
    }
    const recDayMs = new Date(
      recDate.getFullYear(),
      recDate.getMonth(),
      recDate.getDate(),
      12,
      0,
      0,
      0
    ).getTime();
    if (fromMs !== null && recDayMs < fromMs) return false;
    if (toMs !== null && recDayMs > toMs) return false;
  }
  return true;
}

export function filterReports(
  reports: ReportRecord[],
  monthYear: string,
  searchQuery: string,
  options?: ReportFilterOptions
): ReportRecord[] {
  const q = normalizeArabicDigits(searchQuery).trim().toLowerCase();
  const isAllMonths = !monthYear || monthYear === 'ALL';
  return reports.filter((rec) => {
    if (!isAllMonths && recordMonthKey(rec) !== normalizeMonthKey(monthYear)) return false;
    if (!matchesReportAttributes(rec, options)) return false;
    if (!q) return true;
    const baseFields: Array<string | number | undefined> = [
      rec.workOrder,
      rec.location,
      rec.contractor,
      rec.reportType,
      rec.operationDate,
      rec.operationStartTime,
      rec.whatsappReceivedTime,
      rec.assignmentDate,
      rec.assignmentTime,
      rec.reportIssue,
      rec.assignmentIssue,
      rec.monthYear,
      rec.assignmentDelayMinutes,
      rec.operatorName,
      rec.operatorPhone,
      rec.updatedByName,
      rec.updatedByPhone,
      rec.beforeImageName,
      rec.afterImageName,
    ];
    for (const rawVal of baseFields) {
      if (rawVal === undefined || rawVal === null) continue;
      const normalized = normalizeArabicDigits(String(rawVal)).toLowerCase();
      if (normalized.includes(q)) return true;
    }
    if (rec.customValues) {
      for (const val of Object.values(rec.customValues)) {
        if (typeof val !== 'string' && typeof val !== 'number') continue;
        const s = String(val);
        if (!s || s.startsWith('data:image/')) continue;
        if (normalizeArabicDigits(s).toLowerCase().includes(q)) return true;
      }
    }
    return false;
  });
}

export function groupReportsByMonth(
  reports: ReportRecord[]
): Record<string, ReportRecord[]> {
  const grouped: Record<string, ReportRecord[]> = {};
  for (const r of reports) {
    const key = normalizeMonthKey(recordMonthKey(r));
    const label = key ? `${key.slice(5, 7)}-${key.slice(0, 4)}` : r.monthYear || 'غير محدد';
    if (!grouped[label]) grouped[label] = [];
    grouped[label].push(r);
  }
  const sortedKeys = sortMonthYearsAsc(Object.keys(grouped));
  const ordered: Record<string, ReportRecord[]> = {};
  for (const k of sortedKeys) {
    ordered[k] = sortReportsByAssignmentDateAsc(grouped[k]);
  }
  return ordered;
}

export type ExportGroupingMode =
  | 'selected_month'
  | 'all_by_month'
  | 'by_week'
  | 'by_year'
  | 'all_single_sheet';

export function getWeekKeyAndLabel(dateStr: string): {
  sortKey: string;
  sheetName: string;
} {
  const dt = parseReportDateFlexible(dateStr);
  if (!dt) {
    return { sortKey: '9999-99-99', sheetName: 'غير محدد' };
  }
  const weekStart = new Date(
    dt.getFullYear(),
    dt.getMonth(),
    dt.getDate() - dt.getDay()
  );
  const weekEnd = new Date(
    weekStart.getFullYear(),
    weekStart.getMonth(),
    weekStart.getDate() + 6
  );
  const sY = weekStart.getFullYear();
  const sM = String(weekStart.getMonth() + 1).padStart(2, '0');
  const sD = String(weekStart.getDate()).padStart(2, '0');
  const eY = weekEnd.getFullYear();
  const eM = String(weekEnd.getMonth() + 1).padStart(2, '0');
  const eD = String(weekEnd.getDate()).padStart(2, '0');
  return {
    sortKey: `${sY}-${sM}-${sD}`,
    sheetName: `أسبوع ${sD}-${sM} إلى ${eD}-${eM}-${eY}`.slice(0, 31),
  };
}

export function groupReportsByExportMode(
  reports: ReportRecord[],
  mode: ExportGroupingMode,
  selectedMonth?: string
): Array<{ sheetName: string; rows: ReportRecord[] }> {
  if (mode === 'selected_month') {
    const rows = selectedMonth
      ? reports.filter((r) => recordMonthKey(r) === normalizeMonthKey(selectedMonth))
      : reports;
    return [
      {
        sheetName: (selectedMonth || 'البلاغات').slice(0, 31),
        rows: sortReportsByAssignmentDateAsc(rows),
      },
    ];
  }

  if (mode === 'all_by_month') {
    const grouped = groupReportsByMonth(reports);
    const entries = Object.entries(grouped).map(([sheetName, rows]) => ({
      sheetName: sheetName.slice(0, 31),
      rows,
    }));
    return entries.length > 0 ? entries : [{ sheetName: 'البلاغات', rows: [] }];
  }

  if (mode === 'by_week') {
    const buckets = new Map<string, { sheetName: string; rows: ReportRecord[] }>();
    for (const r of reports) {
      const { sortKey, sheetName } = getWeekKeyAndLabel(r.assignmentDate || r.operationDate);
      if (!buckets.has(sortKey)) {
        buckets.set(sortKey, { sheetName, rows: [] });
      }
      buckets.get(sortKey)!.rows.push(r);
    }
    const sorted = Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, val]) => ({ ...val, rows: sortReportsByAssignmentDateAsc(val.rows) }));
    return sorted.length > 0 ? sorted : [{ sheetName: 'أسبوع', rows: [] }];
  }

  if (mode === 'by_year') {
    const buckets = new Map<string, ReportRecord[]>();
    for (const r of reports) {
      const dt =
        parseReportDateFlexible(r.assignmentDate) ||
        parseReportDateFlexible(r.operationDate);
      const yr = dt
        ? String(dt.getFullYear())
        : normalizeMonthKey(r.monthYear).slice(0, 4) || 'غير محدد';
      if (!buckets.has(yr)) buckets.set(yr, []);
      buckets.get(yr)!.push(r);
    }
    const sorted = Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([sheetName, rows]) => ({
        sheetName: sheetName.slice(0, 31),
        rows: sortReportsByAssignmentDateAsc(rows),
      }));
    return sorted.length > 0 ? sorted : [{ sheetName: 'البلاغات', rows: [] }];
  }

  // all_single_sheet
  const sortedRows = sortReportsByAssignmentDateAsc(reports);
  return [{ sheetName: 'جميع البلاغات', rows: sortedRows }];
}

export type CompletionStatusLabel =
  | 'مكتمل التوثيق (قبل وبعد)'
  | 'توثيق جزئي (صورة واحدة)'
  | 'لا يوجد صوره';

export function getReportCompletionStatus(
  rec: ReportRecord
): CompletionStatusLabel {
  const hasBefore = Boolean(rec.beforeImageDataUrl);
  const hasAfter = Boolean(rec.afterImageDataUrl);
  if (hasBefore && hasAfter) return 'مكتمل التوثيق (قبل وبعد)';
  if (hasBefore || hasAfter) return 'توثيق جزئي (صورة واحدة)';
  return 'لا يوجد صوره';
}

export interface PaginatedReportsResult {
  visibleReports: ReportRecord[];
  totalCount: number;
  remainingCount: number;
  hasMore: boolean;
}

export function paginateReportsMostRecent(
  reports: ReportRecord[],
  limit: number = 5
): PaginatedReportsResult {
  const safeLimit = Math.max(1, Math.floor(limit || 5));
  const ordered = [...reports].reverse();
  const visibleReports = ordered.slice(0, safeLimit);
  const totalCount = ordered.length;
  const remainingCount = Math.max(0, totalCount - visibleReports.length);
  return {
    visibleReports,
    totalCount,
    remainingCount,
    hasMore: remainingCount > 0,
  };
}

export interface MonthlyChartPayload {
  data: Array<Record<string, string | number>>;
  reportTypes: string[];
}

export function buildMonthlyReportTypeChartData(
  reports: ReportRecord[]
): MonthlyChartPayload {
  const grouped = groupReportsByMonth(reports);
  const typeSet = new Set<string>();
  for (const r of reports) {
    if (r.reportType.trim()) {
      typeSet.add(r.reportType.trim());
    }
  }
  const reportTypes = Array.from(typeSet);

  const data = Object.entries(grouped).map(([monthYear, items]) => {
    const row: Record<string, string | number> = {
      monthYear,
      total: items.length,
    };
    for (const t of reportTypes) {
      row[t] = 0;
    }
    for (const item of items) {
      const key = item.reportType.trim();
      if (key) {
        row[key] = Number(row[key] || 0) + 1;
      }
    }
    return row;
  });

  return { data, reportTypes };
}

export interface SummaryBreakdownItem {
  label: string;
  count: number;
  percentage: number;
}

export function buildSummaryBreakdown(
  reports: ReportRecord[],
  groupBy: 'status' | 'contractor',
  monthFilter: string = ''
): SummaryBreakdownItem[] {
  const scoped = monthFilter
    ? reports.filter((r) => recordMonthKey(r) === normalizeMonthKey(monthFilter))
    : reports;

  if (scoped.length === 0) return [];

  const counts = new Map<string, number>();
  for (const r of scoped) {
    const key =
      groupBy === 'status'
        ? getReportCompletionStatus(r)
        : r.contractor.trim() || 'غير محدد';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .map(([label, count]) => ({
      label,
      count,
      percentage: Math.round((count / scoped.length) * 100),
    }))
    .sort((a, b) => b.count - a.count);
}

export interface ContractorPerformanceItem {
  contractor: string;
  totalReports: number;
  onTimeCount: number;
  delayedCount: number;
  /** Undated reports: never counted on time (audit 2.0.77). */
  unknownCount: number;
  onTimeRate: number | null;
  avgDelayMinutes: number;
  documentedCount: number;
  documentationRate: number;
}

export function buildContractorPerformanceComparison(
  reports: ReportRecord[],
  maxDelayThreshold: number = 15,
  monthFilter: string = ''
): ContractorPerformanceItem[] {
  const threshold = maxDelayThreshold > 0 ? maxDelayThreshold : 15;
  const scoped = monthFilter
    ? reports.filter((r) => recordMonthKey(r) === normalizeMonthKey(monthFilter))
    : reports;

  if (scoped.length === 0) return [];

  const buckets = new Map<string, ReportRecord[]>();
  for (const r of scoped) {
    const key = (r.contractor || '').trim() || 'غير محدد';
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push(r);
  }

  return Array.from(buckets.entries())
    .map(([contractor, items]) => {
      const totalReports = items.length;
      let onTimeCount = 0;
      let delayedCount = 0;
      let unknownCount = 0;
      let delaySum = 0;
      let documentedCount = 0;

      for (const item of items) {
        delaySum += clampDelayForAverage(item.assignmentDelayMinutes);
        const cls = classifyReportDelay(item, threshold);
        if (cls === 'delayed') delayedCount += 1;
        else if (cls === 'onTime') onTimeCount += 1;
        else unknownCount += 1;
        if (item.beforeImageDataUrl && item.afterImageDataUrl) {
          documentedCount += 1;
        }
      }

      return {
        contractor,
        totalReports,
        onTimeCount,
        delayedCount,
        unknownCount,
        onTimeRate: complianceRate(onTimeCount, totalReports),
        avgDelayMinutes: Math.round(delaySum / totalReports),
        documentedCount,
        documentationRate: Math.round((documentedCount / totalReports) * 100),
      };
    })
    .sort((a, b) => {
      if (b.totalReports !== a.totalReports) return b.totalReports - a.totalReports;
      return (b.onTimeRate ?? -1) - (a.onTimeRate ?? -1);
    });
}

export interface ContractorAssignmentTimingItem {
  contractor: string;
  totalReports: number;
  onTimeCount: number;
  delayedCount: number;
  unknownCount?: number;
  onTimeRate: number | null;
  avgDelayMinutes: number;
  minDelayMinutes: number;
  maxDelayMinutes: number;
  isOverThreshold: boolean;
}

export interface ContractorAssignmentIntelligenceItem extends ContractorAssignmentTimingItem {
  successRate: number | null;
  intelligenceRating: 'excellent' | 'very_good' | 'moderate' | 'critical';
  ratingLabel: string;
  smartInsight: string;
}

export interface AssignmentIntelligenceSummary {
  overallSuccessRate: number | null;
  totalCompletedReports: number;
  totalOnTime: number;
  totalDelayed: number;
  bestContractor?: ContractorAssignmentIntelligenceItem;
  needsAttentionContractor?: ContractorAssignmentIntelligenceItem;
  contractors: ContractorAssignmentIntelligenceItem[];
}

export function buildAssignmentIntelligenceSummary(
  timingItems: ContractorAssignmentTimingItem[]
): AssignmentIntelligenceSummary {
  if (timingItems.length === 0) {
    return {
      overallSuccessRate: null,
      totalCompletedReports: 0,
      totalOnTime: 0,
      totalDelayed: 0,
      contractors: [],
    };
  }

  let totalReports = 0;
  let totalOnTime = 0;
  let totalDelayed = 0;

  const contractors: ContractorAssignmentIntelligenceItem[] = timingItems.map((item) => {
    totalReports += item.totalReports;
    totalOnTime += item.onTimeCount;
    totalDelayed += item.delayedCount;

    const successRate = item.totalReports > 0 ? item.onTimeRate : null;
    let intelligenceRating: 'excellent' | 'very_good' | 'moderate' | 'critical' = 'excellent';
    let ratingLabel = 'ممتاز (كفاءة عالية)';
    let smartInsight = 'أداء قياسي وإسناد منضبط في الوقت المحدد.';

    if (successRate === null) {
      intelligenceRating = 'critical';
      ratingLabel = 'لا بيانات كافية';
      smartInsight = 'لا توجد بلاغات مؤرخة لحساب نسبة الالتزام.';
    } else if (successRate >= 90) {
      intelligenceRating = 'excellent';
      ratingLabel = 'ممتاز (كفاءة عالية)';
      smartInsight = 'التزام ممتاز، إسناد قياسي في الوقت المحدد بدون تأخير.';
    } else if (successRate >= 75) {
      intelligenceRating = 'very_good';
      ratingLabel = 'جيد جداً (ضمن المعدل)';
      smartInsight = 'أداء مستقر ومقبول مع حالات تأخير طفيفة.';
    } else if (successRate >= 50) {
      intelligenceRating = 'moderate';
      ratingLabel = 'متوسط (بحاجة لمتابعة)';
      smartInsight = 'نسبة التأخير مرتفعة وتقترب من النصف، يتطلب تحسين سرعة الاستجابة.';
    } else {
      intelligenceRating = 'critical';
      ratingLabel = 'حرج (تأخير متكرر)';
      smartInsight = 'تأخير متكرر في أغلب البلاغات، يحتاج مراجعة فورية لطاقم المقاول.';
    }

    return {
      ...item,
      successRate,
      intelligenceRating,
      ratingLabel,
      smartInsight,
    };
  });

  const overallSuccessRate = complianceRate(totalOnTime, totalReports);

  const sortedByBest = [...contractors].sort((a, b) => {
    if (b.successRate !== a.successRate) return (b.successRate ?? -1) - (a.successRate ?? -1);
    return b.totalReports - a.totalReports;
  });

  const sortedByWorst = [...contractors].sort((a, b) => {
    if (a.successRate !== b.successRate) return (a.successRate ?? -1) - (b.successRate ?? -1);
    return b.delayedCount - a.delayedCount;
  });

  return {
    overallSuccessRate,
    totalCompletedReports: totalReports,
    totalOnTime,
    totalDelayed,
    bestContractor: sortedByBest[0],
    needsAttentionContractor: (sortedByWorst[0]?.successRate ?? 100) < 80 ? sortedByWorst[0] : undefined,
    contractors,
  };
}

export function buildContractorAvgAssignmentByMonth(
  reports: ReportRecord[],
  selectedMonth: string,
  maxDelayThreshold: number = 15
): ContractorAssignmentTimingItem[] {
  const threshold = maxDelayThreshold > 0 ? maxDelayThreshold : 15;
  const targetMonth = (selectedMonth || '').trim();
  const scoped =
    targetMonth && targetMonth !== 'ALL'
      ? reports.filter((r) => recordMonthKey(r) === normalizeMonthKey(targetMonth))
      : reports;

  if (scoped.length === 0) return [];

  const buckets = new Map<string, ReportRecord[]>();
  for (const r of scoped) {
    const key = (r.contractor || '').trim() || 'غير محدد';
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push(r);
  }

  return Array.from(buckets.entries())
    .map(([contractor, items]) => {
      const totalReports = items.length;
      let onTimeCount = 0;
      let delayedCount = 0;
      let unknownCount = 0;
      let delaySum = 0;
      let minDelayMinutes = Infinity;
      let maxDelayMinutes = -Infinity;

      for (const item of items) {
        const delay = Math.max(0, Number(item.assignmentDelayMinutes) || 0);
        delaySum += delay;
        if (delay < minDelayMinutes) minDelayMinutes = delay;
        if (delay > maxDelayMinutes) maxDelayMinutes = delay;
        const cls = classifyReportDelay(item, threshold);
        if (cls === 'delayed') delayedCount += 1;
        else if (cls === 'onTime') onTimeCount += 1;
        else unknownCount += 1;
      }

      const avgDelayMinutes = Math.round((delaySum / totalReports) * 10) / 10;

      return {
        contractor,
        totalReports,
        onTimeCount,
        delayedCount,
        unknownCount,
        onTimeRate: complianceRate(onTimeCount, totalReports),
        avgDelayMinutes,
        minDelayMinutes: Number.isFinite(minDelayMinutes) ? minDelayMinutes : 0,
        maxDelayMinutes: Number.isFinite(maxDelayMinutes) ? maxDelayMinutes : 0,
        isOverThreshold: avgDelayMinutes > threshold,
      };
    })
    .sort((a, b) => {
      if (b.avgDelayMinutes !== a.avgDelayMinutes) {
        return b.avgDelayMinutes - a.avgDelayMinutes;
      }
      return b.totalReports - a.totalReports;
    });
}

const ASSIGNMENT_ISSUE_ALIAS_NORMS = new Set([
  'مشكله الاسناد',
  'سبب تاخير الاسناد',
  'سبب التاخير',
  'تاخير الاسناد',
  'مبرر التاخير',
  'assignment issue',
  'delay reason',
]);

function normalizeAliasLabel(raw: string): string {
  return normalizeArabicDigits(raw || '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[*:\\/|،,;؛\-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Returns true if a header/column name refers to the built-in
 * `مشكلة الإسناد` column (including its default display title `سبب تأخير الإسناد`).
 */
export function isAssignmentIssueAlias(rawName: string): boolean {
  const norm = normalizeAliasLabel(rawName);
  if (!norm) return false;
  if (ASSIGNMENT_ISSUE_ALIAS_NORMS.has(norm)) return true;
  if (
    !norm.includes('تاريخ') &&
    !norm.includes('وقت') &&
    norm.includes('اسناد') &&
    (norm.includes('مشكله') || norm.includes('سبب') || norm.includes('تاخير') || norm.includes('مبرر')) &&
    !norm.includes('تسجيل')
  ) {
    return true;
  }
  return false;
}

/**
 * Losslessly merge any duplicate custom column whose name duplicates the
 * built-in `مشكلة الإسناد` / `سبب تأخير الإسناد` field back into
 * `rec.assignmentIssue` and remove the duplicate custom column definition.
 * Returns identical references with `changed: false` when nothing needs cleanup.
 */
export function dedupeAssignmentIssueCustomColumns(
  reports: ReportRecord[],
  customColumns: CustomColumn[]
): {
  reports: ReportRecord[];
  customColumns: CustomColumn[];
  removedIds: string[];
  changed: boolean;
} {
  if (!Array.isArray(customColumns) || customColumns.length === 0) {
    return { reports, customColumns, removedIds: [], changed: false };
  }
  const dupCols = customColumns.filter((c) => c && isAssignmentIssueAlias(c.name));
  if (dupCols.length === 0) {
    return { reports, customColumns, removedIds: [], changed: false };
  }
  const dupIds = new Set(dupCols.map((c) => c.id));
  const dupKeys = new Set<string>();
  for (const c of dupCols) {
    dupKeys.add(c.id);
    dupKeys.add(c.name);
  }
  const nextCustomColumns = customColumns.filter((c) => !dupIds.has(c.id));

  let reportsChanged = false;
  const nextReports = reports.map((rec) => {
    const cv = rec.customValues;
    if (!cv || typeof cv !== 'object') return rec;
    let recChanged = false;
    let nextIssue = (rec.assignmentIssue || '').trim();
    let nextCv: Record<string, string> | null = null;

    for (const key of Object.keys(cv)) {
      if (!dupKeys.has(key)) continue;
      const val = String(cv[key] ?? '').trim();
      if (val && !nextIssue) {
        nextIssue = val;
      }
      if (!nextCv) nextCv = { ...cv };
      delete nextCv[key];
      recChanged = true;
    }

    if (!recChanged) return rec;
    reportsChanged = true;
    return {
      ...rec,
      assignmentIssue: nextIssue,
      customValues: nextCv || cv,
    };
  });

  return {
    reports: reportsChanged ? nextReports : reports,
    customColumns: nextCustomColumns,
    removedIds: Array.from(dupIds),
    changed: true,
  };
}

export function createCustomColumn(
  rawName: string,
  existing: CustomColumn[],
  rawType: CustomColumnType = 'text'
): { column?: CustomColumn; error?: string } {
  const name = rawName.trim();
  if (!name) {
    return { error: 'يرجى كتابة اسم العمود المخصص.' };
  }
  if (
    isAssignmentIssueAlias(name) ||
    existing.some((c) => c.name.trim().toLowerCase() === name.toLowerCase()) ||
    EXCEL_COLUMNS.some((base) => base.toLowerCase() === name.toLowerCase())
  ) {
    return { error: 'يوجد عمود بنفس هذا الاسم بالفعل.' };
  }
  const id = `col-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return { column: { id, name, type: normalizeCustomColumnType(rawType) } };
}

export function renameCustomColumn(
  columnId: string,
  rawName: string,
  existing: CustomColumn[]
): { columns: CustomColumn[]; error?: string } {
  const name = rawName.trim();
  if (!name) {
    return { columns: existing, error: 'لا يمكن ترك اسم العمود فارغاً.' };
  }
  if (
    isAssignmentIssueAlias(name) ||
    existing.some(
      (c) => c.id !== columnId && c.name.trim().toLowerCase() === name.toLowerCase()
    ) ||
    EXCEL_COLUMNS.some((base) => base.toLowerCase() === name.toLowerCase())
  ) {
    return { columns: existing, error: 'يوجد عمود آخر بنفس هذا الاسم.' };
  }
  return {
    columns: existing.map((c) => (c.id === columnId ? { ...c, name } : c)),
  };
}

export function updateCustomColumnType(
  columnId: string,
  rawType: CustomColumnType,
  existing: CustomColumn[]
): CustomColumn[] {
  const nextType = normalizeCustomColumnType(rawType);
  return existing.map((c) =>
    c.id === columnId ? { ...c, type: nextType } : c
  );
}

export function removeCustomColumn(
  columnId: string,
  existing: CustomColumn[]
): CustomColumn[] {
  return existing.filter((c) => c.id !== columnId);
}

export function combineDateTimeDDMMYYYY_HHMM(
  dateStr: string,
  timeStr: string
): Date | null {
  const d = parseDateDDMMYYYY(dateStr);
  const t = parseTimeHHMM(timeStr);
  if (!d || !t) return null;
  return new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate(),
    t.hour,
    t.minute,
    0,
    0
  );
}

export type ReportAlertSeverity = 'exceeded' | 'approaching';

export interface ReportAlert {
  id: string;
  reportId: string;
  workOrder: string;
  location: string;
  severity: ReportAlertSeverity;
  kind: 'exceeded_delay' | 'approaching_time' | 'approaching_limit';
  title: string;
  message: string;
  priority?: AlertPriorityLevel;
  reportType?: string;
  soundType?: CustomAlertSoundType;
  soundEnabled?: boolean;
  visualAlert?: boolean;
  delayMinutes?: number;
  delayTier?: AlertDelaySeverityTier;
}

export function evaluateReportAlerts(
  reports: ReportRecord[],
  settings: Pick<
    OneDriveSettings,
    'alertsEnabled' | 'maxDelayMinutesThreshold' | 'approachingMinutesWindow'
  > & { customTypeAlerts?: CustomTypeAlertRule[] },
  _now: Date = new Date(),
  monthYearFilter?: string,
  onlyReportIds?: ReadonlySet<string>
): ReportAlert[] {
  if (!settings.alertsEnabled) return [];
  if (onlyReportIds && onlyReportIds.size === 0) return [];

  const maxDelay = Math.max(0, Number(settings.maxDelayMinutesThreshold) || 0);
  const rules = Array.isArray(settings.customTypeAlerts)
    ? settings.customTypeAlerts
    : DEFAULT_CUSTOM_TYPE_ALERTS;
  const monthReports = monthYearFilter
    ? reports.filter((r) => recordMonthKey(r) === normalizeMonthKey(monthYearFilter))
    : reports;
  const scopedReports = onlyReportIds
    ? monthReports.filter((r) => onlyReportIds.has(r.id))
    : monthReports;
  const alerts: ReportAlert[] = [];

  for (const rec of scopedReports) {
    if (maxDelay > 0 && rec.assignmentDelayMinutes > maxDelay) {
      const overBy = rec.assignmentDelayMinutes - maxDelay;
      const reasonSuffix = rec.assignmentIssue?.trim()
        ? ''
        : ' — يجب كتابة إفادة (سبب التأخير).';
      const detectedType = (rec.reportType || rec.customValues?.['نوع البلاغ'] || '').trim();
      const detectedLower = detectedType.toLowerCase();
      const matchedRule = detectedLower
        ? rules.find((rule) => {
            const ruleType = (rule.reportType || '').trim().toLowerCase();
            return ruleType.length > 0 && (detectedLower === ruleType || detectedLower.includes(ruleType) || ruleType.includes(detectedLower));
          })
        : undefined;

      const priority: AlertPriorityLevel = matchedRule?.priority ?? 'medium';
      const delayTier = classifyAlertDelayTier({
        delayMinutes: rec.assignmentDelayMinutes,
        maxDelayThreshold: maxDelay,
        priority,
        severity: 'exceeded',
      });
      const soundType: CustomAlertSoundType = matchedRule?.soundType ?? (priority === 'high' ? 'urgent_bell' : priority === 'low' ? 'soft_ping' : 'subtle_chime');
      const soundEnabled = matchedRule?.soundEnabled ?? true;
      const visualAlert = matchedRule?.visualAlert ?? true;

      alerts.push({
        id: `exceeded-${rec.id}`,
        reportId: rec.id,
        workOrder: rec.workOrder,
        location: rec.location,
        severity: 'exceeded',
        kind: 'exceeded_delay',
        title:
          delayTier === 'critical_breach'
            ? '🚨 بلاغ حرج متجاوز مدة الإسناد'
            : priority === 'high'
            ? '🚨 بلاغ عاجل متجاوز مدة الإسناد'
            : 'تجاوز مدة تأخير الإسناد',
        message: `البلاغ ${rec.workOrder} (${rec.location}) استغرق ${rec.assignmentDelayMinutes} دقيقة، متجاوزاً مدة ${maxDelay} دقيقة بـ ${overBy} د${reasonSuffix}`,
        priority,
        reportType: detectedType || matchedRule?.reportType || undefined,
        soundType,
        soundEnabled,
        visualAlert,
        delayMinutes: rec.assignmentDelayMinutes,
        delayTier,
      });
    }
  }

  return alerts;
}

export function evaluateDraftAlert(
  draft: Pick<
    ReportDraft,
    'operationDate' | 'operationStartTime' | 'assignmentDate' | 'assignmentTime'
  > & { reportType?: string },
  settings: Pick<
    OneDriveSettings,
    'alertsEnabled' | 'maxDelayMinutesThreshold' | 'approachingMinutesWindow'
  > & { customTypeAlerts?: CustomTypeAlertRule[] },
  _now: Date = new Date()
): {
  severity: ReportAlertSeverity;
  message: string;
  delayMinutes?: number;
  delayTier?: AlertDelaySeverityTier;
  priority?: AlertPriorityLevel;
} | null {
  if (!settings.alertsEnabled) return null;

  const delay = calculateAssignmentMinutes(
    draft.operationDate,
    draft.operationStartTime,
    draft.assignmentDate,
    draft.assignmentTime
  );
  const maxDelay = Math.max(0, Number(settings.maxDelayMinutesThreshold) || 0);

  if (delay !== null && maxDelay > 0 && delay > maxDelay) {
    const rules = Array.isArray(settings.customTypeAlerts)
      ? settings.customTypeAlerts
      : DEFAULT_CUSTOM_TYPE_ALERTS;
    const detectedLower = (draft.reportType || '').trim().toLowerCase();
    const matchedRule = detectedLower
      ? rules.find((rule) => {
          const ruleType = (rule.reportType || '').trim().toLowerCase();
          return ruleType.length > 0 && (detectedLower === ruleType || detectedLower.includes(ruleType) || ruleType.includes(detectedLower));
        })
      : undefined;
    const priority: AlertPriorityLevel = matchedRule?.priority ?? 'medium';
    const delayTier = classifyAlertDelayTier({
      delayMinutes: delay,
      maxDelayThreshold: maxDelay,
      priority,
      severity: 'exceeded',
    });

    return {
      severity: 'exceeded',
      delayMinutes: delay,
      delayTier,
      priority,
      message:
        delayTier === 'critical_breach'
          ? `🚨 تجاوز حرج: مدة الإسناد (${delay} دقيقة) للبلاغ الحرج تجاوزت الحد (${maxDelay} دقيقة) — يجب كتابة إفادة (سبب التأخير) قبل الحفظ.`
          : `تنبيه: مدة الإسناد (${delay} دقيقة) تجاوزت ${maxDelay} دقيقة — يجب كتابة إفادة (سبب التأخير) قبل الحفظ.`,
    };
  }

  return null;
}

export const INITIAL_SEED_REPORTS: ReportRecord[] = [
  {
    id: 'seed-1',
    contractor: 'الخريف',
    reportType: 'تسرب عداد',
    location: 'حائل',
    workOrder: '15027062015550',
    operationDate: '28-11-2026',
    operationStartTime: '08:10',
    whatsappReceivedTime: '08:16',
    assignmentDate: '28-11-2026',
    assignmentTime: '08:42',
    reportIssue: 'انسداد في العداد',
    assignmentDelayMinutes: 32,
    assignmentIssue: 'تأخر في الإرسال من فرق حائل',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear: '11-2026',
    createdAt: '2026-11-28T08:45:00',
  },
  {
    id: 'seed-2',
    contractor: 'الخريف',
    reportType: 'انقطاع مياه',
    location: 'الشملي',
    workOrder: '15027062015612',
    operationDate: '25-11-2026',
    operationStartTime: '13:05',
    whatsappReceivedTime: '',
    assignmentDate: '25-11-2026',
    assignmentTime: '13:23',
    reportIssue: 'منطقة مرتفعة',
    assignmentDelayMinutes: 18,
    assignmentIssue: 'تأخر السيستم في الإسناد',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear: '11-2026',
    createdAt: '2026-11-25T13:25:00',
  },
  {
    id: 'seed-3',
    contractor: 'الخريف',
    reportType: 'تسرب شبكة المياه',
    location: 'الشنان',
    workOrder: '15027062015809',
    operationDate: '02-12-2026',
    operationStartTime: '23:45',
    whatsappReceivedTime: '23:52',
    assignmentDate: '03-12-2026',
    assignmentTime: '00:15',
    reportIssue: 'لا يوجد تسريب',
    assignmentDelayMinutes: 30,
    assignmentIssue: 'السيستم أسند البلاغ لفرق ميدانية حائل',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear: '12-2026',
    createdAt: '2026-12-03T00:18:00',
  },
];

export interface MonthlyOnTimeVsDelayedItem {
  monthYear: string;
  monthLabel: string;
  onTimeCount: number;
  delayedCount: number;
  unknownCount: number;
  total: number;
}

const ARABIC_MONTHS_SHORT = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

export function buildMonthlyOnTimeVsDelayedChartData(
  reports: ReportRecord[],
  maxDelayThreshold: number = 15,
  targetYear: string = String(new Date().getFullYear())
): MonthlyOnTimeVsDelayedItem[] {
  const threshold = maxDelayThreshold > 0 ? maxDelayThreshold : 15;
  const cleanYear = targetYear.trim() || String(new Date().getFullYear());

  return Array.from({ length: 12 }, (_, idx) => {
    const mm = String(idx + 1).padStart(2, '0');
    const monthYear = `${mm}-${cleanYear}`;
    const matching = reports.filter((r) => recordMonthKey(r) === normalizeMonthKey(monthYear));
    let onTimeCount = 0;
    let delayedCount = 0;
    let unknownCount = 0;
    for (const r of matching) {
      const cls = classifyReportDelay(r, threshold);
      if (cls === 'delayed') delayedCount += 1;
      else if (cls === 'onTime') onTimeCount += 1;
      else unknownCount += 1;
    }
    return {
      monthYear,
      monthLabel: ARABIC_MONTHS_SHORT[idx],
      onTimeCount,
      delayedCount,
      unknownCount,
      total: matching.length,
    };
  });
}

export function getActiveAlertsMonth(
  reports: ReportRecord[],
  selectedMonth: string,
  showAllMonths: boolean
): string {
  if (!showAllMonths && selectedMonth) {
    return selectedMonth;
  }
  const monthSet = new Set<string>();
  for (const r of reports) {
    if (r.monthYear) monthSet.add(r.monthYear);
  }
  const sorted = sortMonthYearsDesc(Array.from(monthSet));
  return sorted[0] || selectedMonth;
}

export function extractUniqueIssueSuggestions(
  reports: ReportRecord[],
  field: 'reportIssue' | 'assignmentIssue',
  extraValues: string[] = []
): string[] {
  // قيم فعلية مسجلة فقط، مرتبة بالأكثر تكراراً ثم الأحدث (تاريخ العملية/الإنشاء)
  return collectSuggestions([
    ...extraValues.map((value) => ({ value, timestamp: 0 })),
    ...reports.map((r) => ({
      value: r[field],
      timestamp:
        Date.parse(r.updatedAt || r.createdAt || '') ||
        (() => {
          const m = (r.operationDate || '').match(/^(\d{2})-(\d{2})-(\d{4})$/);
          return m ? Date.parse(`${m[3]}-${m[2]}-${m[1]}`) || 0 : 0;
        })(),
    })),
  ]);
}

export function filterIssueSuggestions(
  knownIssues: string[],
  query: string
): string[] {
  if (!(query || '').trim() || knownIssues.length === 0) return [];
  return filterRankedSuggestions(knownIssues, query);
}

export interface ContractorProgressOverTimeItem {
  monthYear: string;
  [contractorKey: string]: string | number | null;
}

export function buildContractorProgressOverTime(
  reports: ReportRecord[],
  maxDelayThreshold: number = 15
): { data: ContractorProgressOverTimeItem[]; contractors: string[] } {
  const threshold = maxDelayThreshold > 0 ? maxDelayThreshold : 15;
  const monthMap = new Map<string, Map<string, { total: number; onTime: number }>>();
  const contractorSet = new Set<string>();

  for (const r of reports) {
    // Group by canonical YYYY-MM (either stored convention), label MM-YYYY.
    const my = recordMonthKey(r) || 'عام';
    const c = (r.contractor || '').trim() || 'غير محدد';
    contractorSet.add(c);

    if (!monthMap.has(my)) monthMap.set(my, new Map());
    const cMap = monthMap.get(my)!;
    if (!cMap.has(c)) cMap.set(c, { total: 0, onTime: 0 });

    const entry = cMap.get(c)!;
    entry.total += 1;
    if (classifyReportDelay(r, threshold) === 'onTime') {
      entry.onTime += 1;
    }
  }

  const contractors = Array.from(contractorSet).sort();
  // Chronological month order (never alphabetical MM-YYYY); undated last.
  const sortedMonths = Array.from(monthMap.keys()).sort((a, b) => {
    if (a === 'عام') return 1;
    if (b === 'عام') return -1;
    return a.localeCompare(b);
  });

  const data: ContractorProgressOverTimeItem[] = sortedMonths.map((monthKey) => {
    const row: ContractorProgressOverTimeItem = {
      monthYear: monthKey === 'عام' ? monthKey : `${monthKey.slice(5, 7)}-${monthKey.slice(0, 4)}`,
    };
    const cMap = monthMap.get(monthKey)!;
    for (const c of contractors) {
      const stats = cMap.get(c);
      // No reports that month = no rate (null gap), never 0% or 100%.
      row[c] = stats && stats.total > 0 ? Math.round((stats.onTime / stats.total) * 100) : null;
    }
    return row;
  });

  return { data, contractors };
}

