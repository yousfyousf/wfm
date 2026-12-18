/**
 * Parse one Customer Info workbook (Youssef 2026-12-18: importing just
 * 3 Excel files failed — 2 done, the third killed the whole batch).
 * The data sheet is not always the first sheet (cover/summary sheets
 * come first in some exports), so every sheet is tried for the
 * ACCOUNT ID / METER ID header, one at a time, stopping at the first
 * match — extra sheets are never materialized.
 */
import { forEachXlsxSheet, type FastSheet } from './fastXlsx';
import { parseCustomerRows, type CustomerRecord } from './customerInfoTemplate';

export interface ParsedCustomerWorkbook {
  label: string;
  executionDate: string | null;
  headers: string[];
  records: CustomerRecord[];
}

/** First sheet (in order) whose rows hold the customer header. */
export function parseCustomerSheets(sheets: FastSheet[], label: string): ParsedCustomerWorkbook {
  let lastError: Error | null = null;
  for (const sheet of sheets) {
    try {
      const parsed = parseCustomerRows(sheet.rows);
      return { label, executionDate: parsed.executionDate, headers: parsed.headers, records: parsed.records };
    } catch (e) {
      lastError = e instanceof Error ? e : new Error(String(e));
    }
  }
  throw lastError ?? new Error('الملف فارغ — لا توجد أوراق بيانات.');
}

/** Fast-reader path: sheets scanned sequentially, stop at data sheet. */
export async function parseCustomerWorkbookFast(
  buffer: ArrayBuffer | Uint8Array,
  label: string,
): Promise<ParsedCustomerWorkbook> {
  let result: ParsedCustomerWorkbook | null = null;
  let lastError: Error | null = null;
  await forEachXlsxSheet(buffer, (sheet) => {
    try {
      result = parseCustomerSheets([sheet], label);
      return true;
    } catch (e) {
      lastError = e instanceof Error ? e : new Error(String(e));
      return false;
    }
  });
  if (result) return result;
  throw lastError ?? new Error('الملف فارغ — لا توجد أوراق بيانات.');
}
