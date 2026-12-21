import { loadExcelJS } from './exceljsLazy';
import {
  excelNumberFormatCode,
  loadExcelStyleConfig,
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
  excelSummaryFill,
  excelZebraFill,
  resolvedHeaderRowHeight,
  scaledColumnWidth,
} from './excelStyleApply';
import {
  dedupeExportHeaders,
  sanitizeExcelSheetName,
} from './excelExportStability';
import {
  addFloatingCellImage,
  ensureExcelCompatibleImage,
  FLOATING_IMAGE_COLUMN_WIDTH,
  FLOATING_IMAGE_ROW_HEIGHT,
  normalizeFloatingCellAnchors,
} from './excelImageAnchor';
import { buildFlowmeterInsights, computeFlowmeterAnalysis } from './flowmeterAnalysis';
import type { CodeTemplateDefinition } from './templatesClient';
import type { SupportedLanguage } from './i18n';
import {
  computeCodeIndicator,
  computeRegionIndicators,
  flowmeterQuantity,
  monthDayDates,
  type FlowmeterMonthData,
  type FlowmeterRegion,
} from './flowmeterMonthlyTemplate';

function resolveStyle(
  styleConfig?: Partial<ExcelTableStyleConfig>
): { style: ExcelTableStyleConfig; headerHex: string } {
  const style = normalizeExcelStyleConfig(styleConfig ?? loadExcelStyleConfig());
  const headerHex = resolveEffectiveExcelHeaderColor(style)
    .replace('#', '')
    .toUpperCase();
  return { style, headerHex };
}

function colLetter(colNum: number): string {
  let num = colNum;
  let letters = '';
  while (num > 0) {
    const rem = (num - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    num = Math.floor((num - 1) / 26);
  }
  return letters || 'A';
}


/**
 * تصدير قالب قراءة الفلوميتر الشهري بنفس روح الملف المرجعي:
 * ورقة RTL، CITY + اسم المدينة/قرية، لكل يوم قبل/بعد/الكمية بصيغة حية
 * (الكمية = بعد - قبل)، TOTAL مجموع الكميات، عمود صورة القراءة
 * (صورة مضمّنة عند توفرها)، ثم أعمدة مؤشرات لكل منطقة.
 */
export async function exportFlowmeterMonthlyToExcelBlob(params: {
  year: number;
  month: number;
  regions: readonly FlowmeterRegion[];
  data: FlowmeterMonthData;
  photos: Record<string, string>;
  previousData?: FlowmeterMonthData;
  previousDates?: string[];
  styleConfig?: Partial<ExcelTableStyleConfig>;
  language?: SupportedLanguage;
}): Promise<Blob> {
  const language = params.language ?? 'ar';
  const ar = language === 'ar';
  const tr = (arabic: string, english: string) => ar ? arabic : english;
  const { style, headerHex } = resolveStyle(params.styleConfig);
  const photos: Record<string, string> = {};
  for (const [k, v] of Object.entries(params.photos)) {
    photos[k] = v ? await ensureExcelCompatibleImage(v) : v;
  }
  params = { ...params, photos };
  const ExcelJS = await loadExcelJS();
  const workbook = new ExcelJS.Workbook();
  const dates = monthDayDates(params.year, params.month);
  const mainSheetName = sanitizeExcelSheetName(
    style.customSheetName || tr('قراءة الفلوميتر + الكمية', 'Flowmeter Reading + Quantity'),
    tr('قراءة الفلوميتر + الكمية', 'Flowmeter Reading + Quantity')
  );
  const ws = workbook.addWorksheet(mainSheetName, {
    views: [
      {
        rightToLeft: resolveSheetRightToLeft(style, language),
        ...(style.freezeHeader || style.freezeColumns > 0
          ? {
              state: 'frozen' as const,
              xSplit: Math.max(2, style.freezeColumns),
              ySplit: style.freezeHeader ? 2 : 0,
            }
          : {}),
        showGridLines: style.showGridlines,
      },
    ],
  });
  applyExcelPrintSetup(ws as never, style, {
    fallbackTitle: tr('قراءة الفلوميتر + الكمية', 'Flowmeter Reading + Quantity'),
    headerRowCount: 2,
  });

  const leading = 2;
  const subCols = 3;
  const totalCol = leading + 1 + dates.length * subCols;
  const photoCol = totalCol + 1;
  const indicatorHeaders = ar
    ? ['المتوسط اليومي', 'أعلى يوم (الكمية)', 'أعلى يوم (التاريخ)', 'الأيام المعبأة', 'نسبة الاكتمال %', 'آخر قراءة']
    : ['Daily average', 'Peak day (quantity)', 'Peak day (date)', 'Filled days', 'Completion %', 'Last reading'];
  const lastCol = photoCol + indicatorHeaders.length;

  const row1: Array<string | number> = [tr('CITY', 'CITY'), tr('اسم المدينة/ قرية', 'Location / Village')];
  const row2: Array<string | number> = ['', ''];
  dates.forEach((d) => {
    row1.push(d, '', '');
    row2.push(tr('قبل', 'Before'), tr('بعد', 'After'), tr('الكمية', 'Quantity'));
  });
  row1.push(`${params.year}-${String(params.month).padStart(2, '0')}`, tr('صورة القراءة', 'Reading photo'), tr('مؤشرات المنطقة', 'Location indicators'), ...indicatorHeaders.slice(1).map(() => ''));
  row2.push(tr('TOTAL', 'TOTAL'), tr('صورة القراءة', 'Reading photo'), ...indicatorHeaders);

  const r1 = ws.addRow(row1);
  const r2 = ws.addRow(row2);
  const flowH = resolvedHeaderRowHeight(style, 28, 2.4);
  r1.height = flowH;
  r2.height = flowH;
  ws.mergeCells(1, 1, 2, 1);
  ws.mergeCells(1, 2, 2, 2);
  dates.forEach((_, i) => {
    const start = leading + 1 + i * subCols;
    ws.mergeCells(1, start, 1, start + subCols - 1);
  });
  ws.mergeCells(1, photoCol, 2, photoCol);
  ws.mergeCells(1, photoCol + 1, 1, lastCol);
  [r1, r2].forEach((row) => {
    for (let c = 1; c <= lastCol; c += 1) {
      const cell = row.getCell(c);
      cell.fill = excelHeaderFill(headerHex) as never;
      cell.font = excelHeaderFont(style) as never;
      cell.alignment = excelHeaderAlignment(style) as never;
      cell.border = excelHeaderBorders(style, headerHex) as never;
    }
  });

  ws.getColumn(1).width = scaledColumnWidth(24, style);
  ws.getColumn(2).width = scaledColumnWidth(36, style);
  dates.forEach((_, i) => {
    const start = leading + 1 + i * subCols;
    ws.getColumn(start).width = scaledColumnWidth(14, style);
    ws.getColumn(start + 1).width = scaledColumnWidth(14, style);
    ws.getColumn(start + 2).width = scaledColumnWidth(14, style);
  });
  ws.getColumn(totalCol).width = scaledColumnWidth(16, style);
  ws.getColumn(photoCol).width = scaledColumnWidth(20, style, FLOATING_IMAGE_COLUMN_WIDTH);
  indicatorHeaders.forEach((_, i) => {
    ws.getColumn(photoCol + 1 + i).width = scaledColumnWidth(17, style);
  });

  params.regions.forEach((region, idx) => {
    const excelRow = 3 + idx;
    const entries = params.data[region.name] || {};
    const indicators = computeRegionIndicators(entries, dates);
    const values: Array<string | number | { formula: string; result: number }> = [region.city, region.name];
    const qtyRefs: string[] = [];
    dates.forEach((date, dIdx) => {
      const start = leading + 1 + dIdx * subCols;
      const entry = entries[date];
      values.push(entry?.before ?? '');
      values.push(entry?.after ?? '');
      const qty = flowmeterQuantity(entry);
      values.push({
        formula: `IF(OR(${colLetter(start)}${excelRow}="",${colLetter(start + 1)}${excelRow}=""),"",${colLetter(start + 1)}${excelRow}-${colLetter(start)}${excelRow})`,
        result: qty ?? 0,
      });
      qtyRefs.push(`${colLetter(start + 2)}${excelRow}`);
    });
    values.push({ formula: `SUM(${qtyRefs.join(',')})`, result: indicators.total });
    const photo = params.photos[region.name] || '';
    values.push(photo && !photo.startsWith('data:image/') ? photo : '');
    values.push(
      Math.round(indicators.dailyAverage * 100) / 100,
      indicators.maxDay?.quantity ?? '',
      indicators.maxDay?.date ?? '',
      indicators.filledDays,
      indicators.completionPercent,
      indicators.lastReading?.value ?? ''
    );
    const row = ws.addRow(values);
    row.height = photo.startsWith('data:image/') ? Math.max(FLOATING_IMAGE_ROW_HEIGHT, style.rowHeight) : style.rowHeight;
    for (let c = 1; c <= lastCol; c += 1) {
      const cell = row.getCell(c);
      cell.font = excelBodyFont(style, { bold: c <= 2 || c === totalCol }) as never;
      cell.alignment = {
        horizontal: c <= 2 ? 'right' : style.textAlign,
        vertical: 'middle',
        wrapText: style.wrapText,
      } as never;
      cell.border = excelCellBorders(style) as never;
      const fmt = excelNumberFormatCode(style);
      if (fmt && c > 2 && c !== photoCol) cell.numFmt = fmt;
      if (style.zebraStriping && idx % 2 === 1) {
        cell.fill = excelZebraFill(style) as never;
      }
    }
    // صورة قراءة عائمة مرتبطة بخليتها: تكبر وتصغر مع العمود والصف
    addFloatingCellImage(workbook, ws as never, photo, photoCol - 1, excelRow - 1);
  });

  const firstData = 3;
  const lastData = 2 + params.regions.length;
  if (params.regions.length > 0) {
    const totals: Array<string | number | { formula: string; result: number }> = ['TOTAL', ''];
    dates.forEach((date, dIdx) => {
      const start = leading + 1 + dIdx * subCols;
      const qtyCol = colLetter(start + 2);
      const dayTotal = params.regions.reduce(
        (sum, region) => sum + (flowmeterQuantity(params.data[region.name]?.[date]) ?? 0),
        0
      );
      totals.push('', '', {
        formula: `SUM(${qtyCol}${firstData}:${qtyCol}${lastData})`,
        result: dayTotal,
      });
    });
    const grand = params.regions.reduce(
      (sum, region) => sum + computeRegionIndicators(params.data[region.name], dates).total,
      0
    );
    totals.push({
      formula: `SUM(${colLetter(totalCol)}${firstData}:${colLetter(totalCol)}${lastData})`,
      result: grand,
    });
    totals.push('', ...indicatorHeaders.map(() => ''));
    const totalsRow = ws.addRow(totals);
    totalsRow.height = Math.max(26, style.rowHeight);
    for (let c = 1; c <= lastCol; c += 1) {
      const cell = totalsRow.getCell(c);
      cell.font = excelBodyFont(style, { bold: true, color: { argb: `FF${headerHex}` } }) as never;
      cell.fill = excelSummaryFill(style) as never;
      cell.alignment = excelBodyAlignment(style) as never;
      cell.border = excelCellBorders(style) as never;
    }
  }
  if (style.autoFilter) ws.autoFilter = `A2:${colLetter(lastCol)}${Math.max(2, lastData)}`;

  // ورقة ثانية: المؤشرات والتحليل (لا تمس صيغ الورقة الأولى الحية)
  const analysis = computeFlowmeterAnalysis({
    data: params.data,
    dates,
    regions: params.regions,
    previousData: params.previousData,
    previousDates: params.previousDates,
  });
  const aws = workbook.addWorksheet(tr('المؤشرات والتحليل', 'Indicators & Analysis'), {
    views: [{ rightToLeft: resolveSheetRightToLeft(style, language), showGridLines: true }],
  });
  aws.getColumn(1).width = 42;
  aws.getColumn(2).width = 22;
  aws.getColumn(3).width = 22;
  aws.getColumn(4).width = 22;
  aws.getColumn(5).width = 22;
  const titleRow = aws.addRow([`${tr('المؤشرات والتحليل', 'Indicators & Analysis')} — ${params.year}-${String(params.month).padStart(2, '0')}`]);
  titleRow.getCell(1).font = { name: style.headerFontName, size: 13, bold: true, color: { argb: `FF${headerHex}` } } as never;
  const summaryRows: Array<[string, string | number]> = [
    [tr('إجمالي كمية الشهر', 'Monthly quantity total'), analysis.total],
    [tr('المتوسط اليومي (أيام معبأة)', 'Daily average (filled days)'), analysis.dailyAverage],
    [tr('أعلى منطقة', 'Top location'), analysis.topRegion ? `${analysis.topRegion.name} (${analysis.topRegion.total})` : '—'],
    [tr('نسبة اكتمال التعبئة %', 'Entry completion %'), analysis.completionPercent],
    [tr('المناطق المعبأة', 'Locations with entries'), `${analysis.filledRegions}/${analysis.regionsCount}`],
    [tr('قراءات سالبة', 'Negative readings'), analysis.negatives.length],
    [tr('قفزات شاذة', 'Unusual spikes'), analysis.spikes.length],
    [tr('يوم الذروة', 'Peak day'), analysis.peakDay ? `${analysis.peakDay.date} (${analysis.peakDay.total})` : '—'],
    [tr('إجمالي الشهر السابق', 'Previous-month total'), analysis.previous.hasData ? analysis.previous.total : tr('لا توجد بيانات', 'No data')],
    [tr('نسبة التغير عن الشهر السابق %', 'Change vs. previous month %'), analysis.previous.changePercent ?? '—'],
  ];
  for (const [label, value] of summaryRows) {
    const row = aws.addRow([label, value]);
    row.getCell(1).font = { name: style.headerFontName, size: 11, bold: true } as never;
    row.getCell(2).font = { name: style.headerFontName, size: 11 } as never;
  }
  aws.addRow([]);
  const rankHeader = aws.addRow([tr('ترتيب المناطق', 'Location ranking'), tr('إجمالي الشهر', 'Monthly total'), tr('النسبة من الإجمالي %', 'Share of total %'), tr('الأيام المعبأة', 'Filled days'), tr('التغير عن الشهر السابق %', 'Change vs. previous month %')]);
  rankHeader.eachCell((cell) => {
    cell.fill = excelHeaderFill(headerHex) as never;
    cell.font = excelHeaderFont(style) as never;
    cell.alignment = excelHeaderAlignment(style) as never;
  });
  for (const r of analysis.ranking) {
    aws.addRow([r.name, r.total, r.sharePercent, r.filledDays, r.changePercent ?? '—']);
  }
  aws.addRow([]);
  const dailyHeader = aws.addRow([tr('التاريخ', 'Date'), tr('إجمالي الكمية اليومي', 'Daily quantity total'), tr('عدد المناطق المعبأة', 'Locations with entries')]);
  dailyHeader.eachCell((cell) => {
    cell.fill = excelHeaderFill(headerHex) as never;
    cell.font = excelHeaderFont(style) as never;
    cell.alignment = excelHeaderAlignment(style) as never;
  });
  for (const d of analysis.dailyTotals) {
    aws.addRow([d.date, d.total, d.filledRegions]);
  }
  aws.addRow([]);
  const insightsTitle = aws.addRow([tr('تحليل وتنبيهات تلقائية', 'Analysis & automatic alerts')]);
  insightsTitle.getCell(1).font = { name: style.headerFontName, size: 11, bold: true } as never;
  for (const line of buildFlowmeterInsights(analysis, language)) {
    const row = aws.addRow([line]);
    row.getCell(1).alignment = { wrapText: true, vertical: 'middle' };
    row.height = 30;
  }

  const buffer = await normalizeFloatingCellAnchors(await workbook.xlsx.writeBuffer());
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/** تصدير قالب مصمم بالكود: صفوف/مناطق × أعمدة معرّفة + مؤشرات في الأسفل. */
function localizeCodeIndicatorKind(
  kind: CodeTemplateDefinition['indicators'][number]['kind'],
  language: SupportedLanguage
): string {
  if (language === 'en') return kind;
  const labels: Record<CodeTemplateDefinition['indicators'][number]['kind'], string> = {
    sum: 'المجموع',
    average: 'المتوسط',
    max: 'الأقصى',
    min: 'الأدنى',
    count: 'العدد',
    completion: 'نسبة الإكمال',
  };
  return labels[kind];
}

/** تصدير قالب مصمم بالكود: صفوف/مناطق × أعمدة معرّفة + مؤشرات في الأسفل. */
export async function exportCodeTemplateToExcelBlob(params: {
  definition: CodeTemplateDefinition;
  values: Record<string, Record<string, string>>;
  styleConfig?: Partial<ExcelTableStyleConfig>;
  language?: SupportedLanguage;
}): Promise<Blob> {
  const { style, headerHex } = resolveStyle(params.styleConfig);
  const ExcelJS = await loadExcelJS();
  const workbook = new ExcelJS.Workbook();
  const { definition } = params;
  const language = params.language ?? 'ar';
  const values: Record<string, Record<string, string>> = {};
  for (const [row, cols] of Object.entries(params.values)) {
    values[row] = {};
    for (const [k, v] of Object.entries(cols)) {
      values[row][k] =
        typeof v === 'string' && v.startsWith('data:image/')
          ? await ensureExcelCompatibleImage(v)
          : v;
    }
  }
  const codeSheetName = sanitizeExcelSheetName(
    style.customSheetName || definition.name,
    language === 'en' ? 'Template' : 'قالب'
  );
  const ws = workbook.addWorksheet(codeSheetName, {
    views: [
      {
        rightToLeft: resolveSheetRightToLeft(style, language),
        ...(style.freezeHeader || style.freezeColumns > 0
          ? {
              state: 'frozen' as const,
              xSplit: Math.max(1, style.freezeColumns),
              ySplit: style.freezeHeader ? 1 : 0,
            }
          : {}),
        showGridLines: style.showGridlines,
      },
    ],
  });
  applyExcelPrintSetup(ws as never, style, {
    fallbackTitle: definition.name,
    headerRowCount: 1,
  });
  const firstHeader = language === 'en' ? 'Row / Region' : 'الصف / المنطقة';
  const codeHeaders = dedupeExportHeaders([firstHeader, ...definition.columns.map((c) => c.name)]);
  const header = ws.addRow(codeHeaders);
  header.height = resolvedHeaderRowHeight(style, 28, 2.4);
  for (let c = 1; c <= codeHeaders.length; c += 1) {
    const cell = header.getCell(c);
    cell.fill = excelHeaderFill(headerHex) as never;
    cell.font = excelHeaderFont(style) as never;
    cell.alignment = excelHeaderAlignment(style) as never;
    cell.border = excelHeaderBorders(style, headerHex) as never;
  }
  ws.getColumn(1).width = scaledColumnWidth(32, style);
  definition.columns.forEach((col, i) => {
    ws.getColumn(i + 2).width =
      col.type === 'image'
        ? scaledColumnWidth(20, style, FLOATING_IMAGE_COLUMN_WIDTH)
        : scaledColumnWidth(18, style);
  });
  const rows = definition.rows.length > 0 ? definition.rows : [language === 'en' ? 'Row 1' : 'صف 1'];
  rows.forEach((rowLabel, idx) => {
    const rowValues: Array<string | number> = [rowLabel];
    const pending: Array<{ col: number; dataUrl: string }> = [];
    definition.columns.forEach((col, cIdx) => {
      const raw = values[rowLabel]?.[col.id] ?? values[rowLabel]?.[col.name] ?? '';
      if (col.type === 'image' && raw.startsWith('data:image/')) {
        rowValues.push('');
        pending.push({ col: cIdx + 1, dataUrl: raw });
      } else if (col.type === 'number' && raw !== '' && Number.isFinite(Number(raw))) {
        rowValues.push(Number(raw));
      } else {
        rowValues.push(raw);
      }
    });
    const row = ws.addRow(rowValues);
    row.height = pending.length ? Math.max(FLOATING_IMAGE_ROW_HEIGHT, style.rowHeight) : style.rowHeight;
    row.eachCell((cell) => {
      cell.font = excelBodyFont(style) as never;
      cell.alignment = excelBodyAlignment(style) as never;
      cell.border = excelCellBorders(style) as never;
      const fmt = excelNumberFormatCode(style);
      if (fmt && typeof cell.value === 'number') cell.numFmt = fmt;
      if (style.zebraStriping && idx % 2 === 1) cell.fill = excelZebraFill(style) as never;
    });
    for (const img of pending) {
      addFloatingCellImage(workbook, ws as never, img.dataUrl, img.col, idx + 1);
    }
  });
  if (style.autoFilter) {
    ws.autoFilter = `A1:${colLetter(definition.columns.length + 1)}${rows.length + 1}`;
  }
  if (definition.indicators.length > 0) {
    ws.addRow([]);
    const title = ws.addRow([language === 'en' ? 'Indicators' : 'المؤشرات']);
    title.getCell(1).font = excelHeaderFont(style) as never;
    title.getCell(1).fill = excelHeaderFill(headerHex) as never;
    title.getCell(1).alignment = excelHeaderAlignment(style) as never;
    title.getCell(1).border = excelHeaderBorders(style, headerHex) as never;
    for (const ind of definition.indicators) {
      const col = definition.columns.find((c) => c.name === ind.column || c.id === ind.column);
      const nums = rows.map((r) => {
        const raw = col ? values[r]?.[col.id] ?? values[r]?.[col.name] ?? '' : '';
        const n = Number(raw);
        return raw !== '' && Number.isFinite(n) ? n : null;
      });
      const indRow = ws.addRow([
        ind.label || `${ind.column} (${localizeCodeIndicatorKind(ind.kind, language)})`,
        Math.round(computeCodeIndicator(nums, ind.kind, rows.length) * 100) / 100,
      ]);
      indRow.height = style.rowHeight;
      indRow.eachCell((cell) => {
        cell.font = excelBodyFont(style, { bold: true }) as never;
        cell.alignment = excelBodyAlignment(style) as never;
        cell.border = excelCellBorders(style) as never;
        const fmt = excelNumberFormatCode(style);
        if (fmt && typeof cell.value === 'number') cell.numFmt = fmt;
      });
    }
  }
  const buffer = await normalizeFloatingCellAnchors(await workbook.xlsx.writeBuffer());
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
