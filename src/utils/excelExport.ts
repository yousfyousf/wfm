import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import {
  EXCEL_COLUMNS,
  groupReportsByExportMode,
  type CustomColumn,
  type ExportGroupingMode,
  type ReportRecord,
} from './reportLogic';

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

export async function exportReportsToExcelBlob(
  reports: ReportRecord[],
  customColumns: CustomColumn[] = [],
  targetMonthOrOptions?: string | ExcelExportOptions
): Promise<Blob> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'نظام متابعة البلاغات';
  workbook.created = new Date();

  const options: ExcelExportOptions =
    typeof targetMonthOrOptions === 'string'
      ? { mode: 'selected_month', selectedMonth: targetMonthOrOptions }
      : targetMonthOrOptions ?? { mode: 'all_by_month' };

  const isSummary = options.exportFormat === 'summary';

  const sheetEntries = groupReportsByExportMode(
    reports,
    options.mode,
    options.selectedMonth
  );

  const allHeaders = isSummary
    ? [...SUMMARY_EXCEL_COLUMNS]
    : [...EXCEL_COLUMNS, ...customColumns.map((c) => c.name)];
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

    const ws = workbook.addWorksheet(safeName, {
      views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }],
    });

    const headerRow = ws.addRow(allHeaders);
    headerRow.height = 30;
    headerRow.eachCell((cell, colNum) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1E3A5F' },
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
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
      const summaryWidths = [6, 14, 16, 20, 15, 16, 21, 15, 17];
      ws.getColumn(colNum).width = isSummary
        ? (summaryWidths[colNum - 1] ?? 16)
        : (COLUMN_WIDTHS[colNum - 1] ?? 18);
    });

    rows.forEach((rec, index) => {
      const seq = index + 1;
      const excelRowNum = seq + 1;
      const customVals = customColumns.map(
        (col) => rec.customValues?.[col.id] ?? ''
      );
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
        : [
            seq,
            rec.contractor,
            rec.reportType,
            rec.location,
            String(rec.workOrder),
            rec.operationDate,
            rec.operationStartTime,
            rec.whatsappReceivedTime || '',
            rec.assignmentDate,
            rec.assignmentTime,
            rec.reportIssue || '',
            {
              formula: assignmentFormula(excelRowNum),
              result: rec.assignmentDelayMinutes,
            },
            rec.assignmentIssue || '',
            '',
            '',
            ...customVals,
          ];
      const row = ws.addRow(rowValues);

      const hasImages = !isSummary && Boolean(rec.beforeImageDataUrl || rec.afterImageDataUrl);
      row.height = hasImages ? 68 : 24;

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
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        };
        if (seq % 2 === 0) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFF8FAFC' },
          };
        }
        if (
          isSummary
            ? colNum === 4 || colNum === 5 || colNum === 8
            : colNum === 5 || colNum === 6 || colNum === 9
        ) {
          cell.numFmt = '@';
        }
      });

      if (!isSummary && rec.beforeImageDataUrl) {
        const imgId = workbook.addImage({
          base64: rec.beforeImageDataUrl,
          extension: getImageExtension(rec.beforeImageDataUrl),
        });
        ws.addImage(imgId, {
          tl: { col: 13.05, row: excelRowNum - 1 + 0.06 },
          br: { col: 13.95, row: excelRowNum - 1 + 0.94 },
          editAs: 'twoCell',
        } as unknown as Parameters<typeof ws.addImage>[1]);
      }

      if (!isSummary && rec.afterImageDataUrl) {
        const imgId = workbook.addImage({
          base64: rec.afterImageDataUrl,
          extension: getImageExtension(rec.afterImageDataUrl),
        });
        ws.addImage(imgId, {
          tl: { col: 14.05, row: excelRowNum - 1 + 0.06 },
          br: { col: 14.95, row: excelRowNum - 1 + 0.94 },
          editAs: 'twoCell',
        } as unknown as Parameters<typeof ws.addImage>[1]);
      }
    });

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
