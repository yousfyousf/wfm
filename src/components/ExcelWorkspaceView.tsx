import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  Bold,
  Calendar,
  Check,
  ChevronDown,
  Columns3,
  Copy,
  Download,
  FileSpreadsheet,
  Italic,
  Layers,
  ListFilter,
  Pencil,
  Plus,
  Redo2,
  RefreshCw,
  Rows3,
  Save,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import {
  ARABIC_MONTH_NAMES,
  ARABIC_WEEKDAYS_SHORT,
  buildCalendarMonthGrid,
  extractMonthYear,
  formatArabicMonthLabel,
  getTodayDDMMYYYY,
  parseDateDDMMYYYY,
  parseMonthYearFromSheetName,
  type CustomColumn,
  type ReportRecord,
} from '../utils/reportLogic';
import {
  applyTsvPasteToSheet,
  buildMonthlySheetsFromReports,
  cellKey,
  cellRefToCoords,
  colIndexToLetter,
  consolidateAllSheetsIntoMaster,
  coordsToCellRef,
  createBlankExcelSheet,
  createReportsLinkedSheet,
  evaluateCellDisplay,
  exportWorkbookSheetsToExcelBlob,
  extractReportsFromSheet,
  importExcelFileToSheets,
  normalizeSelectionRange,
  recalcLinkedDelayCell,
  serializeRangeToTsv,
  type CellCoord,
  type CellFieldType,
  type CellSelectionRange,
  type SpreadsheetCellStyle,
  type SpreadsheetColumnConfig,
  type SpreadsheetSheet,
} from '../utils/spreadsheetEngine';
import {
  buildSavedWorkbookRecord,
  decodeBase64ToExcelBlob,
  encodeArrayBufferToBase64,
  type SavedExcelWorkbook,
} from '../utils/appStorage';
import type { PendingSaveFileRequest } from './SaveFileAsModal';

interface ExcelWorkspaceViewProps {
  sheets: SpreadsheetSheet[];
  activeSheetId: string;
  reports: ReportRecord[];
  customColumns: CustomColumn[];
  knownLocations: string[];
  selectedMonth: string;
  autoSyncToTable: boolean;
  onChangeSheets: (
    updater: (prev: SpreadsheetSheet[]) => SpreadsheetSheet[],
    nextActiveId?: string
  ) => void;
  onSelectActiveSheet: (sheetId: string) => void;
  onToggleAutoSyncToTable: (enabled: boolean) => void;
  onSyncRecordsToTable: (payload: {
    validRecords: ReportRecord[];
    newCustomColumns: CustomColumn[];
    sheetId: string;
    updatedRowReportIds: Record<number, string>;
  }) => void;
  onSyncMultipleSheetsToTable?: (payload: {
    validRecords: ReportRecord[];
    newCustomColumns: CustomColumn[];
    rowIdsBySheetId: Record<string, Record<number, string>>;
    targetMonthToSelect?: string;
  }) => void;
  onOpenMonthReport?: (monthYear: string) => void;
  savedWorkbooks?: SavedExcelWorkbook[];
  onSaveUploadedWorkbook?: (workbook: SavedExcelWorkbook) => void;
  onOpenSavedWorkbook?: (workbook: SavedExcelWorkbook) => void;
  onDeleteSavedWorkbook?: (workbookId: string) => void;
  onRequestSaveFile?: (request: PendingSaveFileRequest) => void;
  maxDelayThreshold?: number;
}

const CELL_BG_PRESETS = [
  { label: 'بدون لون', value: '' },
  { label: 'أزرق هادئ', value: '#DBEAFE' },
  { label: 'أخضر هادئ', value: '#DCFCE7' },
  { label: 'أصفر تنبيهي', value: '#FEF3C7' },
  { label: 'أحمر خفيف', value: '#FEE2E2' },
  { label: 'رمادي ناعم', value: '#F1F5F9' },
];

const FIELD_TYPE_LABELS: Record<CellFieldType, string> = {
  text: 'نص حر',
  select: 'قائمة اختيار (Dropdown)',
  date: 'تاريخ (تقويم)',
  time: 'وقت (24 ساعة)',
  number: 'رقم',
  formula: 'معادلة',
};

export const ExcelWorkspaceView: React.FC<ExcelWorkspaceViewProps> = ({
  sheets,
  activeSheetId,
  reports,
  customColumns,
  knownLocations,
  selectedMonth,
  autoSyncToTable,
  onChangeSheets,
  onSelectActiveSheet,
  onToggleAutoSyncToTable,
  onSyncRecordsToTable,
  onSyncMultipleSheetsToTable,
  onOpenMonthReport,
  savedWorkbooks = [],
  onSaveUploadedWorkbook,
  onOpenSavedWorkbook,
  onDeleteSavedWorkbook,
  onRequestSaveFile,
  maxDelayThreshold = 15,
}) => {
  const effectiveDelayThreshold = Math.min(
    15,
    maxDelayThreshold > 0 ? maxDelayThreshold : 15
  );
  const activeSheet = useMemo(
    () => sheets.find((s) => s.id === activeSheetId) || sheets[0],
    [sheets, activeSheetId]
  );

  const activeSheetMonth = useMemo(() => {
    if (!activeSheet) return '';
    return (
      activeSheet.linkedMonthYear ||
      parseMonthYearFromSheetName(activeSheet.name) ||
      ''
    );
  }, [activeSheet]);

  const [selection, setSelection] = useState<CellSelectionRange>({
    start: { row: 1, col: 1 },
    end: { row: 1, col: 1 },
  });
  const [editingCell, setEditingCell] = useState<CellCoord | null>(null);
  const [editDraft, setEditDraft] = useState<string>('');
  const [nameBoxInput, setNameBoxInput] = useState<string>('B2');
  const [isDraggingSelection, setIsDraggingSelection] = useState<boolean>(false);

  const [historyPast, setHistoryPast] = useState<Record<string, SpreadsheetSheet[]>>({});
  const [historyFuture, setHistoryFuture] = useState<Record<string, SpreadsheetSheet[]>>({});

  const [dropdownOpenForCell, setDropdownOpenForCell] = useState<CellCoord | null>(null);
  const [datePickerCell, setDatePickerCell] = useState<CellCoord | null>(null);
  const [dateCursor, setDateCursor] = useState<{ year: number; month: number }>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  const [colConfigOpen, setColConfigOpen] = useState<boolean>(false);
  const [colTypeDraft, setColTypeDraft] = useState<CellFieldType>('text');
  const [colOptionsDraft, setColOptionsDraft] = useState<string>('');

  const [renamingSheetId, setRenamingSheetId] = useState<string | null>(null);
  const [renameSheetDraft, setRenameSheetDraft] = useState<string>('');

  const [syncNotice, setSyncNotice] = useState<{
    type: 'success' | 'warning';
    title: string;
    details?: string[];
  } | null>(null);

  const [resizingCol, setResizingCol] = useState<{
    col: number;
    startX: number;
    startWidth: number;
  } | null>(null);

  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);

  const [addDatedModalOpen, setAddDatedModalOpen] = useState<boolean>(false);
  const [newDatedSheetName, setNewDatedSheetName] = useState<string>('');
  const [autoConsolidateAfterAdd, setAutoConsolidateAfterAdd] = useState<boolean>(true);
  const [savedShelfOpen, setSavedShelfOpen] = useState<boolean>(true);

  const gridContainerRef = useRef<HTMLDivElement>(null);
  const cellEditorRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const activeCoord = selection.start;
  const activeColConfig: SpreadsheetColumnConfig =
    activeSheet?.columns[activeCoord.col] || { width: 130, fieldType: 'text' };

  const activeCellRaw =
    activeSheet?.cells[cellKey(activeCoord.row, activeCoord.col)]?.raw ?? '';

  useEffect(() => {
    const norm = normalizeSelectionRange(selection);
    if (norm.minRow === norm.maxRow && norm.minCol === norm.maxCol) {
      setNameBoxInput(coordsToCellRef(norm.minRow, norm.minCol));
    } else {
      setNameBoxInput(
        `${coordsToCellRef(norm.minRow, norm.minCol)}:${coordsToCellRef(
          norm.maxRow,
          norm.maxCol
        )}`
      );
    }
  }, [selection]);

  useEffect(() => {
    if (editingCell && cellEditorRef.current) {
      cellEditorRef.current.focus();
    }
  }, [editingCell]);

  useEffect(() => {
    const handleMouseUp = () => setIsDraggingSelection(false);
    window.addEventListener('mouseup', handleMouseUp);
    return () => window.removeEventListener('mouseup', handleMouseUp);
  }, []);

  useEffect(() => {
    if (!resizingCol) return;
    const handleMouseMove = (e: MouseEvent) => {
      const delta = resizingCol.startX - e.clientX; // RTL: dragging left widens column
      const nextWidth = Math.max(56, Math.min(380, resizingCol.startWidth + delta));
      onChangeSheets((prev) =>
        prev.map((s) =>
          s.id !== activeSheet.id
            ? s
            : {
                ...s,
                columns: {
                  ...s.columns,
                  [resizingCol.col]: {
                    ...(s.columns[resizingCol.col] || {
                      width: 130,
                      fieldType: 'text',
                    }),
                    width: nextWidth,
                  },
                },
              }
        )
      );
    };
    const handleStop = () => setResizingCol(null);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleStop);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleStop);
    };
  }, [resizingCol, activeSheet?.id, onChangeSheets]);

  const mutateActiveSheet = (
    mutator: (sheet: SpreadsheetSheet) => SpreadsheetSheet,
    recordUndo: boolean = true
  ) => {
    if (!activeSheet) return;
    const snapshot = activeSheet;
    const nextSheet = mutator(activeSheet);

    if (recordUndo) {
      setHistoryPast((prev) => ({
        ...prev,
        [activeSheet.id]: [...(prev[activeSheet.id] || []).slice(-29), snapshot],
      }));
      setHistoryFuture((prev) => ({ ...prev, [activeSheet.id]: [] }));
    }

    onChangeSheets((prev) =>
      prev.map((s) => (s.id === activeSheet.id ? nextSheet : s))
    );

    if (autoSyncToTable && nextSheet.mode === 'reports_linked') {
      const syncRes = extractReportsFromSheet(nextSheet, reports, customColumns, {
        requireDelayReason: true,
        maxDelayThreshold: effectiveDelayThreshold,
      });
      if (
        syncRes.validRecordsToUpsert.length > 0 ||
        syncRes.newCustomColumns.length > 0
      ) {
        onSyncRecordsToTable({
          validRecords: syncRes.validRecordsToUpsert,
          newCustomColumns: syncRes.newCustomColumns,
          sheetId: nextSheet.id,
          updatedRowReportIds: syncRes.updatedRowReportIds,
        });
      }
    }
  };

  const handleUndo = () => {
    if (!activeSheet) return;
    const past = historyPast[activeSheet.id] || [];
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    setHistoryPast((prev) => ({
      ...prev,
      [activeSheet.id]: past.slice(0, -1),
    }));
    setHistoryFuture((prev) => ({
      ...prev,
      [activeSheet.id]: [...(prev[activeSheet.id] || []), activeSheet],
    }));
    onChangeSheets((prev) =>
      prev.map((s) => (s.id === activeSheet.id ? previous : s))
    );
  };

  const handleRedo = () => {
    if (!activeSheet) return;
    const future = historyFuture[activeSheet.id] || [];
    if (future.length === 0) return;
    const next = future[future.length - 1];
    setHistoryFuture((prev) => ({
      ...prev,
      [activeSheet.id]: future.slice(0, -1),
    }));
    setHistoryPast((prev) => ({
      ...prev,
      [activeSheet.id]: [...(prev[activeSheet.id] || []), activeSheet],
    }));
    onChangeSheets((prev) =>
      prev.map((s) => (s.id === activeSheet.id ? next : s))
    );
  };

  const commitCellValue = (coord: CellCoord, rawValue: string) => {
    mutateActiveSheet((sheet) => {
      const key = cellKey(coord.row, coord.col);
      let next: SpreadsheetSheet = {
        ...sheet,
        cells: {
          ...sheet.cells,
          [key]: {
            ...(sheet.cells[key] || {}),
            raw: rawValue,
          },
        },
      };
      if (sheet.mode === 'reports_linked' && coord.row > 0) {
        next = recalcLinkedDelayCell(next, coord.row);
      }
      return next;
    });
  };

  const beginEditCell = (coord: CellCoord, initialText?: string) => {
    const existingRaw =
      activeSheet.cells[cellKey(coord.row, coord.col)]?.raw ?? '';
    setEditingCell(coord);
    setEditDraft(initialText !== undefined ? initialText : existingRaw);
    setDropdownOpenForCell(null);
    setDatePickerCell(null);
  };

  const finishEditCell = (moveDir?: 'down' | 'next' | 'prev' | 'stay') => {
    if (!editingCell) return;
    commitCellValue(editingCell, editDraft);
    const { row, col } = editingCell;
    setEditingCell(null);

    if (moveDir === 'down') {
      const nextR = Math.min(activeSheet.rowCount - 1, row + 1);
      setSelection({ start: { row: nextR, col }, end: { row: nextR, col } });
    } else if (moveDir === 'next') {
      const nextC = Math.min(activeSheet.colCount - 1, col + 1);
      setSelection({ start: { row, col: nextC }, end: { row, col: nextC } });
    } else if (moveDir === 'prev') {
      const prevC = Math.max(0, col - 1);
      setSelection({ start: { row, col: prevC }, end: { row, col: prevC } });
    }
    gridContainerRef.current?.focus();
  };

  const applyStyleToSelection = (patch: Partial<SpreadsheetCellStyle>) => {
    const { minRow, maxRow, minCol, maxCol } = normalizeSelectionRange(selection);
    mutateActiveSheet((sheet) => {
      const nextCells = { ...sheet.cells };
      for (let r = minRow; r <= maxRow; r += 1) {
        for (let c = minCol; c <= maxCol; c += 1) {
          const k = cellKey(r, c);
          const cur = nextCells[k] || { raw: '' };
          nextCells[k] = {
            ...cur,
            style: {
              ...(cur.style || {}),
              ...patch,
            },
          };
        }
      }
      return { ...sheet, cells: nextCells };
    });
  };

  const clearSelectionCells = () => {
    const { minRow, maxRow, minCol, maxCol } = normalizeSelectionRange(selection);
    mutateActiveSheet((sheet) => {
      const nextCells = { ...sheet.cells };
      for (let r = minRow; r <= maxRow; r += 1) {
        for (let c = minCol; c <= maxCol; c += 1) {
          const k = cellKey(r, c);
          if (nextCells[k]) {
            nextCells[k] = { ...nextCells[k], raw: '' };
          }
        }
      }
      return { ...sheet, cells: nextCells };
    });
  };

  const handleFillDownSelection = () => {
    const { minRow, maxRow, minCol, maxCol } = normalizeSelectionRange(selection);
    if (maxRow <= minRow) return;
    mutateActiveSheet((sheet) => {
      const nextCells = { ...sheet.cells };
      for (let c = minCol; c <= maxCol; c += 1) {
        const sourceRaw = nextCells[cellKey(minRow, c)]?.raw ?? '';
        for (let r = minRow + 1; r <= maxRow; r += 1) {
          const k = cellKey(r, c);
          nextCells[k] = { ...(nextCells[k] || {}), raw: sourceRaw };
        }
      }
      let nextSheet = { ...sheet, cells: nextCells };
      if (sheet.mode === 'reports_linked') {
        for (let r = minRow + 1; r <= maxRow; r += 1) {
          nextSheet = recalcLinkedDelayCell(nextSheet, r);
        }
      }
      return nextSheet;
    });
  };

  const handleCopySelection = async () => {
    if (!activeSheet) return;
    const tsv = serializeRangeToTsv(activeSheet, selection);
    try {
      await navigator.clipboard.writeText(tsv);
      setSyncNotice({
        type: 'success',
        title: 'تم نسخ الخلايا المحددة للحافظة (يمكنك لصقها هنا أو في Excel مباشرة).',
      });
    } catch {
      // fallback ignored
    }
  };

  const handlePasteText = (text: string) => {
    if (!text) return;
    mutateActiveSheet((sheet) => applyTsvPasteToSheet(sheet, activeCoord, text));
  };

  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (editingCell) return;

    const isMeta = e.ctrlKey || e.metaKey;
    if (isMeta && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      handleUndo();
      return;
    }
    if (isMeta && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      handleRedo();
      return;
    }
    if (isMeta && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      void handleCopySelection();
      return;
    }
    if (isMeta && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      handleFillDownSelection();
      return;
    }

    const moveCoord = (dr: number, dc: number) => {
      const targetRow = Math.max(
        0,
        Math.min(activeSheet.rowCount - 1, selection.end.row + dr)
      );
      const targetCol = Math.max(
        0,
        Math.min(activeSheet.colCount - 1, selection.end.col + dc)
      );
      if (e.shiftKey) {
        setSelection((prev) => ({
          ...prev,
          end: { row: targetRow, col: targetCol },
        }));
      } else {
        setSelection({
          start: { row: targetRow, col: targetCol },
          end: { row: targetRow, col: targetCol },
        });
      }
      setDropdownOpenForCell(null);
      setDatePickerCell(null);
    };

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveCoord(1, 0);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveCoord(-1, 0);
      return;
    }
    // In RTL table, ArrowLeft advances visually to next column (col + 1), ArrowRight goes to col - 1
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      moveCoord(0, 1);
      return;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      moveCoord(0, -1);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      moveCoord(0, e.shiftKey ? -1 : 1);
      return;
    }
    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      beginEditCell(activeCoord);
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      clearSelectionCells();
      return;
    }
    if (
      !isMeta &&
      !e.altKey &&
      e.key.length === 1
    ) {
      e.preventDefault();
      beginEditCell(activeCoord, e.key);
    }
  };

  const handleAddRows = (count: number = 5) => {
    mutateActiveSheet((sheet) => ({
      ...sheet,
      rowCount: sheet.rowCount + count,
    }));
  };

  const handleDeleteSelectedRow = () => {
    if (activeCoord.row === 0 || activeSheet.rowCount <= 2) return;
    const delRow = activeCoord.row;
    mutateActiveSheet((sheet) => {
      const nextCells: typeof sheet.cells = {};
      const nextRowIds: Record<number, string> = {};
      for (const [k, val] of Object.entries(sheet.cells)) {
        const [rStr, cStr] = k.split(':');
        const r = Number(rStr);
        if (r < delRow) nextCells[k] = val;
        else if (r > delRow) nextCells[cellKey(r - 1, Number(cStr))] = val;
      }
      for (const [rStr, id] of Object.entries(sheet.rowReportIds)) {
        const r = Number(rStr);
        if (r < delRow) nextRowIds[r] = id;
        else if (r > delRow) nextRowIds[r - 1] = id;
      }
      return {
        ...sheet,
        rowCount: Math.max(2, sheet.rowCount - 1),
        cells: nextCells,
        rowReportIds: nextRowIds,
      };
    });
  };

  const handleAddColumn = () => {
    mutateActiveSheet((sheet) => ({
      ...sheet,
      colCount: sheet.colCount + 1,
      columns: {
        ...sheet.columns,
        [sheet.colCount]: { width: 135, fieldType: 'text' },
      },
    }));
  };

  const handleDeleteSelectedCol = () => {
    if (activeSheet.colCount <= 2) return;
    const delCol = activeCoord.col;
    mutateActiveSheet((sheet) => {
      const nextCells: typeof sheet.cells = {};
      const nextCols: typeof sheet.columns = {};
      for (const [k, val] of Object.entries(sheet.cells)) {
        const [rStr, cStr] = k.split(':');
        const c = Number(cStr);
        if (c < delCol) nextCells[k] = val;
        else if (c > delCol) nextCells[cellKey(Number(rStr), c - 1)] = val;
      }
      for (const [cStr, cfg] of Object.entries(sheet.columns)) {
        const c = Number(cStr);
        if (c < delCol) nextCols[c] = cfg;
        else if (c > delCol) nextCols[c - 1] = cfg;
      }
      return {
        ...sheet,
        colCount: Math.max(2, sheet.colCount - 1),
        cells: nextCells,
        columns: nextCols,
      };
    });
    setSelection({
      start: { row: activeCoord.row, col: Math.max(0, delCol - 1) },
      end: { row: activeCoord.row, col: Math.max(0, delCol - 1) },
    });
  };

  const handleOpenColConfig = () => {
    setColTypeDraft(activeColConfig.fieldType || 'text');
    setColOptionsDraft((activeColConfig.options || []).join('\n'));
    setColConfigOpen((prev) => !prev);
  };

  const handleSaveColConfig = () => {
    const parsedOptions = colOptionsDraft
      .split(/[\n،,]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    mutateActiveSheet((sheet) => ({
      ...sheet,
      columns: {
        ...sheet.columns,
        [activeCoord.col]: {
          ...(sheet.columns[activeCoord.col] || { width: 140 }),
          fieldType: colTypeDraft,
          options: colTypeDraft === 'select' ? parsedOptions : undefined,
        },
      },
    }));
    setColConfigOpen(false);
  };

  const handlePullReportsToSheet = () => {
    const scopedReports = activeSheetMonth
      ? reports.filter((r) => r.monthYear === activeSheetMonth)
      : reports;
    const refreshed = createReportsLinkedSheet(
      scopedReports,
      customColumns,
      knownLocations,
      activeSheet.name,
      activeSheet.id,
      activeSheetMonth || undefined
    );
    mutateActiveSheet(() => refreshed);
    setSyncNotice({
      type: 'success',
      title: activeSheetMonth
        ? `تم تحديث صفحة شهر ${activeSheetMonth} بـ ${scopedReports.length} بلاغ من الجدول الرئيسي.`
        : `تم تحديث الورقة بـ ${scopedReports.length} بلاغ من الجدول الرئيسي.`,
    });
  };

  const handleOrganizeMonthlySheets = () => {
    const organized = buildMonthlySheetsFromReports(
      reports,
      customColumns,
      knownLocations,
      selectedMonth,
      sheets
    );
    if (organized.length === 0) return;
    const preferred =
      organized.find(
        (s) =>
          (s.linkedMonthYear || parseMonthYearFromSheetName(s.name)) ===
          selectedMonth
      ) || organized[0];
    onChangeSheets(() => organized, preferred.id);
    setSelection({ start: { row: 1, col: 1 }, end: { row: 1, col: 1 } });
    setSyncNotice({
      type: 'success',
      title: `تم تنظيم الدفتر إلى ${organized.length} صفحة بحيث يكون لكل شهر صفحته المستقلة ومرتبطة بتقريره.`,
    });
  };

  const handleConsolidateAllToFront = () => {
    const { masterSheet, allRecords, allSheetsWithMaster, newCustomColumns } =
      consolidateAllSheetsIntoMaster(
        sheets,
        reports,
        customColumns,
        knownLocations,
        'جميع البلاغات (شامل)'
      );

    onChangeSheets(() => allSheetsWithMaster, masterSheet.id);
    setSelection({ start: { row: 1, col: 1 }, end: { row: 1, col: 1 } });

    if (onSyncMultipleSheetsToTable) {
      onSyncMultipleSheetsToTable({
        validRecords: allRecords,
        newCustomColumns,
        rowIdsBySheetId: { [masterSheet.id]: masterSheet.rowReportIds },
      });
    }

    setSyncNotice({
      type: 'success',
      title: `تم تجميع كل البلاغات (${allRecords.length} بلاغ) من جميع الصفحات في الصفحة الأولى الشاملة وتحديث التقارير بنجاح.`,
    });
  };

  const handleCreateDatedSheet = () => {
    const rawName = newDatedSheetName.trim();
    if (!rawName) return;

    const detectedMonth =
      parseMonthYearFromSheetName(rawName) ||
      extractMonthYear(rawName) ||
      undefined;

    const sheetId = `sheet-date-${Date.now()}`;
    const matchingReports = detectedMonth
      ? reports.filter((r) => r.monthYear === detectedMonth)
      : [];

    const newSheet = createReportsLinkedSheet(
      matchingReports,
      customColumns,
      knownLocations,
      rawName,
      sheetId,
      detectedMonth
    );

    const nextSheets = [...sheets, newSheet];

    if (autoConsolidateAfterAdd) {
      const { masterSheet, allRecords, allSheetsWithMaster, newCustomColumns } =
        consolidateAllSheetsIntoMaster(
          nextSheets,
          reports,
          customColumns,
          knownLocations,
          'جميع البلاغات (شامل)'
        );

      onChangeSheets(() => allSheetsWithMaster, newSheet.id);
      if (onSyncMultipleSheetsToTable) {
        onSyncMultipleSheetsToTable({
          validRecords: allRecords,
          newCustomColumns,
          rowIdsBySheetId: { [masterSheet.id]: masterSheet.rowReportIds },
          targetMonthToSelect: detectedMonth,
        });
      }
      setSyncNotice({
        type: 'success',
        title: `تم إنشاء صفحة "${rawName}" وتجميع كل البلاغات تلقائياً في الصفحة الأولى الشاملة وترحيلها للتقارير.`,
      });
    } else {
      onChangeSheets(() => nextSheets, newSheet.id);
      setSyncNotice({
        type: 'success',
        title: `تم إنشاء صفحة "${rawName}" بنجاح.`,
      });
    }

    setAddDatedModalOpen(false);
    setNewDatedSheetName('');
  };

  const syncMultipleSheets = (
    targetSheets: SpreadsheetSheet[],
    sourceLabel?: string
  ) => {
    let workingReports = [...reports];
    let workingCols = [...customColumns];
    const allValidRecords: ReportRecord[] = [];
    const allNewCols: CustomColumn[] = [];
    const rowIdsBySheetId: Record<string, Record<number, string>> = {};
    const incompleteDetails: string[] = [];
    const perMonthCounts = new Map<string, number>();

    for (const sheet of targetSheets) {
      const sheetMonth =
        sheet.linkedMonthYear || parseMonthYearFromSheetName(sheet.name);
      if (sheet.mode !== 'reports_linked' && !sheetMonth) continue;

      const res = extractReportsFromSheet(sheet, workingReports, workingCols, {
        requireDelayReason: true,
        maxDelayThreshold: effectiveDelayThreshold,
      });
      if (res.newCustomColumns.length > 0) {
        workingCols = [...workingCols, ...res.newCustomColumns];
        allNewCols.push(...res.newCustomColumns);
      }
      if (res.validRecordsToUpsert.length > 0) {
        allValidRecords.push(...res.validRecordsToUpsert);
        workingReports = [...workingReports, ...res.validRecordsToUpsert];
        for (const rec of res.validRecordsToUpsert) {
          perMonthCounts.set(
            rec.monthYear,
            (perMonthCounts.get(rec.monthYear) || 0) + 1
          );
        }
      }
      rowIdsBySheetId[sheet.id] = res.updatedRowReportIds;

      if (res.incompleteRows.length > 0) {
        for (const inc of res.incompleteRows.slice(0, 3)) {
          incompleteDetails.push(
            `صفحة "${sheet.name}" · صف ${inc.excelRowNumber}${
              inc.workOrder ? ` (${inc.workOrder})` : ''
            }: ${inc.errors[0]}`
          );
        }
      }
    }

    const detectedMonths = Array.from(perMonthCounts.keys());
    const preferredMonth =
      (activeSheetMonth && perMonthCounts.has(activeSheetMonth)
        ? activeSheetMonth
        : detectedMonths[0]) || activeSheetMonth;

    if (allValidRecords.length > 0 || allNewCols.length > 0) {
      if (onSyncMultipleSheetsToTable) {
        onSyncMultipleSheetsToTable({
          validRecords: allValidRecords,
          newCustomColumns: allNewCols,
          rowIdsBySheetId,
          targetMonthToSelect: preferredMonth || undefined,
        });
      } else {
        onSyncRecordsToTable({
          validRecords: allValidRecords,
          newCustomColumns: allNewCols,
          sheetId: activeSheet.id,
          updatedRowReportIds: rowIdsBySheetId[activeSheet.id] || {},
        });
      }
    }

    const monthSummaryText = Array.from(perMonthCounts.entries())
      .map(([m, cnt]) => `${formatArabicMonthLabel(m)} (${cnt})`)
      .join(' · ');

    if (allValidRecords.length === 0 && incompleteDetails.length === 0) {
      setSyncNotice({
        type: 'warning',
        title: sourceLabel
          ? `تم فتح "${sourceLabel}" (${targetSheets.length} صفحة)، ولم يتم رصد صفوف بلاغات مكتملة للترحيل بعد.`
          : 'لم يتم العثور على صفوف بلاغات قابلة للترحيل في الصفحات المختارة.',
      });
      return;
    }

    if (incompleteDetails.length > 0) {
      setSyncNotice({
        type: 'warning',
        title: `تم ترحيل ${allValidRecords.length} بلاغ إلى تقارير الأشهر${
          monthSummaryText ? ` (${monthSummaryText})` : ''
        } · وتوجد صفوف ناقصة:`,
        details: incompleteDetails.slice(0, 6),
      });
    } else {
      setSyncNotice({
        type: 'success',
        title: `${
          sourceLabel ? `تم فتح "${sourceLabel}" (${targetSheets.length} صفحة) و` : 'تم '
        }ترحيل ${allValidRecords.length} بلاغ بنجاح إلى تقارير الأشهر: ${monthSummaryText}`,
      });
    }
  };

  const handleSyncSheetToReportsTable = () => {
    const linkedSheetsCount = sheets.filter(
      (s) =>
        s.mode === 'reports_linked' || Boolean(parseMonthYearFromSheetName(s.name))
    ).length;

    if (linkedSheetsCount > 1) {
      syncMultipleSheets(sheets);
      return;
    }

    const result = extractReportsFromSheet(activeSheet, reports, customColumns, {
      requireDelayReason: true,
      maxDelayThreshold: effectiveDelayThreshold,
    });

    if (
      result.validRecordsToUpsert.length === 0 &&
      result.incompleteRows.length === 0
    ) {
      setSyncNotice({
        type: 'warning',
        title:
          'لم يتم العثور على أعمدة أو صفوف بلاغات قابلة للحفظ في هذه الورقة. تأكد من وجود أعمدة مثل: المقاول، نوع البلاغ، الموقع، أمر العمل، التواريخ والأوقات.',
      });
      return;
    }

    if (
      result.validRecordsToUpsert.length > 0 ||
      result.newCustomColumns.length > 0
    ) {
      onSyncRecordsToTable({
        validRecords: result.validRecordsToUpsert,
        newCustomColumns: result.newCustomColumns,
        sheetId: activeSheet.id,
        updatedRowReportIds: result.updatedRowReportIds,
      });
    }

    if (result.incompleteRows.length > 0) {
      setSyncNotice({
        type: 'warning',
        title: `تم حفظ ${result.validRecordsToUpsert.length} بلاغ في الجدول الرئيسي · يوجد ${result.incompleteRows.length} صف في الورقة ما زال ناقصاً:`,
        details: result.incompleteRows
          .slice(0, 5)
          .map(
            (r) =>
              `صف ${r.excelRowNumber}${r.workOrder ? ` (${r.workOrder})` : ''}: ${r.errors[0]}`
          ),
      });
    } else {
      const colNote =
        result.newCustomColumns.length > 0
          ? ` وإضافة ${result.newCustomColumns.length} عمود مخصص`
          : '';
      setSyncNotice({
        type: 'success',
        title: `تم حفظ ${result.validRecordsToUpsert.length} بلاغ في جدول البلاغات الرئيسي بنجاح${colNote}.`,
      });
    }
  };

  const handleAddNewBlankSheet = () => {
    const nextIdx = sheets.length + 1;
    const sheet = createBlankExcelSheet(`ورقة ${nextIdx}`);
    onChangeSheets((prev) => [...prev, sheet], sheet.id);
    setSelection({ start: { row: 0, col: 0 }, end: { row: 0, col: 0 } });
  };

  const handleAddNewLinkedSheet = () => {
    const scoped = selectedMonth
      ? reports.filter((r) => r.monthYear === selectedMonth)
      : reports;
    const sheet = createReportsLinkedSheet(
      scoped,
      customColumns,
      knownLocations,
      `${selectedMonth || `ورقة ${sheets.length + 1}`}`,
      `sheet-${Date.now()}`,
      selectedMonth || undefined
    );
    onChangeSheets((prev) => [...prev, sheet], sheet.id);
    setSelection({ start: { row: 1, col: 1 }, end: { row: 1, col: 1 } });
  };

  const handleDuplicateSheet = (sheet: SpreadsheetSheet) => {
    const copy: SpreadsheetSheet = {
      ...JSON.parse(JSON.stringify(sheet)),
      id: `sheet-${Date.now()}`,
      name: `${sheet.name} (نسخة)`,
    };
    onChangeSheets((prev) => [...prev, copy], copy.id);
  };

  const handleDeleteSheet = (sheetId: string) => {
    if (sheets.length <= 1) return;
    const remaining = sheets.filter((s) => s.id !== sheetId);
    const nextId =
      activeSheet.id === sheetId ? remaining[0]?.id : activeSheet.id;
    onChangeSheets(() => remaining, nextId);
  };

  const handleExportAllSheets = async () => {
    const defaultFilename = `دفتر_إكسيل_البلاغات_${sheets.length}_ورقات.xlsx`;
    const downloadSheets = async (filename: string) => {
      const blob = await exportWorkbookSheetsToExcelBlob(sheets);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    };

    if (onRequestSaveFile) {
      onRequestSaveFile({
        title: 'حفظ دفتر أوراق إكسيل (.xlsx)',
        defaultFilename,
        extension: 'xlsx',
        onConfirm: async (finalFilename) => {
          await downloadSheets(finalFilename);
        },
      });
      return;
    }

    await downloadSheets(defaultFilename);
  };

  const handleImportWorkbookIntoSheets = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const imported = await importExcelFileToSheets(buf);
      if (imported.length === 0) return;
      const savedWb = buildSavedWorkbookRecord({
        fileName: file.name,
        sheets: imported,
        rawBase64: encodeArrayBufferToBase64(buf),
      });
      if (onSaveUploadedWorkbook) {
        onSaveUploadedWorkbook(savedWb);
      }
      onChangeSheets((prev) => [...imported, ...prev], imported[0].id);
      syncMultipleSheets(imported, file.name);
    } catch {
      setSyncNotice({
        type: 'warning',
        title: `تعذر فتح الملف "${file.name}". تأكد من أن الملف بصيغة .xlsx صالحة.`,
      });
    }
  };

  const handleDownloadSavedWorkbook = (wb: SavedExcelWorkbook) => {
    const downloadWb = async (filename: string) => {
      const blob = wb.rawBase64
        ? decodeBase64ToExcelBlob(wb.rawBase64)
        : await exportWorkbookSheetsToExcelBlob(wb.sheets);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    };

    if (onRequestSaveFile) {
      onRequestSaveFile({
        title: 'حفظ ملف الإكسيل المحفوظ',
        defaultFilename: wb.fileName,
        extension: 'xlsx',
        onConfirm: async (finalFilename) => {
          await downloadWb(finalFilename);
        },
      });
      return;
    }

    void downloadWb(wb.fileName);
  };

  // Selection status summary (Count & Sum like Excel's bottom bar)
  const selectionSummary = useMemo(() => {
    if (!activeSheet) return { count: 0, sum: 0, avg: 0, numericCount: 0 };
    const { minRow, maxRow, minCol, maxCol } = normalizeSelectionRange(selection);
    let count = 0;
    let numericCount = 0;
    let sum = 0;
    for (let r = minRow; r <= maxRow; r += 1) {
      for (let c = minCol; c <= maxCol; c += 1) {
        const ev = evaluateCellDisplay(activeSheet, r, c);
        if (ev.display.trim() !== '') {
          count += 1;
          if (ev.numericValue !== null) {
            numericCount += 1;
            sum += ev.numericValue;
          }
        }
      }
    }
    return {
      count,
      numericCount,
      sum: Math.round(sum * 100) / 100,
      avg: numericCount > 0 ? Math.round((sum / numericCount) * 100) / 100 : 0,
    };
  }, [activeSheet, selection]);

  if (!activeSheet) return null;

  const normRange = normalizeSelectionRange(selection);
  const activeStyle =
    activeSheet.cells[cellKey(activeCoord.row, activeCoord.col)]?.style || {};

  const calendarCells = buildCalendarMonthGrid(
    dateCursor.year,
    dateCursor.month
  );

  return (
    <section
      aria-label="محرر إكسيل التفاعلي"
      data-testid="excel-workspace-view"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col transition-colors"
    >
      {/* Top Toolbar / Ribbon */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <FileSpreadsheet
                className="w-5 h-5 text-emerald-700 dark:text-emerald-400"
                aria-hidden="true"
              />
              محرر إكسيل الحر
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {activeSheet.mode === 'reports_linked'
                ? activeSheetMonth
                  ? `صفحة شهر ${formatArabicMonthLabel(activeSheetMonth)} (مرتبطة بالتقرير)`
                  : 'ورقة مرتبطة بجدول البلاغات'
                : 'ورقة حرة مخصصة'}{' '}
              · {activeSheet.rowCount} صف × {activeSheet.colCount} عمود
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer select-none px-2">
              <input
                type="checkbox"
                data-testid="sheet-autosync-checkbox"
                checked={autoSyncToTable}
                onChange={(e) => onToggleAutoSyncToTable(e.target.checked)}
                className="rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F]"
              />
              حفظ تلقائي في الجدول
            </label>

            <button
              type="button"
              data-testid="organize-monthly-sheets-btn"
              onClick={handleOrganizeMonthlySheets}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-600 dark:border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
            >
              <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
              كل شهر في صفحة
            </button>

            <button
              type="button"
              data-testid="consolidate-sheets-btn"
              onClick={handleConsolidateAllToFront}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-sky-600 dark:border-sky-500 bg-sky-50 dark:bg-sky-950/50 px-3 py-1.5 text-xs font-semibold text-sky-800 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50 transition-colors"
              title="تجميع كل البلاغات من كل الصفحات في صفحة رئيسية شاملة في البداية وعرضها في التقارير"
            >
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />
              تجميع الكل في الصفحة الأولى
            </button>

            <button
              type="button"
              onClick={handlePullReportsToSheet}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              {activeSheetMonth
                ? `سحب شهر ${activeSheetMonth}`
                : 'سحب من الجدول'}
            </button>

            <button
              type="button"
              data-testid="sync-sheet-to-table-btn"
              onClick={handleSyncSheetToReportsTable}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#1E3A5F] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#162D4A] transition-colors"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              ترحيل لتقارير الأشهر
            </button>

            {activeSheetMonth && onOpenMonthReport && (
              <button
                type="button"
                data-testid="jump-to-month-report-btn"
                onClick={() => onOpenMonthReport(activeSheetMonth)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#1E3A5F] dark:border-sky-500 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-[#1E3A5F] dark:text-sky-400 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
              >
                فتح تقرير {activeSheetMonth}
              </button>
            )}

            <input
              ref={importInputRef}
              data-testid="workspace-import-excel-input"
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  void handleImportWorkbookIntoSheets(file);
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              فتح ملف Excel
            </button>

            <button
              type="button"
              data-testid="export-workbook-sheets-btn"
              onClick={() => void handleExportAllSheets()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 transition-colors"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              تصدير كل الصفحات (.xlsx)
            </button>

            {savedWorkbooks.length > 0 && (
              <button
                type="button"
                data-testid="toggle-saved-workbooks-shelf-btn"
                onClick={() => setSavedShelfOpen((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  savedShelfOpen
                    ? 'border-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                جداول الإكسيل المحفوظة ({savedWorkbooks.length})
              </button>
            )}
          </div>
        </div>

        {savedWorkbooks.length > 0 && savedShelfOpen && (
          <div
            data-testid="saved-workbooks-shelf"
            className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25 px-3 py-2.5 space-y-2"
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-emerald-950 dark:text-emerald-200">
                جداول الإكسيل المرفوعة والمحفوظة داخل البرنامج ({savedWorkbooks.length})
              </span>
              <span className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                محفوظة تلقائياً وتبقى متاحة بعد إعادة التشغيل
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {savedWorkbooks.map((wb) => (
                <div
                  key={wb.id}
                  data-testid="saved-workbook-card"
                  className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs shadow-xs"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 dark:text-slate-100 truncate max-w-[200px]">
                      {wb.fileName}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono-num">
                      {wb.sheetCount} ورقة · {wb.totalRows} صف
                    </div>
                  </div>
                  {onOpenSavedWorkbook && (
                    <button
                      type="button"
                      data-testid="open-saved-workbook-item-btn"
                      onClick={() => onOpenSavedWorkbook(wb)}
                      className="rounded bg-[#1E3A5F] hover:bg-[#162D4A] text-white px-2 py-1 text-[11px] font-semibold whitespace-nowrap"
                    >
                      عرض الجدول
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDownloadSavedWorkbook(wb)}
                    title="تنزيل نسخة الملف الأصلية"
                    className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                  >
                    تنزيل
                  </button>
                  {onDeleteSavedWorkbook && (
                    <button
                      type="button"
                      aria-label={`حذف ${wb.fileName}`}
                      onClick={() => onDeleteSavedWorkbook(wb.id)}
                      className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Formatting, Grid & Field-Type Toolbar */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            title="تراجع (Ctrl+Z)"
            aria-label="تراجع"
            onClick={handleUndo}
            disabled={(historyPast[activeSheet.id] || []).length === 0}
            className="p-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="إعادة (Ctrl+Y)"
            aria-label="إعادة"
            onClick={handleRedo}
            disabled={(historyFuture[activeSheet.id] || []).length === 0}
            className="p-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <span className="h-5 w-px bg-slate-200 dark:bg-slate-700 mx-1" />

          <button
            type="button"
            title="خط عريض"
            aria-label="خط عريض"
            onClick={() => applyStyleToSelection({ bold: !activeStyle.bold })}
            className={`p-1.5 rounded border ${
              activeStyle.bold
                ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="خط مائل"
            aria-label="خط مائل"
            onClick={() => applyStyleToSelection({ italic: !activeStyle.italic })}
            className={`p-1.5 rounded border ${
              activeStyle.italic
                ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            <Italic className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title="محاذاة لليمين"
            aria-label="محاذاة لليمين"
            onClick={() => applyStyleToSelection({ align: 'right' })}
            className={`p-1.5 rounded border ${
              activeStyle.align === 'right'
                ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            <AlignRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="توسيط"
            aria-label="توسيط"
            onClick={() => applyStyleToSelection({ align: 'center' })}
            className={`p-1.5 rounded border ${
              !activeStyle.align || activeStyle.align === 'center'
                ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            <AlignCenter className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="محاذاة لليسار"
            aria-label="محاذاة لليسار"
            onClick={() => applyStyleToSelection({ align: 'left' })}
            className={`p-1.5 rounded border ${
              activeStyle.align === 'left'
                ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            <AlignLeft className="w-3.5 h-3.5" />
          </button>

          <div className="inline-flex items-center gap-1 px-1.5">
            {CELL_BG_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                title={`تظليل: ${preset.label}`}
                aria-label={`تظليل: ${preset.label}`}
                onClick={() => applyStyleToSelection({ bgColor: preset.value })}
                className="w-5 h-5 rounded border border-slate-300 dark:border-slate-600 transition-transform hover:scale-110"
                style={{
                  backgroundColor: preset.value || 'transparent',
                }}
              />
            ))}
          </div>

          <span className="h-5 w-px bg-slate-200 dark:bg-slate-700 mx-1" />

          <button
            type="button"
            onClick={() => handleAddRows(5)}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            <Rows3 className="w-3.5 h-3.5" aria-hidden="true" />
            + 5 صفوف
          </button>
          <button
            type="button"
            onClick={handleDeleteSelectedRow}
            disabled={activeCoord.row === 0}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            حذف الصف
          </button>
          <button
            type="button"
            data-testid="sheet-add-column-btn"
            onClick={handleAddColumn}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            <Columns3 className="w-3.5 h-3.5" aria-hidden="true" />
            + عمود
          </button>
          <button
            type="button"
            onClick={handleDeleteSelectedCol}
            disabled={activeSheet.colCount <= 2}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40"
          >
            حذف العمود
          </button>

          <span className="h-5 w-px bg-slate-200 dark:bg-slate-700 mx-1" />

          <button
            type="button"
            onClick={() => void handleCopySelection()}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            نسخ
          </button>
          <button
            type="button"
            onClick={handleFillDownSelection}
            disabled={normRange.maxRow <= normRange.minRow}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40"
          >
            <ArrowDownToLine className="w-3.5 h-3.5" aria-hidden="true" />
            تعبئة للأسفل
          </button>

          <div className="relative">
            <button
              type="button"
              data-testid="configure-col-type-btn"
              onClick={handleOpenColConfig}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded border border-[#1E3A5F] dark:border-sky-500 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-[#1E3A5F] dark:text-sky-400 hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              ضبط العمود {colIndexToLetter(activeCoord.col)} (
              {FIELD_TYPE_LABELS[activeColConfig.fieldType || 'text']})
            </button>

            {colConfigOpen && (
              <div
                data-testid="col-config-popover"
                className="absolute left-0 mt-2 z-40 w-80 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    خصائص العمود {colIndexToLetter(activeCoord.col)}
                  </h3>
                  <button
                    type="button"
                    aria-label="إغلاق إعدادات العمود"
                    onClick={() => setColConfigOpen(false)}
                    className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    نوع الإدخال في خلايا هذا العمود
                  </label>
                  <select
                    data-testid="col-field-type-select"
                    value={colTypeDraft}
                    onChange={(e) =>
                      setColTypeDraft(e.target.value as CellFieldType)
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="text">نص حر</option>
                    <option value="select">قائمة اختيار (Dropdown)</option>
                    <option value="date">تاريخ (تقويم DD-MM-YYYY)</option>
                    <option value="time">وقت (24 ساعة HH:MM)</option>
                    <option value="number">رقم</option>
                    <option value="formula">معادلة</option>
                  </select>
                </div>

                {colTypeDraft === 'select' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      خيارات القائمة (اكتب كل خيار في سطر أو افصل بفاصلة)
                    </label>
                    <textarea
                      data-testid="col-dropdown-options-input"
                      rows={4}
                      value={colOptionsDraft}
                      onChange={(e) => setColOptionsDraft(e.target.value)}
                      placeholder={'مثال:\nمكتمل\nقيد المعالجة\nمؤجل'}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setColConfigOpen(false)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    data-testid="save-col-config-btn"
                    onClick={handleSaveColConfig}
                    className="rounded-lg bg-[#1E3A5F] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#162D4A]"
                  >
                    تطبيق على العمود
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Sync Notice Banner */}
      {syncNotice && (
        <div
          role="status"
          data-testid="sheet-sync-notice"
          className={`px-4 py-2.5 border-b text-xs flex items-start justify-between gap-3 ${
            syncNotice.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/60 text-emerald-900 dark:text-emerald-200'
              : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-200'
          }`}
        >
          <div>
            <p className="font-semibold">{syncNotice.title}</p>
            {syncNotice.details && syncNotice.details.length > 0 && (
              <ul className="mt-1 space-y-0.5 text-[11px] opacity-90">
                {syncNotice.details.map((d, i) => (
                  <li key={i}>• {d}</li>
                ))}
              </ul>
            )}
          </div>
          <button
            type="button"
            aria-label="إغلاق التنبيه"
            onClick={() => setSyncNotice(null)}
            className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Excel Formula Bar & Name Box */}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const target = cellRefToCoords(nameBoxInput);
            if (target) {
              const r = Math.min(activeSheet.rowCount - 1, target.row);
              const c = Math.min(activeSheet.colCount - 1, target.col);
              setSelection({ start: { row: r, col: c }, end: { row: r, col: c } });
            }
          }}
          className="shrink-0"
        >
          <input
            type="text"
            dir="ltr"
            data-testid="excel-name-box"
            aria-label="مرجع الخلية النشطة"
            value={nameBoxInput}
            onChange={(e) => setNameBoxInput(e.target.value)}
            className="w-24 font-mono-num text-center text-xs font-bold rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1.5 text-slate-800 dark:text-slate-100 focus:border-[#1E3A5F] focus:outline-none"
          />
        </form>

        <span
          aria-hidden="true"
          className="font-mono-num text-xs font-bold italic text-slate-500 dark:text-slate-400 px-1.5 select-none"
        >
          fx
        </span>

        <input
          type="text"
          data-testid="excel-formula-bar"
          aria-label="شريط الصيغة وقيمة الخلية"
          value={editingCell ? editDraft : activeCellRaw}
          onChange={(e) => {
            if (editingCell) {
              setEditDraft(e.target.value);
            } else {
              commitCellValue(activeCoord, e.target.value);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              if (editingCell) {
                finishEditCell('down');
              } else {
                const nextR = Math.min(activeSheet.rowCount - 1, activeCoord.row + 1);
                setSelection({
                  start: { row: nextR, col: activeCoord.col },
                  end: { row: nextR, col: activeCoord.col },
                });
              }
            }
          }}
          placeholder="اكتب قيمة أو معادلة تبدأ بـ = مثل =SUM(B2:B5) أو =AVERAGE(L2:L4)"
          className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none"
        />
      </div>

      {/* Main Excel Grid Viewport */}
      <div
        ref={gridContainerRef}
        tabIndex={0}
        onKeyDown={handleGridKeyDown}
        onPaste={(e) => {
          if (editingCell) return;
          const pasted = e.clipboardData?.getData('text/plain');
          if (pasted) {
            e.preventDefault();
            handlePasteText(pasted);
          }
        }}
        className="relative overflow-auto max-h-[540px] bg-white dark:bg-slate-950 focus:outline-none select-none"
      >
        <table
          data-testid="excel-grid-table"
          className="border-collapse table-fixed text-xs"
        >
          <thead className="sticky top-0 z-20">
            <tr>
              <th className="sticky right-0 z-30 w-12 min-w-[48px] bg-slate-200 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-[11px] font-mono-num text-slate-600 dark:text-slate-300 py-1.5">
                ◢
              </th>
              {Array.from({ length: activeSheet.colCount }).map((_, c) => {
                const width = activeSheet.columns[c]?.width ?? 130;
                const isSelectedCol =
                  c >= normRange.minCol && c <= normRange.maxCol;
                const colCfg = activeSheet.columns[c];
                return (
                  <th
                    key={c}
                    style={{ width: `${width}px`, minWidth: `${width}px` }}
                    className={`relative border border-slate-300 dark:border-slate-700 py-1.5 px-2 font-mono-num text-[11px] font-bold transition-colors ${
                      isSelectedCol
                        ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-200'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-center gap-1">
                      <span>{colIndexToLetter(c)}</span>
                      {colCfg?.fieldType === 'select' && (
                        <ListFilter
                          className="w-3 h-3 text-[#1E3A5F] dark:text-sky-400"
                          aria-hidden="true"
                        />
                      )}
                      {colCfg?.fieldType === 'date' && (
                        <Calendar
                          className="w-3 h-3 text-slate-500 dark:text-slate-400"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    {/* Column Resize Handle */}
                    <span
                      role="separator"
                      aria-orientation="vertical"
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setResizingCol({
                          col: c,
                          startX: e.clientX,
                          startWidth: width,
                        });
                      }}
                      className="absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-[#1E3A5F]/40"
                    />
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody>
            {Array.from({ length: activeSheet.rowCount }).map((_, r) => {
              const isSelectedRow =
                r >= normRange.minRow && r <= normRange.maxRow;
              const isHeaderExcelRow = r === 0 && activeSheet.freezeHeaderRow;

              return (
                <tr
                  key={r}
                  className={
                    isHeaderExcelRow
                      ? 'sticky top-[29px] z-10'
                      : undefined
                  }
                >
                  <td
                    className={`sticky right-0 z-10 w-12 min-w-[48px] border border-slate-300 dark:border-slate-700 text-center font-mono-num text-[11px] font-semibold py-1 ${
                      isSelectedRow
                        ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-200'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {r + 1}
                  </td>

                  {Array.from({ length: activeSheet.colCount }).map((__, c) => {
                    const width = activeSheet.columns[c]?.width ?? 130;
                    const colCfg = activeSheet.columns[c];
                    const cellData = activeSheet.cells[cellKey(r, c)];
                    const evalRes = evaluateCellDisplay(activeSheet, r, c);
                    const isPrimaryActive =
                      activeCoord.row === r && activeCoord.col === c;
                    const isInSelection =
                      r >= normRange.minRow &&
                      r <= normRange.maxRow &&
                      c >= normRange.minCol &&
                      c <= normRange.maxCol;
                    const isEditing =
                      editingCell?.row === r && editingCell?.col === c;
                    const isDropdownOpen =
                      dropdownOpenForCell?.row === r &&
                      dropdownOpenForCell?.col === c;
                    const isDatePickerOpen =
                      datePickerCell?.row === r && datePickerCell?.col === c;

                    const style = cellData?.style;
                    const customBg = style?.bgColor;
                    const customText = style?.textColor;

                    return (
                      <td
                        key={c}
                        data-testid={`excel-cell-${r}-${c}`}
                        style={{
                          width: `${width}px`,
                          minWidth: `${width}px`,
                          backgroundColor: customBg || undefined,
                          color: customText || undefined,
                        }}
                        onMouseDown={(e) => {
                          if (isEditing) return;
                          if (e.shiftKey) {
                            setSelection((prev) => ({
                              ...prev,
                              end: { row: r, col: c },
                            }));
                          } else {
                            setSelection({
                              start: { row: r, col: c },
                              end: { row: r, col: c },
                            });
                            setIsDraggingSelection(true);
                          }
                          if (
                            dropdownOpenForCell &&
                            (dropdownOpenForCell.row !== r ||
                              dropdownOpenForCell.col !== c)
                          ) {
                            setDropdownOpenForCell(null);
                          }
                          if (
                            datePickerCell &&
                            (datePickerCell.row !== r ||
                              datePickerCell.col !== c)
                          ) {
                            setDatePickerCell(null);
                          }
                        }}
                        onMouseEnter={() => {
                          if (isDraggingSelection) {
                            setSelection((prev) => ({
                              ...prev,
                              end: { row: r, col: c },
                            }));
                          }
                        }}
                        onDoubleClick={() => beginEditCell({ row: r, col: c })}
                        className={`relative border border-slate-200 dark:border-slate-800 h-8 px-1.5 text-xs transition-colors ${
                          style?.bold || r === 0 ? 'font-semibold' : 'font-normal'
                        } ${style?.italic ? 'italic' : ''} ${
                          style?.align === 'left'
                            ? 'text-left'
                            : style?.align === 'right'
                            ? 'text-right'
                            : 'text-center'
                        } ${
                          !customBg && r === 0
                            ? 'bg-[#1E3A5F] text-white'
                            : !customBg && isInSelection && !isPrimaryActive
                            ? 'bg-emerald-50/80 dark:bg-emerald-950/40'
                            : !customBg
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                            : 'text-slate-900'
                        } ${
                          isPrimaryActive
                            ? 'outline-2 -outline-offset-2 outline-emerald-600 dark:outline-emerald-400 z-10'
                            : ''
                        }`}
                      >
                        {isEditing ? (
                          <input
                            ref={cellEditorRef}
                            data-testid={`excel-cell-editor-${r}-${c}`}
                            type="text"
                            value={editDraft}
                            onChange={(e) => setEditDraft(e.target.value)}
                            onBlur={() => finishEditCell('stay')}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                finishEditCell('down');
                              } else if (e.key === 'Tab') {
                                e.preventDefault();
                                finishEditCell(e.shiftKey ? 'prev' : 'next');
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                setEditingCell(null);
                                gridContainerRef.current?.focus();
                              }
                            }}
                            className="w-full h-full bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-1 text-xs focus:outline-none"
                          />
                        ) : (
                          <div className="flex items-center justify-between gap-1 w-full h-full">
                            {(() => {
                              const reportId = activeSheet.rowReportIds[r];
                              const reportRec = reports.find((x) => x.id === reportId);
                              const headerText = evaluateCellDisplay(
                                activeSheet,
                                activeSheet.headerRowIndex ?? 0,
                                c
                              ).display.trim();
                              const linkedField = activeSheet.columns[c]?.linkedField;
                              const isBeforeImg =
                                linkedField === 'beforeImage' || headerText === 'صورة قبل';
                              const isAfterImg =
                                linkedField === 'afterImage' || headerText === 'صورة بعد';
                              const cellImgUrl = isBeforeImg
                                ? reportRec?.beforeImageDataUrl
                                : isAfterImg
                                ? reportRec?.afterImageDataUrl
                                : null;

                              if (cellImgUrl) {
                                return (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPreviewImageUrl(cellImgUrl);
                                    }}
                                    className="inline-flex items-center justify-center w-7 h-7 rounded border border-slate-300 dark:border-slate-600 overflow-hidden bg-slate-100 hover:scale-110 transition-transform mx-auto shadow-sm"
                                    title="انقر لعرض الصورة بحجمها الكامل"
                                  >
                                    <img
                                      src={cellImgUrl}
                                      alt="معاينة"
                                      className="w-full h-full object-cover"
                                    />
                                  </button>
                                );
                              }

                              return (
                                <span
                                  title={evalRes.display}
                                  dir={
                                    /^\d{10,}$/.test(evalRes.display.trim()) ||
                                    /^\d{2}-\d{2}-\d{4}$/.test(evalRes.display.trim()) ||
                                    /^\d{2}:\d{2}$/.test(evalRes.display.trim())
                                      ? 'ltr'
                                      : undefined
                                  }
                                  className={`flex-1 truncate ${
                                    evalRes.error
                                      ? 'text-red-600 dark:text-red-400 font-bold'
                                      : ''
                                  } ${
                                    evalRes.numericValue !== null ||
                                    /^\d+$/.test(evalRes.display.trim())
                                      ? 'font-mono-num'
                                      : ''
                                  }`}
                                >
                                  {evalRes.display}
                                </span>
                              );
                            })()}

                            {/* Active cell Excel-style dropdown / calendar quick picker */}
                            {isPrimaryActive &&
                              r > 0 &&
                              colCfg?.fieldType === 'select' &&
                              (colCfg.options?.length ?? 0) > 0 && (
                                <button
                                  type="button"
                                  data-testid={`cell-dropdown-btn-${r}-${c}`}
                                  aria-label="اختيار من القائمة"
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setDropdownOpenForCell((prev) =>
                                      prev?.row === r && prev?.col === c
                                        ? null
                                        : { row: r, col: c }
                                    );
                                  }}
                                  className="shrink-0 w-5 h-5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-slate-700"
                                >
                                  <ChevronDown className="w-3 h-3" />
                                </button>
                              )}

                            {isPrimaryActive &&
                              r > 0 &&
                              colCfg?.fieldType === 'date' && (
                                <button
                                  type="button"
                                  data-testid={`cell-date-btn-${r}-${c}`}
                                  aria-label="اختيار تاريخ من التقويم"
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const parsed = parseDateDDMMYYYY(
                                      evalRes.display
                                    );
                                    if (parsed) {
                                      setDateCursor({
                                        year: parsed.getFullYear(),
                                        month: parsed.getMonth(),
                                      });
                                    }
                                    setDatePickerCell((prev) =>
                                      prev?.row === r && prev?.col === c
                                        ? null
                                        : { row: r, col: c }
                                    );
                                  }}
                                  className="shrink-0 w-5 h-5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-sky-50 dark:hover:bg-slate-700"
                                >
                                  <Calendar className="w-3 h-3" />
                                </button>
                              )}
                          </div>
                        )}

                        {/* Dropdown Options Popover */}
                        {isDropdownOpen && colCfg?.options && (
                          <div
                            data-testid="cell-dropdown-menu"
                            onMouseDown={(e) => e.stopPropagation()}
                            className="absolute right-0 top-full mt-0.5 z-40 min-w-[185px] max-h-72 overflow-y-auto rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1 text-right"
                          >
                            {colCfg.options.map((opt) => (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => {
                                  commitCellValue({ row: r, col: c }, opt);
                                  setDropdownOpenForCell(null);
                                }}
                                className={`w-full px-3 py-1.5 text-xs text-right hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between gap-2 ${
                                  evalRes.display === opt
                                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 font-semibold'
                                    : 'text-slate-800 dark:text-slate-200'
                                }`}
                              >
                                <span className="truncate">{opt}</span>
                                {evalRes.display === opt && (
                                  <Check className="w-3.5 h-3.5 shrink-0" />
                                )}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => {
                                setDropdownOpenForCell(null);
                                beginEditCell({ row: r, col: c });
                              }}
                              className="w-full px-3 py-1.5 text-[11px] text-right border-t border-slate-100 dark:border-slate-800 text-[#1E3A5F] dark:text-sky-400 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              + كتابة قيمة مخصصة...
                            </button>
                          </div>
                        )}

                        {/* Inline Date Calendar Popover */}
                        {isDatePickerOpen && (
                          <div
                            data-testid="cell-calendar-popover"
                            onMouseDown={(e) => e.stopPropagation()}
                            className="absolute right-0 top-full mt-0.5 z-40 w-64 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-3 text-slate-900 dark:text-slate-100"
                          >
                            <div className="flex items-center justify-between mb-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setDateCursor((prev) =>
                                    prev.month === 0
                                      ? { year: prev.year - 1, month: 11 }
                                      : { year: prev.year, month: prev.month - 1 }
                                  )
                                }
                                className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                ‹
                              </button>
                              <span className="text-xs font-bold">
                                {ARABIC_MONTH_NAMES[dateCursor.month]}{' '}
                                {dateCursor.year}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setDateCursor((prev) =>
                                    prev.month === 11
                                      ? { year: prev.year + 1, month: 0 }
                                      : { year: prev.year, month: prev.month + 1 }
                                  )
                                }
                                className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                ›
                              </button>
                            </div>
                            <div className="grid grid-cols-7 gap-0.5 text-[10px] text-slate-500 mb-1 text-center">
                              {ARABIC_WEEKDAYS_SHORT.map((d) => (
                                <span key={d}>{d}</span>
                              ))}
                            </div>
                            <div className="grid grid-cols-7 gap-0.5 text-[11px]">
                              {calendarCells.map((cell) => (
                                <button
                                  key={cell.dateStr}
                                  type="button"
                                  onClick={() => {
                                    commitCellValue(
                                      { row: r, col: c },
                                      cell.dateStr
                                    );
                                    setDatePickerCell(null);
                                  }}
                                  className={`py-1 rounded font-mono-num ${
                                    evalRes.display === cell.dateStr
                                      ? 'bg-[#1E3A5F] text-white font-bold'
                                      : cell.inCurrentMonth
                                      ? 'hover:bg-slate-100 dark:hover:bg-slate-800'
                                      : 'text-slate-400 dark:text-slate-600'
                                  }`}
                                >
                                  {cell.day}
                                </button>
                              ))}
                            </div>
                            <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-between">
                              <button
                                type="button"
                                onClick={() => {
                                  commitCellValue(
                                    { row: r, col: c },
                                    getTodayDDMMYYYY()
                                  );
                                  setDatePickerCell(null);
                                }}
                                className="text-[11px] font-semibold text-[#1E3A5F] dark:text-sky-400 hover:underline"
                              >
                                تاريخ اليوم
                              </button>
                              <button
                                type="button"
                                onClick={() => setDatePickerCell(null)}
                                className="text-[11px] text-slate-500 hover:underline"
                              >
                                إغلاق
                              </button>
                            </div>
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Bottom Sheet Tabs & Excel Status Strip */}
      <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {sheets.map((s) => {
            const isActive = s.id === activeSheet.id;
            const isRenaming = renamingSheetId === s.id;
            return (
              <div
                key={s.id}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs transition-colors ${
                  isActive
                    ? 'bg-white dark:bg-slate-800 border-emerald-600 dark:border-emerald-400 text-emerald-800 dark:text-emerald-200 font-bold shadow-xs'
                    : 'bg-slate-100/70 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                {isRenaming ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const clean = renameSheetDraft.trim();
                      if (clean) {
                        onChangeSheets((prev) =>
                          prev.map((item) =>
                            item.id === s.id ? { ...item, name: clean } : item
                          )
                        );
                      }
                      setRenamingSheetId(null);
                    }}
                    className="inline-flex items-center gap-1"
                  >
                    <input
                      autoFocus
                      type="text"
                      value={renameSheetDraft}
                      onChange={(e) => setRenameSheetDraft(e.target.value)}
                      onBlur={() => setRenamingSheetId(null)}
                      className="w-28 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-1.5 py-0.5 text-xs"
                    />
                  </form>
                ) : (
                  <>
                    <button
                      type="button"
                      data-testid={`sheet-tab-${s.id}`}
                      onClick={() => onSelectActiveSheet(s.id)}
                      onDoubleClick={() => {
                        setRenamingSheetId(s.id);
                        setRenameSheetDraft(s.name);
                      }}
                      className="whitespace-nowrap"
                    >
                      {s.name}
                    </button>
                    {isActive && (
                      <>
                        <button
                          type="button"
                          title="إعادة تسمية الورقة"
                          aria-label={`إعادة تسمية ${s.name}`}
                          onClick={() => {
                            setRenamingSheetId(s.id);
                            setRenameSheetDraft(s.name);
                          }}
                          className="p-0.5 text-slate-500 hover:text-slate-800 dark:hover:text-white"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          title="تكرار الورقة"
                          aria-label={`تكرار ${s.name}`}
                          onClick={() => handleDuplicateSheet(s)}
                          className="p-0.5 text-slate-500 hover:text-slate-800 dark:hover:text-white"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        {sheets.length > 1 && (
                          <button
                            type="button"
                            title="حذف الورقة"
                            aria-label={`حذف ${s.name}`}
                            onClick={() => handleDeleteSheet(s.id)}
                            className="p-0.5 text-red-600 dark:text-red-400 hover:text-red-700"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </>
                    )}
                  </>
                )}
              </div>
            );
          })}

          <button
            type="button"
            data-testid="add-blank-sheet-btn"
            onClick={handleAddNewBlankSheet}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-dashed border-slate-300 dark:border-slate-600 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            صفحة فارغة
          </button>
          <button
            type="button"
            data-testid="add-linked-sheet-btn"
            onClick={handleAddNewLinkedSheet}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-dashed border-[#1E3A5F]/50 dark:border-sky-500/50 px-2.5 py-1 text-xs font-semibold text-[#1E3A5F] dark:text-sky-400 hover:bg-white dark:hover:bg-slate-800"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            صفحة من جدول البلاغات
          </button>
          <button
            type="button"
            data-testid="add-dated-sheet-btn"
            onClick={() => {
              setNewDatedSheetName(getTodayDDMMYYYY());
              setAddDatedModalOpen(true);
            }}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-dashed border-emerald-600/60 dark:border-emerald-500/60 bg-emerald-50/50 dark:bg-emerald-950/30 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-slate-800 transition-colors"
            title="إنشاء ورقة جديدة باسم تاريخ أو شهر وتجميعها تلقائياً في الصفحة الأولى والتقارير"
          >
            <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
            + صفحة جديدة بتاريخ/شهر
          </button>
        </div>

        {/* Excel-style selection statistics */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
          <span>
            الخلايا المحددة: <strong className="text-slate-800 dark:text-slate-200">{selectionSummary.count}</strong>
          </span>
          {selectionSummary.numericCount > 1 && (
            <>
              <span>·</span>
              <span>
                المجموع: <strong className="text-slate-800 dark:text-slate-200">{selectionSummary.sum}</strong>
              </span>
              <span>·</span>
              <span>
                المتوسط: <strong className="text-slate-800 dark:text-slate-200">{selectionSummary.avg}</strong>
              </span>
            </>
          )}
        </div>
      </div>

      {previewImageUrl && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 p-4"
          onClick={() => setPreviewImageUrl(null)}
        >
          <div
            className="relative max-w-3xl max-h-[90vh] bg-white dark:bg-slate-900 rounded-xl p-4 shadow-2xl border border-slate-700"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">معاينة الصورة</h3>
              <button
                type="button"
                onClick={() => setPreviewImageUrl(null)}
                className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-center overflow-hidden rounded-lg bg-slate-950 p-2">
              <img src={previewImageUrl} alt="معاينة مكبرة" className="max-h-[75vh] max-w-full object-contain" />
            </div>
          </div>
        </div>
      )}

      {addDatedModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4"
          onClick={() => setAddDatedModalOpen(false)}
        >
          <div
            className="relative w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-base">
                <Calendar className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                <span>إنشاء ورقة جديدة بتاريخ أو شهر</span>
              </div>
              <button
                type="button"
                onClick={() => setAddDatedModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                title="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              أدخل تاريخ اليوم أو الشهر (مثل <span className="font-mono bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded text-emerald-700 dark:text-emerald-300">2026-11</span> أو <span className="font-mono bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded text-emerald-700 dark:text-emerald-300">28-11-2026</span>)، وسيتم إنشاء ورقة خاصة به وتجميع كافة البيانات تلقائياً في الصفحة الأولى الشاملة وترحيلها لتقارير البرنامج.
            </p>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                خيارات سريعة للاسم:
              </label>
              <div className="flex flex-wrap gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setNewDatedSheetName(getTodayDDMMYYYY())}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  اليوم ({getTodayDDMMYYYY()})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    const mm = String(now.getMonth() + 1).padStart(2, '0');
                    setNewDatedSheetName(`${now.getFullYear()}-${mm}`);
                  }}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  الشهر الحالي ({new Date().toISOString().slice(0, 7)})
                </button>
                <button
                  type="button"
                  onClick={() => setNewDatedSheetName('2026-11')}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  2026-11
                </button>
                <button
                  type="button"
                  onClick={() => setNewDatedSheetName('2026-12')}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  2026-12
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="new-dated-sheet-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                اسم الورقة الجديدة:
              </label>
              <input
                id="new-dated-sheet-input"
                data-testid="dated-sheet-name-input"
                type="text"
                value={newDatedSheetName}
                onChange={(e) => setNewDatedSheetName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCreateDatedSheet();
                  }
                }}
                placeholder="مثال: 2026-11 أو 28-11-2026 أو بلاغات شهر 11"
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                autoFocus
              />
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 rounded-xl border border-emerald-200 dark:border-emerald-800/50 cursor-pointer">
              <input
                type="checkbox"
                data-testid="auto-consolidate-checkbox"
                checked={autoConsolidateAfterAdd}
                onChange={(e) => setAutoConsolidateAfterAdd(e.target.checked)}
                className="mt-0.5 rounded text-emerald-600 focus:ring-emerald-500"
              />
              <div className="space-y-0.5">
                <span className="font-bold text-emerald-900 dark:text-emerald-300">
                  تجميع كل الصفحات تلقائياً في الصفحة الأولى (الشاملة)
                </span>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-normal">
                  يجمع كل البلاغات من كل الشيتات في صفحة أولى مجمعة ويرحلها للتقارير واللوحة البيانية فوراً.
                </p>
              </div>
            </label>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setAddDatedModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                إلغاء
              </button>
              <button
                type="button"
                data-testid="confirm-create-dated-sheet-btn"
                onClick={handleCreateDatedSheet}
                disabled={!newDatedSheetName.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed shadow-sm transition-colors"
              >
                <Plus className="w-4 h-4" />
                إنشاء وتجميع البيانات
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
