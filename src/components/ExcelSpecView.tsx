import { ExcelStyleControls } from './ExcelStyleControls';
import { PdfExportSettingsSection } from './PdfExportSettingsSection';
import { AiTemplateCreatorModal } from './AiTemplateCreatorModal';
import type { PublicSharedTemplate } from '../utils/templatesClient';
import { loadPdfExportConfig, persistPdfExportConfig } from '../utils/pdfExportConfig';
import React, { useState } from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  GripVertical,
  Plus,
  Pencil,
  Trash2,
  Check,
  X,
  FileSpreadsheet,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Type,
  Image as ImageIcon,
  Calendar,
  Hash,
  Clock,
  Layers,
  ChevronRight,
  ChevronLeft,
  Palette,
  SlidersHorizontal,
  BarChart3,
  Eye,
  EyeOff,
  Sparkles,
  Download,
  Upload,
  Copy,
} from 'lucide-react';
import {
  BASE_EXCEL_SPEC_COLUMNS,
  CUSTOM_COLUMN_TYPE_LABELS,
  resolveAllColumns,
  type ColumnMeta,
  type CustomColumn,
  type CustomColumnType,
} from '../utils/reportLogic';
import {
  getCycleTemplateTargetId,
  type TemplateSwitcherTarget,
} from '../utils/templateWorkspaceConfig';
import {
  EXCEL_STYLE_PRESETS,
  deleteSavedExcelPreset,
  loadSavedExcelPresets,
  persistSavedExcelPresets,
  resolveEffectiveExcelHeaderColor,
  upsertSavedExcelPreset,
  type ExcelTableStyleConfig,
  type SavedExcelStylePreset,
} from '../utils/excelStyleConfig';
import {
  applyExcelPresetPreservingLayout,
  parseTemplateFormattingBundle,
  sanitizeExcelFilename,
  serializeTemplateFormattingBundle,
  type TemplateFormattingBundle,
} from '../utils/excelExportStability';
import { triggerBlobDownload } from '../utils/whatsappShare';
import {
  analyticsPanelLabelsFor,
  DEFAULT_ANALYTICS_PANELS,
  moveAnalyticsPanel,
  type AnalyticsPanelConfigItem,
  type AnalyticsPanelId,
} from '../utils/analyticsConfig';
import { ACCENT_SWATCHES } from '../utils/appearance';
import { useLanguage } from '../utils/i18n';
import { analyticsNounsForTemplate } from '../utils/analyticsLabels';

const CUSTOM_COLUMN_TYPE_LABELS_EN: Record<CustomColumnType, string> = {
  text: 'Text',
  number: 'Number',
  date: 'Date (DD-MM-YYYY)',
  time: 'Time (HH:MM)',
  image: 'Image',
};

export type ExcelHubSubsectionId = 'templates' | 'style' | 'editor' | 'analytics';

export interface ExcelSpecViewProps {
  customColumns: CustomColumn[];
  onAddCustomColumn: (rawName: string, type?: CustomColumnType) => string | undefined;
  onRenameCustomColumn: (columnId: string, rawName: string) => string | undefined;
  onChangeCustomColumnType?: (columnId: string, type: CustomColumnType) => void;
  onDeleteCustomColumn: (columnId: string) => void;
  columnOrder?: string[];
  onChangeColumnOrder?: (newOrder: string[]) => void;
  columnTitles?: Record<string, string>;
  onRenameColumn?: (columnKey: string, newTitle: string) => string | undefined;
  hiddenColumns?: string[];
  onDeleteAnyColumn?: (colKey: string, isCustom: boolean, customId?: string) => void;
  onRestoreHiddenColumn?: (colKey: string) => void;
  onRestoreAllColumns?: () => void;
  templateTargets?: TemplateSwitcherTarget[];
  selectedTargetId?: string;
  onSelectTargetId?: (targetId: string) => void;
  activeSubsection?: ExcelHubSubsectionId;
  onSelectSubsection?: (sub: ExcelHubSubsectionId) => void;
  onOpenProgramCustomizer?: () => void;
  excelStyleConfig?: ExcelTableStyleConfig;
  excelFilename?: string;
  columnWidths?: Record<string, number>;
  onChangeColumnWidth?: (colKey: string, width: number | null) => void;
  onUpdateExcelFilename?: (filename: string) => void;
  onApplyFormattingBundle?: (bundle: TemplateFormattingBundle) => void;
  onCloneStyleFromTarget?: (sourceTargetId: string) => void;
  activeAccentColor?: string;
  onChangeExcelStyle?: (next: ExcelTableStyleConfig) => void;
  onResetExcelStyle?: () => void;
  analyticsPanels?: AnalyticsPanelConfigItem[];
  onAnalyticsPanelsChange?: (next: AnalyticsPanelConfigItem[]) => void;
  /** Actual base columns of the selected template (builtin kinds). */
  baseColumns?: string[];
  templateKind?: string;
  templateName?: string;
  onOpenComprehensiveAnalytics?: (templateId?: string) => void;
  onCreateAiTemplate?: (tpl: PublicSharedTemplate) => void;
}

export const STORAGE_CUSTOM_EXCEL_ORDER_KEY = 'balaghat_custom_excel_col_order_v1';
export const STORAGE_COLUMN_TITLES_KEY = 'balaghat_column_titles_override_v1';
export const STORAGE_HIDDEN_EXCEL_COLUMNS_KEY = 'balaghat_hidden_excel_columns_v1';
export const IDB_CUSTOM_EXCEL_ORDER_KEY = 'balaghat_idb_custom_excel_col_order_v1';
export const IDB_COLUMN_TITLES_KEY = 'balaghat_idb_column_titles_override_v1';
export const IDB_HIDDEN_EXCEL_COLUMNS_KEY = 'balaghat_idb_hidden_excel_columns_v1';

interface SortableColumnRowProps {
  col: ColumnMeta;
  idx: number;
  totalCount: number;
  isEditing: boolean;
  editingName: string;
  onEditingNameChange: (val: string) => void;
  onStartRename: (colKey: string, currentTitle: string) => void;
  onSaveRename: (colKey: string) => void;
  onCancelRename: () => void;
  onMoveColumn: (fromIdx: number, toIdx: number) => void;
  onDeleteColumnRow: (col: ColumnMeta) => void;
  onChangeCustomColumnType?: (columnId: string, type: CustomColumnType) => void;
  explicitWidth?: number;
  onChangeColumnWidth?: (colKey: string, width: number | null) => void;
  isEn?: boolean;
}

const SortableColumnRow: React.FC<SortableColumnRowProps> = ({
  col,
  idx,
  totalCount,
  isEditing,
  editingName,
  onEditingNameChange,
  onStartRename,
  onSaveRename,
  onCancelRename,
  onMoveColumn,
  onDeleteColumnRow,
  onChangeCustomColumnType,
  explicitWidth,
  onChangeColumnWidth,
  isEn = false,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: col.key });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 20 : undefined,
    position: isDragging ? 'relative' : undefined,
  };

  const colLetter = String.fromCharCode(65 + (idx % 26));

  let spec = isEn
    ? 'Centered text with thin borders & colored header'
    : 'نص موسط مع حدود رفيعة وترويسة ملونة';
  if (idx === 0 && col.key === 'م') {
    spec = isEn ? 'Sequential auto-numbering (1, 2, 3...)' : 'ترقيم تلقائي تسلسلي (1، 2، 3...)';
  } else if (col.key.includes('أمر العمل')) {
    spec = isEn
      ? 'Explicit text (@) to keep 14-digit work orders without scientific notation'
      : 'نص صريح (@) لحفظ 14 خانة دون صيغة علمية';
  } else if (col.key.includes('التسجيل')) {
    spec = isEn
      ? 'Dynamic Excel formula calculating minute difference rounded to integer'
      : 'معادلة إكسيل ديناميكية تحسب الفرق بالدقائق لأقرب عدد صحيح';
  } else if (col.key.includes('صورة')) {
    spec = isEn
      ? 'Embedded floating image compatible with Excel 2010 & 365'
      : 'صورة عائمة فوق الخلية متوافقة مع Excel 2010 و365';
  } else if (col.isCustom) {
    const typeLabel = isEn
      ? col.customType === 'image'
        ? 'Image (uploaded in form & embedded in Excel cell)'
        : col.customType === 'date'
        ? 'Date formatted as DD-MM-YYYY'
        : col.customType === 'number'
        ? 'Number value'
        : col.customType === 'time'
        ? '24-hour time formatted as HH:MM'
        : 'Writable text field'
      : col.customType === 'image'
      ? 'صورة (تُرفع في النموذج وتُدرج داخل خلية الإكسيل)'
      : col.customType === 'date'
      ? 'تاريخ بصيغة DD-MM-YYYY'
      : col.customType === 'number'
      ? 'رقم'
      : col.customType === 'time'
      ? 'وقت بصيغة 24 ساعة HH:MM'
      : 'نص قابل للكتابة';
    spec = isEn ? `Custom column — ${typeLabel}` : `عمود مخصص — ${typeLabel}`;
  }

  return (
    <tr
      ref={setNodeRef}
      style={style}
      data-testid={`excel-spec-row-${col.key}`}
      className={`transition-colors ${
        isDragging
          ? 'bg-sky-50 dark:bg-sky-950/60 shadow-lg ring-1 ring-[#1E3A5F] dark:ring-sky-400'
          : 'even:bg-slate-50/60 dark:even:bg-slate-800/40 hover:bg-slate-100/60 dark:hover:bg-slate-800/70'
      }`}
    >
      <td className="px-3 py-2.5 text-slate-400 dark:text-slate-500">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={isEn ? `Drag to reorder ${col.title}` : `سحب وإفلات لإعادة ترتيب عمود ${col.title}`}
          data-testid={`drag-handle-${col.key}`}
          className="inline-flex items-center justify-center gap-1 cursor-grab active:cursor-grabbing rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 touch-none"
        >
          <GripVertical className="w-4 h-4" />
          <span className="font-mono-num text-[11px]">{idx + 1}</span>
        </button>
      </td>
      <td className="px-3 py-2.5 font-mono-num font-bold text-[#1E3A5F] dark:text-sky-400">
        {colLetter}
      </td>
      <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-slate-100">
        {isEditing ? (
          <div className="flex items-center justify-center gap-1.5">
            <input
              type="text"
              value={editingName}
              onChange={(e) => onEditingNameChange(e.target.value)}
              aria-label={isEn ? `Rename column ${col.title}` : `تعديل اسم عمود ${col.title}`}
              className="rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1 text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onSaveRename(col.key);
                } else if (e.key === 'Escape') {
                  onCancelRename();
                }
              }}
            />
            <button
              type="button"
              onClick={() => onSaveRename(col.key)}
              aria-label={isEn ? `Save column name ${col.title}` : `حفظ تسمية عمود ${col.title}`}
              title={isEn ? 'Save label' : 'حفظ التسمية'}
              className="p-1 rounded bg-emerald-600 text-white hover:bg-emerald-700"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onCancelRename}
              aria-label={isEn ? 'Cancel rename' : 'إلغاء التعديل'}
              title={isEn ? 'Cancel' : 'إلغاء'}
              className="p-1 rounded bg-slate-300 dark:bg-slate-700 text-slate-700 dark:text-slate-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-center gap-1">
            <span>{col.title}</span>
            {col.title !== col.key && !col.isCustom && (
              <span className="text-[10px] text-slate-400">({col.key})</span>
            )}
          </div>
        )}
      </td>
      <td className={`px-3 py-2.5 text-slate-600 dark:text-slate-300 ${isEn ? 'text-left' : 'text-right'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>{spec}</span>
          {col.isCustom && col.customId && onChangeCustomColumnType && (
            <select
              aria-label={isEn ? `Data type for column ${col.title}` : `نوع بيانات عمود ${col.title}`}
              data-testid={`excel-spec-col-type-${col.customId}`}
              value={col.customType || 'text'}
              onChange={(e) =>
                onChangeCustomColumnType(
                  col.customId!,
                  e.target.value as CustomColumnType
                )
              }
              className="rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 focus:outline-none"
            >
              {(Object.keys(CUSTOM_COLUMN_TYPE_LABELS) as CustomColumnType[]).map(
                (typeKey) => (
                  <option key={typeKey} value={typeKey}>
                    {isEn ? CUSTOM_COLUMN_TYPE_LABELS_EN[typeKey] : CUSTOM_COLUMN_TYPE_LABELS[typeKey]}
                  </option>
                )
              )}
            </select>
          )}
          {onChangeColumnWidth && (
            <label className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
              <span>{isEn ? 'W:' : 'العرض:'}</span>
              <input
                type="number"
                min={6}
                max={80}
                step={1}
                aria-label={isEn ? `Column width for ${col.title}` : `عرض عمود ${col.title}`}
                data-testid={`excel-spec-col-width-${col.key}`}
                value={explicitWidth ?? ''}
                placeholder={isEn ? 'Auto' : 'تلقائي'}
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  if (!raw) {
                    onChangeColumnWidth(col.key, null);
                    return;
                  }
                  const num = Number(raw);
                  if (Number.isFinite(num)) {
                    onChangeColumnWidth(col.key, num);
                  }
                }}
                className="w-16 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-1.5 py-0.5 text-[11px] font-mono-num text-center text-slate-700 dark:text-slate-200 focus:outline-none"
              />
            </label>
          )}
        </div>
      </td>
      <td className="px-3 py-2.5">
        <div className="flex items-center justify-center gap-1">
          <button
            type="button"
            onClick={() => onMoveColumn(idx, idx - 1)}
            disabled={idx === 0}
            aria-label={isEn ? `Move column ${col.title} up` : `تحريك عمود ${col.title} لأعلى`}
            title={isEn ? 'Move up' : 'تحريك لأعلى'}
            className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
          >
            <ArrowUp className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => onMoveColumn(idx, idx + 1)}
            disabled={idx === totalCount - 1}
            aria-label={isEn ? `Move column ${col.title} down` : `تحريك عمود ${col.title} لأسفل`}
            title={isEn ? 'Move down' : 'تحريك لأسفل'}
            className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
          >
            <ArrowDown className="w-3 h-3" />
          </button>

          {!isEditing && (
            <button
              type="button"
              onClick={() => onStartRename(col.key, col.title)}
              aria-label={isEn ? `Rename column ${col.title}` : `إعادة تسمية عمود ${col.title}`}
              title={isEn ? 'Rename' : 'إعادة تسمية'}
              className="p-1 rounded border border-slate-200 dark:border-slate-700 text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950"
            >
              <Pencil className="w-3 h-3" />
            </button>
          )}

          {!isEditing && (
            <button
              type="button"
              disabled={totalCount <= 1}
              data-testid={`delete-excel-col-${col.key}`}
              onClick={() => onDeleteColumnRow(col)}
              aria-label={isEn ? `Delete column ${col.title}` : `حذف عمود ${col.title}`}
              title={
                totalCount <= 1
                  ? isEn
                    ? 'At least one column must remain'
                    : 'يجب بقاء عمود واحد على الأقل'
                  : isEn
                  ? 'Delete column'
                  : 'حذف العمود'
              }
              className="p-1 rounded border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 disabled:opacity-30"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </td>
    </tr>
  );
};

export const ExcelSpecView: React.FC<ExcelSpecViewProps> = ({
  customColumns,
  onAddCustomColumn,
  onRenameCustomColumn,
  onChangeCustomColumnType,
  onDeleteCustomColumn,
  columnOrder = [],
  onChangeColumnOrder,
  columnTitles = {},
  onRenameColumn,
  hiddenColumns = [],
  onDeleteAnyColumn,
  onRestoreHiddenColumn,
  onRestoreAllColumns,
  templateTargets = [],
  selectedTargetId = 'workspace',
  onSelectTargetId,
  activeSubsection: controlledSubsection,
  onSelectSubsection,
  onOpenProgramCustomizer,
  excelStyleConfig,
  excelFilename,
  columnWidths = {},
  onChangeColumnWidth,
  onUpdateExcelFilename,
  onApplyFormattingBundle,
  onCloneStyleFromTarget,
  activeAccentColor = '#1E3A5F',
  onChangeExcelStyle,
  onResetExcelStyle,
  analyticsPanels,
  onAnalyticsPanelsChange,
  baseColumns,
  templateKind,
  templateName,
  onOpenComprehensiveAnalytics,
  onCreateAiTemplate,
}) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';
  const [internalSubsection, setInternalSubsection] = useState<ExcelHubSubsectionId>('editor');
  const activeSubsection: ExcelHubSubsectionId = controlledSubsection ?? internalSubsection;
  const handleSelectSubsection = (sub: ExcelHubSubsectionId) => {
    setInternalSubsection(sub);
    onSelectSubsection?.(sub);
  };
  const [addPromptOpen, setAddPromptOpen] = useState<boolean>(false);
  const [aiTemplateOpen, setAiTemplateOpen] = useState<boolean>(false);
  const [newColName, setNewColName] = useState<string>('');
  const [newColType, setNewColType] = useState<CustomColumnType>('text');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingName, setEditingName] = useState<string>('');
  const [bundleFeedback, setBundleFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [cloneSourceId, setCloneSourceId] = useState<string>('');
  const [savedPresets, setSavedPresets] = useState<SavedExcelStylePreset[]>(() =>
    loadSavedExcelPresets()
  );
  const [newPresetName, setNewPresetName] = useState('');
  const [presetFeedback, setPresetFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const bundleInputRef = React.useRef<HTMLInputElement | null>(null);

  const effectiveTargets: TemplateSwitcherTarget[] =
    templateTargets.length > 0
      ? templateTargets
      : [{ id: 'workspace', label: isEn ? 'Reports Board' : 'لوحة البلاغات', isMain: true }];
  const activeTarget =
    effectiveTargets.find((t) => t.id === selectedTargetId) || effectiveTargets[0];
  const activeTargetIndex = effectiveTargets.findIndex((t) => t.id === activeTarget.id);

  const effectiveBaseColumns = baseColumns && baseColumns.length ? baseColumns : [...BASE_EXCEL_SPEC_COLUMNS];
  const resolvedColumns = resolveAllColumns(
    columnOrder,
    columnTitles,
    customColumns,
    hiddenColumns,
    effectiveBaseColumns
  );
  const editorNouns = analyticsNounsForTemplate(templateKind, templateName || activeTarget.label);
  const panelLabels = analyticsPanelLabelsFor(editorNouns);

  const effectiveStyleConfig: ExcelTableStyleConfig = excelStyleConfig ?? EXCEL_STYLE_PRESETS[0].config;
  const effectiveHeaderColor = resolveEffectiveExcelHeaderColor(
    effectiveStyleConfig,
    activeAccentColor
  );
  const effectiveAnalyticsPanels: AnalyticsPanelConfigItem[] =
    analyticsPanels && analyticsPanels.length > 0 ? analyticsPanels : DEFAULT_ANALYTICS_PANELS;

  const handleDeleteColumnRow = (col: ColumnMeta) => {
    if (resolvedColumns.length <= 1) return;
    if (onDeleteAnyColumn) {
      onDeleteAnyColumn(col.key, col.isCustom, col.customId);
      return;
    }
    if (col.isCustom && col.customId) {
      onDeleteCustomColumn(col.customId);
    }
  };

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 5,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const keys = resolvedColumns.map((c) => c.key);
    const oldIndex = keys.indexOf(String(active.id));
    const newIndex = keys.indexOf(String(over.id));
    if (oldIndex !== -1 && newIndex !== -1 && onChangeColumnOrder) {
      onChangeColumnOrder(arrayMove(keys, oldIndex, newIndex));
    }
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newColName.trim();
    if (!clean) {
      setErrorMsg(isEn ? 'Please enter a name for the new column.' : 'يرجى إدخال اسم العمود الجديد.');
      return;
    }
    const err = onAddCustomColumn(clean, newColType);
    if (err) {
      setErrorMsg(err);
    } else {
      setErrorMsg(null);
      setNewColName('');
      setNewColType('text');
      setAddPromptOpen(false);
    }
  };

  const startRename = (colKey: string, currentTitle: string) => {
    setEditingKey(colKey);
    setEditingName(currentTitle);
    setErrorMsg(null);
  };

  const saveRename = (colKey: string) => {
    const clean = editingName.trim();
    if (!clean) return;

    if (onRenameColumn) {
      const err = onRenameColumn(colKey, clean);
      if (err) {
        setErrorMsg(err);
        return;
      }
    } else {
      const customCol = customColumns.find((c) => c.id === colKey);
      if (customCol) {
        const err = onRenameCustomColumn(customCol.id, clean);
        if (err) {
          setErrorMsg(err);
          return;
        }
      }
    }

    setErrorMsg(null);
    setEditingKey(null);
    setEditingName('');
  };

  const moveColumn = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= resolvedColumns.length) return;
    const keys = resolvedColumns.map((c) => c.key);
    if (onChangeColumnOrder) {
      onChangeColumnOrder(arrayMove(keys, fromIdx, toIdx));
    }
  };

  const subsections: Array<{
    id: ExcelHubSubsectionId;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'templates', label: isEn ? 'Template Formatting' : 'تنسيق القوالب', Icon: SlidersHorizontal },
    { id: 'style', label: isEn ? 'Excel Formatting' : 'تنسيق الإكسيل', Icon: Palette },
    { id: 'editor', label: isEn ? 'Excel Editor' : 'محرر الإكسيل', Icon: FileSpreadsheet },
    { id: 'analytics', label: isEn ? 'Comprehensive Analytics Editor' : 'محرر / تنسيق التحليل الشامل', Icon: BarChart3 },
  ];

  return (
    <section
      aria-labelledby="excel-spec-heading"
      dir={isRtl ? 'rtl' : 'ltr'}
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6 transition-colors"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 id="excel-spec-heading" className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <span>
              {isEn ? `Excel Formatting & Specification — ${activeTarget.label}` : `تنسيق الإكسيل والمواصفات — ${activeTarget.label}`}
            </span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {isEn
              ? 'Organized into 4 clear subsections: Template Formatting, Excel Style, Excel Editor, and Comprehensive Analytics Layout.'
              : 'مقسمة إلى 4 أقسام واضحة: تنسيق القوالب، تنسيق الإكسيل، محرر الإكسيل، ومحرر / تنسيق التحليل الشامل.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenProgramCustomizer && (
            <button
              type="button"
              data-testid="excel-hub-open-program-customizer-btn"
              onClick={onOpenProgramCustomizer}
              className="inline-flex items-center gap-1.5 rounded-lg border border-violet-300 dark:border-violet-700 bg-violet-50/80 dark:bg-violet-950/40 px-3 py-2 text-xs font-bold text-violet-800 dark:text-violet-200 hover:bg-violet-100 dark:hover:bg-violet-900/50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{isEn ? 'Program, Domain & Template' : 'تخصيص اسم البرنامج والمجال والقالب'}</span>
            </button>
          )}

          {onCreateAiTemplate && (
            <button
              type="button"
              data-testid="excel-create-ai-template-btn"
              onClick={() => setAiTemplateOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-violet-700 transition-colors shadow-xs whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>{isEn ? 'Create template with AI' : 'إنشاء قالب بالذكاء'}</span>
            </button>
          )}

          {activeSubsection === 'editor' && (
            <button
              type="button"
              data-testid="add-excel-column-btn"
              onClick={() => {
                setErrorMsg(null);
                setNewColName('');
                setNewColType('text');
                setAddPromptOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#162D4A] transition-colors shadow-xs whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              {isEn ? 'Add Column' : 'إضافة عمود'}
            </button>
          )}
        </div>
      </div>

      {/* 4 Explicit Subsections Navigation Bar under تنسيق الإكسيل */}
      <div
        data-testid="excel-hub-subsections-nav"
        role="tablist"
        aria-label={isEn ? 'Excel Formatting Subsections' : 'أقسام تنسيق الإكسيل'}
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-2"
      >
        {subsections.map(({ id, label, Icon }) => {
          const isActive = activeSubsection === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`excel-hub-tab-${id}`}
              onClick={() => handleSelectSubsection(id)}
              className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-bold transition-all cursor-pointer ${
                isActive
                  ? 'bg-[#1E3A5F] text-white shadow-sm'
                  : 'bg-white/90 dark:bg-slate-900/80 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/70 hover:border-sky-400'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Prominent Rectangular Template Switcher in Excel Spec */}
      <div
        data-testid="excel-template-switcher-rect"
        className="rounded-xl border-2 border-sky-500/35 bg-sky-50/70 dark:bg-sky-950/30 p-3.5 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
            <Layers className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <span>
              {isEn
                ? `Template Switcher & Schema Editor (${effectiveTargets.length}):`
                : `مستطيل التقليب والتعديل بين القوالب (${effectiveTargets.length}):`}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="excel-template-prev-btn"
              disabled={effectiveTargets.length <= 1 || !onSelectTargetId}
              onClick={() =>
                onSelectTargetId?.(
                  getCycleTemplateTargetId(effectiveTargets, activeTarget.id, 'prev')
                )
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-45 cursor-pointer"
            >
              {isRtl ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
              <span>{isEn ? 'Previous' : 'السابق'}</span>
            </button>

            <span className="font-mono-num text-[11px] font-bold px-2 text-[#1E3A5F] dark:text-sky-300">
              {activeTargetIndex + 1} / {effectiveTargets.length}
            </span>

            <button
              type="button"
              data-testid="excel-template-next-btn"
              disabled={effectiveTargets.length <= 1 || !onSelectTargetId}
              onClick={() =>
                onSelectTargetId?.(
                  getCycleTemplateTargetId(effectiveTargets, activeTarget.id, 'next')
                )
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-45 cursor-pointer"
            >
              <span>{isEn ? 'Next' : 'التالي'}</span>
              {isRtl ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {effectiveTargets.map((target) => {
            const isSelected = target.id === activeTarget.id;
            return (
              <button
                key={target.id}
                type="button"
                data-testid={`excel-switcher-target-${target.id}`}
                onClick={() => onSelectTargetId?.(target.id)}
                className={`shrink-0 rounded-xl border px-3.5 py-2 text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                  isSelected
                    ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white shadow-sm'
                    : 'border-slate-300/80 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 text-slate-800 dark:text-slate-200 hover:border-sky-400'
                }`}
              >
                <span className="whitespace-nowrap">{target.label}</span>
                {typeof target.columnsCount === 'number' && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-mono-num ${
                      isSelected
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {target.columnsCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Subsection 1: تنسيق القوالب */}
      {activeSubsection === 'templates' && (
        <div data-testid="excel-subsection-templates-panel" className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {isEn ? `Template Structure — ${activeTarget.label}` : `تنسيق القوالب — ${activeTarget.label}`}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isEn
                  ? 'Show/hide columns, rename labels for this template only, or import/create templates cleanly.'
                  : 'إظهار وإخفاء الأعمدة وإعادة تسميتها لهذا القالب بشكل معزول، أو فتح نافذة القوالب للاستيراد الذكي والإنشاء.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onRestoreAllColumns && hiddenColumns.length > 0 && (
                <button
                  type="button"
                  onClick={onRestoreAllColumns}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 px-3 py-1.5 text-xs font-bold text-amber-800 dark:text-amber-200 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Restore All Columns' : 'استعادة كل الأعمدة'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleSelectSubsection('editor')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#162D4A] cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>{isEn ? 'Open Excel Column Editor' : 'فتح محرر الإكسيل للأعمدة'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {effectiveBaseColumns.map((coreKey) => {
              const isHidden = hiddenColumns.includes(coreKey);
              const label = columnTitles[coreKey] || coreKey;
              return (
                <div
                  key={coreKey}
                  className={`rounded-xl border p-3 flex items-center justify-between gap-2 text-xs ${
                    isHidden
                      ? 'border-slate-200/70 dark:border-slate-800 bg-slate-100/60 dark:bg-slate-900/40 opacity-65'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                      {label}
                    </div>
                    {label !== coreKey && (
                      <div className="text-[10px] text-slate-400 truncate">{coreKey}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!isHidden && onRenameColumn && (
                      <button
                        type="button"
                        onClick={() => {
                          handleSelectSubsection('editor');
                          startRename(coreKey, label);
                        }}
                        title={isEn ? 'Rename label' : 'إعادة التسمية'}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!isHidden && resolvedColumns.length <= 1}
                      onClick={() => {
                        if (isHidden) {
                          onRestoreHiddenColumn?.(coreKey);
                        } else {
                          onDeleteAnyColumn?.(coreKey, false);
                        }
                      }}
                      title={isHidden ? (isEn ? 'Show column' : 'إظهار العمود') : (isEn ? 'Hide column' : 'إخفاء العمود')}
                      className={`p-1.5 rounded-lg border cursor-pointer disabled:opacity-35 ${
                        isHidden
                          ? 'border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      {isHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              );
            })}
            {customColumns.map((col) => {
              const isHidden = hiddenColumns.includes(col.id);
              const label = columnTitles[col.id] || col.name;
              return (
                <div
                  key={col.id}
                  className="rounded-xl border border-sky-300/60 dark:border-sky-800/60 bg-sky-50/50 dark:bg-sky-950/25 p-3 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                      {label}
                    </div>
                    <div className="text-[10px] text-sky-700 dark:text-sky-300">
                      {isEn
                        ? CUSTOM_COLUMN_TYPE_LABELS_EN[col.type || 'text']
                        : CUSTOM_COLUMN_TYPE_LABELS[col.type || 'text']}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (isHidden) {
                        onRestoreHiddenColumn?.(col.id);
                      } else {
                        handleSelectSubsection('editor');
                        startRename(col.id, label);
                      }
                    }}
                    className="p-1.5 rounded-lg border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 hover:bg-sky-100/70 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Subsection 2: تنسيق الإكسيل */}
      {activeSubsection === 'style' && (
        <div data-testid="excel-subsection-style-panel" className="space-y-5">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-2.5">
              {isEn ? 'Ready Table Presets' : 'الأنماط الجاهزة لجدول الإكسيل'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {EXCEL_STYLE_PRESETS.map((preset) => {
                const active = effectiveStyleConfig.presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      onChangeExcelStyle?.(
                        applyExcelPresetPreservingLayout(effectiveStyleConfig, preset.config)
                      )
                    }
                    className={`text-start rounded-xl p-3 border transition-all cursor-pointer ${
                      active
                        ? 'border-sky-500 bg-sky-500/10 dark:bg-sky-500/15 ring-1 ring-sky-500/40'
                        : 'border-slate-200 dark:border-slate-700/70 hover:border-slate-400'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        {isEn ? preset.labelEn : preset.labelAr}
                      </span>
                      <span
                        className="w-4 h-4 rounded-full border border-white/40 shrink-0 flex items-center justify-center"
                        style={{ backgroundColor: preset.config.headerColor }}
                      >
                        {active && <Check className="w-2.5 h-2.5 text-white" />}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      {isEn ? preset.descriptionEn : preset.descriptionAr}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Saved Custom Presets Library */}
            <div className="mt-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-800/35 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  {isEn
                    ? `Saved Custom Presets (${savedPresets.length})`
                    : `أنماطك المحفوظة (${savedPresets.length})`}
                </span>
                <div className="flex items-center gap-2 flex-1 sm:flex-initial min-w-[220px]">
                  <input
                    type="text"
                    data-testid="excel-spec-save-preset-input"
                    value={newPresetName}
                    maxLength={48}
                    onChange={(e) => setNewPresetName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const res = upsertSavedExcelPreset(
                          newPresetName,
                          effectiveStyleConfig,
                          savedPresets
                        );
                        if ('error' in res) {
                          setPresetFeedback({ type: 'error', text: res.error });
                          return;
                        }
                        const persisted = persistSavedExcelPresets(res.presets);
                        setSavedPresets(persisted);
                        setNewPresetName('');
                        setPresetFeedback({
                          type: 'success',
                          text: isEn
                            ? `Saved preset "${res.saved.name}".`
                            : `تم حفظ النمط «${res.saved.name}» بنجاح.`,
                        });
                      }
                    }}
                    placeholder={isEn ? 'New preset name...' : 'اسم النمط الجديد...'}
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    data-testid="excel-spec-save-preset-btn"
                    onClick={() => {
                      const res = upsertSavedExcelPreset(
                        newPresetName,
                        effectiveStyleConfig,
                        savedPresets
                      );
                      if ('error' in res) {
                        setPresetFeedback({ type: 'error', text: res.error });
                        return;
                      }
                      const persisted = persistSavedExcelPresets(res.presets);
                      setSavedPresets(persisted);
                      setNewPresetName('');
                      setPresetFeedback({
                        type: 'success',
                        text: isEn
                          ? `Saved preset "${res.saved.name}".`
                          : `تم حفظ النمط «${res.saved.name}» بنجاح.`,
                      });
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Save style' : 'حفظ النمط'}</span>
                  </button>
                </div>
              </div>

              {savedPresets.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                  {savedPresets.map((sp) => (
                    <div
                      key={sp.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300/80 dark:border-slate-600/80 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs"
                    >
                      <button
                        type="button"
                        data-testid={`excel-spec-saved-preset-${sp.id}`}
                        onClick={() => {
                          onChangeExcelStyle?.(
                            applyExcelPresetPreservingLayout(effectiveStyleConfig, sp.config)
                          );
                          setPresetFeedback({
                            type: 'success',
                            text: isEn
                              ? `Applied "${sp.name}" (columns & data preserved).`
                              : `تم تطبيق «${sp.name}» مع الحفاظ على الأعمدة والبيانات.`,
                          });
                        }}
                        className="inline-flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
                      >
                        <span
                          className="w-3 h-3 rounded-full border border-white/50 shrink-0"
                          style={{ backgroundColor: sp.config.headerColor }}
                        />
                        <span>{sp.name}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={isEn ? `Delete ${sp.name}` : `حذف النمط ${sp.name}`}
                        onClick={() => {
                          const next = persistSavedExcelPresets(
                            deleteSavedExcelPreset(sp.id, savedPresets)
                          );
                          setSavedPresets(next);
                        }}
                        className="text-slate-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isEn
                    ? 'Save your current colors, fonts, borders, and highlights to reuse across templates with one click.'
                    : 'احفظ تنسيقك الحالي (الألوان والخطوط والحدود والتظليل) لإعادة تطبيقه على أي قالب بضغطة واحدة دون تعديل الأعمدة.'}
                </p>
              )}

              {presetFeedback && (
                <div
                  className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold ${
                    presetFeedback.type === 'success'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-red-500/15 text-red-700 dark:text-red-300'
                  }`}
                >
                  {presetFeedback.text}
                </div>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                <Palette className="w-4 h-4 text-sky-500" />
                <span>{isEn ? 'Table Header Color' : 'لون ترويسة الجدول في الإكسيل'}</span>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={effectiveStyleConfig.syncHeaderWithTheme}
                  onChange={(e) =>
                    onChangeExcelStyle?.({
                      ...effectiveStyleConfig,
                      syncHeaderWithTheme: e.target.checked,
                    })
                  }
                  className="rounded border-slate-400"
                />
                <span>{isEn ? 'Sync with active theme color' : 'مزامنة مع لون الثيم النشط'}</span>
              </label>
            </div>
            {!effectiveStyleConfig.syncHeaderWithTheme && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {ACCENT_SWATCHES.map((sw) => (
                  <button
                    key={sw.color}
                    type="button"
                    title={sw.label}
                    onClick={() =>
                      onChangeExcelStyle?.({ ...effectiveStyleConfig, headerColor: sw.color })
                    }
                    className={`w-7 h-7 rounded-lg border-2 transition-transform cursor-pointer ${
                      effectiveStyleConfig.headerColor.toLowerCase() === sw.color.toLowerCase()
                        ? 'scale-110 border-white ring-2 ring-sky-400'
                        : 'border-slate-300/60 dark:border-white/30'
                    }`}
                    style={{ backgroundColor: sw.color }}
                  />
                ))}
                <input
                  type="color"
                  aria-label={isEn ? 'Pick header color' : 'اختر لوناً مخصصاً'}
                  value={effectiveStyleConfig.headerColor}
                  onChange={(e) =>
                    onChangeExcelStyle?.({ ...effectiveStyleConfig, headerColor: e.target.value })
                  }
                  className="w-8 h-8 rounded-lg cursor-pointer bg-transparent border-0"
                />
              </div>
            )}
          </div>

          <ExcelStyleControls
            config={effectiveStyleConfig}
            effectiveHeaderColor={effectiveHeaderColor}
            isEn={isEn}
            onChange={(next) => onChangeExcelStyle?.(next)}
            previewHeaders={resolvedColumns.slice(0, 4).map((col) => col.title)}
          />

          <PdfExportSettingsSection isEn={isEn} programName={templateName} />

          {/* Template Filename, Portable JSON Export/Import & Clone Style */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  {isEn ? 'Template File, Backup & Cloning' : 'ملف التصدير وحفظ/استيراد التنسيق ونسخ الأنماط'}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isEn
                    ? 'Save or reuse this template style independently across reports without altering other templates.'
                    : 'صدّر إعدادات القالب كملف JSON أو استوردها أو انسخ تنسيق قالب آخر مع الحفاظ على ثبات الأعمدة والبيانات.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="excel-spec-export-json-btn"
                  onClick={() => {
                    const json = serializeTemplateFormattingBundle({
                      templateName: templateName || activeTarget.label,
                      excelFilename,
                      excelStyle: effectiveStyleConfig,
                      columnOrder,
                      columnTitles,
                      hiddenColumns,
                      columnWidths,
                      customColumns,
                      savedPresets,
                      pdfExportConfig: loadPdfExportConfig(),
                    });
                    const safeBase = sanitizeExcelFilename(
                      templateName || activeTarget.label || 'template',
                      'template'
                    ).replace(/\.xlsx$/i, '');
                    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
                    triggerBlobDownload(blob, `تنسيق_${safeBase}.json`);
                    setBundleFeedback({
                      type: 'success',
                      text: isEn
                        ? 'Formatting bundle exported successfully.'
                        : 'تم تصدير قالب التنسيق بصيغة JSON بنجاح.',
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Export JSON' : 'تصدير التنسيق (JSON)'}</span>
                </button>
                <button
                  type="button"
                  data-testid="excel-spec-import-json-btn"
                  onClick={() => bundleInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/40 px-3 py-1.5 text-xs font-bold text-sky-800 dark:text-sky-200 hover:bg-sky-100 dark:hover:bg-sky-900/50 cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Import JSON' : 'استيراد التنسيق (JSON)'}</span>
                </button>
                <input
                  ref={bundleInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    try {
                      const parsed = parseTemplateFormattingBundle(await file.text());
                      if (!parsed.ok) {
                        setBundleFeedback({ type: 'error', text: parsed.error });
                        return;
                      }
                      if (parsed.bundle.savedPresets && parsed.bundle.savedPresets.length > 0) {
                        const merged = persistSavedExcelPresets([
                          ...parsed.bundle.savedPresets,
                          ...savedPresets.filter(
                            (sp) => !parsed.bundle.savedPresets!.some((imp) => imp.id === sp.id)
                          ),
                        ]);
                        setSavedPresets(merged);
                      }
                      if (parsed.bundle.pdfExportConfig) {
                        persistPdfExportConfig(parsed.bundle.pdfExportConfig);
                      }
                      if (onApplyFormattingBundle) {
                        onApplyFormattingBundle(parsed.bundle);
                      } else {
                        onChangeExcelStyle?.(parsed.bundle.excelStyle);
                      }
                      setBundleFeedback({
                        type: 'success',
                        text: isEn
                          ? 'Formatting imported and validated safely.'
                          : 'تم استيراد التنسيق وتطبيقه بأمان على القالب الحالي.',
                      });
                    } catch {
                      setBundleFeedback({
                        type: 'error',
                        text: isEn ? 'Failed to read JSON file.' : 'تعذر قراءة ملف JSON.',
                      });
                    }
                  }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {onUpdateExcelFilename && (
                <label className="space-y-1">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    {isEn ? 'Default export filename (.xlsx)' : 'اسم ملف التصدير الافتراضي (.xlsx)'}
                  </span>
                  <input
                    type="text"
                    data-testid="excel-spec-filename-input"
                    value={excelFilename || ''}
                    onChange={(e) => onUpdateExcelFilename(e.target.value)}
                    placeholder={isEn ? 'e.g. Monthly_Report.xlsx' : 'مثال: تقرير البلاغات.xlsx'}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-800 dark:text-slate-100"
                  />
                </label>
              )}

              {onCloneStyleFromTarget && effectiveTargets.length > 1 && (
                <div className="space-y-1">
                  <span className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    {isEn ? 'Copy style from another template' : 'نسخ التنسيق من قالب آخر'}
                  </span>
                  <div className="flex items-center gap-2">
                    <select
                      data-testid="excel-spec-clone-select"
                      value={cloneSourceId}
                      onChange={(e) => setCloneSourceId(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-800 dark:text-slate-100"
                    >
                      <option value="">{isEn ? 'Choose source template...' : 'اختر القالب المصدر...'}</option>
                      {effectiveTargets
                        .filter((t) => t.id !== activeTarget.id)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.label}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      disabled={!cloneSourceId}
                      data-testid="excel-spec-clone-btn"
                      onClick={() => {
                        if (!cloneSourceId) return;
                        onCloneStyleFromTarget(cloneSourceId);
                        setBundleFeedback({
                          type: 'success',
                          text: isEn
                            ? 'Copied visual style without touching columns or data.'
                            : 'تم نسخ التنسيق البصري بنجاح مع الحفاظ الكامل على أعمدة هذا القالب.',
                        });
                        setCloneSourceId('');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#1E3A5F] px-3 py-2 text-xs font-bold text-white hover:bg-[#162D4A] disabled:opacity-45 cursor-pointer whitespace-nowrap"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Copy' : 'نسخ'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {bundleFeedback && (
              <div
                className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                  bundleFeedback.type === 'success'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-red-500/15 text-red-700 dark:text-red-300'
                }`}
              >
                {bundleFeedback.text}
              </div>
            )}
          </div>

          {onResetExcelStyle && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onResetExcelStyle}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-600 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isEn ? 'Reset Default Style' : 'استعادة التنسيق الافتراضي'}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Subsection 4: محرر / تنسيق التحليل الشامل */}
      {activeSubsection === 'analytics' && (
        <div data-testid="excel-subsection-analytics-panel" className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {isEn
                  ? `Comprehensive Analytics Layout — ${activeTarget.label}`
                  : `محرر وتنسيق التحليل الشامل — ${activeTarget.label}`}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isEn
                  ? 'Show, hide, and reorder analytics panels. Opening Comprehensive Analytics auto-focuses the currently active template.'
                  : 'إظهار وإخفاء وترتيب لوحات التحليل الشامل. يتتبع التحليل الشامل تلقائياً القالب المفتوح حالياً.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onAnalyticsPanelsChange && (
                <button
                  type="button"
                  onClick={() => onAnalyticsPanelsChange(DEFAULT_ANALYTICS_PANELS.map((p) => ({ ...p })))}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Reset Default Order' : 'استعادة الافتراضي'}</span>
                </button>
              )}
              {onOpenComprehensiveAnalytics && (
                <button
                  type="button"
                  data-testid="excel-hub-open-analytics-btn"
                  onClick={() => onOpenComprehensiveAnalytics(activeTarget.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#162D4A] cursor-pointer"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Open Comprehensive Analytics' : 'فتح التحليل الشامل لهذا القالب'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {[...effectiveAnalyticsPanels]
              .sort((a, b) => a.order - b.order)
              .map((panel, idx, arr) => {
                const label = panelLabels[panel.id];
                return (
                  <div
                    key={panel.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 px-3.5 py-2.5 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onAnalyticsPanelsChange?.(
                          effectiveAnalyticsPanels.map((p) =>
                            p.id === panel.id ? { ...p, visible: !p.visible } : p
                          )
                        )
                      }
                      className="flex items-center gap-2 text-start font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
                    >
                      {panel.visible ? (
                        <Eye className="w-4 h-4 text-emerald-500 shrink-0" />
                      ) : (
                        <EyeOff className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <span className={panel.visible ? '' : 'line-through opacity-60'}>
                        {isEn ? label.en : label.ar}
                      </span>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() =>
                          onAnalyticsPanelsChange?.(
                            moveAnalyticsPanel(effectiveAnalyticsPanels, panel.id as AnalyticsPanelId, 'up')
                          )
                        }
                        aria-label={isEn ? 'Move up' : 'تحريك لأعلى'}
                        className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === arr.length - 1}
                        onClick={() =>
                          onAnalyticsPanelsChange?.(
                            moveAnalyticsPanel(effectiveAnalyticsPanels, panel.id as AnalyticsPanelId, 'down')
                          )
                        }
                        aria-label={isEn ? 'Move down' : 'تحريك لأسفل'}
                        className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {onCreateAiTemplate && (
        <AiTemplateCreatorModal
          open={aiTemplateOpen}
          onClose={() => setAiTemplateOpen(false)}
          onApprove={onCreateAiTemplate}
        />
      )}

      {addPromptOpen && activeSubsection === 'editor' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-col-prompt-title"
          data-testid="add-column-prompt-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          onClick={() => setAddPromptOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3
                id="add-col-prompt-title"
                className="text-sm font-bold text-slate-900 dark:text-slate-100"
              >
                {isEn ? 'Add New Column to System & Excel' : 'إضافة عمود جديد إلى النظام وملف Excel'}
              </h3>
              <button
                type="button"
                aria-label={isEn ? 'Close add column dialog' : 'إغلاق نافذة إضافة عمود'}
                onClick={() => setAddPromptOpen(false)}
                className="p-1 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="prompt-new-col-name"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {isEn ? 'New Column Header' : 'عنوان العمود الجديد'}
                </label>
                <input
                  id="prompt-new-col-name"
                  type="text"
                  autoFocus
                  data-testid="new-excel-column-input"
                  value={newColName}
                  onChange={(e) => setNewColName(e.target.value)}
                  placeholder={isEn ? 'e.g., Inspector Name, Notes, Follow-up Date...' : 'مثال: اسم المراقب، صورة إضافية، تاريخ المتابعة...'}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {isEn ? 'Select Column Data Type' : 'تخصيص نوع بيانات العمود'}
                </span>
                <div
                  className="grid grid-cols-2 sm:grid-cols-5 gap-1.5"
                  role="radiogroup"
                  aria-label={isEn ? 'Column Data Type' : 'تخصيص نوع بيانات العمود'}
                >
                  {(
                    [
                      { value: 'text', label: isEn ? 'Text' : 'نص', hint: isEn ? 'Free text' : 'كتابة حرة', Icon: Type },
                      { value: 'image', label: isEn ? 'Image' : 'صورة', hint: isEn ? 'Attachment' : 'إرفاق صورة', Icon: ImageIcon },
                      { value: 'date', label: isEn ? 'Date' : 'تاريخ', hint: 'DD-MM-YYYY', Icon: Calendar },
                      { value: 'number', label: isEn ? 'Number' : 'رقم', hint: isEn ? 'Numeric' : 'قيمة رقمية', Icon: Hash },
                      { value: 'time', label: isEn ? 'Time' : 'وقت', hint: 'HH:MM', Icon: Clock },
                    ] as Array<{
                      value: CustomColumnType;
                      label: string;
                      hint: string;
                      Icon: React.ComponentType<{ className?: string }>;
                    }>
                  ).map(({ value, label, hint, Icon }) => {
                    const active = newColType === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-testid={`new-excel-column-type-${value}`}
                        onClick={() => setNewColType(value)}
                        className={`flex flex-col items-center justify-center rounded-lg border px-2 py-2 text-center transition-colors ${
                          active
                            ? 'border-[#1E3A5F] bg-[#1E3A5F]/10 text-[#1E3A5F] dark:border-sky-400 dark:bg-sky-950/60 dark:text-sky-300 font-bold'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 mb-1" />
                        <span className="text-[11px]">{label}</span>
                        <span className="text-[9px] opacity-75">{hint}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {isEn ? 'Selected type:' : 'النوع المختار:'}{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {isEn ? CUSTOM_COLUMN_TYPE_LABELS_EN[newColType] : CUSTOM_COLUMN_TYPE_LABELS[newColType]}
                  </strong>
                </p>
              </div>

              {errorMsg && (
                <div className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 p-2.5 text-xs text-red-700 dark:text-red-300">
                  {errorMsg}
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAddPromptOpen(false)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {isEn ? 'Cancel' : 'إلغاء'}
                </button>
                <button
                  type="submit"
                  data-testid="confirm-add-excel-column-btn"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#162D4A]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {isEn ? 'Add Column' : 'إضافة العمود'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {activeSubsection === 'editor' && (
        <>
          {errorMsg && !addPromptOpen && (
            <div className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 p-3 text-xs text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          <div className="w-full max-w-full overflow-x-auto overscroll-x-contain scroll-smooth touch-pan-x [-webkit-overflow-scrolling:touch] border border-slate-200 dark:border-slate-700 rounded-lg">
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <table className="w-full min-w-max text-xs text-center border-collapse">
                <thead>
                  <tr className="bg-[#1E3A5F] text-white">
                    <th className="px-3 py-2.5 w-16">{isEn ? 'Order' : 'الترتيب'}</th>
                    <th className="px-3 py-2.5 w-14">{isEn ? 'Col' : 'العمود'}</th>
                    <th className="px-3 py-2.5">{isEn ? 'Excel Column Name' : 'اسم العمود في الإكسيل'}</th>
                    <th className="px-3 py-2.5">{isEn ? 'Type & Format' : 'النوع والتنسيق'}</th>
                    <th className="px-3 py-2.5 w-32">{isEn ? 'Actions' : 'إجراءات'}</th>
                  </tr>
                </thead>
                <SortableContext
                  items={resolvedColumns.map((c) => c.key)}
                  strategy={verticalListSortingStrategy}
                >
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {resolvedColumns.map((col, idx) => (
                      <SortableColumnRow
                        key={col.key}
                        col={col}
                        idx={idx}
                        totalCount={resolvedColumns.length}
                        isEditing={editingKey === col.key}
                        editingName={editingName}
                        onEditingNameChange={setEditingName}
                        onStartRename={startRename}
                        onSaveRename={saveRename}
                        onCancelRename={() => {
                          setEditingKey(null);
                          setEditingName('');
                        }}
                        onMoveColumn={moveColumn}
                        onDeleteColumnRow={handleDeleteColumnRow}
                        onChangeCustomColumnType={onChangeCustomColumnType}
                        explicitWidth={
                          columnWidths[col.key] ??
                          (col.customId ? columnWidths[col.customId] : undefined)
                        }
                        onChangeColumnWidth={onChangeColumnWidth}
                        isEn={isEn}
                      />
                    ))}
                  </tbody>
                </SortableContext>
              </table>
            </DndContext>
          </div>

          {hiddenColumns.length > 0 && (
            <div
              data-testid="deleted-excel-columns-panel"
              className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/20 p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
                  {isEn
                    ? `Deleted / Hidden Columns (${hiddenColumns.length}):`
                    : `الأعمدة المحذوفة من الجدول وملف الإكسيل (${hiddenColumns.length}):`}
                </span>
                {onRestoreAllColumns && (
                  <button
                    type="button"
                    data-testid="restore-all-excel-columns-btn"
                    onClick={onRestoreAllColumns}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 dark:hover:bg-slate-700 transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    {isEn ? 'Restore All Deleted Columns' : 'استعادة كل الأعمدة المحذوفة'}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {hiddenColumns.map((colKey) => {
                  const title = (columnTitles && columnTitles[colKey]) || colKey;
                  return (
                    <span
                      key={colKey}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs text-slate-700 dark:text-slate-200"
                    >
                      <span>{title}</span>
                      {onRestoreHiddenColumn && (
                        <button
                          type="button"
                          data-testid={`restore-excel-col-${colKey}`}
                          onClick={() => onRestoreHiddenColumn(colKey)}
                          className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline"
                        >
                          {isEn ? 'Restore' : 'استعادة'}
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
};
