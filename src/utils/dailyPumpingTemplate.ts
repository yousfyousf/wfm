import {
  GAZALA_WATER_LOCATIONS,
  buildFlowmeterMonthlyMatrix,
  isGazalaWaterDistributionTemplate,
  type FlowmeterGroupMap,
} from './flowmeterLogic';
import type { CustomColumn, ReportRecord } from './reportLogic';
import type { PublicSharedTemplate } from './templatesClient';

/**
 * قالب «كميات الضخ اليومية» — قالب مستقل بالكامل عن «لوحة البلاغات» وعن قالب الغزالة.
 *
 * الهيكل (مطابق لملف Excel المرجعي «قراءة القلوميتر + الكمية»):
 *  - عمودان ثابتان في البداية:
 *      1) CITY — مسمى الموقع/المدينة/القرية بالإنجليزية (اختياري)
 *      2) اسم المدينة/ قرية — المسمى العربي (أساسي، 37 موقعاً معتمداً)
 *  - مجموعات الأيام في الأعمدة: كل يوم 4 أعمدة فرعية:
 *      قبل | بعد | الكمية (= بعد - قبل) | صورة الفلوميتر
 *      مع تسلسل الأيام (=اليوم_السابق + 1)، والترحيل التلقائي Carry-Forward،
 *      والكمية 0 في الأيام غير المسجلة، وتنبيه إذا كانت بعد < قبل.
 *  - عمود TOTAL في نهاية الجدول يجمع كميات الصف/اليوم.
 */
export const DAILY_PUMPING_TEMPLATE_ID = 'builtin_daily_pumping_quantities';
export const DAILY_PUMPING_TEMPLATE_NAME = 'كميات الضخ اليومية';
export const DAILY_PUMPING_PROGRAM_NAME = 'كميات الضخ اليومية';

export const DAILY_PUMPING_FIXED_COLUMNS = [
  { key: 'city', header: 'CITY', required: false },
  { key: 'cityOrVillage', header: 'اسم المدينة/ قرية', required: true },
] as const;

/** الأعمدة الفرعية لكل يوم في قالب كميات الضخ اليومية */
export const DAILY_PUMPING_DAY_SUBCOLUMNS = [
  'قبل',
  'بعد',
  'الكمية',
  'صورة الفلوميتر',
] as const;

export const DAILY_PUMPING_DAY_SUBCOLUMN_COUNT: 4 =
  DAILY_PUMPING_DAY_SUBCOLUMNS.length;

export const DAILY_PUMPING_TOTAL_COLUMN_LABEL = 'TOTAL';

/** المواقع المعتمدة نفسها في الملف المرجعي (37 موقعاً) */
export const DAILY_PUMPING_LOCATIONS: readonly string[] = GAZALA_WATER_LOCATIONS;

export function isDailyPumpingTemplate(input: {
  templateId?: string;
  programName?: string;
  templateName?: string;
  category?: string;
}): boolean {
  if (input.templateId === DAILY_PUMPING_TEMPLATE_ID) return true;
  const combined = `${input.programName || ''} ${input.templateName || ''}`.toLowerCase();
  if (combined.includes('كميات الضخ')) return true;
  if (combined.includes('الضخ اليومية') || combined.includes('daily pumping')) return true;
  return false;
}

export interface DailyPumpingDayCell {
  date: string;
  /** قراءة الفلوميتر «قبل» (آخر قراءة معروفة قبل اليوم؛ null في اليوم القاعدي) */
  before: number | null;
  /** قراءة الفلوميتر «بعد» (آخر قراءة فعلية في اليوم، أو المرحّلة) */
  after: number | null;
  /** الكمية = بعد - قبل (صفر في الأيام غير المسجلة مع الترحيل) */
  quantity: number;
  photoUrl: string;
  isCarriedForward: boolean;
  /** تنبيه: القراءة بعد < قبل */
  isNegativeDelta: boolean;
}

export interface DailyPumpingMatrixResult {
  dates: string[];
  isoDates: string[];
  locations: string[];
  cells: Record<string, Record<string, DailyPumpingDayCell>>;
  siteTotals: Record<string, number>;
  dateTotals: Record<string, number>;
  grandTotal: number;
  negativeDeltaCount: number;
  carriedForwardCount: number;
}

export function buildDailyPumpingMatrix(params: {
  records: ReportRecord[];
  locations: string[];
  customColumns: CustomColumn[];
  monthYear?: string;
  sharedGroups?: FlowmeterGroupMap;
}): DailyPumpingMatrixResult {
  const base = buildFlowmeterMonthlyMatrix({
    records: params.records,
    locations: params.locations,
    customColumns: params.customColumns,
    monthYear: params.monthYear,
    sharedGroups: params.sharedGroups,
  });

  let negativeDeltaCount = 0;
  let carriedForwardCount = 0;
  const cells: DailyPumpingMatrixResult['cells'] = {};

  base.locations.forEach((loc) => {
    cells[loc] = {};
    base.dates.forEach((date) => {
      const c = base.cells[loc]?.[date];
      const cell: DailyPumpingDayCell = {
        date,
        before: c?.previousReading ?? null,
        after: c?.reading ?? null,
        quantity: c?.dailyQuantity ?? 0,
        photoUrl: c?.photoUrl || '',
        isCarriedForward: c?.isCarriedForward ?? false,
        isNegativeDelta: c?.isNegativeDelta ?? false,
      };
      if (cell.isNegativeDelta) negativeDeltaCount += 1;
      if (cell.isCarriedForward) carriedForwardCount += 1;
      cells[loc][date] = cell;
    });
  });

  return {
    dates: base.dates,
    isoDates: base.isoDates,
    locations: base.locations,
    cells,
    siteTotals: base.siteTotals,
    dateTotals: base.dateTotals,
    grandTotal: base.grandTotal,
    negativeDeltaCount,
    carriedForwardCount,
  };
}

/**
 * القالب المدمج الرسمي لـ«كميات الضخ اليومية» — يفتح كصفحة/مساحة مستقلة
 * بجانب «لوحة البلاغات» وتسمياته ومؤشرات منطقه الخاص به دون أي استيراد
 * لمسميات «لوحة البلاغات».
 */
export const DAILY_PUMPING_BUILTIN_TEMPLATE: PublicSharedTemplate = {
  id: DAILY_PUMPING_TEMPLATE_ID,
  name: DAILY_PUMPING_TEMPLATE_NAME,
  description:
    'قالب رسمي لمتابعة كميات الضخ اليومية: أعمدة CITY + اسم المدينة/قرية، وأيام بأربعة أعمدة (قبل/بعد/الكمية/صورة الفلوميتر) مع الترحيل التلقائي وتنبيه الفروق السلبية وعمود TOTAL.',
  category: 'pumping',
  programName: DAILY_PUMPING_PROGRAM_NAME,
  columnTitles: {
    'الموقع': 'اسم المدينة/ قرية',
    'تاريخ العملية': 'التاريخ',
    'أمر العمل \\ العملية': 'رقم الدورة',
  },
  customColumns: [
    { id: 'flowmeter_reading_before', name: 'قبل', type: 'number' },
    { id: 'flowmeter_reading', name: 'بعد', type: 'number' },
    { id: 'daily_pumping_quantity', name: 'الكمية', type: 'number' },
    { id: 'flowmeter_photo', name: 'صورة الفلوميتر', type: 'image' },
  ],
  hiddenColumns: [
    'المقاول',
    'نوع البلاغ',
    'وقت بدء العملية',
    'وقت الاستلام بالواتساب',
    'تاريخ الإسناد',
    'وقت إسناد العملية',
    'مشكلة البلاغ',
    'التسجيل&للاسناد',
    'مشكلة الإسناد',
    'صورة قبل',
    'صورة بعد',
  ],
  excelStyle: {
    presetId: 'summary_totals',
    headerColor: '#1E3A5F',
    freezeHeader: true,
    autoColumnWidth: true,
    includeSummaryRow: true,
  },
  createdByName: 'إدارة نظام المتابعة',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-12-14T00:00:00.000Z',
  isActive: true,
  trialsCount: 0,
};

export type DailyPumpingTemplateSchema = {
  templateId: string;
  name: string;
  programName: string;
  fixedColumns: readonly (typeof DAILY_PUMPING_FIXED_COLUMNS)[number][];
  daySubColumns: readonly [string, string, string, string];
  locations: readonly string[];
  totalColumnLabel: string;
};

export const DAILY_PUMPING_TEMPLATE_SCHEMA: DailyPumpingTemplateSchema = {
  templateId: DAILY_PUMPING_TEMPLATE_ID,
  name: DAILY_PUMPING_TEMPLATE_NAME,
  programName: DAILY_PUMPING_PROGRAM_NAME,
  fixedColumns: DAILY_PUMPING_FIXED_COLUMNS,
  daySubColumns: DAILY_PUMPING_DAY_SUBCOLUMNS,
  locations: DAILY_PUMPING_LOCATIONS,
  totalColumnLabel: DAILY_PUMPING_TOTAL_COLUMN_LABEL,
};

export function isDailyPumpingOrGazalaTemplate(input: {
  templateId?: string;
  programName?: string;
  templateName?: string;
}): boolean {
  return (
    isDailyPumpingTemplate(input) ||
    isGazalaWaterDistributionTemplate(input)
  );
}
