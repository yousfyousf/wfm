import type * as ExcelJS from 'exceljs';
import {loadExcelJS} from './exceljsLazy';
import {
  DEFAULT_CONTRACTORS,
  DEFAULT_REPORT_TYPES,
  EXCEL_COLUMNS,
  calculateAssignmentMinutes,
  createCustomColumn,
  extractMonthYear,
  getTodayDDMMYYYY,
  normalizeArabicDigits,
  parseDateDDMMYYYY,
  parseMonthYearFromSheetName,
  parseTimeHHMM,
  sortMonthYearsAsc,
  validateReportDraft,
  type CustomColumn,
  type ReportDraft,
  type ReportRecord,
} from './reportLogic';

export type CellFieldType =
  | 'text'
  | 'number'
  | 'date'
  | 'time'
  | 'select'
  | 'formula';

export interface SpreadsheetColumnConfig {
  width: number;
  fieldType: CellFieldType;
  options?: string[];
  linkedField?: string;
}

export interface SpreadsheetCellStyle {
  bold?: boolean;
  italic?: boolean;
  align?: 'right' | 'center' | 'left';
  bgColor?: string;
  textColor?: string;
}

export interface SpreadsheetCellData {
  raw: string;
  style?: SpreadsheetCellStyle;
}

export interface SpreadsheetSheet {
  id: string;
  name: string;
  mode: 'reports_linked' | 'free';
  linkedMonthYear?: string;
  headerRowIndex?: number;
  rowCount: number;
  colCount: number;
  columns: Record<number, SpreadsheetColumnConfig>;
  cells: Record<string, SpreadsheetCellData>;
  rowReportIds: Record<number, string>;
  freezeHeaderRow: boolean;
  isMasterConsolidation?: boolean;
}

export interface CellCoord {
  row: number;
  col: number;
}

export interface CellSelectionRange {
  start: CellCoord;
  end: CellCoord;
}

export interface CellEvalResult {
  display: string;
  numericValue: number | null;
  isFormula: boolean;
  error?: string;
}

export interface SyncSheetResult {
  validRecordsToUpsert: ReportRecord[];
  newCustomColumns: CustomColumn[];
  incompleteRows: Array<{
    excelRowNumber: number;
    workOrder: string;
    errors: string[];
  }>;
  updatedRowReportIds: Record<number, string>;
}

export function cellKey(row: number, col: number): string {
  return `${row}:${col}`;
}

export function colIndexToLetter(colIndex: number): string {
  let num = colIndex + 1;
  let letters = '';
  while (num > 0) {
    const rem = (num - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    num = Math.floor((num - 1) / 26);
  }
  return letters || 'A';
}

export function letterToColIndex(letters: string): number {
  const clean = letters.trim().toUpperCase();
  let result = 0;
  for (let i = 0; i < clean.length; i += 1) {
    const code = clean.charCodeAt(i);
    if (code < 65 || code > 90) return -1;
    result = result * 26 + (code - 64);
  }
  return result - 1;
}

export function coordsToCellRef(row: number, col: number): string {
  return `${colIndexToLetter(col)}${row + 1}`;
}

export function cellRefToCoords(ref: string): CellCoord | null {
  const match = /^([A-Za-z]+)(\d+)$/.exec(ref.trim());
  if (!match) return null;
  const col = letterToColIndex(match[1]);
  const row = Number(match[2]) - 1;
  if (col < 0 || row < 0 || !Number.isFinite(row)) return null;
  return { row, col };
}

export function normalizeSelectionRange(range: CellSelectionRange): {
  minRow: number;
  maxRow: number;
  minCol: number;
  maxCol: number;
} {
  return {
    minRow: Math.min(range.start.row, range.end.row),
    maxRow: Math.max(range.start.row, range.end.row),
    minCol: Math.min(range.start.col, range.end.col),
    maxCol: Math.max(range.start.col, range.end.col),
  };
}

export function expandCellRange(rangeRef: string): CellCoord[] {
  const parts = rangeRef.split(':').map((p) => p.trim());
  if (parts.length !== 2) return [];
  const start = cellRefToCoords(parts[0]);
  const end = cellRefToCoords(parts[1]);
  if (!start || !end) return [];
  const minRow = Math.min(start.row, end.row);
  const maxRow = Math.max(start.row, end.row);
  const minCol = Math.min(start.col, end.col);
  const maxCol = Math.max(start.col, end.col);

  const coords: CellCoord[] = [];
  for (let r = minRow; r <= maxRow; r += 1) {
    for (let c = minCol; c <= maxCol; c += 1) {
      coords.push({ row: r, col: c });
    }
  }
  return coords;
}

function splitFormulaArgs(argsText: string): string[] {
  const args: string[] = [];
  let current = '';
  let depth = 0;
  let inQuotes = false;

  for (let i = 0; i < argsText.length; i += 1) {
    const ch = argsText[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (!inQuotes && ch === '(') {
      depth += 1;
      current += ch;
    } else if (!inQuotes && ch === ')') {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (!inQuotes && depth === 0 && (ch === ',' || ch === ';')) {
      args.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim() || argsText.endsWith(',') || argsText.endsWith(';')) {
    args.push(current.trim());
  }
  return args;
}

function collectArgValues(
  sheet: SpreadsheetSheet,
  argExpr: string,
  visited: Set<string>
): Array<{ raw: string; num: number | null }> {
  const trimmed = argExpr.trim();
  if (!trimmed) return [];
  if (/^[A-Za-z]+\d+:[A-Za-z]+\d+$/.test(trimmed)) {
    return expandCellRange(trimmed).map(({ row, col }) => {
      const ev = evaluateCellDisplay(sheet, row, col, visited);
      const n =
        ev.numericValue !== null
          ? ev.numericValue
          : ev.display.trim() !== '' && Number.isFinite(Number(ev.display))
          ? Number(ev.display)
          : null;
      return { raw: ev.display, num: n };
    });
  }
  const single = evaluateExpression(sheet, trimmed, visited);
  if (typeof single === 'number') {
    return [{ raw: String(single), num: single }];
  }
  const str = String(single);
  const asNum = str.trim() !== '' && Number.isFinite(Number(str)) ? Number(str) : null;
  return [{ raw: str, num: asNum }];
}

function evaluateArithmetic(expr: string): number | string {
  const clean = expr.trim();
  if (!clean) return 0;

  // String concatenation with &
  if (clean.includes('&') && !clean.startsWith('"')) {
    const parts = clean.split('&');
    const evaluated = parts.map((p) => {
      const res = evaluateArithmetic(p.trim());
      return String(res).replace(/^"|"$/g, '');
    });
    return evaluated.join('');
  }

  // Comparison expressions (e.g. for IF conditions)
  const cmpMatch = /^(.+?)(>=|<=|!=|<>|=|>|<)(.+)$/.exec(clean);
  if (cmpMatch) {
    const leftRaw = evaluateArithmetic(cmpMatch[1]);
    const op = cmpMatch[2];
    const rightRaw = evaluateArithmetic(cmpMatch[3]);
    const leftNum = typeof leftRaw === 'number' ? leftRaw : Number(leftRaw);
    const rightNum = typeof rightRaw === 'number' ? rightRaw : Number(rightRaw);
    const bothNumeric =
      leftRaw !== '' &&
      rightRaw !== '' &&
      Number.isFinite(leftNum) &&
      Number.isFinite(rightNum);

    if (bothNumeric) {
      if (op === '>') return leftNum > rightNum ? 1 : 0;
      if (op === '<') return leftNum < rightNum ? 1 : 0;
      if (op === '>=') return leftNum >= rightNum ? 1 : 0;
      if (op === '<=') return leftNum <= rightNum ? 1 : 0;
      if (op === '=') return leftNum === rightNum ? 1 : 0;
      if (op === '!=' || op === '<>') return leftNum !== rightNum ? 1 : 0;
    } else {
      const ls = String(leftRaw).replace(/^"|"$/g, '');
      const rs = String(rightRaw).replace(/^"|"$/g, '');
      if (op === '=') return ls === rs ? 1 : 0;
      if (op === '!=' || op === '<>') return ls !== rs ? 1 : 0;
    }
  }

  // Quoted string literal
  if (/^"[^"]*"$/.test(clean)) {
    return clean.slice(1, -1);
  }

  // Pure numeric arithmetic parser (no eval!)
  let pos = 0;
  const skipWs = () => {
    while (pos < clean.length && /\s/.test(clean[pos])) pos += 1;
  };

  const parseExpression = (): number => {
    let val = parseTerm();
    skipWs();
    while (pos < clean.length && (clean[pos] === '+' || clean[pos] === '-')) {
      const op = clean[pos];
      pos += 1;
      const rhs = parseTerm();
      val = op === '+' ? val + rhs : val - rhs;
      skipWs();
    }
    return val;
  };

  const parseTerm = (): number => {
    let val = parseFactor();
    skipWs();
    while (pos < clean.length && (clean[pos] === '*' || clean[pos] === '/')) {
      const op = clean[pos];
      pos += 1;
      const rhs = parseFactor();
      if (op === '/') {
        if (rhs === 0) throw new Error('#DIV/0!');
        val /= rhs;
      } else {
        val *= rhs;
      }
      skipWs();
    }
    return val;
  };

  const parseFactor = (): number => {
    skipWs();
    if (clean[pos] === '+') {
      pos += 1;
      return parseFactor();
    }
    if (clean[pos] === '-') {
      pos += 1;
      return -parseFactor();
    }
    if (clean[pos] === '(') {
      pos += 1;
      const inner = parseExpression();
      skipWs();
      if (clean[pos] !== ')') throw new Error('#VALUE!');
      pos += 1;
      return inner;
    }
    const numMatch = /^\d+(?:\.\d+)?/.exec(clean.slice(pos));
    if (!numMatch) {
      throw new Error('#VALUE!');
    }
    pos += numMatch[0].length;
    return Number(numMatch[0]);
  };

  const parsed = parseExpression();
  skipWs();
  if (pos !== clean.length || !Number.isFinite(parsed)) {
    throw new Error('#VALUE!');
  }
  return Math.round(parsed * 10000) / 10000;
}

function evaluateExpression(
  sheet: SpreadsheetSheet,
  expr: string,
  visited: Set<string>
): number | string {
  const trimmed = expr.trim();
  if (!trimmed) return '';

  if (/^"[^"]*"$/.test(trimmed)) {
    return trimmed.slice(1, -1);
  }

  // Handle nested functions inside expressions iteratively from innermost outward
  let work = trimmed;
  let safety = 0;
  const funcRegex = /\b(SUM|AVERAGE|AVG|COUNT|COUNTA|MIN|MAX|IF|ROUND|CONCAT)\(([^()]*)\)/i;

  while (funcRegex.test(work) && safety < 25) {
    safety += 1;
    work = work.replace(funcRegex, (_full, rawFn: string, rawArgs: string) => {
      const fn = rawFn.toUpperCase();
      const args = splitFormulaArgs(rawArgs);

      if (fn === 'IF') {
        const condVal = evaluateExpression(sheet, args[0] ?? '0', visited);
        const truthy =
          typeof condVal === 'number'
            ? condVal !== 0
            : condVal.trim() !== '' &&
              condVal.toLowerCase() !== 'false' &&
              condVal !== '0';
        const branchExpr = truthy ? args[1] ?? '' : args[2] ?? '';
        const res = evaluateExpression(sheet, branchExpr, visited);
        return typeof res === 'number' ? String(res) : `"${res}"`;
      }

      if (fn === 'CONCAT') {
        const text = args
          .flatMap((a) => collectArgValues(sheet, a, visited).map((v) => v.raw))
          .join('');
        return `"${text}"`;
      }

      const items = args.flatMap((a) => collectArgValues(sheet, a, visited));
      const nums = items
        .map((i) => i.num)
        .filter((n): n is number => n !== null && Number.isFinite(n));

      if (fn === 'SUM') {
        return String(nums.reduce((acc, n) => acc + n, 0));
      }
      if (fn === 'AVERAGE' || fn === 'AVG') {
        if (nums.length === 0) throw new Error('#DIV/0!');
        return String(nums.reduce((acc, n) => acc + n, 0) / nums.length);
      }
      if (fn === 'COUNT') {
        return String(nums.length);
      }
      if (fn === 'COUNTA') {
        return String(items.filter((i) => i.raw.trim() !== '').length);
      }
      if (fn === 'MIN') {
        return String(nums.length > 0 ? Math.min(...nums) : 0);
      }
      if (fn === 'MAX') {
        return String(nums.length > 0 ? Math.max(...nums) : 0);
      }
      if (fn === 'ROUND') {
        const val = Number(evaluateExpression(sheet, args[0] ?? '0', visited));
        const digits = Number(evaluateExpression(sheet, args[1] ?? '0', visited));
        const factor = Math.pow(10, Number.isFinite(digits) ? digits : 0);
        return String(Math.round(val * factor) / factor);
      }
      return '0';
    });
  }

  // Replace standalone cell references (outside quotes) with their evaluated values
  let replaced = '';
  let inQuotes = false;
  let idx = 0;
  while (idx < work.length) {
    const ch = work[idx];
    if (ch === '"') {
      inQuotes = !inQuotes;
      replaced += ch;
      idx += 1;
      continue;
    }
    if (!inQuotes) {
      const fullMatch = /^(?:'[^']+'|[^\s!]+!)?([A-Za-z]+\d+)/.exec(work.slice(idx));
      if (
        fullMatch &&
        (idx === 0 || !/[A-Za-z0-9_]/.test(work[idx - 1]))
      ) {
        const cellRef = fullMatch[1];
        const coords = cellRefToCoords(cellRef);
        if (coords) {
          const ev = evaluateCellDisplay(sheet, coords.row, coords.col, visited);
          if (ev.error) throw new Error(ev.error);
          if (ev.numericValue !== null) {
            replaced += String(ev.numericValue);
          } else if (ev.display.trim() === '') {
            replaced += '0';
          } else {
            replaced += `"${ev.display.replace(/"/g, '')}"`;
          }
          idx += fullMatch[0].length;
          continue;
        }
      }
    }
    replaced += ch;
    idx += 1;
  }

  return evaluateArithmetic(replaced);
}

export function evaluateCellDisplay(
  sheet: SpreadsheetSheet,
  row: number,
  col: number,
  visited: Set<string> = new Set()
): CellEvalResult {
  const key = cellKey(row, col);
  const cell = sheet.cells[key];
  const raw = cell?.raw ?? '';

  if (!raw.startsWith('=')) {
    const trimmed = raw.trim();
    const num =
      trimmed !== '' && !/^0\d+/.test(trimmed) && Number.isFinite(Number(trimmed))
        ? Number(trimmed)
        : null;
    return {
      display: raw,
      numericValue: num,
      isFormula: false,
    };
  }

  if (visited.has(key)) {
    return {
      display: '#REF!',
      numericValue: null,
      isFormula: true,
      error: '#REF!',
    };
  }

  const nextVisited = new Set(visited);
  nextVisited.add(key);

  try {
    const result = evaluateExpression(sheet, raw.slice(1), nextVisited);
    if (typeof result === 'number') {
      return {
        display: String(result),
        numericValue: result,
        isFormula: true,
      };
    }
    const asNum =
      result.trim() !== '' && Number.isFinite(Number(result))
        ? Number(result)
        : null;
    return {
      display: result,
      numericValue: asNum,
      isFormula: true,
    };
  } catch (err) {
    const errCode =
      err instanceof Error && err.message.startsWith('#')
        ? err.message
        : '#ERROR!';
    return {
      display: errCode,
      numericValue: null,
      isFormula: true,
      error: errCode,
    };
  }
}

export function createReportsLinkedSheet(
  reports: ReportRecord[],
  customColumns: CustomColumn[],
  knownLocations: string[],
  sheetName: string = 'جدول البلاغات',
  sheetId: string = 'sheet-reports-main',
  linkedMonthYear?: string
): SpreadsheetSheet {
  const baseHeaders = [...EXCEL_COLUMNS.slice(0, 13), 'صورة قبل', 'صورة بعد'];
  const allHeaders = [...baseHeaders, ...customColumns.map((c) => c.name)];
  const colCount = Math.max(allHeaders.length + 2, 18);
  const rowCount = Math.max(reports.length + 12, 25);

  const columns: Record<number, SpreadsheetColumnConfig> = {
    0: { width: 54, fieldType: 'number', linkedField: 'seq' },
    1: {
      width: 120,
      fieldType: 'select',
      options: DEFAULT_CONTRACTORS,
      linkedField: 'contractor',
    },
    2: {
      width: 170,
      fieldType: 'select',
      options: DEFAULT_REPORT_TYPES,
      linkedField: 'reportType',
    },
    3: {
      width: 130,
      fieldType: 'select',
      options: knownLocations,
      linkedField: 'location',
    },
    4: { width: 165, fieldType: 'text', linkedField: 'workOrder' },
    5: { width: 125, fieldType: 'date', linkedField: 'operationDate' },
    6: { width: 105, fieldType: 'time', linkedField: 'operationStartTime' },
    7: { width: 125, fieldType: 'time', linkedField: 'whatsappReceivedTime' },
    8: { width: 125, fieldType: 'date', linkedField: 'assignmentDate' },
    9: { width: 110, fieldType: 'time', linkedField: 'assignmentTime' },
    10: {
      width: 165,
      fieldType: 'text',
      linkedField: 'reportIssue',
    },
    11: {
      width: 120,
      fieldType: 'number',
      linkedField: 'assignmentDelayMinutes',
    },
    12: {
      width: 210,
      fieldType: 'text',
      linkedField: 'assignmentIssue',
    },
    13: { width: 95, fieldType: 'text', linkedField: 'beforeImage' },
    14: { width: 95, fieldType: 'text', linkedField: 'afterImage' },
  };

  customColumns.forEach((col, i) => {
    const t = col.type;
    const fieldType =
      t === 'date' || t === 'time' || t === 'number' ? t : 'text';
    columns[15 + i] = {
      width: 145,
      fieldType,
      linkedField: `custom:${col.id}`,
    };
  });

  const cells: Record<string, SpreadsheetCellData> = {};
  const rowReportIds: Record<number, string> = {};

  allHeaders.forEach((header, c) => {
    cells[cellKey(0, c)] = {
      raw: header,
      style: { bold: true, align: 'center', bgColor: '#1E3A5F', textColor: '#FFFFFF' },
    };
  });

  reports.forEach((rec, idx) => {
    const r = idx + 1;
    rowReportIds[r] = rec.id;
    const rowVals = [
      String(idx + 1),
      rec.contractor,
      rec.reportType,
      rec.location,
      rec.workOrder,
      rec.operationDate,
      rec.operationStartTime,
      rec.whatsappReceivedTime || '',
      rec.assignmentDate,
      rec.assignmentTime,
      rec.reportIssue || '',
      String(rec.assignmentDelayMinutes),
      rec.assignmentIssue || '',
      rec.beforeImageDataUrl ? '[صورة قبل متوفرة]' : '',
      rec.afterImageDataUrl ? '[صورة بعد متوفرة]' : '',
      ...customColumns.map((col) => {
        const val = rec.customValues?.[col.id] ?? '';
        if (col.type === 'image' || val.startsWith('data:image/')) {
          return val ? '[صورة متوفرة]' : '';
        }
        return val;
      }),
    ];
    rowVals.forEach((val, c) => {
      cells[cellKey(r, c)] = {
        raw: val,
        style: { align: 'center' },
      };
    });
  });

  return {
    id: sheetId,
    name: sheetName,
    mode: 'reports_linked',
    linkedMonthYear:
      linkedMonthYear || parseMonthYearFromSheetName(sheetName) || undefined,
    headerRowIndex: 0,
    rowCount,
    colCount,
    columns,
    cells,
    rowReportIds,
    freezeHeaderRow: true,
  };
}

export function buildMonthlySheetsFromReports(
  reports: ReportRecord[],
  customColumns: CustomColumn[],
  knownLocations: string[],
  fallbackMonth?: string,
  existingSheets: SpreadsheetSheet[] = []
): SpreadsheetSheet[] {
  const byMonth = new Map<string, ReportRecord[]>();
  for (const r of reports) {
    const key = r.monthYear || extractMonthYear(r.operationDate) || fallbackMonth || '';
    if (!key) continue;
    if (!byMonth.has(key)) byMonth.set(key, []);
    byMonth.get(key)!.push(r);
  }
  if (fallbackMonth && !byMonth.has(fallbackMonth)) {
    byMonth.set(fallbackMonth, []);
  }

  const orderedMonths = sortMonthYearsAsc(Array.from(byMonth.keys()));
  const existingByMonth = new Map<string, SpreadsheetSheet>();
  const customFreeSheets: SpreadsheetSheet[] = [];

  for (const s of existingSheets) {
    const sMonth = s.linkedMonthYear || parseMonthYearFromSheetName(s.name);
    if (s.mode === 'free' && !sMonth) {
      customFreeSheets.push(s);
    } else if (sMonth && !existingByMonth.has(sMonth)) {
      existingByMonth.set(sMonth, s);
    }
  }

  const monthlySheets = orderedMonths.map((monthYear) => {
    const existing = existingByMonth.get(monthYear);
    const monthReports = byMonth.get(monthYear) || [];
    const sheetId = existing?.id || `sheet-month-${monthYear}`;
    const sheetName = existing?.name || monthYear;
    return createReportsLinkedSheet(
      monthReports,
      customColumns,
      knownLocations,
      sheetName,
      sheetId,
      monthYear
    );
  });

  return [...monthlySheets, ...customFreeSheets];
}

export function consolidateAllSheetsIntoMaster(
  sheets: SpreadsheetSheet[],
  existingReports: ReportRecord[],
  customColumns: CustomColumn[],
  knownLocations: string[],
  masterSheetName: string = 'جميع البلاغات (شامل)'
): {
  masterSheet: SpreadsheetSheet;
  allRecords: ReportRecord[];
  allSheetsWithMaster: SpreadsheetSheet[];
  newCustomColumns: CustomColumn[];
} {
  let workingReports = [...existingReports];
  let workingCols = [...customColumns];
  const newCustomCols: CustomColumn[] = [];
  const recordsById = new Map<string, ReportRecord>();
  const recordsByWorkOrder = new Map<string, ReportRecord>();

  for (const r of existingReports) {
    recordsById.set(r.id, r);
    if (r.workOrder) recordsByWorkOrder.set(r.workOrder.trim(), r);
  }

  // Filter out any previous master sheet to avoid recursion / duplicate loops
  const otherSheets = sheets.filter(
    (s) => s.name !== masterSheetName && s.id !== 'sheet-master-consolidated'
  );

  for (const sheet of otherSheets) {
    const isLinked =
      sheet.mode === 'reports_linked' ||
      Boolean(sheet.linkedMonthYear) ||
      Boolean(parseMonthYearFromSheetName(sheet.name));
    if (!isLinked) continue;

    const res = extractReportsFromSheet(sheet, workingReports, workingCols);
    if (res.newCustomColumns.length > 0) {
      workingCols = [...workingCols, ...res.newCustomColumns];
      newCustomCols.push(...res.newCustomColumns);
    }
    for (const rec of res.validRecordsToUpsert) {
      const match =
        recordsById.get(rec.id) ||
        (rec.workOrder ? recordsByWorkOrder.get(rec.workOrder.trim()) : undefined);
      const targetId = match?.id || rec.id;
      const merged = { ...rec, id: targetId };
      recordsById.set(targetId, merged);
      if (rec.workOrder) {
        recordsByWorkOrder.set(rec.workOrder.trim(), merged);
      }
    }
  }

  const allRecords = Array.from(recordsById.values());
  allRecords.sort((a, b) => {
    const da = parseDateDDMMYYYY(a.operationDate)?.getTime() || 0;
    const db = parseDateDDMMYYYY(b.operationDate)?.getTime() || 0;
    return db - da;
  });

  const masterSheet: SpreadsheetSheet = {
    ...createReportsLinkedSheet(
      allRecords,
      workingCols,
      knownLocations,
      masterSheetName,
      'sheet-master-consolidated'
    ),
    isMasterConsolidation: true,
  };

  return {
    masterSheet,
    allRecords,
    allSheetsWithMaster: [masterSheet, ...otherSheets],
    newCustomColumns: newCustomCols,
  };
}

export function sanitizeLegacyIssueColumnsInSheets(
  sheets: SpreadsheetSheet[]
): SpreadsheetSheet[] {
  return sheets.map((sheet) => {
    let changed = false;
    const nextColumns: Record<number, SpreadsheetColumnConfig> = { ...sheet.columns };
    for (const [colKey, cfg] of Object.entries(sheet.columns || {})) {
      if (
        (cfg.linkedField === 'reportIssue' || cfg.linkedField === 'assignmentIssue') &&
        (cfg.fieldType === 'select' || (cfg.options && cfg.options.length > 0))
      ) {
        const idx = Number(colKey);
        nextColumns[idx] = {
          width: cfg.width,
          fieldType: 'text',
          linkedField: cfg.linkedField,
        };
        changed = true;
      }
    }
    return changed ? { ...sheet, columns: nextColumns } : sheet;
  });
}

export function createBlankExcelSheet(
  name: string,
  rowCount: number = 30,
  colCount: number = 14,
  id?: string
): SpreadsheetSheet {
  return {
    id: id || `sheet-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    mode: 'free',
    rowCount,
    colCount,
    columns: {},
    cells: {},
    rowReportIds: {},
    freezeHeaderRow: true,
  };
}

function normalizeColHeader(raw: string): string {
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

const LINKED_HEADER_MAP: Array<{ key: string; patterns: string[] }> = [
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
      'أمر العمل \\ العملية',
      'امر العمل \\ العملية',
      'أمر العمل / العملية',
      'أمر العمل',
      'امر العمل',
      'رقم أمر العمل',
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
      'تاريخ التسجيل',
      'التاريخ الميلادي',
      'operation date',
    ],
  },
  {
    key: 'operationStartTime',
    patterns: [
      'وقت بدء العملية',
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
    patterns: ['وقت إسناد العملية', 'وقت الإسناد', 'وقت الاسناد', 'assignment time'],
  },
  { key: 'reportIssue', patterns: ['مشكلة البلاغ', 'المشكلة', 'report issue'] },
  {
    key: 'assignmentDelayMinutes',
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
];

export function matchLinkedHeaderKey(headerText: string): string | null {
  const norm = normalizeColHeader(headerText);
  if (!norm) return null;
  for (const item of LINKED_HEADER_MAP) {
    if (item.patterns.some((p) => normalizeColHeader(p) === norm)) {
      return item.key;
    }
  }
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
  if (norm.includes('مقاول') || norm.includes('contractor')) return 'contractor';
  if (norm.includes('نوع البلاغ') || norm.includes('report type')) return 'reportType';
  if (
    norm.includes('موقع') ||
    norm.includes('منطقه') ||
    norm.includes('الحي') ||
    norm.includes('حي') ||
    norm.includes('location')
  ) {
    return 'location';
  }
  if (norm.includes('واتساب') || norm.includes('واتس اب') || norm.includes('whatsapp')) {
    return 'whatsappReceivedTime';
  }
  if (norm.includes('تاريخ') && norm.includes('اسناد')) return 'assignmentDate';
  if (
    norm.includes('تاريخ') &&
    (norm.includes('عمليه') || norm.includes('بلاغ') || norm.includes('تسجيل'))
  ) {
    return 'operationDate';
  }
  if ((norm.includes('وقت') || norm.includes('ساعه')) && norm.includes('اسناد')) {
    return 'assignmentTime';
  }
  if (
    (norm.includes('وقت') || norm.includes('بداي')) &&
    (norm.includes('بدء') || norm.includes('بدا') || norm.includes('عمليه') || norm.includes('تشغيل'))
  ) {
    return 'operationStartTime';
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
  return null;
}

export function recalcLinkedDelayCell(
  sheet: SpreadsheetSheet,
  row: number
): SpreadsheetSheet {
  const headerRowIdx = sheet.headerRowIndex ?? 0;
  if (row <= headerRowIdx) return sheet;
  // Find column indices for opDate, opStart, assignDate, assignTime, delay
  const fieldToCol = new Map<string, number>();
  for (let c = 0; c < sheet.colCount; c += 1) {
    const headerRaw = sheet.cells[cellKey(headerRowIdx, c)]?.raw ?? '';
    const linked = sheet.columns[c]?.linkedField || matchLinkedHeaderKey(headerRaw);
    if (linked) fieldToCol.set(linked, c);
  }
  const opDateCol = fieldToCol.get('operationDate');
  const opTimeCol = fieldToCol.get('operationStartTime');
  const assignDateCol = fieldToCol.get('assignmentDate');
  const assignTimeCol = fieldToCol.get('assignmentTime');
  const delayCol = fieldToCol.get('assignmentDelayMinutes');

  if (
    opDateCol === undefined ||
    opTimeCol === undefined ||
    assignDateCol === undefined ||
    assignTimeCol === undefined ||
    delayCol === undefined
  ) {
    return sheet;
  }

  const d1 = evaluateCellDisplay(sheet, row, opDateCol).display;
  const t1 = evaluateCellDisplay(sheet, row, opTimeCol).display;
  const d2 = evaluateCellDisplay(sheet, row, assignDateCol).display;
  const t2 = evaluateCellDisplay(sheet, row, assignTimeCol).display;

  const mins = calculateAssignmentMinutes(d1, t1, d2, t2);
  if (mins === null) return sheet;

  return {
    ...sheet,
    cells: {
      ...sheet.cells,
      [cellKey(row, delayCol)]: {
        ...(sheet.cells[cellKey(row, delayCol)] || {}),
        raw: String(mins),
        style: {
          ...(sheet.cells[cellKey(row, delayCol)]?.style || { align: 'center' }),
        },
      },
    },
  };
}

function normalizeSheetCellDate(raw: string, sheetMonthYear?: string): string {
  const clean = normalizeArabicDigits(raw || '').trim();
  if (!clean) return sheetMonthYear ? `01-${sheetMonthYear}` : '';
  if (parseDateDDMMYYYY(clean)) return clean;

  const ymd = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(clean);
  if (ymd) {
    const cand = `${ymd[3].padStart(2, '0')}-${ymd[2].padStart(2, '0')}-${ymd[1]}`;
    if (parseDateDDMMYYYY(cand)) return cand;
  }
  const dmy = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(clean);
  if (dmy) {
    const cand = `${dmy[1].padStart(2, '0')}-${dmy[2].padStart(2, '0')}-${dmy[3]}`;
    if (parseDateDDMMYYYY(cand)) return cand;
  }
  if (sheetMonthYear) {
    const [, sYear] = sheetMonthYear.split('-');
    const dmOnly = /^(\d{1,2})[-/.](\d{1,2})$/.exec(clean);
    if (dmOnly && sYear) {
      const cand = `${dmOnly[1].padStart(2, '0')}-${dmOnly[2].padStart(2, '0')}-${sYear}`;
      if (parseDateDDMMYYYY(cand)) return cand;
    }
    const dayOnly = /^(\d{1,2})$/.exec(clean);
    if (dayOnly) {
      const cand = `${dayOnly[1].padStart(2, '0')}-${sheetMonthYear}`;
      if (parseDateDDMMYYYY(cand)) return cand;
    }
  }
  return clean;
}

function normalizeSheetCellTime(raw: string): string {
  const clean = normalizeArabicDigits(raw || '').trim();
  if (!clean) return '';
  if (parseTimeHHMM(clean)) return clean;
  const hms = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(clean);
  if (hms) {
    const cand = `${hms[1].padStart(2, '0')}:${hms[2]}`;
    if (parseTimeHHMM(cand)) return cand;
  }
  return clean;
}

export function extractReportsFromSheet(
  sheet: SpreadsheetSheet,
  existingReports: ReportRecord[],
  existingCustomColumns: CustomColumn[],
  options?: { requireDelayReason?: boolean; maxDelayThreshold?: number }
): SyncSheetResult {
  const headerRowIdx = sheet.headerRowIndex ?? 0;
  const hasExplicitHeaderRow = headerRowIdx >= 0;
  const sheetMonthYear =
    sheet.linkedMonthYear || parseMonthYearFromSheetName(sheet.name);
  const stdColIndex = new Map<string, number>();
  const customColIndex = new Map<number, CustomColumn>();
  const workingCustomCols = [...existingCustomColumns];
  const newCustomColumns: CustomColumn[] = [];

  for (let c = 0; c < sheet.colCount; c += 1) {
    const headerText = hasExplicitHeaderRow
      ? evaluateCellDisplay(sheet, headerRowIdx, c).display.trim()
      : '';
    const linked =
      sheet.columns[c]?.linkedField ||
      (headerText ? matchLinkedHeaderKey(headerText) : undefined);

    if (linked && !linked.startsWith('custom:')) {
      if (!stdColIndex.has(linked)) {
        stdColIndex.set(linked, c);
      }
      continue;
    }

    if (linked && linked.startsWith('custom:')) {
      const colId = linked.slice('custom:'.length);
      const found = workingCustomCols.find((cc) => cc.id === colId);
      if (found) {
        customColIndex.set(c, found);
        continue;
      }
    }

    if (headerText && headerText !== 'صورة قبل' && headerText !== 'صورة بعد') {
      const byName = workingCustomCols.find(
        (cc) => normalizeColHeader(cc.name) === normalizeColHeader(headerText)
      );
      if (byName) {
        customColIndex.set(c, byName);
      }
      // Do NOT auto-create extra custom columns from unrecognized sheet headers
    }
  }

  const existingById = new Map(existingReports.map((r) => [r.id, r]));
  const existingByWorkOrder = new Map(
    existingReports.map((r) => [r.workOrder.trim(), r])
  );

  const validRecordsToUpsert: ReportRecord[] = [];
  const incompleteRows: SyncSheetResult['incompleteRows'] = [];
  const updatedRowReportIds: Record<number, string> = { ...sheet.rowReportIds };

  const getCellText = (r: number, key: string): string => {
    const col = stdColIndex.get(key);
    if (col === undefined) return '';
    return evaluateCellDisplay(sheet, r, col).display.trim();
  };

  const seenWorkOrdersInSheet = new Set<string>();
  const dataStartIdx = hasExplicitHeaderRow ? headerRowIdx + 1 : 0;

  for (let r = dataStartIdx; r < sheet.rowCount; r += 1) {
    const contractor = getCellText(r, 'contractor');
    const reportType = getCellText(r, 'reportType');
    const location = getCellText(r, 'location');
    const rawWorkOrderText = getCellText(r, 'workOrder').trim();
    const workOrder = normalizeArabicDigits(rawWorkOrderText).replace(
      /\D/g,
      ''
    );
    const rawOpDate = getCellText(r, 'operationDate');
    const rawOpStart = getCellText(r, 'operationStartTime');
    const rawWaTime = getCellText(r, 'whatsappReceivedTime');
    const rawAssignDate = getCellText(r, 'assignmentDate');
    const rawAssignTime = getCellText(r, 'assignmentTime');
    const reportIssue = getCellText(r, 'reportIssue');
    const assignmentIssue = getCellText(r, 'assignmentIssue');

    const customValues: Record<string, string> = {};
    let hasCustom = false;
    for (const [colIdx, cc] of customColIndex.entries()) {
      const val = evaluateCellDisplay(sheet, r, colIdx).display.trim();
      if (val && !(cc.type === 'image' && val === '[صورة متوفرة]')) {
        customValues[cc.id] = val;
        hasCustom = true;
      } else if (val === '[صورة متوفرة]') {
        hasCustom = true;
      }
    }

    const isBlankRow =
      !contractor &&
      !reportType &&
      !location &&
      !rawWorkOrderText &&
      !rawOpDate &&
      !rawOpStart &&
      !rawWaTime &&
      !rawAssignDate &&
      !rawAssignTime &&
      !reportIssue &&
      !assignmentIssue &&
      !hasCustom;

    // Skip blank rows or rows where CCB / workOrder cell is empty
    if (isBlankRow || !rawWorkOrderText) continue;

    const operationDate = normalizeSheetCellDate(rawOpDate, sheetMonthYear);
    const operationStartTime = normalizeSheetCellTime(rawOpStart);
    const whatsappReceivedTime = rawWaTime ? normalizeSheetCellTime(rawWaTime) : '';
    const assignmentDate = rawAssignDate
      ? normalizeSheetCellDate(rawAssignDate, sheetMonthYear)
      : operationDate;
    const assignmentTime = normalizeSheetCellTime(rawAssignTime);

    const draft: ReportDraft = {
      contractor,
      reportType,
      location,
      workOrder,
      operationDate,
      operationStartTime,
      whatsappReceivedTime,
      assignmentDate,
      assignmentTime,
      reportIssue,
      assignmentIssue,
      beforeImageDataUrl: '',
      beforeImageName: '',
      afterImageDataUrl: '',
      afterImageName: '',
      customValues,
    };

    const errs = validateReportDraft(draft, options);
    if (errs.length > 0) {
      incompleteRows.push({
        excelRowNumber: r + 1,
        workOrder,
        errors: errs,
      });
      continue;
    }

    if (seenWorkOrdersInSheet.has(workOrder)) {
      incompleteRows.push({
        excelRowNumber: r + 1,
        workOrder,
        errors: [`رقم CCB / أمر العمل (${workOrder}) مكرر في هذا الجدول ولا يمكن إضافته أكثر من مرة.`],
      });
      continue;
    }
    seenWorkOrdersInSheet.add(workOrder);

    const mappedId = sheet.rowReportIds[r];
    const existingMatch =
      (mappedId ? existingById.get(mappedId) : undefined) ||
      existingByWorkOrder.get(workOrder);

    const delayMins =
      calculateAssignmentMinutes(
        operationDate,
        operationStartTime,
        assignmentDate,
        assignmentTime
      ) ?? 0;
    const monthYear =
      extractMonthYear(operationDate) ||
      sheetMonthYear ||
      extractMonthYear(getTodayDDMMYYYY());

    const recordId =
      existingMatch?.id ||
      `sheet-rec-${Date.now()}-${r}-${Math.random().toString(36).slice(2, 5)}`;
    updatedRowReportIds[r] = recordId;

    validRecordsToUpsert.push({
      id: recordId,
      contractor,
      reportType,
      location,
      workOrder,
      operationDate,
      operationStartTime,
      whatsappReceivedTime,
      assignmentDate,
      assignmentTime,
      reportIssue,
      assignmentDelayMinutes: delayMins,
      assignmentIssue,
      beforeImageDataUrl: existingMatch?.beforeImageDataUrl || '',
      beforeImageName: existingMatch?.beforeImageName || '',
      afterImageDataUrl: existingMatch?.afterImageDataUrl || '',
      afterImageName: existingMatch?.afterImageName || '',
      monthYear,
      createdAt: existingMatch?.createdAt || new Date().toISOString(),
      customValues: {
        ...(existingMatch?.customValues || {}),
        ...customValues,
      },
    });
  }

  return {
    validRecordsToUpsert,
    newCustomColumns,
    incompleteRows,
    updatedRowReportIds,
  };
}

export function serializeRangeToTsv(
  sheet: SpreadsheetSheet,
  selection: CellSelectionRange
): string {
  const { minRow, maxRow, minCol, maxCol } = normalizeSelectionRange(selection);
  const lines: string[] = [];
  for (let r = minRow; r <= maxRow; r += 1) {
    const rowCells: string[] = [];
    for (let c = minCol; c <= maxCol; c += 1) {
      rowCells.push(evaluateCellDisplay(sheet, r, c).display);
    }
    lines.push(rowCells.join('\t'));
  }
  return lines.join('\n');
}

export function applyTsvPasteToSheet(
  sheet: SpreadsheetSheet,
  startCoord: CellCoord,
  tsvText: string
): SpreadsheetSheet {
  const cleanLines = tsvText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  if (cleanLines.length > 1 && cleanLines[cleanLines.length - 1] === '') {
    cleanLines.pop();
  }
  const matrix = cleanLines.map((line) => line.split('\t'));
  const maxPasteCols = Math.max(1, ...matrix.map((row) => row.length));

  const nextRowCount = Math.max(sheet.rowCount, startCoord.row + matrix.length + 2);
  const nextColCount = Math.max(sheet.colCount, startCoord.col + maxPasteCols + 1);
  const nextCells = { ...sheet.cells };

  matrix.forEach((rowArr, dr) => {
    rowArr.forEach((val, dc) => {
      const r = startCoord.row + dr;
      const c = startCoord.col + dc;
      const k = cellKey(r, c);
      nextCells[k] = {
        ...(nextCells[k] || {}),
        raw: val,
      };
    });
  });

  return {
    ...sheet,
    rowCount: nextRowCount,
    colCount: nextColCount,
    cells: nextCells,
  };
}

export function parseDateInputForCell(input: string): string {
  const trimmed = input.trim();
  if (parseDateDDMMYYYY(trimmed)) return trimmed;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (iso) return `${iso[3]}-${iso[2]}-${iso[1]}`;
  return trimmed;
}

export function parseTimeInputForCell(input: string): string {
  const trimmed = input.trim();
  if (parseTimeHHMM(trimmed)) return trimmed;
  return trimmed;
}

export async function exportWorkbookSheetsToExcelBlob(
  sheets: SpreadsheetSheet[]
): Promise<Blob> {
  const ExcelJSModule = await loadExcelJS();
  const workbook = new ExcelJSModule.Workbook();
  workbook.creator = 'نظام المتابعة — محرر إكسيل';
  workbook.created = new Date();

  const usedNames = new Set<string>();
  for (const sheet of sheets) {
    let safeName =
      sheet.name.replace(/[\\/?*[\]:]/g, '-').slice(0, 31) || 'ورقة';
    if (usedNames.has(safeName)) {
      let suffix = 2;
      while (usedNames.has(`${safeName.slice(0, 27)}_${suffix}`)) {
        suffix += 1;
      }
      safeName = `${safeName.slice(0, 27)}_${suffix}`;
    }
    usedNames.add(safeName);

    const ws = workbook.addWorksheet(safeName, {
      views: [
        {
          rightToLeft: true,
          state: sheet.freezeHeaderRow ? 'frozen' : 'normal',
          ySplit: sheet.freezeHeaderRow ? 1 : 0,
        },
      ],
    });

    // Determine active bounding box
    let maxRowUsed = 0;
    let maxColUsed = 0;
    for (const [k, cellData] of Object.entries(sheet.cells)) {
      if (!cellData.raw && !cellData.style?.bgColor) continue;
      const [rStr, cStr] = k.split(':');
      const r = Number(rStr);
      const c = Number(cStr);
      if (r > maxRowUsed) maxRowUsed = r;
      if (c > maxColUsed) maxColUsed = c;
    }

    for (let c = 0; c <= maxColUsed; c += 1) {
      const px = sheet.columns[c]?.width ?? 130;
      ws.getColumn(c + 1).width = Math.max(8, Math.round(px / 7.5));
    }

    for (let r = 0; r <= maxRowUsed; r += 1) {
      const rowValues: Array<string | number | { formula: string; result?: string | number }> = [];
      for (let c = 0; c <= maxColUsed; c += 1) {
        const raw = sheet.cells[cellKey(r, c)]?.raw ?? '';
        if (raw.startsWith('=')) {
          const ev = evaluateCellDisplay(sheet, r, c);
          rowValues.push({
            formula: raw.slice(1),
            result: ev.numericValue !== null ? ev.numericValue : ev.display,
          });
        } else if (
          raw.trim() !== '' &&
          !/^0\d+/.test(raw.trim()) &&
          raw.trim().length < 12 &&
          Number.isFinite(Number(raw.trim()))
        ) {
          rowValues.push(Number(raw.trim()));
        } else {
          rowValues.push(raw);
        }
      }

      const excelRow = ws.addRow(rowValues);
      excelRow.height = r === 0 ? 28 : 22;

      for (let c = 0; c <= maxColUsed; c += 1) {
        const cellData = sheet.cells[cellKey(r, c)];
        const excelCell = excelRow.getCell(c + 1);
        const st = cellData?.style;

        excelCell.font = {
          name: 'Cairo',
          size: 10,
          bold: Boolean(st?.bold || r === 0),
          italic: Boolean(st?.italic),
          color: {
            argb: st?.textColor
              ? `FF${st.textColor.replace('#', '')}`
              : r === 0
              ? 'FFFFFFFF'
              : 'FF0F172A',
          },
        };
        excelCell.alignment = {
          horizontal: st?.align || 'center',
          vertical: 'middle',
          wrapText: true,
        };
        excelCell.border = {
          top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        };

        if (st?.bgColor) {
          excelCell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: `FF${st.bgColor.replace('#', '')}` },
          };
        } else if (r === 0) {
          excelCell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF1E3A5F' },
          };
        }

        if (
          typeof cellData?.raw === 'string' &&
          cellData.raw.trim().length >= 12 &&
          /^\d+$/.test(cellData.raw.trim())
        ) {
          excelCell.numFmt = '@';
        }
      }
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export async function importExcelFileToSheets(
  data: ArrayBuffer | Uint8Array
): Promise<SpreadsheetSheet[]> {
  const ExcelJSModule = await loadExcelJS();
  const workbook = new ExcelJSModule.Workbook();
  const loadTarget =
    data instanceof Uint8Array ? new Uint8Array(data).buffer : data;
  await workbook.xlsx.load(
    loadTarget as Parameters<typeof workbook.xlsx.load>[0]
  );

  const sheets: SpreadsheetSheet[] = [];
  let lastLinkedColumnsTemplate: Record<number, SpreadsheetColumnConfig> | null = null;

  workbook.worksheets.forEach((ws, wsIdx) => {
    const rowCount = Math.max(ws.rowCount + 8, 25);
    const colCount = Math.max(ws.columnCount + 2, 14);
    const cells: Record<string, SpreadsheetCellData> = {};
    const columns: Record<number, SpreadsheetColumnConfig> = {};

    for (let c = 1; c <= ws.columnCount; c += 1) {
      const w = ws.getColumn(c).width;
      columns[c - 1] = {
        width: w ? Math.max(70, Math.min(340, Math.round(w * 7.5))) : 130,
        fieldType: 'text',
      };
    }

    const extractRawCellText = (val: ExcelJS.CellValue): string => {
      if (val === null || val === undefined) return '';
      if (typeof val === 'object') {
        if (val instanceof Date) {
          const dd = String(val.getUTCDate()).padStart(2, '0');
          const mm = String(val.getUTCMonth() + 1).padStart(2, '0');
          const yyyy = String(val.getUTCFullYear());
          return `${dd}-${mm}-${yyyy}`;
        }
        if ('formula' in val && typeof val.formula === 'string') {
          return `=${val.formula}`;
        }
        if ('richText' in val && Array.isArray(val.richText)) {
          return val.richText.map((p) => p.text).join('');
        }
        if ('result' in val && val.result !== undefined) {
          return String(val.result);
        }
        if ('text' in val && typeof val.text === 'string') {
          return val.text;
        }
        return '';
      }
      if (typeof val === 'number') {
        return Number.isInteger(val)
          ? val.toLocaleString('en-US', { useGrouping: false })
          : String(val);
      }
      return String(val);
    };

    // Scan up to 30 rows to detect headerRowIndex (0-based)
    let headerRowIndex = 0;
    let bestScore = 0;
    const scanMax = Math.min(30, ws.rowCount);
    for (let r = 1; r <= scanMax; r += 1) {
      const row = ws.getRow(r);
      let score = 0;
      row.eachCell({ includeEmpty: false }, (cell) => {
        if (matchLinkedHeaderKey(extractRawCellText(cell.value))) {
          score += 1;
        }
      });
      if (score > bestScore) {
        bestScore = score;
        headerRowIndex = r - 1;
      }
    }

    const hasOwnHeaders = bestScore >= 2;
    const inheritedColumns = !hasOwnHeaders && ws.rowCount > 0 ? lastLinkedColumnsTemplate : null;
    const isReportsSheet = hasOwnHeaders || Boolean(inheritedColumns);
    const sheetMonthYear = parseMonthYearFromSheetName(ws.name) || undefined;

    if (inheritedColumns) {
      for (const [colIdxStr, colCfg] of Object.entries(inheritedColumns)) {
        const idx = Number(colIdxStr);
        columns[idx] = {
          ...(columns[idx] || { width: colCfg.width, fieldType: colCfg.fieldType }),
          linkedField: colCfg.linkedField,
        };
      }
    }

    for (let r = 1; r <= ws.rowCount; r += 1) {
      const row = ws.getRow(r);
      row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        const raw = extractRawCellText(cell.value);

        if (r - 1 === headerRowIndex && hasOwnHeaders) {
          const linked = matchLinkedHeaderKey(raw);
          if (linked) {
            columns[colNumber - 1] = {
              ...(columns[colNumber - 1] || { width: 130, fieldType: 'text' }),
              linkedField: linked,
            };
          }
        }

        cells[cellKey(r - 1, colNumber - 1)] = {
          raw,
          style: {
            bold: Boolean(cell.font?.bold || (hasOwnHeaders && r - 1 === headerRowIndex)),
            italic: Boolean(cell.font?.italic),
            align:
              cell.alignment?.horizontal === 'left' ||
              cell.alignment?.horizontal === 'right' ||
              cell.alignment?.horizontal === 'center'
                ? cell.alignment.horizontal
                : 'center',
          },
        };
      });
    }

    if (hasOwnHeaders) {
      lastLinkedColumnsTemplate = JSON.parse(JSON.stringify(columns));
    }

    sheets.push({
      id: `imp-sheet-${Date.now()}-${wsIdx}`,
      name: ws.name || `ورقة ${wsIdx + 1}`,
      mode: isReportsSheet ? 'reports_linked' : 'free',
      linkedMonthYear: sheetMonthYear,
      headerRowIndex: hasOwnHeaders ? headerRowIndex : inheritedColumns ? -1 : 0,
      rowCount,
      colCount,
      columns,
      cells,
      rowReportIds: {},
      freezeHeaderRow: true,
    });
  });

  return sheets;
}
