import { loadExcelJS } from './exceljsLazy';
import { buildFlowmeterInsights, computeFlowmeterAnalysis } from './flowmeterAnalysis';
import type { CodeTemplateDefinition } from './templatesClient';
import {
  computeCodeIndicator,
  computeRegionIndicators,
  flowmeterQuantity,
  monthDayDates,
  type FlowmeterMonthData,
  type FlowmeterRegion,
} from './flowmeterMonthlyTemplate';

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

const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } } as const;
const HEADER_FONT = { name: 'Cairo', size: 11, bold: true, color: { argb: 'FFFFFFFF' } } as const;
const THIN_BORDER = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
} as const;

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
}): Promise<Blob> {
  const ExcelJS = await loadExcelJS();
  const workbook = new ExcelJS.Workbook();
  const dates = monthDayDates(params.year, params.month);
  const ws = workbook.addWorksheet('قراءة الفلوميتر + الكمية', {
    views: [{ rightToLeft: true, state: 'frozen', xSplit: 2, ySplit: 2, showGridLines: true }],
  });

  const leading = 2;
  const subCols = 3;
  const totalCol = leading + 1 + dates.length * subCols;
  const photoCol = totalCol + 1;
  const indicatorHeaders = ['المتوسط اليومي', 'أعلى يوم (الكمية)', 'أعلى يوم (التاريخ)', 'الأيام المعبأة', 'نسبة الاكتمال %', 'آخر قراءة'];
  const lastCol = photoCol + indicatorHeaders.length;

  const row1: Array<string | number> = ['CITY', 'اسم المدينة/ قرية'];
  const row2: Array<string | number> = ['', ''];
  dates.forEach((d) => {
    row1.push(d, '', '');
    row2.push('قبل', 'بعد', 'الكمية');
  });
  row1.push(`${params.year}-${String(params.month).padStart(2, '0')}`, 'صورة القراءة', 'مؤشرات المنطقة', ...indicatorHeaders.slice(1).map(() => ''));
  row2.push('TOTAL', 'صورة القراءة', ...indicatorHeaders);

  const r1 = ws.addRow(row1);
  const r2 = ws.addRow(row2);
  r1.height = 28;
  r2.height = 28;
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
      cell.fill = HEADER_FILL as never;
      cell.font = HEADER_FONT as never;
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = THIN_BORDER as never;
    }
  });

  ws.getColumn(1).width = 24;
  ws.getColumn(2).width = 36;
  dates.forEach((_, i) => {
    const start = leading + 1 + i * subCols;
    ws.getColumn(start).width = 14;
    ws.getColumn(start + 1).width = 14;
    ws.getColumn(start + 2).width = 14;
  });
  ws.getColumn(totalCol).width = 16;
  ws.getColumn(photoCol).width = 20;
  indicatorHeaders.forEach((_, i) => {
    ws.getColumn(photoCol + 1 + i).width = 17;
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
    row.height = photo.startsWith('data:image/') ? 68 : 24;
    for (let c = 1; c <= lastCol; c += 1) {
      const cell = row.getCell(c);
      cell.font = { name: 'Cairo', size: 10, bold: c <= 2 || c === totalCol } as never;
      cell.alignment = { horizontal: c <= 2 ? 'right' : 'center', vertical: 'middle', wrapText: true };
      cell.border = THIN_BORDER as never;
      if (idx % 2 === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } } as never;
      }
    }
    if (photo.startsWith('data:image/')) {
      const imageId = workbook.addImage({
        base64: photo,
        extension: photo.startsWith('data:image/png') ? 'png' : 'jpeg',
      });
      ws.addImage(imageId, {
        tl: { col: photoCol - 1 + 0.05, row: excelRow - 1 + 0.06 },
        br: { col: photoCol - 1 + 0.95, row: excelRow - 1 + 0.94 },
        editAs: 'twoCell',
      } as never);
    }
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
    totalsRow.height = 26;
    for (let c = 1; c <= lastCol; c += 1) {
      const cell = totalsRow.getCell(c);
      cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FF1E3A5F' } } as never;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } } as never;
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = THIN_BORDER as never;
    }
  }
  ws.autoFilter = `A2:${colLetter(lastCol)}${Math.max(2, lastData)}`;

  // ورقة ثانية: المؤشرات والتحليل (لا تمس صيغ الورقة الأولى الحية)
  const analysis = computeFlowmeterAnalysis({
    data: params.data,
    dates,
    regions: params.regions,
    previousData: params.previousData,
    previousDates: params.previousDates,
  });
  const aws = workbook.addWorksheet('المؤشرات والتحليل', {
    views: [{ rightToLeft: true, showGridLines: true }],
  });
  aws.getColumn(1).width = 42;
  aws.getColumn(2).width = 22;
  aws.getColumn(3).width = 22;
  aws.getColumn(4).width = 22;
  aws.getColumn(5).width = 22;
  const titleRow = aws.addRow([`المؤشرات والتحليل — ${params.year}-${String(params.month).padStart(2, '0')}`]);
  titleRow.getCell(1).font = { name: 'Cairo', size: 13, bold: true, color: { argb: 'FF1E3A5F' } } as never;
  const summaryRows: Array<[string, string | number]> = [
    ['إجمالي كمية الشهر', analysis.total],
    ['المتوسط اليومي (أيام معبأة)', analysis.dailyAverage],
    ['أعلى منطقة', analysis.topRegion ? `${analysis.topRegion.name} (${analysis.topRegion.total})` : '—'],
    ['نسبة اكتمال التعبئة %', analysis.completionPercent],
    ['المناطق المعبأة', `${analysis.filledRegions}/${analysis.regionsCount}`],
    ['قراءات سالبة', analysis.negatives.length],
    ['قفزات شاذة', analysis.spikes.length],
    ['يوم الذروة', analysis.peakDay ? `${analysis.peakDay.date} (${analysis.peakDay.total})` : '—'],
    ['إجمالي الشهر السابق', analysis.previous.hasData ? analysis.previous.total : 'لا توجد بيانات'],
    ['نسبة التغير عن الشهر السابق %', analysis.previous.changePercent ?? '—'],
  ];
  for (const [label, value] of summaryRows) {
    const row = aws.addRow([label, value]);
    row.getCell(1).font = { name: 'Cairo', size: 11, bold: true } as never;
    row.getCell(2).font = { name: 'Cairo', size: 11 } as never;
  }
  aws.addRow([]);
  const rankHeader = aws.addRow(['ترتيب المناطق', 'إجمالي الشهر', 'النسبة من الإجمالي %', 'الأيام المعبأة', 'التغير عن الشهر السابق %']);
  rankHeader.eachCell((cell) => {
    cell.fill = HEADER_FILL as never;
    cell.font = HEADER_FONT as never;
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });
  for (const r of analysis.ranking) {
    aws.addRow([r.name, r.total, r.sharePercent, r.filledDays, r.changePercent ?? '—']);
  }
  aws.addRow([]);
  const dailyHeader = aws.addRow(['التاريخ', 'إجمالي الكمية اليومي', 'عدد المناطق المعبأة']);
  dailyHeader.eachCell((cell) => {
    cell.fill = HEADER_FILL as never;
    cell.font = HEADER_FONT as never;
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });
  for (const d of analysis.dailyTotals) {
    aws.addRow([d.date, d.total, d.filledRegions]);
  }
  aws.addRow([]);
  const insightsTitle = aws.addRow(['تحليل وتنبيهات تلقائية']);
  insightsTitle.getCell(1).font = { name: 'Cairo', size: 11, bold: true } as never;
  for (const line of buildFlowmeterInsights(analysis)) {
    const row = aws.addRow([line]);
    row.getCell(1).alignment = { wrapText: true, vertical: 'middle' };
    row.height = 30;
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/** تصدير قالب مصمم بالكود: صفوف/مناطق × أعمدة معرّفة + مؤشرات في الأسفل. */
export async function exportCodeTemplateToExcelBlob(params: {
  definition: CodeTemplateDefinition;
  values: Record<string, Record<string, string>>;
}): Promise<Blob> {
  const ExcelJS = await loadExcelJS();
  const workbook = new ExcelJS.Workbook();
  const { definition, values } = params;
  const ws = workbook.addWorksheet(definition.name.slice(0, 31) || 'قالب', {
    views: [{ rightToLeft: true, state: 'frozen', xSplit: 1, ySplit: 1, showGridLines: true }],
  });
  const header = ws.addRow(['الصف / المنطقة', ...definition.columns.map((c) => c.name)]);
  header.height = 28;
  header.eachCell((cell) => {
    cell.fill = HEADER_FILL as never;
    cell.font = HEADER_FONT as never;
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = THIN_BORDER as never;
  });
  ws.getColumn(1).width = 32;
  definition.columns.forEach((col, i) => {
    ws.getColumn(i + 2).width = col.type === 'image' ? 20 : 18;
  });
  const rows = definition.rows.length > 0 ? definition.rows : ['صف 1'];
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
    row.height = pending.length ? 68 : 24;
    row.eachCell((cell) => {
      cell.font = { name: 'Cairo', size: 10 } as never;
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = THIN_BORDER as never;
    });
    for (const img of pending) {
      const imageId = workbook.addImage({
        base64: img.dataUrl,
        extension: img.dataUrl.startsWith('data:image/png') ? 'png' : 'jpeg',
      });
      ws.addImage(imageId, {
        tl: { col: img.col + 0.05, row: idx + 1 + 0.06 },
        br: { col: img.col + 0.95, row: idx + 1 + 0.94 },
        editAs: 'twoCell',
      } as never);
    }
  });
  if (definition.indicators.length > 0) {
    ws.addRow([]);
    const title = ws.addRow(['المؤشرات']);
    title.getCell(1).font = { name: 'Cairo', size: 11, bold: true } as never;
    for (const ind of definition.indicators) {
      const col = definition.columns.find((c) => c.name === ind.column || c.id === ind.column);
      const nums = rows.map((r) => {
        const raw = col ? values[r]?.[col.id] ?? values[r]?.[col.name] ?? '' : '';
        const n = Number(raw);
        return raw !== '' && Number.isFinite(n) ? n : null;
      });
      ws.addRow([
        ind.label || `${ind.column} (${ind.kind})`,
        Math.round(computeCodeIndicator(nums, ind.kind, rows.length) * 100) / 100,
      ]);
    }
  }
  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
