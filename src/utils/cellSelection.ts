/**
 * منطق تحديد خلايا متعددة وإجراءات جماعية آمنة (نسخ/تعبئة/لصق/مسح).
 * دوال نقية قابلة للاختبار؛ الواجهات (بلاغات/فلوميتر/قوالب كودية) تربطها
 * ببياناتها دون تغيير طريقة الحفظ الحالية.
 */

export interface CellCoord {
  row: number;
  col: number;
}

export type CellSelectionMode = 'single' | 'toggle' | 'range';

export function cellKey(row: number, col: number): string {
  return `${row}:${col}`;
}

export function parseCellKey(key: string): CellCoord | null {
  const m = key.match(/^(-?\d+):(-?\d+)$/);
  if (!m) return null;
  return { row: Number(m[1]), col: Number(m[2]) };
}

export function rectangleCells(a: CellCoord, b: CellCoord): CellCoord[] {
  const cells: CellCoord[] = [];
  const r0 = Math.min(a.row, b.row);
  const r1 = Math.max(a.row, b.row);
  const c0 = Math.min(a.col, b.col);
  const c1 = Math.max(a.col, b.col);
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) cells.push({ row: r, col: c });
  }
  return cells;
}

export function rowCells(row: number, colCount: number): CellCoord[] {
  return Array.from({ length: Math.max(0, colCount) }, (_, col) => ({ row, col }));
}

export function columnCells(col: number, rowCount: number): CellCoord[] {
  return Array.from({ length: Math.max(0, rowCount) }, (_, row) => ({ row, col }));
}

export function allCells(rowCount: number, colCount: number): CellCoord[] {
  return rectangleCells({ row: 0, col: 0 }, { row: rowCount - 1, col: colCount - 1 });
}

export function cellsToSelection(cells: CellCoord[]): Set<string> {
  return new Set(cells.map((c) => cellKey(c.row, c.col)));
}

/**
 * نقرة خلية: عادية = تحديدها وحدها، Ctrl/Cmd = إضافة/إزالة،
 * Shift = مستطيل من آخر مرساة إلى الخلية الحالية.
 */
export function applyCellClick(
  selection: Set<string>,
  anchor: CellCoord | null,
  target: CellCoord,
  mode: CellSelectionMode
): { selection: Set<string>; anchor: CellCoord } {
  if (mode === 'range' && anchor) {
    return { selection: cellsToSelection(rectangleCells(anchor, target)), anchor };
  }
  if (mode === 'toggle') {
    const next = new Set(selection);
    const key = cellKey(target.row, target.col);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return { selection: next, anchor: target };
  }
  return { selection: cellsToSelection([target]), anchor: target };
}

export function selectionCoords(selection: Set<string>): CellCoord[] {
  const coords: CellCoord[] = [];
  for (const key of selection) {
    const coord = parseCellKey(key);
    if (coord) coords.push(coord);
  }
  return coords.sort((a, b) => a.row - b.row || a.col - b.col);
}

/** نسخ التحديد كـ TSV (صفوف/أعمدة) يصلح للصق في Excel. */
export function selectionToTsv(
  selection: Set<string>,
  getValue: (row: number, col: number) => string
): string {
  const coords = selectionCoords(selection);
  if (coords.length === 0) return '';
  const rows = [...new Set(coords.map((c) => c.row))].sort((a, b) => a - b);
  const cols = [...new Set(coords.map((c) => c.col))].sort((a, b) => a - b);
  const selected = new Set(coords.map((c) => cellKey(c.row, c.col)));
  return rows
    .map((r) =>
      cols
        .map((c) => (selected.has(cellKey(r, c)) ? String(getValue(r, c) ?? '') : ''))
        .join('\t')
    )
    .join('\n');
}

/** تحليل نص ملصوق (TSV من Excel أو قيمة واحدة) إلى شبكة. */
export function parseClipboardGrid(text: string): string[][] {
  const normalized = (text || '').replace(/\r\n?/g, '\n');
  if (!normalized) return [];
  const lines = normalized.split('\n');
  // سطر أخير فارغ من نسخ Excel لا يعني صفاً إضافياً
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines.map((line) => line.split('\t'));
}

export interface CellAssignment {
  rowKey: string;
  colKey: string;
  value: string;
}

/**
 * تعيينات لصق شبكة بدءاً من خلية مرساة، مقصوصة على حدود الصفوف/الأعمدة.
 * قيمة واحدة تلصق في كل الخلايا المحددة بدلاً من ذلك (تعبئة).
 */
export function pasteAssignments(params: {
  text: string;
  anchor: CellCoord;
  rowKeys: string[];
  colKeys: string[];
  selection?: Set<string>;
}): CellAssignment[] {
  const grid = parseClipboardGrid(params.text);
  if (grid.length === 0) return [];
  const isSingleValue = grid.length === 1 && grid[0].length === 1;
  if (isSingleValue && params.selection && params.selection.size > 1) {
    return selectionCoords(params.selection)
      .filter(
        (c) =>
          c.row >= 0 && c.row < params.rowKeys.length &&
          c.col >= 0 && c.col < params.colKeys.length
      )
      .map((c) => ({
        rowKey: params.rowKeys[c.row],
        colKey: params.colKeys[c.col],
        value: grid[0][0],
      }));
  }
  const assignments: CellAssignment[] = [];
  grid.forEach((line, dr) => {
    line.forEach((value, dc) => {
      const row = params.anchor.row + dr;
      const col = params.anchor.col + dc;
      if (row < 0 || row >= params.rowKeys.length) return;
      if (col < 0 || col >= params.colKeys.length) return;
      assignments.push({ rowKey: params.rowKeys[row], colKey: params.colKeys[col], value });
    });
  });
  return assignments;
}

/** تطبيق تعيينات على شبكة قيم نصية (قالب كودي) دون تعديل الأصل. */
export function applyAssignmentsToStringGrid(
  values: Record<string, Record<string, string>>,
  assignments: CellAssignment[]
): { values: Record<string, Record<string, string>>; changed: number } {
  let changed = 0;
  const next: Record<string, Record<string, string>> = { ...values };
  for (const a of assignments) {
    const row = { ...(next[a.rowKey] || {}) };
    if ((row[a.colKey] ?? '') !== a.value) changed += 1;
    row[a.colKey] = a.value;
    next[a.rowKey] = row;
  }
  return { values: next, changed };
}

/** تعبئة/مسح خلايا محددة في شبكة نصية بقيمة واحدة. */
export function fillStringGridCells(
  values: Record<string, Record<string, string>>,
  cells: Array<{ rowKey: string; colKey: string }>,
  value: string
): { values: Record<string, Record<string, string>>; changed: number } {
  return applyAssignmentsToStringGrid(
    values,
    cells.map((c) => ({ ...c, value }))
  );
}
