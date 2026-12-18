/**
 * Fast .xlsx reader (Youssef 2026-12-18: 10-20 Excel files took >2 hours
 * and froze the app). ExcelJS load measured 14.5s on his real
 * CustomerInfo file (6,440 rows x 57 cols, 20.8MB sheet XML) because it
 * builds a full styled workbook model. This reader unzips with JSZip
 * (already a dependency) and scans sheet XML directly for values only —
 * shared strings, inline strings, numbers, booleans, formula results and
 * date-formatted serials (returned as ISO, matching the old ExcelJS
 * conversion). No styles/images/drawings are materialized.
 *
 * Runs identically on the main thread (fallback), in a Web Worker
 * (normal path) and in Node tests.
 */
import JSZip from 'jszip';

const decodeEntities = (s: string): string => {
  if (!s.includes('&')) return s;
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
};

/** Join every <t>…</t> inside an <si>/<is> fragment (rich text runs). */
const joinTextRuns = (xml: string): string => {
  let out = '';
  let i = 0;
  for (;;) {
    const t = xml.indexOf('<t', i);
    if (t < 0) break;
    const gt = xml.indexOf('>', t);
    if (gt < 0) break;
    if (xml[gt - 1] === '/') { i = gt + 1; continue; }
    const end = xml.indexOf('</t>', gt);
    if (end < 0) break;
    out += decodeEntities(xml.slice(gt + 1, end));
    i = end + 4;
  }
  return out;
};

const attr = (tag: string, name: string): string | null => {
  // Manual scan: building a RegExp per cell (459k cells in GIZA) is slow.
  const needle = ` ${name}="`;
  const i = tag.indexOf(needle);
  if (i < 0) return null;
  const start = i + needle.length;
  const end = tag.indexOf('"', start);
  return end < 0 ? null : tag.slice(start, end);
};

const colIndexFromRef = (ref: string): number => {
  let n = 0;
  for (let i = 0; i < ref.length; i++) {
    const c = ref.charCodeAt(i);
    if (c >= 65 && c <= 90) n = n * 26 + (c - 64);
    else if (c >= 97 && c <= 122) n = n * 26 + (c - 96);
    else break;
  }
  return n - 1;
};

/** Excel serial -> ISO string (UTC), like ExcelJS Date + toISOString. */
export const excelSerialToIso = (serial: number): string => {
  // 1899-12-30 base absorbs Excel's fictitious 1900-02-29 for serials > 60.
  const ms = Math.round((serial - 25569) * 86400000);
  return new Date(ms).toISOString();
};

const BUILTIN_DATE_FORMATS = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36,
  45, 46, 47, 50, 57,
]);

/** style index -> is a date/time number format. */
const parseDateStyles = (stylesXml: string | null): boolean[] => {
  if (!stylesXml) return [];
  const custom = new Map<number, string>();
  const numFmts = stylesXml.match(/<numFmts[\s\S]*?<\/numFmts>/);
  if (numFmts) {
    for (const m of numFmts[0].matchAll(/<numFmt[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)) {
      custom.set(Number(m[1]), decodeEntities(m[2]));
    }
    for (const m of numFmts[0].matchAll(/<numFmt[^>]*formatCode="([^"]*)"[^>]*numFmtId="(\d+)"/g)) {
      custom.set(Number(m[2]), decodeEntities(m[1]));
    }
  }
  const isDateCode = (code: string): boolean => {
    const cleaned = code
      .replace(/\[[^\]]*\]/g, '')
      .replace(/"[^"]*"/g, '')
      .replace(/\\./g, '');
    return /[ymdhHsS]/.test(cleaned) && !/^[#0.,%\s;()\-+]+$/.test(cleaned);
  };
  const xfs = stylesXml.match(/<cellXfs[\s\S]*?<\/cellXfs>/);
  if (!xfs) return [];
  const out: boolean[] = [];
  for (const m of xfs[0].matchAll(/<xf\b[^>]*>/g)) {
    const id = Number(attr(m[0], 'numFmtId') || 0);
    out.push(BUILTIN_DATE_FORMATS.has(id) || (custom.has(id) && isDateCode(custom.get(id)!)));
  }
  return out;
};

const parseSharedStrings = (xml: string | null): string[] => {
  if (!xml) return [];
  const out: string[] = [];
  let i = 0;
  for (;;) {
    // Single forward scan (a second indexOf for '<si ' rescanned the
    // whole 2MB string per entry: 63k entries -> O(n^2), 193s on GIZA).
    const start = xml.indexOf('<si', i);
    if (start < 0) break;
    const after = xml[start + 3];
    if (after !== '>' && after !== ' ') { i = start + 3; continue; }
    const end = xml.indexOf('</si>', start);
    if (end < 0) break;
    out.push(joinTextRuns(xml.slice(start, end)));
    i = end + 5;
  }
  return out;
};

/** Scan one worksheet XML into dense rows of cell values (A = index 0). */
export const parseSheetXml = (
  xml: string,
  shared: string[],
  dateStyles: boolean[],
): unknown[][] => {
  const rows: unknown[][] = [];
  let i = xml.indexOf('<sheetData');
  if (i < 0) return rows;
  i = xml.indexOf('>', i) + 1;
  let nextRowIdx = 0;
  for (;;) {
    const rowStart = xml.indexOf('<row', i);
    if (rowStart < 0) break;
    const rowTagEnd = xml.indexOf('>', rowStart);
    if (rowTagEnd < 0) break;
    const rowTag = xml.slice(rowStart, rowTagEnd + 1);
    const rAttr = attr(rowTag, 'r');
    const rowIdx = rAttr ? Number(rAttr) - 1 : nextRowIdx;
    nextRowIdx = rowIdx + 1;
    if (rowTag.endsWith('/>')) {
      while (rows.length <= rowIdx) rows.push([]);
      i = rowTagEnd + 1;
      continue;
    }
    const rowEnd = xml.indexOf('</row>', rowTagEnd);
    if (rowEnd < 0) break;
    const row: unknown[] = [];
    let c = rowTagEnd + 1;
    let nextCol = 0;
    for (;;) {
      const cellStart = xml.indexOf('<c', c);
      if (cellStart < 0 || cellStart >= rowEnd) break;
      const after = xml[cellStart + 2];
      if (after !== ' ' && after !== '>' && after !== '/') { c = cellStart + 2; continue; }
      const cellTagEnd = xml.indexOf('>', cellStart);
      if (cellTagEnd < 0 || cellTagEnd > rowEnd) break;
      const cellTag = xml.slice(cellStart, cellTagEnd + 1);
      const ref = attr(cellTag, 'r');
      const col = ref ? colIndexFromRef(ref) : nextCol;
      nextCol = col + 1;
      if (cellTag.endsWith('/>')) {
        while (row.length <= col) row.push('');
        c = cellTagEnd + 1;
        continue;
      }
      const cellEnd = xml.indexOf('</c>', cellTagEnd);
      if (cellEnd < 0 || cellEnd > rowEnd) break;
      const inner = xml.slice(cellTagEnd + 1, cellEnd);
      const type = attr(cellTag, 't');
      let value: unknown = '';
      if (type === 'inlineStr') {
        value = joinTextRuns(inner);
      } else {
        const vStart = inner.indexOf('<v>');
        if (vStart >= 0) {
          const vEnd = inner.indexOf('</v>', vStart);
          const raw = vEnd >= 0 ? inner.slice(vStart + 3, vEnd) : '';
          if (type === 's') {
            value = shared[Number(raw)] ?? '';
          } else if (type === 'str' || type === 'e') {
            value = decodeEntities(raw);
          } else if (type === 'b') {
            value = raw === '1' || raw.toLowerCase() === 'true';
          } else if (raw !== '') {
            const n = Number(raw);
            if (Number.isFinite(n)) {
              const styleIdx = Number(attr(cellTag, 's') || -1);
              value = styleIdx >= 0 && dateStyles[styleIdx] ? excelSerialToIso(n) : n;
            } else {
              value = decodeEntities(raw);
            }
          }
        } else if (inner.includes('<is>') || inner.includes('<is ')) {
          value = joinTextRuns(inner);
        }
      }
      while (row.length <= col) row.push('');
      row[col] = value;
      c = cellEnd + 4;
    }
    while (rows.length <= rowIdx) rows.push([]);
    rows[rowIdx] = row;
    i = rowEnd + 6;
  }
  return rows;
};

export interface FastSheet { name: string; rows: unknown[][] }

/**
 * Visit worksheets one at a time (values only), stopping as soon as the
 * callback returns true. A customer file needs only the sheet holding
 * the ACCOUNT ID header; parsing every sheet of a big workbook first
 * (the old readXlsxFast-only path) multiplied worker memory and could
 * kill the worker on a 9k-record file (Youssef 2026-12-18: 2 of 3
 * files done, the third failed the whole batch).
 */
export async function forEachXlsxSheet(
  buffer: ArrayBuffer | Uint8Array,
  visit: (sheet: FastSheet) => boolean | Promise<boolean>,
): Promise<number> {
  const zip = await JSZip.loadAsync(buffer as ArrayBuffer);
  const readText = async (path: string): Promise<string | null> => {
    const f = zip.file(path);
    return f ? f.async('string') : null;
  };
  const [workbookXml, relsXml, sharedXml, stylesXml] = await Promise.all([
    readText('xl/workbook.xml'),
    readText('xl/_rels/workbook.xml.rels'),
    readText('xl/sharedStrings.xml'),
    readText('xl/styles.xml'),
  ]);
  const shared = parseSharedStrings(sharedXml);
  const dateStyles = parseDateStyles(stylesXml);

  // Sheet order + names from workbook.xml, targets from its rels.
  const relTargets = new Map<string, string>();
  if (relsXml) {
    for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
      const id = attr(m[0], 'Id');
      const target = attr(m[0], 'Target');
      if (id && target) relTargets.set(id, target.replace(/^\//, '').replace(/^xl\//, ''));
    }
  }
  const sheets: Array<{ name: string; path: string }> = [];
  if (workbookXml) {
    for (const m of workbookXml.matchAll(/<sheet\b[^>]*>/g)) {
      const name = decodeEntities(attr(m[0], 'name') || `Sheet${sheets.length + 1}`);
      const rid = attr(m[0], 'r:id') || attr(m[0], 'id');
      const target = rid ? relTargets.get(rid) : undefined;
      sheets.push({ name, path: target ? `xl/${target}` : `xl/worksheets/sheet${sheets.length + 1}.xml` });
    }
  }
  if (!sheets.length) {
    const paths = Object.keys(zip.files)
      .filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/.test(p))
      .sort();
    paths.forEach((path, idx) => sheets.push({ name: `Sheet${idx + 1}`, path }));
  }
  let visited = 0;
  for (const sheet of sheets) {
    const xml = await readText(sheet.path);
    visited += 1;
    if (await visit({ name: sheet.name, rows: xml ? parseSheetXml(xml, shared, dateStyles) : [] })) break;
  }
  return visited;
}

/** Read every worksheet (values only) from an .xlsx buffer, fast. */
export async function readXlsxFast(buffer: ArrayBuffer | Uint8Array): Promise<FastSheet[]> {
  const out: FastSheet[] = [];
  await forEachXlsxSheet(buffer, (sheet) => { out.push(sheet); return false; });
  return out;
}

/** First worksheet rows only — the common import path. */
export async function readFirstSheetRowsFast(buffer: ArrayBuffer | Uint8Array): Promise<unknown[][]> {
  const sheets = await readXlsxFast(buffer);
  return sheets[0]?.rows ?? [];
}
