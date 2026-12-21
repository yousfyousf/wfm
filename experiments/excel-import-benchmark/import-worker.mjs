import { parentPort, workerData } from 'node:worker_threads';
import { readFile } from 'node:fs/promises';
import { parseCustomerWorkbookFast } from '../../src/utils/customerWorkbookParse.ts';

try {
  for (const task of workerData.tasks) {
    const bytes = await readFile(task.inputPath);
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const parsed = await parseCustomerWorkbookFast(buffer, task.fileName);
    parentPort.postMessage({ ok: true, index: task.index, result: parsed });
  }
  parentPort.postMessage({ done: true });
} catch (error) {
  parentPort.postMessage({ ok: false, error: error instanceof Error ? error.message : String(error) });
} finally {
  parentPort.close();
}
