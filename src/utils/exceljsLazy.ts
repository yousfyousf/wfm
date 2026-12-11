/**
 * Lazy loader for exceljs.
 *
 * exceljs is a very large vendor bundle (>900 kB). Importing it statically
 * would force every page load to download and parse it even though only the
 * Excel import/export features need it. Use `loadExcelJS()` at call time —
 * the module promise is cached, so repeated calls resolve instantly.
 *
 * For *types only* (e.g. `ExcelJS.Row`, `ExcelJS.CellValue`), import from
 * exceljs as a type-only namespace — that adds zero runtime cost:
 *
 *   import type * as ExcelJS from 'exceljs';
 */
import type * as ExcelJSTypeNS from 'exceljs';

export type ExcelJSModule = typeof ExcelJSTypeNS;

let cachedLoader: Promise<ExcelJSModule> | undefined;

function getLoader(): Promise<ExcelJSModule> {
  if (!cachedLoader) {
    cachedLoader = import('exceljs').then((m) => (m.default ?? m) as ExcelJSModule);
  }
  return cachedLoader;
}

export function loadExcelJS(): Promise<ExcelJSModule> {
  return getLoader();
}
