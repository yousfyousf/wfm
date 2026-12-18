/**
 * Excel import worker (Youssef 2026-12-18: app froze completely during
 * big imports). All heavy parsing/matching runs here, off the main
 * thread, so navigation and typing never block. The pool can terminate
 * and respawn this worker to cancel or recover from a stuck job.
 */
import { readXlsxFast } from '../utils/fastXlsx';
import { parseCustomerWorkbookFast } from '../utils/customerWorkbookParse';
import {
  parseSupplementaryRows,
  applySupplementaryImport,
  type CustomerRecord,
} from '../utils/customerInfoTemplate';

export interface ExcelWorkerRequest {
  id: number;
  kind: 'customerFile' | 'sheets' | 'supplementary';
  name: string;
  buffer: ArrayBuffer;
  /** Current customer records, for supplementary matching in-worker. */
  records?: CustomerRecord[];
}

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<ExcelWorkerRequest>) => void) | null;
  postMessage: (msg: unknown) => void;
};

ctx.onmessage = async (e) => {
  const req = e.data;
  try {
    if (req.kind === 'customerFile') {
      // Data sheet may not be first; scan sheets one at a time and
      // stop at the header sheet (memory: extra sheets never parsed).
      const parsed = await parseCustomerWorkbookFast(req.buffer, req.name);
      ctx.postMessage({ id: req.id, ok: true, result: parsed });
    } else if (req.kind === 'sheets') {
      const sheets = await readXlsxFast(req.buffer);
      ctx.postMessage({ id: req.id, ok: true, result: sheets });
    } else if (req.kind === 'supplementary') {
      const sheets = await readXlsxFast(req.buffer);
      let records = req.records ?? [];
      let total = 0, matched = 0, filled = 0, notInCustomers = 0, conflicts = 0, matchedByName = 0;
      const ambiguousNames: Array<{ name: string; candidates: number }> = [];
      for (const sheet of sheets) {
        try {
          const parsed = parseSupplementaryRows(sheet.rows);
          const applied = applySupplementaryImport(records, parsed);
          records = applied.records;
          total += applied.summary.total;
          matched += applied.summary.matched;
          filled += applied.summary.filled;
          notInCustomers += applied.summary.notInCustomers;
          conflicts += applied.summary.conflicts.length;
          matchedByName += applied.summary.matchedByName;
          ambiguousNames.push(...applied.summary.ambiguousNames);
        } catch { /* sheet without matching headers: skip */ }
      }
      ctx.postMessage({
        id: req.id, ok: true,
        result: { records, total, matched, filled, notInCustomers, conflicts, matchedByName, ambiguousNames },
      });
    }
  } catch (err) {
    ctx.postMessage({ id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
