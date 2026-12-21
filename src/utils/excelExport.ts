import type * as ExcelJS from 'exceljs';
import { loadExcelJS } from './exceljsLazy';
import {
  calculateAssignmentMinutes,
  clampDelayForAverage,
  EXCEL_COLUMNS,
  formatArabicMonthLabel,
  getTodayDDMMYYYY,
  groupReportsByExportMode,
  isAssignmentIssueAlias,
  recomputeReportDelayMinutes,
  resolveAllColumns,
  sortReportsByAssignmentDateAsc,
  type CustomColumn,
  type ExportGroupingMode,
  type ReportRecord,
} from './reportLogic';
import {
  DEFAULT_EXCEL_STYLE_CONFIG,
  excelNumberFormatCode,
  normalizeExcelStyleConfig,
  resolveEffectiveExcelHeaderColor,
  resolveSheetRightToLeft,
  type ExcelTableStyleConfig,
} from './excelStyleConfig';
import {
  applyExcelPrintSetup,
  excelBodyAlignment,
  excelBodyFont,
  excelCellBorders,
  excelHeaderAlignment,
  excelHeaderBorders,
  excelHeaderFill,
  excelHeaderFont,
  excelOverdueFill,
  excelSummaryFill,
  excelZebraFill,
  resolvedHeaderRowHeight,
  scaledColumnWidth,
} from './excelStyleApply';
import {
  dedupeExportHeaders,
  makeUniqueExcelSheetName,
  sanitizeColumnWidthsMap,
} from './excelExportStability';
import type { SupportedLanguage } from './i18n';
import {
  addFloatingCellImage,
  ensureExcelCompatibleImage,
  isExcelCompatibleImage,
  FLOATING_IMAGE_COLUMN_WIDTH,
  FLOATING_IMAGE_ROW_HEIGHT,
  normalizeFloatingCellAnchors,
} from './excelImageAnchor';
import {
  buildFlowmeterMonthlyMatrix,
  formatDateToIsoYmd,
  GAZALA_WATER_LOCATIONS,
  isFlowmeterTemplate,
  isGazalaWaterDistributionTemplate,
  normalizeFlowmeterLocationKey,
  type FlowmeterGroupMap,
} from './flowmeterLogic';
import { DAILY_PUMPING_DAY_SUBCOLUMNS, isDailyPumpingTemplate } from './dailyPumpingTemplate';

const COLUMN_WIDTHS = [6, 14, 22, 16, 20, 15, 15, 19, 15, 16, 22, 16, 28, 19, 19];

/**
 * Excel date-cell expression accepting BOTH stored shapes:
 * DD-MM-YYYY (app) and YYYY-MM-DD (WhatsApp intake). The separator
 * position decides: ISO has '-' at position 5, DMY at position 3.
 * The old formula assumed DMY only, so ISO rows computed 0/garbage.
 */
export function excelDateCellExpr(cell: string): string {
  return `IF(MID(${cell},5,1)="-",DATE(VALUE(LEFT(${cell},4)),VALUE(MID(${cell},6,2)),VALUE(MID(${cell},9,2))),DATE(VALUE(RIGHT(${cell},4)),VALUE(MID(${cell},4,2)),VALUE(LEFT(${cell},2))))`;
}

export function buildAssignmentDelayExcelFormula(
  opDateCell: string,
  opTimeCell: string,
  assignDateCell: string,
  assignTimeCell: string
): string {
  return `IFERROR(ROUND(((${excelDateCellExpr(assignDateCell)}+TIMEVALUE(${assignTimeCell}))-(${excelDateCellExpr(opDateCell)}+TIMEVALUE(${opTimeCell})))*1440,0),0)`;
}


function getExcelColumnLetter(colNum: number): string {
  let num = colNum;
  let letters = '';
  while (num > 0) {
    const rem = (num - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    num = Math.floor((num - 1) / 26);
  }
  return letters || 'O';
}

export interface ExcelExportOptions {
  mode: ExportGroupingMode;
  selectedMonth?: string;
  exportFormat?: 'detailed' | 'summary';
  columnOrder?: string[];
  columnTitles?: Record<string, string>;
  hiddenColumns?: string[];
  columnWidths?: Record<string, number>;
  styleConfig?: Partial<ExcelTableStyleConfig>;
  activeAccentColor?: string;
  language?: SupportedLanguage;
  programName?: string;
  flowmeterLocations?: string[];
  sharedFlowmeterGroups?: FlowmeterGroupMap;
  /** Optional delay alert threshold (minutes) used when highlightOverdueRows is enabled. */
  maxDelayThreshold?: number;
  /**
   * Rows were already scoped by the caller (e.g. daily export by
   * assignment-date range): never re-filter by monthYear, which would
   * drop a report assigned in range whose operation month is earlier.
   */
  rowsAlreadyScoped?: boolean;
}

export const SUMMARY_EXCEL_COLUMNS = [
  'م',
  'المقاول',
  'الموقع',
  'أمر العمل',
  'تاريخ العملية',
  'وقت بدء العملية',
  'وقت الاستلام بالواتس اب',
  'تاريخ الإسناد',
  'وقت إسناد العملية',
] as const;

const ENGLISH_REPORT_COLUMN_TITLES: Record<string, string> = {
  'م': '#',
  'المقاول': 'Contractor',
  'نوع البلاغ': 'Report Type',
  'الموقع': 'Location',
  'أمر العمل \\ العملية': 'Work Order',
  'تاريخ العملية': 'Operation Date',
  'وقت بدء العملية': 'Operation Start Time',
  'وقت الاستلام بالواتساب': 'WhatsApp Received Time',
  'تاريخ الإسناد': 'Assignment Date',
  'وقت إسناد العملية': 'Assignment Time',
  'مشكلة البلاغ': 'Report Issue',
  'التسجيل&للاسناد': 'Assignment Delay (minutes)',
  'مشكلة الإسناد': 'Assignment Issue',
  'صورة قبل': 'Before Photo',
  'صورة بعد': 'After Photo',
};

const ENGLISH_SUMMARY_EXCEL_COLUMNS = [
  '#',
  'Contractor',
  'Location',
  'Work Order',
  'Operation Date',
  'Operation Start Time',
  'WhatsApp Received Time',
  'Assignment Date',
  'Assignment Time',
] as const;

const ENGLISH_MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

const ENGLISH_DAILY_PUMPING_HEADERS: Record<string, string> = {
  'قبل': 'Before',
  'بعد': 'After',
  'الكمية': 'Quantity',
  'صورة الفلوميتر': 'Flowmeter photo',
};

export function formatExcelMonthLabel(monthYear: string, language: SupportedLanguage = 'ar'): string {
  const arabicLabel = formatArabicMonthLabel(monthYear);
  if (language !== 'en') return arabicLabel;
  const match = /^(.+) (\d{4})$/.exec(arabicLabel);
  if (!match) return arabicLabel;
  const monthIndex = [
    'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
  ].indexOf(match[1]);
  return monthIndex >= 0 ? `${ENGLISH_MONTH_NAMES[monthIndex]} ${match[2]}` : arabicLabel;
}

export function localizeDailyPumpingHeader(header: string, language: SupportedLanguage = 'ar'): string {
  return language === 'en' ? ENGLISH_DAILY_PUMPING_HEADERS[header] ?? header : header;
}

function localizeGeneratedReportSheetName(name: string, isEn: boolean): string {
  if (!isEn) return name;
  if (name === 'البلاغات') return 'Reports';
  if (name === 'جميع البلاغات') return 'All Reports';
  if (name === 'غير محدد') return 'Unspecified';
  if (name === 'أسبوع') return 'Week';
  const week = /^أسبوع (.+) إلى (.+)$/.exec(name);
  if (week) return `Week ${week[1]} to ${week[2]}`;
  return name;
}

function appendFlowmeterMatrixWorksheet(params: {
  workbook: ExcelJS.Workbook;
  safeName: string;
  rows: ReportRecord[];
  customColumns: CustomColumn[];
  options: ExcelExportOptions;
  effStyle: ExcelTableStyleConfig;
  headerHex: string;
  rightToLeft: boolean;
}) {
  const {
    workbook,
    safeName,
    rows,
    customColumns,
    options,
    effStyle,
    headerHex,
    rightToLeft,
  } = params;

  const isGazala =
    isGazalaWaterDistributionTemplate({
      programName: options.programName,
    }) ||
    rows.some((r) =>
      GAZALA_WATER_LOCATIONS.some(
        (loc) =>
          normalizeFlowmeterLocationKey(loc) ===
          normalizeFlowmeterLocationKey(r.location || '')
      )
    );

  // قالب «كميات الضخ اليومية»: عمودان ثابتان (CITY + اسم المدينة/ قرية)
  // وأربعة أعمدة فرعية لكل يوم (قبل/بعد/الكمية/صورة الفلوميتر) + TOTAL
  const isDailyPumping = isDailyPumpingTemplate({ programName: options.programName });
  const leadingCols = isDailyPumping ? 2 : 1;
  const subCols = isDailyPumping ? 4 : 3;

  const baseLocations =
    options.flowmeterLocations && options.flowmeterLocations.length > 0
      ? options.flowmeterLocations
      : isGazala || isDailyPumping
        ? GAZALA_WATER_LOCATIONS
        : [];

  const matrix = buildFlowmeterMonthlyMatrix({
    records: rows,
    locations: baseLocations,
    customColumns,
    sharedGroups: options.sharedFlowmeterGroups,
  });

  const dates = matrix.dates.length > 0 ? matrix.dates : [getTodayDDMMYYYY()];
  const isoDates =
    matrix.isoDates.length > 0
      ? matrix.isoDates
      : dates.map((d) => formatDateToIsoYmd(d));

  const totalColIdx = leadingCols + 1 + dates.length * subCols;
  const totalColLetter = getExcelColumnLetter(totalColIdx);

  const freezeCols = Math.max(leadingCols, effStyle.freezeColumns);
  const ws = workbook.addWorksheet(safeName, {
    views: [
      {
        rightToLeft,
        ...(effStyle.freezeHeader || effStyle.freezeColumns > 0
          ? {
              state: 'frozen' as const,
              xSplit: freezeCols,
              ySplit: effStyle.freezeHeader ? 2 : 0,
            }
          : {}),
        showGridLines: effStyle.showGridlines,
      },
    ],
  });
  applyExcelPrintSetup(ws, effStyle, {
    fallbackTitle: options.programName,
    headerRowCount: 2,
  });

  const monthHeaderLabel = options.selectedMonth
    ? formatExcelMonthLabel(options.selectedMonth, options.language)
    : safeName;
  const isEnglish = options.language === 'en';
  const cityOrVillageLabel = isEnglish ? 'City / village name' : 'اسم المدينة/ قرية';

  const row1Values: Array<string | number> = isDailyPumping
    ? ['CITY', cityOrVillageLabel]
    : [cityOrVillageLabel];
  const row2Values: Array<string | number> = isDailyPumping
    ? [isEnglish ? '(Optional)' : '(اختياري)', '']
    : [''];
  dates.forEach((_d, dIdx) => {
    row1Values.push(isoDates[dIdx]);
    for (let i = 1; i < subCols; i += 1) row1Values.push('');
    if (isDailyPumping) {
      row2Values.push(...DAILY_PUMPING_DAY_SUBCOLUMNS.map((label) => localizeDailyPumpingHeader(label, options.language)));
    } else {
      row2Values.push(...(isEnglish
        ? ['Flowmeter photo', 'Flowmeter reading', 'Consumed quantity']
        : ['صوره الفولمياتر', 'قرائة الفلومياتر', 'الكمية المستهلكه']));
    }
  });
  row1Values.push(monthHeaderLabel);
  row2Values.push('TOTAL');

  const r1 = ws.addRow(row1Values);
  const r2 = ws.addRow(row2Values);
  const flowHeaderH = resolvedHeaderRowHeight(effStyle, 28, 2.4);
  r1.height = flowHeaderH;
  r2.height = flowHeaderH;

  // Merge leading columns (CITY + name for daily-pumping) and each date header block
  for (let lc = 1; lc <= leadingCols; lc += 1) {
    if (!ws.getCell(1, lc).master && !ws.getCell(2, lc).master) {
      ws.mergeCells(1, lc, 2, lc);
    }
  }
  dates.forEach((_d, dIdx) => {
    const startCol = leadingCols + 1 + dIdx * subCols;
    if (!ws.getCell(1, startCol).master && !ws.getCell(1, startCol + subCols - 1).master) {
      ws.mergeCells(1, startCol, 1, startCol + subCols - 1);
    }
  });

  const headerBorder = excelHeaderBorders(effStyle, headerHex);
  const cellBorders = excelCellBorders(effStyle);

  [r1, r2].forEach((hdrRow) => {
    for (let c = 1; c <= totalColIdx; c += 1) {
      const cell = hdrRow.getCell(c);
      cell.fill = excelHeaderFill(headerHex);
      cell.font = excelHeaderFont(effStyle);
      cell.alignment = excelHeaderAlignment(effStyle);
      cell.border = headerBorder;
    }
  });

  ws.getColumn(1).width = scaledColumnWidth(isDailyPumping ? 18 : 34, effStyle);
  if (isDailyPumping) {
    ws.getColumn(2).width = scaledColumnWidth(34, effStyle);
  }
  dates.forEach((_d, dIdx) => {
    const startCol = leadingCols + 1 + dIdx * subCols;
    if (isDailyPumping) {
      ws.getColumn(startCol).width = scaledColumnWidth(14, effStyle); // قبل
      ws.getColumn(startCol + 1).width = scaledColumnWidth(14, effStyle); // بعد
      ws.getColumn(startCol + 2).width = scaledColumnWidth(16, effStyle); // الكمية
      ws.getColumn(startCol + 3).width = scaledColumnWidth(19, effStyle, FLOATING_IMAGE_COLUMN_WIDTH); // صورة الفلوميتر
    } else {
      ws.getColumn(startCol).width = scaledColumnWidth(19, effStyle, FLOATING_IMAGE_COLUMN_WIDTH); // photo cell width
      ws.getColumn(startCol + 1).width = scaledColumnWidth(16, effStyle); // reading
      ws.getColumn(startCol + 2).width = scaledColumnWidth(17, effStyle); // consumed
    }
  });
  ws.getColumn(totalColIdx).width = scaledColumnWidth(16, effStyle);

  matrix.locations.forEach((loc, idx) => {
    const excelRowNum = 3 + idx;
    const rowValues: Array<string | number | { formula: string; result: number }> = isDailyPumping
      ? ['', loc] // CITY (اختياري) + اسم المدينة/ قرية
      : [loc];
    const consumedCellRefs: string[] = [];
    const pendingImages: Array<{ colIdxZeroBased: number; dataUrl: string }> = [];
    const carriedReadingCols = new Set<number>();
    const negativeDeltaCols = new Set<number>();

    dates.forEach((dateStr, dIdx) => {
      const startCol = leadingCols + 1 + dIdx * subCols;
      const cellData = matrix.cells[loc]?.[dateStr] ?? {
        reading: null,
        dailyQuantity: 0,
        photoUrl: '',
        isCarriedForward: false,
        previousReading: undefined,
        isNegativeDelta: false,
      };

      if (isDailyPumping) {
        // قالب كميات الضخ اليومية: قبل | بعد | الكمية | صورة الفلوميتر
        // خلايا القراءات تبقى قيمًا عادية قابلة للتعديل اليدوي في أي وقت
        rowValues.push(cellData.previousReading !== null && cellData.previousReading !== undefined ? cellData.previousReading : '');
        rowValues.push(cellData.reading !== null ? cellData.reading : '');
        const consumedVal = cellData.reading !== null ? cellData.dailyQuantity : 0;
        rowValues.push(consumedVal);
        rowValues.push(''); // صورة الفلوميتر (خانة الصورة العائمة)
        if (cellData.photoUrl && cellData.photoUrl.startsWith('data:image/')) {
          pendingImages.push({
            colIdxZeroBased: startCol + 2, // عمود الصورة الفرعي الرابع (startCol + 3 - 1)
            dataUrl: cellData.photoUrl,
          });
        }
        if (cellData.isCarriedForward && cellData.reading !== null) {
          carriedReadingCols.add(startCol + 1);
        }
        if (cellData.isNegativeDelta) {
          negativeDeltaCols.add(startCol + 2);
        }
        consumedCellRefs.push(`${getExcelColumnLetter(startCol + 2)}${excelRowNum}`);
      } else {
        // Photo sub-column
        rowValues.push('');
        if (cellData.photoUrl && cellData.photoUrl.startsWith('data:image/')) {
          pendingImages.push({
            colIdxZeroBased: startCol - 1,
            dataUrl: cellData.photoUrl,
          });
        }

        // Reading sub-column (carried forward or actual)
        rowValues.push(cellData.reading !== null ? cellData.reading : '');
        if (cellData.isCarriedForward && cellData.reading !== null) {
          carriedReadingCols.add(startCol + 1);
        }

        // Consumed sub-column
        const consumedVal = cellData.reading !== null ? cellData.dailyQuantity : 0;
        rowValues.push(consumedVal);
        consumedCellRefs.push(`${getExcelColumnLetter(startCol + 2)}${excelRowNum}`);
      }
    });

    const siteTotal = matrix.siteTotals[loc] ?? 0;
    rowValues.push(
      consumedCellRefs.length > 0
        ? { formula: `SUM(${consumedCellRefs.join(',')})`, result: siteTotal }
        : siteTotal
    );

    const row = ws.addRow(rowValues);
    row.height = pendingImages.length > 0 ? Math.max(FLOATING_IMAGE_ROW_HEIGHT, effStyle.rowHeight) : effStyle.rowHeight;

    for (let c = 1; c <= totalColIdx; c += 1) {
      const cell = row.getCell(c);
      const isLocCol = c <= leadingCols;
      const isTotalCol = c === totalColIdx;
      const isCarriedCell = carriedReadingCols.has(c);
      const isNegativeCell = negativeDeltaCols.has(c);

      cell.font = {
        name: effStyle.headerFontName,
        size: effStyle.bodyFontSize,
        bold: isLocCol || isTotalCol || isNegativeCell,
        italic: isCarriedCell,
        color: {
          argb: isNegativeCell
            ? 'FFDC2626'
            : isCarriedCell
            ? 'FF475569'
            : isTotalCol
            ? `FF${headerHex}`
            : 'FF0F172A',
        },
      };
      cell.alignment = {
        horizontal: isLocCol
          ? rightToLeft
            ? 'right'
            : 'left'
          : effStyle.textAlign,
        vertical: 'middle',
        wrapText: effStyle.wrapText,
      };
      if (typeof cell.value === 'number' || (cell.value && typeof cell.value === 'object')) {
        const fmt = excelNumberFormatCode(effStyle);
        if (fmt && !isLocCol) cell.numFmt = fmt;
      }
      cell.border = cellBorders;
      if (isNegativeCell) {
        // تنبيه واضح: القراءة بعد < قبل
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFFEE2E2' },
        };
      } else if (effStyle.zebraStriping && idx % 2 === 1) {
        cell.fill = excelZebraFill(effStyle);
      }
    }

    for (const img of pendingImages) {
      addFloatingCellImage(workbook, ws, img.dataUrl, img.colIdxZeroBased, excelRowNum - 1);
      // تضخيم ارتفاع الصف ليتسع للصورة العائمة المرتبطة بالخلية
      const imgRow = ws.getRow(excelRowNum);
      if ((imgRow.height || 0) < FLOATING_IMAGE_ROW_HEIGHT) {
        imgRow.height = FLOATING_IMAGE_ROW_HEIGHT;
      }
    }
  });

  if (matrix.locations.length > 0) {
    const firstDataRow = 3;
    const lastDataRow = 2 + matrix.locations.length;
    const totalsValues: Array<string | number | { formula: string; result: number }> =
      isDailyPumping ? ['TOTAL', ''] : ['TOTAL'];
    dates.forEach((dateStr, dIdx) => {
      const startCol = leadingCols + 1 + dIdx * subCols;
      const consumedColLetter = getExcelColumnLetter(startCol + 2);
      if (isDailyPumping) {
        totalsValues.push(''); // قبل
        totalsValues.push(''); // بعد
        totalsValues.push({
          formula: `SUM(${consumedColLetter}${firstDataRow}:${consumedColLetter}${lastDataRow})`,
          result: matrix.dateTotals[dateStr] ?? 0,
        });
        totalsValues.push(''); // صورة الفلوميتر
      } else {
        totalsValues.push('');
        totalsValues.push('');
        totalsValues.push({
          formula: `SUM(${consumedColLetter}${firstDataRow}:${consumedColLetter}${lastDataRow})`,
          result: matrix.dateTotals[dateStr] ?? 0,
        });
      }
    });
    totalsValues.push({
      formula: `SUM(${totalColLetter}${firstDataRow}:${totalColLetter}${lastDataRow})`,
      result: matrix.grandTotal,
    });

    const totalsRow = ws.addRow(totalsValues);
    totalsRow.height = Math.max(26, effStyle.rowHeight);
    for (let c = 1; c <= totalColIdx; c += 1) {
      const cell = totalsRow.getCell(c);
      cell.font = excelBodyFont(effStyle, {
        bold: true,
        color: { argb: `FF${headerHex}` },
      });
      cell.fill = excelSummaryFill(effStyle);
      cell.alignment = excelBodyAlignment(effStyle);
      cell.border = {
        top: { style: 'medium', color: { argb: `FF${headerHex}` } },
        bottom: { style: 'double', color: { argb: `FF${headerHex}` } },
        left: cellBorders.left,
        right: cellBorders.right,
      };
    }
  }

  const lastFilterRow = Math.max(2, 2 + matrix.locations.length);
  if (effStyle.autoFilter) ws.autoFilter = `A2:${totalColLetter}${lastFilterRow}`;
}

export async function exportReportsToExcelBlob(
  inputReports: ReportRecord[],
  customColumns: CustomColumn[] = [],
  targetMonthOrOptions?: string | ExcelExportOptions
): Promise<Blob> {
  // ترتيب التصدير دائماً بتاريخ/وقت الإسناد تصاعدياً (١ ديسمبر أولاً ثم
  // بالترتيب) في كل الأوضاع اليومية والتاريخية والمجدولة، دون تغيير
  // الشكل أو الأعمدة.
  const orderedInput = sortReportsByAssignmentDateAsc(inputReports);
  // توافق الإصدارات القديمة: أي صورة غير PNG/JPEG تُحوَّل إلى JPEG
  const reports: ReportRecord[] = await Promise.all(
    orderedInput.map(async (rec) => {
      const needsFix =
        (rec.beforeImageDataUrl && !isExcelCompatibleImage(rec.beforeImageDataUrl)) ||
        (rec.afterImageDataUrl && !isExcelCompatibleImage(rec.afterImageDataUrl)) ||
        Object.values(rec.customValues || {}).some(
          (v) =>
            typeof v === 'string' &&
            v.startsWith('data:image/') &&
            !isExcelCompatibleImage(v)
        );
      if (!needsFix) return rec;
      const customValues = { ...(rec.customValues || {}) };
      for (const [k, v] of Object.entries(customValues)) {
        if (typeof v === 'string' && v.startsWith('data:image/')) {
          customValues[k] = await ensureExcelCompatibleImage(v);
        }
      }
      return {
        ...rec,
        beforeImageDataUrl: rec.beforeImageDataUrl
          ? await ensureExcelCompatibleImage(rec.beforeImageDataUrl)
          : rec.beforeImageDataUrl,
        afterImageDataUrl: rec.afterImageDataUrl
          ? await ensureExcelCompatibleImage(rec.afterImageDataUrl)
          : rec.afterImageDataUrl,
        customValues,
      };
    })
  );
  const ExcelJSModule = await loadExcelJS();
  const workbook = new ExcelJSModule.Workbook();
  const options: ExcelExportOptions =
    typeof targetMonthOrOptions === 'string'
      ? { mode: 'selected_month', selectedMonth: targetMonthOrOptions }
      : targetMonthOrOptions ?? { mode: 'all_by_month' };

  workbook.creator = options.programName?.trim() || (options.language === 'en' ? 'WFM Follow-up System' : 'نظام المتابعة');
  workbook.created = new Date();

  const isSummary = options.exportFormat === 'summary';
  const effStyle: ExcelTableStyleConfig = normalizeExcelStyleConfig(
    options.styleConfig ?? DEFAULT_EXCEL_STYLE_CONFIG
  );
  const headerHex = resolveEffectiveExcelHeaderColor(
    effStyle,
    options.activeAccentColor
  )
    .replace('#', '')
    .toUpperCase();
  const rightToLeft = resolveSheetRightToLeft(effStyle, options.language);

  const sheetEntries = options.rowsAlreadyScoped
    ? [{ sheetName: (options.selectedMonth || 'البلاغات').slice(0, 31), rows: reports }]
    : groupReportsByExportMode(reports, options.mode, options.selectedMonth);

  const resolvedColumns = resolveAllColumns(
    options.columnOrder || [],
    options.columnTitles || {},
    customColumns,
    options.hiddenColumns || []
  );

  const isFlowmeterMode =
    !isSummary &&
    isFlowmeterTemplate({
      programName: options.programName,
      columnTitles: options.columnTitles,
      customColumns,
    });

  const isEn = options.language === 'en';
  const rawHeaders = isSummary
    ? isEn
      ? [...ENGLISH_SUMMARY_EXCEL_COLUMNS]
      : [...SUMMARY_EXCEL_COLUMNS]
    : resolvedColumns.map((c) =>
        !isFlowmeterMode && isEn && !options.columnTitles?.[c.key] && !c.isCustom
          ? ENGLISH_REPORT_COLUMN_TITLES[c.key] || c.title
          : c.title
      );
  const allHeaders = dedupeExportHeaders(rawHeaders);
  const customColumnWidths = sanitizeColumnWidthsMap(options.columnWidths);
  const lastColLetter = getExcelColumnLetter(allHeaders.length);

  const usedSheetNames = new Set<string>();
  for (const { sheetName: rawName, rows } of sheetEntries) {
    const preferredName =
      sheetEntries.length === 1 && effStyle.customSheetName.trim()
        ? effStyle.customSheetName.trim()
        : !isFlowmeterMode
          ? localizeGeneratedReportSheetName(rawName, isEn)
          : rawName;
    const safeName = makeUniqueExcelSheetName(
      preferredName,
      usedSheetNames,
      isEn && !isFlowmeterMode ? 'Reports' : 'البلاغات'
    );

    if (isFlowmeterMode) {
      appendFlowmeterMatrixWorksheet({
        workbook,
        safeName,
        rows,
        customColumns,
        options,
        effStyle,
        headerHex,
        rightToLeft,
      });
      continue;
    }

    const bannerEnabled = effStyle.showBannerRow && allHeaders.length > 0;
    const headerRowIndex = bannerEnabled ? 2 : 1;

    const ws = workbook.addWorksheet(safeName, {
      views: [
        {
          rightToLeft,
          ...(effStyle.freezeHeader || effStyle.freezeColumns > 0
            ? {
                state: 'frozen' as const,
                xSplit: effStyle.freezeColumns,
                ySplit: effStyle.freezeHeader ? headerRowIndex : 0,
              }
            : {}),
          showGridLines: effStyle.showGridlines,
        },
      ],
    });
    applyExcelPrintSetup(ws, effStyle, {
      fallbackTitle: options.programName,
      headerRowCount: headerRowIndex,
    });

    if (bannerEnabled) {
      const bannerTitle =
        effStyle.printTitle.trim() ||
        options.programName?.trim() ||
        safeName;
      const bannerParts = [bannerTitle];
      if (effStyle.bannerSubtitle.trim()) {
        bannerParts.push(effStyle.bannerSubtitle.trim());
      }
      if (effStyle.includeExportDateInBanner) {
        const now = new Date();
        const dd = String(now.getDate()).padStart(2, '0');
        const mm = String(now.getMonth() + 1).padStart(2, '0');
        const yyyy = String(now.getFullYear());
        bannerParts.push(
          options.language === 'en' ? `Exported ${dd}-${mm}-${yyyy}` : `تاريخ التصدير: ${dd}-${mm}-${yyyy}`
        );
      }
      const bannerText = bannerParts.join('  —  ');
      const bannerRow = ws.addRow(allHeaders.map((_, idx) => (idx === 0 ? bannerText : '')));
      bannerRow.height = Math.max(30, effStyle.headerFontSize * 2.5);
      if (allHeaders.length > 1) {
        ws.mergeCells(1, 1, 1, allHeaders.length);
      }
      for (let colNum = 1; colNum <= allHeaders.length; colNum += 1) {
        const bCell = bannerRow.getCell(colNum);
        bCell.fill = excelHeaderFill(headerHex);
        bCell.font = {
          name: effStyle.headerFontName,
          size: Math.min(20, effStyle.headerFontSize + 2),
          bold: true,
          color: { argb: `FF${effStyle.headerFontColor.replace('#', '').toUpperCase()}` },
        };
        bCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        bCell.border = excelHeaderBorders(effStyle, headerHex);
      }
    }

    const headerRow = ws.addRow(allHeaders);
    headerRow.height = resolvedHeaderRowHeight(effStyle, 30, 2.6);
    const summaryWidths = [6, 14, 16, 20, 15, 16, 21, 15, 17];
    const measuredColWidths = allHeaders.map((hdr, idx) => {
      const colMeta = !isSummary ? resolvedColumns[idx] : undefined;
      const explicitWidth =
        !isSummary && colMeta
          ? (customColumnWidths[colMeta.key] ??
              (colMeta.customId ? customColumnWidths[colMeta.customId] : undefined) ??
              customColumnWidths[colMeta.title])
          : undefined;
      const isImageCol =
        colMeta?.key === 'صورة قبل' ||
        colMeta?.key === 'صورة بعد' ||
        (colMeta?.isCustom && colMeta.customType === 'image');
      if (explicitWidth !== undefined) {
        return Math.max(explicitWidth, isImageCol ? FLOATING_IMAGE_COLUMN_WIDTH : 6);
      }
      const base = isSummary
        ? (summaryWidths[idx] ?? 16)
        : Math.max(
            COLUMN_WIDTHS[idx] ?? 18,
            isImageCol ? FLOATING_IMAGE_COLUMN_WIDTH : 0
          );
      return effStyle.autoColumnWidth
        ? Math.max(base, Math.min(36, String(hdr || '').length + 5))
        : base;
    });

    const cellBorders = excelCellBorders(effStyle);

    for (let colNum = 1; colNum <= allHeaders.length; colNum += 1) {
      const cell = headerRow.getCell(colNum);
      cell.fill = excelHeaderFill(headerHex);
      cell.font = excelHeaderFont(effStyle);
      cell.alignment = excelHeaderAlignment(effStyle);
      cell.border = excelHeaderBorders(effStyle, headerHex);
      const colMeta = !isSummary ? resolvedColumns[colNum - 1] : undefined;
      const explicitWidth =
        !isSummary && colMeta
          ? (customColumnWidths[colMeta.key] ??
              (colMeta.customId ? customColumnWidths[colMeta.customId] : undefined) ??
              customColumnWidths[colMeta.title])
          : undefined;
      const isImageCol =
        colMeta?.key === 'صورة قبل' ||
        colMeta?.key === 'صورة بعد' ||
        (colMeta?.isCustom && colMeta.customType === 'image');
      ws.getColumn(colNum).width =
        explicitWidth !== undefined
          ? Math.max(isImageCol ? FLOATING_IMAGE_COLUMN_WIDTH : 6, explicitWidth)
          : scaledColumnWidth(
              measuredColWidths[colNum - 1] ?? 18,
              effStyle,
              isImageCol ? FLOATING_IMAGE_COLUMN_WIDTH : 0
            );
    }

    rows.forEach((rec, index) => {
      const seq = index + 1;
      const excelRowNum = headerRowIndex + seq;
      const rowValues = isSummary
        ? [
            seq,
            rec.contractor,
            rec.location,
            String(rec.workOrder),
            rec.operationDate,
            rec.operationStartTime,
            rec.whatsappReceivedTime || '',
            rec.assignmentDate,
            rec.assignmentTime,
          ]
        : resolvedColumns.map((col) => {
            switch (col.key) {
              case 'م':
                return seq;
              case 'المقاول':
                return rec.contractor;
              case 'نوع البلاغ':
                return rec.reportType;
              case 'الموقع':
                return rec.location;
              case 'أمر العمل \\ العملية':
                return String(rec.workOrder);
              case 'تاريخ العملية':
                return rec.operationDate;
              case 'وقت بدء العملية':
                return rec.operationStartTime;
              case 'وقت الاستلام بالواتساب':
                return rec.whatsappReceivedTime || '';
              case 'تاريخ الإسناد':
                return rec.assignmentDate;
              case 'وقت إسناد العملية':
                return rec.assignmentTime;
              case 'مشكلة البلاغ':
                return rec.reportIssue || '';
              case 'التسجيل&للاسناد': {
                const safeDelay = recomputeReportDelayMinutes(rec);
                const opDateIdx = resolvedColumns.findIndex((c) => c.key === 'تاريخ العملية');
                const opTimeIdx = resolvedColumns.findIndex((c) => c.key === 'وقت بدء العملية');
                const asDateIdx = resolvedColumns.findIndex((c) => c.key === 'تاريخ الإسناد');
                const asTimeIdx = resolvedColumns.findIndex((c) => c.key === 'وقت إسناد العملية');
                if (opDateIdx !== -1 && opTimeIdx !== -1 && asDateIdx !== -1 && asTimeIdx !== -1) {
                  const F = getExcelColumnLetter(opDateIdx + 1);
                  const G = getExcelColumnLetter(opTimeIdx + 1);
                  const I = getExcelColumnLetter(asDateIdx + 1);
                  const J = getExcelColumnLetter(asTimeIdx + 1);
                  return {
                    formula: buildAssignmentDelayExcelFormula(
                      `${F}${excelRowNum}`,
                      `${G}${excelRowNum}`,
                      `${I}${excelRowNum}`,
                      `${J}${excelRowNum}`
                    ),
                    result: safeDelay,
                  };
                }
                return safeDelay;
              }
              case 'مشكلة الإسناد': {
                let issueText = (rec.assignmentIssue || '').trim();
                if (!issueText && rec.customValues) {
                  for (const [k, v] of Object.entries(rec.customValues)) {
                    const colDef = customColumns.find((c) => c.id === k || c.name === k);
                    if (isAssignmentIssueAlias(colDef?.name || k)) {
                      const val = String(v ?? '').trim();
                      if (val) {
                        issueText = val;
                        break;
                      }
                    }
                  }
                }
                return issueText;
              }
              case 'صورة قبل':
              case 'صورة بعد':
                return '';
              default: {
                const rawVal =
                  rec.customValues?.[col.customId || col.key] ??
                  rec.customValues?.[col.title] ??
                  '';
                if (col.customType === 'image') {
                  return '';
                }
                if (col.customType === 'number') {
                  const trimmed = String(rawVal).trim();
                  if (trimmed !== '') {
                    const num = Number(trimmed);
                    if (Number.isFinite(num)) return num;
                  }
                  return trimmed;
                }
                return rawVal;
              }
            }
          });

      if (effStyle.autoColumnWidth) {
        rowValues.forEach((val, colIdx) => {
          if (val !== null && val !== undefined && typeof val !== 'object') {
            const len = String(val).length + 4;
            if (len > measuredColWidths[colIdx]) {
              measuredColWidths[colIdx] = Math.min(44, len);
            }
          }
        });
      }

      const row = ws.addRow(rowValues);

      const hasCustomImage =
        !isSummary &&
        resolvedColumns.some((c) => {
          if (!c.isCustom || c.customType !== 'image') return false;
          const v =
            rec.customValues?.[c.customId || c.key] ??
            rec.customValues?.[c.title] ??
            '';
          return typeof v === 'string' && v.startsWith('data:image/');
        });
      const hasImages =
        !isSummary &&
        (Boolean(rec.beforeImageDataUrl || rec.afterImageDataUrl) || hasCustomImage);
      row.height = hasImages
        ? Math.max(FLOATING_IMAGE_ROW_HEIGHT, effStyle.rowHeight)
        : effStyle.rowHeight;

      const TEXT_PRESERVED_CORE_KEYS = new Set([
        'أمر العمل \\ العملية',
        'تاريخ العملية',
        'تاريخ الإسناد',
        'وقت بدء العملية',
        'وقت إسناد العملية',
        'وقت الاستلام بالواتساب',
      ]);
      const delayThreshold =
        options.maxDelayThreshold && options.maxDelayThreshold > 0
          ? options.maxDelayThreshold
          : 15;
      const isOverdueRow =
        !isSummary &&
        effStyle.highlightOverdueRows &&
        recomputeReportDelayMinutes(rec) > delayThreshold;
      const overdueFill = isOverdueRow ? excelOverdueFill(effStyle) : undefined;
      const numFmt = excelNumberFormatCode(effStyle);
      for (let colNum = 1; colNum <= allHeaders.length; colNum += 1) {
        const cell = row.getCell(colNum);
        cell.font = excelBodyFont(effStyle);
        cell.alignment = excelBodyAlignment(effStyle);
        cell.border = cellBorders;
        if (overdueFill) {
          cell.fill = overdueFill;
        } else if (effStyle.zebraStriping && seq % 2 === 0) {
          cell.fill = excelZebraFill(effStyle);
        }
        if (
          numFmt &&
          (typeof cell.value === 'number' ||
            (cell.value !== null &&
              typeof cell.value === 'object' &&
              'formula' in (cell.value as unknown as Record<string, unknown>)))
        ) {
          cell.numFmt = numFmt;
        }
        const colMeta = !isSummary ? resolvedColumns[colNum - 1] : undefined;
        if (
          (isSummary
            ? colNum === 4 || colNum === 5 || colNum === 6 || colNum === 7 || colNum === 8 || colNum === 9
            : Boolean(colMeta && TEXT_PRESERVED_CORE_KEYS.has(colMeta.key))) ||
          (colMeta?.isCustom &&
            (colMeta.customType === 'date' || colMeta.customType === 'time'))
        ) {
          cell.numFmt = '@';
        }
      }

      const beforeColIdx = resolvedColumns.findIndex((c) => c.key === 'صورة قبل');
      const afterColIdx = resolvedColumns.findIndex((c) => c.key === 'صورة بعد');

      if (!isSummary && beforeColIdx !== -1 && rec.beforeImageDataUrl) {
        addFloatingCellImage(workbook, ws, rec.beforeImageDataUrl, beforeColIdx, excelRowNum - 1);
      }

      if (!isSummary && afterColIdx !== -1 && rec.afterImageDataUrl) {
        addFloatingCellImage(workbook, ws, rec.afterImageDataUrl, afterColIdx, excelRowNum - 1);
      }

      if (!isSummary) {
        resolvedColumns.forEach((col, colIdx) => {
          if (!col.isCustom || col.customType !== 'image') return;
          const dataUrl =
            rec.customValues?.[col.customId || col.key] ??
            rec.customValues?.[col.title] ??
            '';
          if (typeof dataUrl === 'string') {
            addFloatingCellImage(workbook, ws, dataUrl, colIdx, excelRowNum - 1);
          }
        });
      }
    });

    if (effStyle.autoColumnWidth) {
      measuredColWidths.forEach((w, idx) => {
        const colMeta = !isSummary ? resolvedColumns[idx] : undefined;
        const explicitWidth =
          !isSummary && colMeta
            ? (customColumnWidths[colMeta.key] ??
                (colMeta.customId ? customColumnWidths[colMeta.customId] : undefined) ??
                customColumnWidths[colMeta.title])
            : undefined;
        if (explicitWidth !== undefined) return;
        const isImageCol =
          colMeta?.key === 'صورة قبل' ||
          colMeta?.key === 'صورة بعد' ||
          (colMeta?.isCustom && colMeta.customType === 'image');
        ws.getColumn(idx + 1).width = scaledColumnWidth(
          w,
          effStyle,
          isImageCol ? FLOATING_IMAGE_COLUMN_WIDTH : 0
        );
      });
    }

    if (effStyle.includeSummaryRow && rows.length > 0) {
      const delayThreshold =
        options.maxDelayThreshold && options.maxDelayThreshold > 0
          ? options.maxDelayThreshold
          : 15;
      const overdueCount = rows.reduce(
        (count, r) => count + (recomputeReportDelayMinutes(r) > delayThreshold ? 1 : 0),
        0
      );
      const avgDelay = Math.round(
        rows.reduce((sum, r) => sum + clampDelayForAverage(recomputeReportDelayMinutes(r)), 0) /
          rows.length
      );
      const delayColIdx = !isSummary
        ? resolvedColumns.findIndex((c) => c.key === 'التسجيل&للاسناد')
        : -1;
      const summaryTitle =
        effStyle.summaryLabel.trim() || (options.language === 'en' ? 'Total' : 'الإجمالي');
      const totalsValues = allHeaders.map((_, colIdx) => {
        if (colIdx === 0) return summaryTitle;
        if (colIdx === 1)
          return options.language === 'en'
            ? `${rows.length} records`
            : `${rows.length} سجل`;
        if (effStyle.highlightOverdueRows && colIdx === 2 && colIdx !== delayColIdx) {
          return options.language === 'en'
            ? `Overdue: ${overdueCount}`
            : `متأخرة: ${overdueCount}`;
        }
        if (colIdx === delayColIdx)
          return options.language === 'en'
            ? `Avg: ${avgDelay}m`
            : `متوسط: ${avgDelay} د`;
        return '';
      });
      const totalsRow = ws.addRow(totalsValues);
      totalsRow.height = Math.max(26, effStyle.rowHeight);
      for (let colNum = 1; colNum <= allHeaders.length; colNum += 1) {
        const cell = totalsRow.getCell(colNum);
        cell.font = excelBodyFont(effStyle, {
          bold: true,
          color: { argb: `FF${headerHex}` },
        });
        cell.fill = excelSummaryFill(effStyle);
        cell.alignment = excelBodyAlignment(effStyle);
        cell.border = {
          top: { style: 'medium', color: { argb: `FF${headerHex}` } },
          bottom: { style: 'double', color: { argb: `FF${headerHex}` } },
          left: cellBorders.left,
          right: cellBorders.right,
        };
      }
    }

    const lastRow = Math.max(headerRowIndex, rows.length + headerRowIndex);
    if (effStyle.autoFilter) ws.autoFilter = `A${headerRowIndex}:${lastColLetter}${lastRow}`;
  }

  const rawBuffer = await workbook.xlsx.writeBuffer();
  const normalizedBuffer = await normalizeFloatingCellAnchors(rawBuffer);
  return new Blob([normalizedBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
