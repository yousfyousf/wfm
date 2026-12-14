import React, { useState, useEffect } from 'react';
import { type ReportRecord, type ColumnMeta } from '../utils/reportLogic';
import { Save, Plus, Trash2, ArrowLeft } from 'lucide-react';

interface ExcelGridEditorProps {
  reports: ReportRecord[];
  columns: ColumnMeta[];
  onSave: (updatedReports: ReportRecord[]) => void;
  onClose: () => void;
}

export const ExcelGridEditor: React.FC<ExcelGridEditorProps> = ({
  reports: initialReports,
  columns,
  onSave,
  onClose,
}) => {
  const [gridData, setGridData] = useState<ReportRecord[]>(initialReports);
  const [selectedCell, setSelectedCell] = useState<{ row: number; col: number } | null>(null);

  useEffect(() => {
    setGridData(initialReports);
  }, [initialReports]);

  const handleCellChange = (rowIndex: number, colKey: string, value: string) => {
    const updated = [...gridData];
    const row: ReportRecord = { ...updated[rowIndex] };

    // Update base properties or custom values
    if (colKey in row) {
      (row as any)[colKey] = value;
    } else {
      row.customValues = {
        ...row.customValues,
        [colKey]: value,
      };
    }

    // Auto calculate consumption if readingBefore or readingAfter changes
    if (colKey === 'readingBefore' || colKey === 'readingAfter') {
      const before = parseFloat(row.readingBefore as any) || 0;
      const after = parseFloat(row.readingAfter as any) || 0;
      row.consumption = Math.max(0, after - before);
    }

    updated[rowIndex] = row;
    setGridData(updated);
  };

  const handleAddRow = () => {
    const newRow: ReportRecord = {
      id: `new-${Date.now()}`,
      contractor: 'الخريف',
      reportType: 'تسرب عداد',
      location: '',
      workOrder: '',
      operationDate: new Date().toLocaleDateString('en-GB').replace(/\//g, '-'),
      operationStartTime: '',
      whatsappReceivedTime: '',
      assignmentDate: '',
      assignmentTime: '',
      reportIssue: '',
      assignmentDelayMinutes: 0,
      assignmentIssue: '',
      beforeImageDataUrl: '',
      beforeImageName: '',
      afterImageDataUrl: '',
      afterImageName: '',
      monthYear: '',
      createdAt: new Date().toISOString(),
    };
    setGridData([...gridData, newRow]);
  };

  const handleDeleteRow = (index: number) => {
    const updated = gridData.filter((_, i) => i !== index);
    setGridData(updated);
  };

  const handleSaveChanges = () => {
    onSave(gridData);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-slate-900">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
        <div className="flex items-center gap-2">
          <button
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            محرر الإكسيل التفاعلي الكامل
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleAddRow}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700"
          >
            <Plus className="w-4 h-4" />
            إضافة صف
          </button>
          <button
            onClick={handleSaveChanges}
            className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#1E3A5F] text-white text-xs font-bold hover:bg-[#162D4A]"
          >
            <Save className="w-4 h-4" />
            حفظ التغييرات
          </button>
        </div>
      </div>

      {/* Grid */}
      <div className="flex-1 overflow-auto p-4">
        <table className="w-full border-collapse border border-slate-300 dark:border-slate-700 text-xs">
          <thead>
            <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              <th className="border border-slate-300 dark:border-slate-700 p-2 w-10">#</th>
              {columns.map((col) => (
                <th
                  key={col.key}
                  className="border border-slate-300 dark:border-slate-700 p-2 min-w-[120px] text-right font-bold"
                >
                  {col.title}
                </th>
              ))}
              <th className="border border-slate-300 dark:border-slate-700 p-2 w-12">إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {gridData.map((row, rowIndex) => (
              <tr
                key={row.id}
                className="hover:bg-slate-50 dark:hover:bg-slate-800/50"
              >
                <td className="border border-slate-300 dark:border-slate-700 p-2 text-center font-mono">
                  {rowIndex + 1}
                </td>
                {columns.map((col, colIndex) => {
                  const val =
                    (row as any)[col.key] ||
                    row.customValues?.[col.key] ||
                    '';
                  return (
                    <td
                      key={col.key}
                      className={`border border-slate-300 dark:border-slate-700 p-0 ${
                        selectedCell?.row === rowIndex && selectedCell?.col === colIndex
                          ? 'ring-2 ring-blue-500'
                          : ''
                      }`}
                      onClick={() => setSelectedCell({ row: rowIndex, col: colIndex })}
                    >
                      <input
                        type="text"
                        value={val}
                        onChange={(e) =>
                          handleCellChange(rowIndex, col.key, e.target.value)
                        }
                        className="w-full h-full p-2 bg-transparent focus:outline-none text-slate-900 dark:text-slate-100"
                      />
                    </td>
                  );
                })}
                <td className="border border-slate-300 dark:border-slate-700 p-1 text-center">
                  <button
                    onClick={() => handleDeleteRow(rowIndex)}
                    className="p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50 rounded"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
