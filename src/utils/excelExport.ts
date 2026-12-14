import type * as ExcelJS from 'exceljs';
import { loadExcelJS } from './exceljsLazy';
import JSZip from 'jszip';
import {
  EXCEL_COLUMNS,
  formatArabicMonthLabel,
  getTodayDDMMYYYY,
  groupReportsByExportMode,
  resolveAllColumns,
  type CustomColumn,
  type ExportGroupingMode,
  type ReportRecord,
} from './reportLogic';
import {
  DEFAULT_EXCEL_STYLE_CONFIG,
  resolveEffectiveExcelHeaderColor,
  type ExcelTableStyleConfig,
} from './excelStyleConfig';
import type { SupportedLanguage } from './i18n';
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

function assignmentFormula(rowIdx: number): string {
  return `IFERROR(ROUND(((DATE(VALUE(RIGHT(I${rowIdx},4)),VALUE(MID(I${rowIdx},4,2)),VALUE(LEFT(I${rowIdx},2)))+TIMEVALUE(J${rowIdx}))-(DATE(VALUE(RIGHT(F${rowIdx},4)),VALUE(MID(F${rowIdx},4,2)),VALUE(LEFT(F${rowIdx},2)))+TIMEVALUE(G${rowIdx})))*1440,0),0)`;
}

function getImageExtension(dataUrl: string): 'png' | 'jpeg' {
  if (dataUrl.startsWith('data:image/png')) return 'png';
  return 'jpeg';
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
  styleConfig?: ExcelTableStyleConfig;
  activeAccentColor?: string;
  language?: SupportedLanguage;
  programName?: string;
  flowmeterLocations?: string[];
  sharedFlowmeterGroups?: FlowmeterGroupMap;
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

  const totalColIdx = leadingCols + dates.length * subCols;
  const totalColLetter = getExcelColumnLetter(totalColIdx);

  const ws = workbook.addWorksheet(safeName, {
    views: [
      {
        rightToLeft,
        ...(effStyle.freezeHeader ? { state: 'frozen', xSplit: 1, ySplit: 2 } : {}),
        showGridLines: effStyle.showGridlines,
      },
    ],
  });

  const monthHeaderLabel = options.selectedMonth
    ? formatArabicMonthLabel(options.selectedMonth)
    : safeName;

  const row1Values: Array<string | number> = isDailyPumping
    ? ['CITY', 'اسم المدينة/ قرية']
    : ['اسم المدينة/ قرية'];
  const row2Values: Array<string | number> = isDailyPumping
    ? ['(اختياري)', '']
    : [''];
  dates.forEach((_d, dIdx) => {
    row1Values.push(isoDates[dIdx]);
    for (let i = 1; i < subCols; i += 1) row1Values.push('');
    if (isDailyPumping) {
      row2Values.push(DAILY_PUMPING_DAY_SUBCOLUMNS[0], DAILY_PUMPING_DAY_SUBCOLUMNS[1], DAILY_PUMPING_DAY_SUBCOLUMNS[2], DAILY_PUMPING_DAY_SUBCOLUMNS[3]);
    } else {
      row2Values.push('صوره الفولمياتر', 'قرائة الفلومياتر', 'الكمية المستهلكه');
    }
  });
  row1Values.push(monthHeaderLabel);
  row2Values.push('TOTAL');

  const r1 = ws.addRow(row1Values);
  const r2 = ws.addRow(row2Values);
  r1.height = 28;
  r2.height = 28;

  // Merge leading columns (CITY + name for daily-pumping) and each date header block
  for (let lc = 1; lc <= leadingCols; lc += 1) {
    if (!ws.getCell(1, lc).master && !ws.getCell(2, lc).master) {
      ws.mergeCells(1, lc, 2, lc);
    }
  }
  dates.forEach((_d, dIdx) => {
    const startCol = leadingCols + dIdx * subCols;
    if (!ws.getCell(1, startCol).master && !ws.getCell(1, startCol + subCols - 1).master) {
      ws.mergeCells(1, startCol, 1, startCol + subCols - 1);
    }
  });

  const headerBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'medium', color: { argb: 'FF94A3B8' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  };
  const cellBorders: Partial<ExcelJS.Borders> = effStyle.showGridlines
    ? {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      }
    : {
        bottom: { style: 'hair', color: { argb: 'FFE2E8F0' } },
      };

  [r1, r2].forEach((hdrRow) => {
    for (let c = 1; c <= totalColIdx; c += 1) {
      const cell = hdrRow.getCell(c);
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: `FF${headerHex}` },
      };
      cell.font = {
        name: 'Cairo',
        size: 11,
        bold: true,
        color: { argb: 'FFFFFFFF' },
      };
      cell.alignment = {
        horizontal: 'center',
        vertical: 'middle',
        wrapText: true,
      };
      cell.border = headerBorder;
    }
  });

  ws.getColumn(1).width = isDailyPumping ? 18 : 34;
  if (isDailyPumping) {
    ws.getColumn(2).width = 34;
  }
  dates.forEach((_d, dIdx) => {
    const startCol = leadingCols + dIdx * subCols;
    if (isDailyPumping) {
      ws.getColumn(startCol).width = 14; // قبل
      ws.getColumn(startCol + 1).width = 14; // بعد
      ws.getColumn(startCol + 2).width = 16; // الكمية
      ws.getColumn(startCol + 3).width = 19; // صورة الفلوميتر
    } else {
      ws.getColumn(startCol).width = 19; // photo cell width
      ws.getColumn(startCol + 1).width = 16; // reading
      ws.getColumn(startCol + 2).width = 17; // consumed
    }
  });
  ws.getColumn(totalColIdx).width = 16;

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
      const startCol = leadingCols + dIdx * subCols;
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
            colIdxZeroBased: startCol + 2, // عمود الصورة الفرعي (الرابع)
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
    row.height = pendingImages.length > 0 ? 68 : 24;

    for (let c = 1; c <= totalColIdx; c += 1) {
      const cell = row.getCell(c);
      const isLocCol = c === 1;
      const isTotalCol = c === totalColIdx;
      const isCarriedCell = carriedReadingCols.has(c);
      const isNegativeCell = negativeDeltaCols.has(c);

      cell.font = {
        name: 'Cairo',
        size: 10,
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
      if (isNegativeCell) {
        // تنبيه واضح: القراءة بعد < قبل
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFFEE2E2' },
        };
        continue;
      }
      cell.alignment = {
        horizontal: isLocCol ? (rightToLeft ? 'right' : 'left') : 'center',
        vertical: 'middle',
        wrapText: true,
      };
      cell.border = cellBorders;
      if (effStyle.zebraStriping && idx % 2 === 1) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF8FAFC' },
        };
      }
    }

    for (const img of pendingImages) {
      const imgId = workbook.addImage({
        base64: img.dataUrl,
        extension: getImageExtension(img.dataUrl),
      });
      ws.addImage(imgId, {
        tl: { col: img.colIdxZeroBased + 0.05, row: excelRowNum - 1 + 0.06 },
        br: { col: img.colIdxZeroBased + 0.95, row: excelRowNum - 1 + 0.94 },
        editAs: 'twoCell',
      } as unknown as Parameters<typeof ws.addImage>[1]);
      // تضخيم ارتفاع الصف ليتسع للصورة العائمة
      const imgRow = ws.getRow(excelRowNum);
      if ((imgRow.height || 0) < 68) {
        imgRow.height = 68;
      }
    }
  });

  if (matrix.locations.length > 0) {
    const firstDataRow = 3;
    const lastDataRow = 2 + matrix.locations.length;
    const totalsValues: Array<string | number | { formula: string; result: number }> =
      isDailyPumping ? ['TOTAL', ''] : ['TOTAL'];
    dates.forEach((dateStr, dIdx) => {
      const startCol = leadingCols + dIdx * subCols;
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
    totalsRow.height = 26;
    for (let c = 1; c <= totalColIdx; c += 1) {
      const cell = totalsRow.getCell(c);
      cell.font = {
        name: 'Cairo',
        size: 10,
        bold: true,
        color: { argb: `FF${headerHex}` },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFE2E8F0' },
      };
      cell.alignment = {
        horizontal: 'center',
        vertical: 'middle',
      };
      cell.border = {
        top: { style: 'medium', color: { argb: `FF${headerHex}` } },
        bottom: { style: 'double', color: { argb: `FF${headerHex}` } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    }
  }

  const firstDataColLetter =
    leadingCols === 1 ? 'A' : getExcelColumnLetter(leadingCols + 1);
  const lastFilterRow = Math.max(2, 2 + matrix.locations.length);
  ws.autoFilter = `${firstDataColLetter}2:${totalColLetter}${lastFilterRow}`;
}

export async function exportReportsToExcelBlob(
  reports: ReportRecord[],
  customColumns: CustomColumn[] = [],
  targetMonthOrOptions?: string | ExcelExportOptions
): Promise<Blob> {
  const ExcelJSModule = await loadExcelJS();
  const workbook = new ExcelJSModule.Workbook();
  const options: ExcelExportOptions =
    typeof targetMonthOrOptions === 'string'
      ? { mode: 'selected_month', selectedMonth: targetMonthOrOptions }
      : targetMonthOrOptions ?? { mode: 'all_by_month' };

  workbook.creator = options.programName || 'نظام متابعة البلاغات';
  workbook.created = new Date();

  const isSummary = options.exportFormat === 'summary';
  const effStyle: ExcelTableStyleConfig = options.styleConfig ?? DEFAULT_EXCEL_STYLE_CONFIG;
  const headerHex = resolveEffectiveExcelHeaderColor(
    effStyle,
    options.activeAccentColor
  )
    .replace('#', '')
    .toUpperCase();
  const rightToLeft = options.language !== 'en';

  const sheetEntries = groupReportsByExportMode(
    reports,
    options.mode,
    options.selectedMonth
  );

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

  const allHeaders = isSummary
    ? [...SUMMARY_EXCEL_COLUMNS]
    : resolvedColumns.map((c) => c.title);
  const lastColLetter = getExcelColumnLetter(allHeaders.length);

  const usedSheetNames = new Set<string>();
  for (const { sheetName: rawName, rows } of sheetEntries) {
    let safeName = rawName.replace(/[\\/?*[\]:]/g, '-').slice(0, 31) || 'البلاغات';
    if (usedSheetNames.has(safeName)) {
      let suffix = 2;
      while (usedSheetNames.has(`${safeName.slice(0, 27)}_${suffix}`)) {
        suffix += 1;
      }
      safeName = `${safeName.slice(0, 27)}_${suffix}`;
    }
    usedSheetNames.add(safeName);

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

    const ws = workbook.addWorksheet(safeName, {
      views: [
        {
          rightToLeft,
          ...(effStyle.freezeHeader ? { state: 'frozen', ySplit: 1 } : {}),
          showGridLines: effStyle.showGridlines,
        },
      ],
    });

    const headerRow = ws.addRow(allHeaders);
    headerRow.height = 30;
    const summaryWidths = [6, 14, 16, 20, 15, 16, 21, 15, 17];
    const measuredColWidths = allHeaders.map((hdr, idx) => {
      const base = isSummary
        ? (summaryWidths[idx] ?? 16)
        : (COLUMN_WIDTHS[idx] ?? 18);
      return effStyle.autoColumnWidth
        ? Math.max(base, Math.min(36, String(hdr || '').length + 5))
        : base;
    });

    const cellBorders: Partial<ExcelJS.Borders> = effStyle.showGridlines
      ? {
          top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        }
      : {
          bottom: { style: 'hair', color: { argb: 'FFE2E8F0' } },
        };

    headerRow.eachCell((cell, colNum) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: `FF${headerHex}` },
      };
      cell.font = {
        name: 'Cairo',
        size: 11,
        bold: true,
        color: { argb: 'FFFFFFFF' },
      };
      cell.alignment = {
        horizontal: 'center',
        vertical: 'middle',
        wrapText: true,
      };
      cell.border = effStyle.showGridlines
        ? {
            top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            bottom: { style: 'medium', color: { argb: 'FF94A3B8' } },
            left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          }
        : {
            bottom: { style: 'medium', color: { argb: `FF${headerHex}` } },
          };
      ws.getColumn(colNum).width = measuredColWidths[colNum - 1] ?? 18;
    });

    rows.forEach((rec, index) => {
      const seq = index + 1;
      const excelRowNum = seq + 1;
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
                    formula: `IFERROR(ROUND(((DATE(VALUE(RIGHT(${I}${excelRowNum},4)),VALUE(MID(${I}${excelRowNum},4,2)),VALUE(LEFT(${I}${excelRowNum},2)))+TIMEVALUE(${J}${excelRowNum}))-(DATE(VALUE(RIGHT(${F}${excelRowNum},4)),VALUE(MID(${F}${excelRowNum},4,2)),VALUE(LEFT(${F}${excelRowNum},2)))+TIMEVALUE(${G}${excelRowNum})))*1440,0),0)`,
                    result: rec.assignmentDelayMinutes,
                  };
                }
                return rec.assignmentDelayMinutes;
              }
              case 'مشكلة الإسناد':
                return rec.assignmentIssue || '';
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
      row.height = hasImages ? 68 : 24;

      const woColIdx = resolvedColumns.findIndex((c) => c.key === 'أمر العمل \\ العملية');
      row.eachCell((cell, colNum) => {
        cell.font = {
          name: 'Cairo',
          size: 10,
          color: { argb: 'FF0F172A' },
        };
        cell.alignment = {
          horizontal: 'center',
          vertical: 'middle',
          wrapText: true,
        };
        cell.border = cellBorders;
        if (effStyle.zebraStriping && seq % 2 === 0) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFF8FAFC' },
          };
        }
        const colMeta = !isSummary ? resolvedColumns[colNum - 1] : undefined;
        if (
          (isSummary
            ? colNum === 4 || colNum === 5 || colNum === 8
            : (woColIdx !== -1 && colNum === woColIdx + 1) || colNum === 5) ||
          (colMeta?.isCustom &&
            (colMeta.customType === 'date' || colMeta.customType === 'time'))
        ) {
          cell.numFmt = '@';
        }
      });

      const beforeColIdx = resolvedColumns.findIndex((c) => c.key === 'صورة قبل');
      const afterColIdx = resolvedColumns.findIndex((c) => c.key === 'صورة بعد');

      if (!isSummary && beforeColIdx !== -1 && rec.beforeImageDataUrl) {
        const imgId = workbook.addImage({
          base64: rec.beforeImageDataUrl,
          extension: getImageExtension(rec.beforeImageDataUrl),
        });
        ws.addImage(imgId, {
          tl: { col: beforeColIdx + 0.05, row: excelRowNum - 1 + 0.06 },
          br: { col: beforeColIdx + 0.95, row: excelRowNum - 1 + 0.94 },
          editAs: 'twoCell',
        } as unknown as Parameters<typeof ws.addImage>[1]);
      }

      if (!isSummary && afterColIdx !== -1 && rec.afterImageDataUrl) {
        const imgId = workbook.addImage({
          base64: rec.afterImageDataUrl,
          extension: getImageExtension(rec.afterImageDataUrl),
        });
        ws.addImage(imgId, {
          tl: { col: afterColIdx + 0.05, row: excelRowNum - 1 + 0.06 },
          br: { col: afterColIdx + 0.95, row: excelRowNum - 1 + 0.94 },
          editAs: 'twoCell',
        } as unknown as Parameters<typeof ws.addImage>[1]);
      }

      if (!isSummary) {
        resolvedColumns.forEach((col, colIdx) => {
          if (!col.isCustom || col.customType !== 'image') return;
          const dataUrl =
            rec.customValues?.[col.customId || col.key] ??
            rec.customValues?.[col.title] ??
            '';
          if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
            const imgId = workbook.addImage({
              base64: dataUrl,
              extension: getImageExtension(dataUrl),
            });
            ws.addImage(imgId, {
              tl: { col: colIdx + 0.05, row: excelRowNum - 1 + 0.06 },
              br: { col: colIdx + 0.95, row: excelRowNum - 1 + 0.94 },
              editAs: 'twoCell',
            } as unknown as Parameters<typeof ws.addImage>[1]);
          }
        });
      }
    });

    if (effStyle.autoColumnWidth) {
      measuredColWidths.forEach((w, idx) => {
        ws.getColumn(idx + 1).width = w;
      });
    }

    if (effStyle.includeSummaryRow && rows.length > 0) {
      const avgDelay = Math.round(
        rows.reduce((sum, r) => sum + (Number(r.assignmentDelayMinutes) || 0), 0) /
          rows.length
      );
      const delayColIdx = !isSummary
        ? resolvedColumns.findIndex((c) => c.key === 'التسجيل&للاسناد')
        : -1;
      const totalsValues = allHeaders.map((_, colIdx) => {
        if (colIdx === 0) return options.language === 'en' ? 'Total' : 'الإجمالي';
        if (colIdx === 1)
          return options.language === 'en'
            ? `${rows.length} records`
            : `${rows.length} سجل`;
        if (colIdx === delayColIdx)
          return options.language === 'en'
            ? `Avg: ${avgDelay}m`
            : `متوسط: ${avgDelay} د`;
        return '';
      });
      const totalsRow = ws.addRow(totalsValues);
      totalsRow.height = 26;
      totalsRow.eachCell((cell) => {
        cell.font = {
          name: 'Cairo',
          size: 10,
          bold: true,
          color: { argb: `FF${headerHex}` },
        };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFE2E8F0' },
        };
        cell.alignment = {
          horizontal: 'center',
          vertical: 'middle',
        };
        cell.border = {
          top: { style: 'medium', color: { argb: `FF${headerHex}` } },
          bottom: { style: 'double', color: { argb: `FF${headerHex}` } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        };
      });
    }

    const lastRow = Math.max(1, rows.length + 1);
    ws.autoFilter = `A1:${lastColLetter}${lastRow}`;
  }

  const rawBuffer = await workbook.xlsx.writeBuffer();
  const normalizedBuffer = await normalizeFloatingCellAnchors(rawBuffer);
  return new Blob([normalizedBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

// Ensures every drawing image uses Excel 2007/2010/2012/2019/365 compatible
// floating twoCellAnchor (Move and size with cells) with non-zero xfrm extents
// and without Excel 2016+/365-only creationId or in-cell richData tags.
async function normalizeFloatingCellAnchors(
  rawBuffer: ArrayBuffer | Uint8Array
): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(rawBuffer);
  const drawingPaths = Object.keys(zip.files).filter((name) =>
    /^xl\/drawings\/drawing\d+\.xml$/i.test(name)
  );

  if (drawingPaths.length === 0) {
    if (rawBuffer instanceof Uint8Array) {
      return rawBuffer.slice().buffer;
    }
    return rawBuffer;
  }

  // Cell N/O dimensions: width ~19 chars (~1,314,450 EMUs), row height 68pt (863,600 EMUs)
  const PAD_X = 47625;
  const PAD_Y = 47625;
  const END_X = 1238250;
  const END_Y = 815975;
  const EXT_CX = END_X - PAD_X;
  const EXT_CY = END_Y - PAD_Y;

  for (const dPath of drawingPaths) {
    const file = zip.file(dPath);
    if (!file) continue;
    let xml = await file.async('string');

    // Normalize <xdr:twoCellAnchor ...> blocks to bind both corners inside the same cell
    xml = xml.replace(
      /<xdr:twoCellAnchor\b[^>]*>([\s\S]*?)<\/xdr:twoCellAnchor>/g,
      (_full, inner: string) => {
        const fromColMatch = /<xdr:from>[\s\S]*?<xdr:col>(\d+)<\/xdr:col>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>[\s\S]*?<\/xdr:from>/.exec(
          inner
        );
        if (!fromColMatch) {
          return `<xdr:twoCellAnchor editAs="twoCell">${inner}</xdr:twoCellAnchor>`;
        }
        const col = fromColMatch[1];
        const row = fromColMatch[2];

        const updated = inner
          .replace(
            /<xdr:from>[\s\S]*?<\/xdr:from>/,
            `<xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>${PAD_X}</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>${PAD_Y}</xdr:rowOff></xdr:from>`
          )
          .replace(
            /<xdr:to>[\s\S]*?<\/xdr:to>/,
            `<xdr:to><xdr:col>${col}</xdr:col><xdr:colOff>${END_X}</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>${END_Y}</xdr:rowOff></xdr:to>`
          )
          .replace(
            /<a:xfrm><a:off x="0" y="0"\s*\/><a:ext cx="0" cy="0"\s*\/><\/a:xfrm>/g,
            `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${EXT_CX}" cy="${EXT_CY}"/></a:xfrm>`
          )
          .replace(
            /<a:extLst><a:ext uri="\{FF2B5EF4-FFF2-40B4-BE49-F238E27FC236\}">[\s\S]*?<\/a:ext><\/a:extLst>/g,
            ''
          );

        return `<xdr:twoCellAnchor editAs="twoCell">${updated}</xdr:twoCellAnchor>`;
      }
    );

    zip.file(dPath, xml);
  }

  return zip.generateAsync({ type: 'arraybuffer' });
}
