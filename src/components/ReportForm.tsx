import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ImagePlus,
  Trash2,
  Clock,
  AlertTriangle,
  Eye,
  Pencil,
  Droplets,
  Loader2,
  Sparkles,
  CheckCircle2,
  Plus,
  RefreshCw,
} from 'lucide-react';
import {
  DEFAULT_CONTRACTORS,
  calculateAssignmentMinutes,
  evaluateDraftAlert,
  isAssignmentIssueAlias,
  normalizeCustomColumnType,
  type CustomColumn,
  type OneDriveSettings,
  type ReportDraft,
  type ReportRecord,
} from '../utils/reportLogic';
import { playResolvedAlertAudio } from '../utils/alertAudio';
import { CalendarDatePicker } from './CalendarDatePicker';
import { SuggestionInput } from './SuggestionInput';
import { ReportTypePicker } from './ReportTypePicker';
import { useLanguage } from '../utils/i18n';
import { toUserFacingError } from '../utils/userFacingError';
import { toProviderFacingError } from '../utils/providerError';
import { resolveDynamicFormModel } from '../utils/dynamicTemplateForm';
import {
  FLOWMETER_METER_ID_CUSTOM_KEY,
  FLOWMETER_PHOTO_CUSTOM_KEY,
  FLOWMETER_READING_CUSTOM_KEY,
  isValidAllowedFlowmeterLocation,
  previewFlowmeterDraftDelta,
  resolveFlowmeterBucketKey,
  resolveFlowmeterReadingColumnId,
  type FlowmeterGroupMap,
} from '../utils/flowmeterLogic';
import { extractFlowmeterReadingFromImage } from '../utils/flowmeterVisionClient';
import { readFlowmeterPhoto } from '../utils/flowmeterOcr';
import { confirmCloudOcrConsent } from '../utils/cloudOcrConsent';
import { enhanceCanvasInPlace } from '../utils/imageEnhance';
import { resolveTemplateLabels } from '../utils/templateLabels';
import {
  collectRecordFieldSuggestions,
  collectSuggestions,
} from '../utils/cellSuggestions';

interface ReportFormProps {
  draft: ReportDraft;
  editingId: string | null;
  knownLocations: string[];
  knownReportIssues?: string[];
  knownAssignmentIssues?: string[];
  alertSettings: Pick<
    OneDriveSettings,
    | 'alertsEnabled'
    | 'maxDelayMinutesThreshold'
    | 'approachingMinutesWindow'
    | 'criticalAudioAlertsEnabled'
    | 'criticalAlertSoundType'
    | 'criticalRepeatEnabled'
    | 'alertAudioVolume'
    | 'customTypeAlerts'
  >;
  notifSoundEnabled?: boolean;
  validationErrors: string[];
  customColumns?: CustomColumn[];
  columnTitles?: Record<string, string>;
  hiddenColumns?: string[];
  programName?: string;
  templateCategory?: string;
  existingReports?: ReportRecord[];
  isFlowmeterMode?: boolean;
  requireAllowedLocation?: boolean;
  onAddKnownLocation?: (loc: string) => void;
  sharedFlowmeterGroups?: FlowmeterGroupMap;
  onChangeSharedFlowmeterGroup?: (location: string, meterGroupId: string) => void;
  onNotify?: (type: 'success' | 'info' | 'error', message: string) => void;
  flexibleWorkOrder?: boolean;
  duplicateWorkOrderRecord?: ReportRecord | null;
  onViewDuplicateRecord?: (rec: ReportRecord) => void;
  onEditDuplicateRecord?: (rec: ReportRecord) => void;
  onChange: (patch: Partial<ReportDraft>, isManualAssignDate?: boolean) => void;
  onSubmit: (e: React.FormEvent) => void;
  onReset: () => void;
}

function fileToResizedDataUrl(
  file: File,
  maxW = 420,
  maxH = 300,
  quality = 0.85
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        const ratio = Math.min(maxW / w, maxH / h, 1);
        w = Math.round(w * ratio);
        h = Math.round(h * ratio);

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        // يظبط الصورة بنفسه (إضاءة/تباين/حدّة) قبل الحفظ والقراءة،
        // بدل ما يقول ليوسف إن الصورة مش كويسة وينبّه على كل الصور
        enhanceCanvasInPlace(canvas);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => resolve(String(reader.result));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('تعذر قراءة الصورة'));
    reader.readAsDataURL(file);
  });
}

export const ReportForm: React.FC<ReportFormProps> = ({
  draft,
  editingId,
  knownLocations,
  knownReportIssues = [],
  knownAssignmentIssues = [],
  alertSettings,
  notifSoundEnabled = true,
  validationErrors,
  customColumns = [],
  columnTitles = {},
  hiddenColumns = [],
  programName,
  templateCategory,
  existingReports = [],
  isFlowmeterMode = false,
  requireAllowedLocation = false,
  onAddKnownLocation,
  sharedFlowmeterGroups,
  onChangeSharedFlowmeterGroup,
  onNotify,
  flexibleWorkOrder = false,
  duplicateWorkOrderRecord = null,
  onViewDuplicateRecord,
  onEditDuplicateRecord,
  onChange,
  onSubmit,
  onReset,
}) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';
  const colLabel = (key: string, enDefault: string) => {
    const custom = columnTitles?.[key];
    if (custom && custom !== key) return custom;
    return isEn ? enDefault : key;
  };
  const formModel = useMemo(
    () =>
      resolveDynamicFormModel({
        programName,
        templateCategory,
        columnTitles,
        customColumns,
        hiddenColumns,
        forceFlowmeterMode: isFlowmeterMode,
      }),
    [programName, templateCategory, columnTitles, customColumns, hiddenColumns, isFlowmeterMode]
  );
  const flowmeterPreview = useMemo(
    () =>
      formModel.mode === 'flowmeter'
        ? previewFlowmeterDraftDelta(
            draft,
            existingReports,
            editingId,
            customColumns,
            sharedFlowmeterGroups
          )
        : null,
    [formModel.mode, draft, existingReports, editingId, customColumns, sharedFlowmeterGroups]
  );
  const readingColId = useMemo(
    () => resolveFlowmeterReadingColumnId(customColumns),
    [customColumns]
  );
  const extraVisibleCustomColumns = useMemo(() => {
    const base = formModel.visibleCustomColumns.filter(
      (c) => !isAssignmentIssueAlias(c.name)
    );
    if (formModel.mode !== 'flowmeter') return base;
    return base.filter(
      (c) =>
        c.id !== FLOWMETER_READING_CUSTOM_KEY &&
        c.id !== FLOWMETER_PHOTO_CUSTOM_KEY &&
        c.id !== FLOWMETER_METER_ID_CUSTOM_KEY &&
        c.id !== readingColId
    );
  }, [formModel.mode, formModel.visibleCustomColumns, readingColId]);
  const beforeInputRef = useRef<HTMLInputElement>(null);
  const afterInputRef = useRef<HTMLInputElement>(null);
  const locationContainerRef = useRef<HTMLDivElement>(null);
  const reportIssueContainerRef = useRef<HTMLDivElement>(null);
  const assignIssueContainerRef = useRef<HTMLDivElement>(null);
  const lastDraftChimeSigRef = useRef<string>('');
  const lastNegativeWarnSigRef = useRef<string>('');
  const latestDraftRef = useRef(draft);
  latestDraftRef.current = draft;
  const latestOcrImageRef = useRef<string>('');
  // A reading Youssef typed by hand is never overwritten by a photo
  // reading (audit 17:13): OCR may only fill an empty/OCR-filled field.
  const manualReadingRef = useRef<string | null>(null);
  const ocrFilledReadingRef = useRef<string | null>(null);
  const [ocrState, setOcrState] = useState<{
    status: 'idle' | 'loading' | 'success' | 'warning' | 'error';
    message?: string;
    meterType?: string;
    rawDisplayText?: string;
    multiplierApplied?: string;
    confidence?: number;
  }>({ status: 'idle' });

  // اقتراحات من البيانات الفعلية المسجلة (تشمل المستورد من Excel بعد حفظه)،
  // مرتبة بالأكثر تكراراً ثم الأحدث؛ فئات القالب الافتراضية تأتي بعد الفعلي.
  const recordTs = (r: ReportRecord) => Date.parse(r.updatedAt || r.createdAt || '') || 0;
  const rankedLocations = useMemo(
    () =>
      collectSuggestions([
        ...knownLocations.map((value) => ({ value, timestamp: 0 })),
        ...existingReports.map((r) => ({ value: r.location, timestamp: recordTs(r) })),
      ], { limit: 200 }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [knownLocations, existingReports]
  );
  const contractorSuggestions = useMemo(
    () =>
      collectRecordFieldSuggestions(existingReports, (r) => r.contractor, {
        getTimestamp: recordTs,
        extraValues: DEFAULT_CONTRACTORS,
        limit: 100,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [existingReports]
  );
  // نوع البلاغ: fixed suggestions only (never learned from saved reports).
  const meterIdSuggestions = useMemo(
    () =>
      collectSuggestions([
        ...Object.values(sharedFlowmeterGroups || {}),
        ...existingReports.map((r) => ({
          value: r.customValues?.[FLOWMETER_METER_ID_CUSTOM_KEY],
          timestamp: recordTs(r),
        })),
      ], { limit: 100 }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [existingReports, sharedFlowmeterGroups]
  );
  // قراءات سابقة فعلية لنفس المنطقة/الموقع في وضع الفلوميتر
  const previousReadingSuggestions = useMemo(() => {
    const loc = draft.location.trim().toLowerCase();
    if (!loc) return [];
    return collectRecordFieldSuggestions(
      existingReports.filter((r) => (r.location || '').trim().toLowerCase() === loc),
      (r) =>
        r.customValues?.[FLOWMETER_READING_CUSTOM_KEY] ??
        (readingColId ? r.customValues?.[readingColId] : undefined),
      { getTimestamp: recordTs, limit: 12 }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existingReports, draft.location, readingColId]);
  const readingNotesSuggestions = useMemo(
    () =>
      collectRecordFieldSuggestions(existingReports, (r) => r.reportIssue, {
        getTimestamp: recordTs,
        limit: 50,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [existingReports]
  );
  const customColumnSuggestions = (col: CustomColumn) =>
    collectRecordFieldSuggestions(
      existingReports,
      (r) => r.customValues?.[col.id] ?? r.customValues?.[col.name],
      { getTimestamp: recordTs, limit: 100 }
    );

  const scrollFieldIntoVisualViewport = (el: HTMLElement | null) => {
    if (!el || typeof window === 'undefined') return;
    window.setTimeout(() => {
      if (typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }, 110);
  };

  const liveMinutes = calculateAssignmentMinutes(
    draft.operationDate,
    draft.operationStartTime,
    draft.assignmentDate,
    draft.assignmentTime
  );
  const liveDraftAlert = evaluateDraftAlert(draft, alertSettings);

  // Priority/delay tones pruned: visual 15-minute warning + reason modal only.

  useEffect(() => {
    if (formModel.mode !== 'flowmeter' || !flowmeterPreview?.isNegativeWarning) {
      lastNegativeWarnSigRef.current = '';
      return;
    }
    const sig = `${draft.location.trim()}|${flowmeterPreview.previousReading}|${flowmeterPreview.currentReading}`;
    if (lastNegativeWarnSigRef.current === sig) return;
    lastNegativeWarnSigRef.current = sig;
    onNotify?.(
      'error',
      isEn
        ? `Alert: Current reading (${flowmeterPreview.currentReading}) is less than latest meter reading (${flowmeterPreview.previousReading}). Consumed = ${flowmeterPreview.expectedQuantity}.`
        : `تنبيه: القراءة المدخلة (${flowmeterPreview.currentReading}) أقل من آخر قراءة لنفس الفلوميتر (${flowmeterPreview.previousReading}) — الكمية المستهلكة (${flowmeterPreview.expectedQuantity}).`
    );
  }, [
    formModel.mode,
    flowmeterPreview?.isNegativeWarning,
    flowmeterPreview?.previousReading,
    flowmeterPreview?.currentReading,
    flowmeterPreview?.expectedQuantity,
    draft.location,
    onNotify,
    isEn,
  ]);

  useEffect(() => {
    if (!draft.beforeImageDataUrl && !draft.customValues?.[FLOWMETER_PHOTO_CUSTOM_KEY]) {
      latestOcrImageRef.current = '';
      setOcrState({ status: 'idle' });
    }
  }, [draft.beforeImageDataUrl, draft.customValues]);

  const runFlowmeterOcr = async (ocrImageUrl: string, hintLocation?: string, allowCloud = false) => {
    if (!ocrImageUrl) return;
    latestOcrImageRef.current = ocrImageUrl;
    if (!allowCloud) {
      setOcrState({
        status: 'loading',
        message: isEn ? 'Reading locally; the photo will not be sent for cloud OCR.' : 'جارٍ إجراء القراءة محليًا؛ لن تُرسل الصورة إلى OCR سحابي.',
      });
      try {
        const localPhoto = await (await fetch(ocrImageUrl)).blob();
        const localResult = await readFlowmeterPhoto(localPhoto);
        if (localResult.value === null) {
          const candidates = localResult.candidates.length ? ` (${localResult.candidates.join(' / ')})` : '';
          const message = isEn
            ? `Local OCR could not resolve one reading${candidates}. Enter or review the reading manually; the photo was not sent to a cloud provider.`
            : `لم تحسم القراءة المحلية قيمة واحدة${candidates}. أدخل القراءة أو راجعها يدويًا؛ لم تُرسل الصورة إلى مزود سحابي.`;
          setOcrState({ status: 'warning', message });
          onNotify?.('info', message);
          return;
        }

        const currentDraft = latestDraftRef.current;
        const nextReadingStr = String(localResult.value);
        const existingReading = String(
          currentDraft.customValues?.[FLOWMETER_READING_CUSTOM_KEY] ??
            (readingColId ? currentDraft.customValues?.[readingColId] : '') ??
            ''
        ).trim();
        if (existingReading && existingReading !== nextReadingStr && existingReading !== ocrFilledReadingRef.current) {
          const message = isEn
            ? `Local photo reading ${nextReadingStr} was not applied; your manual value ${existingReading} stays.`
            : `لم تُطبَّق القراءة المحلية ${nextReadingStr}؛ ستبقى قيمتك اليدوية ${existingReading} كما هي.`;
          setOcrState({ status: 'warning', message });
          onNotify?.('info', message);
          return;
        }

        ocrFilledReadingRef.current = nextReadingStr;
        const nextCustom: Record<string, string> = {
          ...(currentDraft.customValues || {}),
          [FLOWMETER_READING_CUSTOM_KEY]: nextReadingStr,
        };
        if (readingColId && readingColId !== FLOWMETER_READING_CUSTOM_KEY) {
          nextCustom[readingColId] = nextReadingStr;
        }
        onChange({ customValues: nextCustom });
        const message = isEn
          ? `Local OCR suggested ${nextReadingStr}; you can edit it. The photo was not sent to a cloud provider.`
          : `اقترحت القراءة المحلية ${nextReadingStr}؛ يمكنك تعديلها. لم تُرسل الصورة إلى مزود سحابي.`;
        setOcrState({ status: 'success', message });
        onNotify?.('success', message);
      } catch {
        const message = isEn
          ? 'Local OCR could not process this photo. Enter the reading manually; the photo was not sent to a cloud provider.'
          : 'تعذرت معالجة الصورة محليًا. أدخل القراءة يدويًا؛ لم تُرسل الصورة إلى مزود سحابي.';
        setOcrState({ status: 'warning', message });
        onNotify?.('info', message);
      }
      return;
    }
    setOcrState({
      status: 'loading',
      message: isEn
        ? 'Reading flowmeter digits from photo...'
        : 'جارٍ قراءة أرقام الفلوميتر من الصورة تلقائياً...',
    });

    const res = await extractFlowmeterReadingFromImage({
      imageDataUrl: ocrImageUrl,
      hintLocation: hintLocation || latestDraftRef.current.location,
      cloudConsent: true,
    });

    const ext = res.extraction;
    if (res.ok && ext?.isClear && ext.reading !== null) {
      const currentDraft = latestDraftRef.current;
      const nextReadingStr = String(ext.reading);
      const existingReading = String(
        currentDraft.customValues?.[FLOWMETER_READING_CUSTOM_KEY] ??
          (readingColId ? currentDraft.customValues?.[readingColId] : '') ??
          ''
      ).trim();
      if (
        existingReading &&
        existingReading !== nextReadingStr &&
        existingReading !== ocrFilledReadingRef.current
      ) {
        setOcrState({
          status: 'warning',
          meterType: ext.meterType,
          rawDisplayText: ext.rawDisplayText,
          multiplierApplied: ext.multiplierApplied,
          confidence: ext.confidence,
          message: isEn
            ? `Photo reading ${nextReadingStr} was NOT applied — your manual value ${existingReading} stays.`
            : `قراءة الصورة ${nextReadingStr} لم تُطبَّق — قيمتك اليدوية ${existingReading} ثابتة كما هي.`,
        });
        return;
      }
      ocrFilledReadingRef.current = nextReadingStr;
      const nextCustom: Record<string, string> = {
        ...(currentDraft.customValues || {}),
        [FLOWMETER_READING_CUSTOM_KEY]: nextReadingStr,
      };
      if (readingColId && readingColId !== FLOWMETER_READING_CUSTOM_KEY) {
        nextCustom[readingColId] = nextReadingStr;
      }
      onChange({ customValues: nextCustom });
      setOcrState({
        status: 'success',
        meterType: ext.meterType,
        rawDisplayText: ext.rawDisplayText,
        multiplierApplied: ext.multiplierApplied,
        confidence: ext.confidence,
        message: ext.warningAr
          ? toUserFacingError(
              ext.warningAr,
              isEn ? 'The reading was extracted with a warning.' : ext.warningAr,
              isEn
            )
          : isEn
          ? `Extracted reading: ${nextReadingStr} (editable anytime)`
          : `تمت قراءة العداد: ${nextReadingStr} (الحقل قابل للتعديل اليدوي المباشر)`,
      });
      onNotify?.(
        'success',
        isEn
          ? `Flowmeter reading extracted (${nextReadingStr}). You can adjust it manually if needed.`
          : `تم استخراج قراءة الفلوميتر (${nextReadingStr}) تلقائياً — يمكنك تعديلها يدوياً في أي وقت.`
      );
      return;
    }

    const warnMsg = toProviderFacingError(
      ext?.warningAr || { errorCode: res.errorCode, message: res.error },
      isEn
        ? 'Could not read meter digits clearly — please enter the reading manually.'
        : 'تعذر التحقق من أرقام العداد في الصورة — يرجى إدخال القراءة يدوياً.',
      isEn
    );
    setOcrState({
      status: ext ? 'warning' : 'error',
      meterType: ext?.meterType,
      rawDisplayText: ext?.rawDisplayText,
      multiplierApplied: ext?.multiplierApplied,
      confidence: ext?.confidence,
      message: warnMsg,
    });
    onNotify?.('info', warnMsg);
  };

  const handleImagePick = async (
    slot: 'before' | 'after',
    file: File | undefined
  ) => {
    if (!file) return;
    const dataUrl = await fileToResizedDataUrl(file);
    // الصورة اتحسّنت تلقائيًا في fileToResizedDataUrl؛ التنبيه الوحيد
    // الباقي سلامة بيانات: «بعد» هي نفس «قبل» بالضبط
    const sameAsBefore =
      slot === 'after' && Boolean(draft.beforeImageDataUrl) && dataUrl === draft.beforeImageDataUrl;
    if (sameAsBefore && !window.confirm(
      isEn
        ? 'The after photo is exactly the same as the before photo. Save it anyway?'
        : 'صورة «بعد» مطابقة تماماً لصورة «قبل». هل تريد حفظها رغم ذلك؟'
    )) return;
    if (slot === 'before') {
      onChange({ beforeImageDataUrl: dataUrl, beforeImageName: file.name });
    } else {
      onChange({ afterImageDataUrl: dataUrl, afterImageName: file.name });
    }
  };

  return (
    <section
      id="report-form"
      dir={isRtl ? 'rtl' : 'ltr'}
      data-action="new-report"
      aria-labelledby="form-heading"
      className="glass-surface rounded-2xl p-4 sm:p-5 transition-colors"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 pb-4 mb-4 border-b border-slate-200/70 dark:border-white/10">
        <div className="min-w-0">
          <h2 id="form-heading" className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            {formModel.mode === 'flowmeter' && (
              <Droplets className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
            )}
            <span>
              {formModel.mode === 'flowmeter'
                ? editingId
                  ? isEn
                    ? 'Edit Flowmeter Reading'
                    : 'تعديل قراءة الفولوميتر'
                  : isEn
                  ? 'Flowmeter Reading & Water Distribution Form'
                  : 'نموذج تسجيل قراءة الفولوميتر وتوزيع المياه'
                : editingId
                ? isEn
                  ? 'Edit Selected Report'
                  : 'تعديل بيانات البلاغ المحدد'
                : formModel.mode === 'custom_template'
                ? isEn
                  ? `Dynamic Entry Form — ${programName || 'Template'}`
                  : `نموذج الإدخال الديناميكي${programName ? ` — ${programName}` : ''}`
                : isEn
                ? 'New Report Registration Form'
                : 'نموذج تسجيل بلاغ جديد'}
            </span>
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            {formModel.mode === 'flowmeter'
              ? isEn
                ? 'Leave reading empty for automatic Carry-Forward (Qty = 0). Total consumption sums daily deltas automatically.'
                : 'اترك القراءة فارغة للترحيل التلقائي (الكمية = 0)، ويُحسب إجمالي TOTAL من الفروقات اليومية تلقائياً.'
              : isEn
              ? 'Fields adapt dynamically to active template & columns · Fields marked with (*) are required'
              : 'يتكيّف النموذج تلقائياً مع القالب والأعمدة النشطة · الحقول المعلّمة بـ (*) إلزامية'}
          </p>
        </div>

        {formModel.mode === 'flowmeter' && flowmeterPreview ? (
          <div
            data-testid="flowmeter-live-delta-badge"
            className={`flex flex-wrap items-center gap-2.5 rounded-xl px-3.5 py-2 shrink-0 border text-xs ${
              flowmeterPreview.isNegativeWarning
                ? 'border-rose-400/60 bg-rose-500/12 text-rose-800 dark:text-rose-200'
                : 'glass-subtle border-sky-400/40 text-slate-800 dark:text-slate-100'
            }`}
          >
            <span>
              {isEn ? 'Prev. Carried:' : 'القراءة السابقة المرحلة:'}{' '}
              <strong className="font-mono-num">
                {flowmeterPreview.previousReading !== null ? flowmeterPreview.previousReading : '—'}
              </strong>
            </span>
            <span className="opacity-40">|</span>
            <span>
              {isEn ? 'Daily Qty:' : 'الكمية اليومية:'}{' '}
              <strong
                className={`font-mono-num ${
                  flowmeterPreview.isNegativeWarning
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {flowmeterPreview.expectedQuantity !== null ? flowmeterPreview.expectedQuantity : 0}
              </strong>
            </span>
            {flowmeterPreview.isCarriedForwardIfEmpty && (
              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                {isEn ? 'Auto Carry-Forward' : 'ترحيل تلقائي'}
              </span>
            )}
          </div>
        ) : (
          (formModel.isCoreVisible('تاريخ الإسناد') || formModel.isCoreVisible('وقت إسناد العملية')) && (
            <div className="flex items-center gap-2 glass-subtle rounded-xl px-3.5 py-2 shrink-0">
              <Clock className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {isEn ? 'Assignment delay:' : 'مدة الإسناد:'}
              </span>
              <span
                data-testid="live-delay-minutes"
                className="font-mono-num text-sm font-bold text-[#1E3A5F] dark:text-sky-400"
              >
                {liveMinutes !== null
                  ? `${liveMinutes} ${isEn ? 'min' : 'دقيقة'}`
                  : isEn ? '-- min' : '-- دقيقة'}
              </span>
            </div>
          )
        )}
      </div>

      {validationErrors.length > 0 && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-4 py-3 text-xs text-red-800 dark:text-red-200 space-y-1"
        >
          {validationErrors.map((err, i) => (
            <div dir="auto" key={i}>
              • {toUserFacingError(
                err,
                isEn ? 'Please review the report fields and try again.' : 'يرجى مراجعة حقول البلاغ والمحاولة مرة أخرى.',
                isEn
              )}
            </div>
          ))}
        </div>
      )}

      {duplicateWorkOrderRecord && formModel.mode !== 'flowmeter' && (
        <div
          role="alert"
          data-testid="duplicate-work-order-banner"
          className="mb-4 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/90 dark:bg-amber-950/50 px-4 py-3 text-xs text-amber-950 dark:text-amber-100 space-y-2.5"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="font-bold text-amber-900 dark:text-amber-100">
                {isEn ? 'Notice: Work Order ' : 'تنبيه: رقم أمر العمل '}
                <span dir="ltr" className="font-mono-num underline">
                  {duplicateWorkOrderRecord.workOrder}
                </span>{' '}
                {isEn ? 'is already registered and cannot be duplicated.' : 'مسجل مسبقاً ولن يتم تسجيله مرة أخرى.'}
              </div>
              <div className="text-[11px] text-amber-800 dark:text-amber-200 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                <span>{colLabel('المقاول', 'Contractor')}: <strong>{duplicateWorkOrderRecord.contractor}</strong></span>
                <span>{colLabel('نوع البلاغ', 'Report Type')}: <strong>{duplicateWorkOrderRecord.reportType}</strong></span>
                <span>{colLabel('الموقع', 'Location')}: <strong>{duplicateWorkOrderRecord.location}</strong></span>
                <span>{colLabel('تاريخ العملية', 'Date')}: <strong className="font-mono-num">{duplicateWorkOrderRecord.operationDate}</strong></span>
                <span>{isEn ? 'Delay' : 'مدة الإسناد'}: <strong className="font-mono-num">{duplicateWorkOrderRecord.assignmentDelayMinutes} {isEn ? 'min' : 'دقيقة'}</strong></span>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <span className="text-[11px] font-semibold text-amber-900 dark:text-amber-200">
              {isEn ? 'Open the existing report instead of registering a duplicate?' : 'هل ترغب في فتح البلاغ المسجل بدلاً من إعادة تسجيله؟'}
            </span>
            {onViewDuplicateRecord && (
              <button
                type="button"
                data-testid="duplicate-view-btn"
                onClick={() => onViewDuplicateRecord(duplicateWorkOrderRecord)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 dark:border-amber-600 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/60 transition-colors"
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                {isEn ? 'View Existing' : 'عرض الطلب المسجل'}
              </button>
            )}
            {onEditDuplicateRecord && (
              <button
                type="button"
                data-testid="duplicate-edit-btn"
                onClick={() => onEditDuplicateRecord(duplicateWorkOrderRecord)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#162D4A] transition-colors"
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                {isEn ? 'Open for Edit' : 'فتح الطلب للتعديل'}
              </button>
            )}
          </div>
        </div>
      )}

      {liveDraftAlert && (
        <div
          role="status"
          data-testid="live-draft-alert"
          className="mb-4 flex items-center gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-4 py-2.5 text-xs font-semibold text-red-800 dark:text-red-200"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            {isEn
              ? liveDraftAlert.delayTier === 'critical_breach'
                ? `Critical alert: Assignment delay (${liveDraftAlert.delayMinutes} min) exceeds the ${alertSettings.maxDelayMinutesThreshold}-minute limit. A delay reason is required before saving.`
                : `Alert: Assignment delay (${liveDraftAlert.delayMinutes} min) exceeds ${alertSettings.maxDelayMinutesThreshold} min. A delay reason is required before saving.`
              : liveDraftAlert.message}
          </span>
        </div>
      )}

      <form onSubmit={onSubmit} className="space-y-4">
        {formModel.mode === 'flowmeter' ? (
          <div data-testid="flowmeter-entry-form" className="space-y-4">
            {(() => {
              const trimmedLoc = draft.location.trim();
              const locationCheck =
                trimmedLoc && knownLocations.length > 0
                  ? isValidAllowedFlowmeterLocation(trimmedLoc, knownLocations)
                  : { valid: true };
              const showUnlistedLocationAlert =
                requireAllowedLocation && Boolean(trimmedLoc) && !locationCheck.valid;
              const currentPhotoUrl =
                draft.beforeImageDataUrl ||
                draft.customValues?.[FLOWMETER_PHOTO_CUSTOM_KEY] ||
                '';
              const activeMeterBucket = resolveFlowmeterBucketKey(
                draft.location,
                draft.customValues,
                sharedFlowmeterGroups
              );
              const activeSharedGroupName =
                (draft.customValues?.[FLOWMETER_METER_ID_CUSTOM_KEY] || '').trim() ||
                (trimmedLoc
                  ? sharedFlowmeterGroups?.[trimmedLoc.replace(/\s+/g, ' ').trim().toLowerCase()] || ''
                  : '');
              const readingInputVal =
                draft.customValues?.[FLOWMETER_READING_CUSTOM_KEY] ??
                (readingColId ? draft.customValues?.[readingColId] : undefined) ??
                '';

              return (
                <>
                  {flowmeterPreview?.isNegativeWarning && (
                    <div
                      role="alert"
                      data-testid="flowmeter-negative-warning"
                      className="flex items-center gap-2 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 dark:text-rose-200"
                    >
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>
                        {isEn
                          ? `Warning: Current reading (${flowmeterPreview.currentReading}) is lower than latest meter reading (${flowmeterPreview.previousReading}). Daily quantity is negative (${flowmeterPreview.expectedQuantity}).`
                          : `تنبيه هام: القراءة المدخلة (${flowmeterPreview.currentReading}) أقل من آخر قراءة لنفس الفلوميتر (${flowmeterPreview.previousReading}) — الكمية المستهلكة سالبة (${flowmeterPreview.expectedQuantity}). يرجى التحقق!`}
                      </span>
                    </div>
                  )}

                  {/* الخطوة 1 والخطوة 2: التاريخ ثم اسم المدينة/ القرية */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* 1. التاريخ */}
                    <div data-testid="flowmeter-step-1-date">
                      <label
                        htmlFor="field-op-date"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        1. {colLabel('تاريخ العملية', 'Reading Date')} * (DD-MM-YYYY)
                      </label>
                      <CalendarDatePicker
                        id="field-op-date"
                        label={colLabel('تاريخ العملية', 'Reading Date')}
                        value={draft.operationDate}
                        onChange={(nextDate) => onChange({ operationDate: nextDate })}
                        showTodayButton
                      />
                    </div>

                    {/* 2. اسم المدينة / القرية */}
                    <div ref={locationContainerRef} data-testid="flowmeter-step-2-location" className="relative">
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label
                          htmlFor="field-location"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                        >
                          2. {colLabel('الموقع', 'City / Village Name')} * (
                          {knownLocations.length > 0
                            ? `${knownLocations.length} ${isEn ? 'approved sites' : 'موقع معتمد'}`
                            : isEn
                            ? 'City / Village'
                            : 'اسم المدينة / القرية'}
                          )
                        </label>
                        {knownLocations.length > 0 && (
                          <button
                            type="button"
                            data-testid="toggle-locations-list-btn"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              document.getElementById('field-location')?.focus();
                            }}
                            className="text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                          >
                            {isEn ? 'Choose from list' : 'اختر من القائمة'}
                          </button>
                        )}
                      </div>
                      <SuggestionInput
                        id="field-location"
                        testId="field-location-input"
                        listboxTestId="location-suggestions-listbox"
                        dir="auto"
                        suggestions={rankedLocations}
                        value={draft.location}
                        onValueChange={(v) => onChange({ location: v })}
                        onFocus={(e) => scrollFieldIntoVisualViewport(e.currentTarget)}
                        className={`w-full rounded-lg border px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 ${
                          showUnlistedLocationAlert
                            ? 'border-amber-500 bg-amber-50/60 dark:bg-amber-950/30 focus:border-amber-600 focus:ring-amber-500/20'
                            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:ring-[#1E3A5F]/15'
                        }`}
                        placeholder={
                          isEn
                            ? 'Select an approved city or village...'
                            : 'اختر اسم القرية / المدينة من القائمة المعتمدة...'
                        }
                      />
                      {showUnlistedLocationAlert && (
                        <div
                          data-testid="flowmeter-unlisted-location-notice"
                          className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 dark:text-amber-200"
                        >
                          <span>
                            {isEn
                              ? `"${trimmedLoc}" is not in the approved list.`
                              : `"${trimmedLoc}" غير موجود في القائمة المعتمدة — اختر من القائمة أو أضفه:`}
                          </span>
                          {onAddKnownLocation && (
                            <button
                              type="button"
                              data-testid="add-custom-gazala-location-btn"
                              onClick={() => onAddKnownLocation(trimmedLoc)}
                              className="inline-flex items-center gap-1 rounded-md bg-amber-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-amber-700 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              {isEn ? 'Add to list' : 'إضافة للقائمة'}
                            </button>
                          )}
                        </div>
                      )}
                      {trimmedLoc && onChangeSharedFlowmeterGroup && (
                        <div className="mt-1.5 flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                          <label htmlFor="field-flowmeter-group" className="shrink-0 font-semibold">
                            {isEn ? 'Shared Meter ID:' : 'معرف الفلوميتر المشترك (اختياري):'}
                          </label>
                          <SuggestionInput
                            id="field-flowmeter-group"
                            testId="flowmeter-shared-group-input"
                            dir="auto"
                            suggestions={meterIdSuggestions}
                            value={activeSharedGroupName}
                            onValueChange={(nextGroup) => {
                              onChange({
                                customValues: {
                                  ...(draft.customValues || {}),
                                  [FLOWMETER_METER_ID_CUSTOM_KEY]: nextGroup,
                                },
                              });
                              onChangeSharedFlowmeterGroup(trimmedLoc, nextGroup);
                            }}
                            placeholder={isEn ? 'e.g., FM-WEST-1' : 'مثال: عداد الغزالة الرئيسي'}
                            wrapperClassName="relative flex-1 min-w-0"
                            className="w-full min-w-0 rounded border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-800/80 px-2 py-0.5 text-[11px] text-slate-800 dark:text-slate-100"
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* الخطوة 3: إرفاق صورة الفولوميتر + استخراج القراءة تلقائياً */}
                  <div
                    data-testid="flowmeter-step-3-photo"
                    className="rounded-xl border border-dashed border-sky-400/60 dark:border-sky-700/60 bg-sky-50/40 dark:bg-sky-950/20 p-3.5 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                        3. {isEn ? 'Attach Flowmeter Photo (Auto-OCR Reading)' : 'صوره الفولمياتر (إرفاق الصورة لقراءة العداد تلقائياً)'}
                      </span>
                      {ocrState.status === 'loading' && (
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-sky-700 dark:text-sky-300">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          {ocrState.message}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <div className="w-20 h-16 rounded-lg bg-slate-200 dark:bg-slate-800 overflow-hidden flex items-center justify-center shrink-0 border border-slate-300/70 dark:border-slate-700">
                        {currentPhotoUrl ? (
                          <img
                            src={currentPhotoUrl}
                            alt={isEn ? 'Flowmeter Photo' : 'صوره الفولمياتر'}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 text-center px-1">
                            {isEn ? 'No photo' : 'لا توجد صورة'}
                          </span>
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            ref={beforeInputRef}
                            id="field-flowmeter-photo"
                            data-testid="flowmeter-photo-input"
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.currentTarget.value = '';
                              if (!file) return;
                              const [thumbUrl, ocrUrl] = await Promise.all([
                                fileToResizedDataUrl(file, 420, 300, 0.85),
                                fileToResizedDataUrl(file, 1280, 960, 0.92),
                              ]);
                              onChange({
                                beforeImageDataUrl: thumbUrl,
                                beforeImageName: file.name,
                                customValues: {
                                  ...(draft.customValues || {}),
                                  [FLOWMETER_PHOTO_CUSTOM_KEY]: thumbUrl,
                                },
                              });
                              const allowCloud = confirmCloudOcrConsent(isEn);
                              await runFlowmeterOcr(ocrUrl, draft.location, allowCloud);
                            }}
                          />
                          <button
                            type="button"
                            data-testid="flowmeter-photo-pick-btn"
                            onClick={() => beforeInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                          >
                            <ImagePlus className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                            {isEn ? 'Attach Flowmeter Photo' : 'إرفاق صوره الفولمياتر'}
                          </button>

                          {currentPhotoUrl && (
                            <>
                              <button
                                type="button"
                                data-testid="flowmeter-rescan-ocr-btn"
                                disabled={ocrState.status === 'loading'}
                                onClick={() => {
                                  const allowCloud = confirmCloudOcrConsent(isEn);
                                  void runFlowmeterOcr(
                                    latestOcrImageRef.current || currentPhotoUrl,
                                    draft.location,
                                    allowCloud
                                  );
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-sky-400/60 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-bold text-sky-800 dark:text-sky-200 hover:bg-sky-500/20 disabled:opacity-50 cursor-pointer"
                              >
                                <RefreshCw className={`w-3 h-3 ${ocrState.status === 'loading' ? 'animate-spin' : ''}`} />
                                {isEn ? 'Re-read Meter' : 'إعادة قراءة الصورة'}
                              </button>
                              <button
                                type="button"
                                aria-label={isEn ? 'Remove photo' : 'إزالة الصورة'}
                                onClick={() => {
                                  latestOcrImageRef.current = '';
                                  setOcrState({ status: 'idle' });
                                  onChange({
                                    beforeImageDataUrl: '',
                                    beforeImageName: '',
                                    customValues: {
                                      ...(draft.customValues || {}),
                                      [FLOWMETER_PHOTO_CUSTOM_KEY]: '',
                                    },
                                  });
                                }}
                                className="p-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {draft.beforeImageName ||
                            (isEn
                              ? 'Supports LCD 2-line (Q / ∑+), Badger M5000, Siemens MAG 8000, R100HV'
                              : 'يدعم عدادات LCD بسطرين (Q و ∑+) وBadger M5000 وSiemens MAG 8000 وR100HV')}
                        </p>
                      </div>
                    </div>

                    {ocrState.status !== 'idle' && ocrState.status !== 'loading' && (
                      <div
                        data-testid="flowmeter-ocr-feedback"
                        role={ocrState.status === 'error' || ocrState.status === 'warning' ? 'alert' : 'status'}
                        className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-[11px] font-semibold ${
                          ocrState.status === 'success'
                            ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                            : 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
                        }`}
                      >
                        {ocrState.status === 'success' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        )}
                        <span dir="auto" className="flex-1 min-w-0">{ocrState.message}</span>
                        {ocrState.meterType && (
                          <span className="rounded bg-black/5 dark:bg-white/10 px-1.5 py-0.5 text-[10px]">
                            {ocrState.meterType}
                            {ocrState.multiplierApplied && ocrState.multiplierApplied !== 'لا يوجد'
                              ? ` · ${ocrState.multiplierApplied}`
                              : ''}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* الخطوة 4، 5، 6: قرائة الفلومياتر، الكمية المستهلكه التلقائية، ملاحظات القراءة */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {/* 4. قرائة الفلومياتر */}
                    <div data-testid="flowmeter-step-4-reading">
                      <label
                        htmlFor="field-flowmeter-reading"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        4. {isEn ? 'Flowmeter Reading (Editable)' : 'قرائة الفلومياتر (قابلة للتعديل اليدوي)'}
                      </label>
                      <SuggestionInput
                        id="field-flowmeter-reading"
                        testId="flowmeter-reading-input"
                        suggestions={previousReadingSuggestions}
                        type="number"
                        step="any"
                        dir="ltr"
                        inputMode="decimal"
                        value={readingInputVal}
                        onValueChange={(nextVal) => {
                          manualReadingRef.current = nextVal.trim() ? nextVal : null;
                          const nextCustom: Record<string, string> = {
                            ...(draft.customValues || {}),
                            [FLOWMETER_READING_CUSTOM_KEY]: nextVal,
                          };
                          if (readingColId && readingColId !== FLOWMETER_READING_CUSTOM_KEY) {
                            nextCustom[readingColId] = nextVal;
                          }
                          onChange({ customValues: nextCustom });
                        }}
                        className={`w-full font-mono-num text-left rounded-lg border px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 ${
                          flowmeterPreview?.isNegativeWarning
                            ? 'border-rose-500 bg-rose-50/40 dark:bg-rose-950/30 focus:border-rose-600 focus:ring-rose-500/20'
                            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:ring-[#1E3A5F]/15'
                        }`}
                        placeholder={
                          flowmeterPreview?.previousReading !== null &&
                          flowmeterPreview?.previousReading !== undefined
                            ? `${isEn ? 'Prev:' : 'السابقة:'} ${flowmeterPreview.previousReading}`
                            : '1000'
                        }
                      />
                      <p className="mt-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        {isEn
                          ? 'Empty = Auto carry-forward (0 consumed)'
                          : 'اتركه فارغاً للترحيل التلقائي، أو صحّح أي رقم مباشرة.'}
                        {previousReadingSuggestions.length > 0 &&
                          (isEn
                            ? ' Previous readings for this area are suggested while typing.'
                            : ' وتظهر قراءات سابقة لنفس المنطقة كاقتراحات أثناء الكتابة.')}
                      </p>
                    </div>

                    {/* 5. الكمية المستهلكه (حساب تلقائي من آخر قراءة لنفس الفلوميتر) */}
                    <div
                      data-testid="flowmeter-consumed-step-card"
                      className={`rounded-xl border px-3.5 py-2.5 flex flex-col justify-between ${
                        flowmeterPreview?.isNegativeWarning
                          ? 'border-rose-400/70 bg-rose-50/70 dark:bg-rose-950/40'
                          : 'border-sky-300/70 dark:border-sky-800/70 bg-sky-50/60 dark:bg-sky-950/30'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                        <span>5. {isEn ? 'Consumed Quantity' : 'الكمية المستهلكه (تلقائي)'}</span>
                        <span
                          data-testid="flowmeter-consumed-value"
                          className={`font-mono-num text-base font-extrabold ${
                            flowmeterPreview?.isNegativeWarning
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {flowmeterPreview?.expectedQuantity !== null &&
                          flowmeterPreview?.expectedQuantity !== undefined
                            ? flowmeterPreview.expectedQuantity
                            : 0}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
                        {flowmeterPreview?.previousReading !== null &&
                        flowmeterPreview?.previousReading !== undefined ? (
                          <div>
                            {isEn ? 'Latest same meter:' : 'آخر قراءة لنفس الفلوميتر:'}{' '}
                            <strong className="font-mono-num">{flowmeterPreview.previousReading}</strong>
                            {flowmeterPreview.previousDate ? ` (${flowmeterPreview.previousDate})` : ''}
                            {flowmeterPreview.previousLocation &&
                            activeMeterBucket.startsWith('meter:') &&
                            flowmeterPreview.previousLocation !== trimmedLoc
                              ? ` · ${flowmeterPreview.previousLocation}`
                              : ''}
                          </div>
                        ) : (
                          <div>
                            {isEn
                              ? 'First recorded reading for this flowmeter (baseline = 0).'
                              : 'أول قراءة مسجلة لهذا الفلوميتر (قراءة تأسيسية = 0).'}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* 6. ملاحظات القراءة */}
                    <div data-testid="flowmeter-step-6-notes">
                      <label
                        htmlFor="field-report-issue"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        6. {isEn ? 'Reading Notes (Optional)' : 'ملاحظات القراءة (اختياري)'}
                      </label>
                      <SuggestionInput
                        id="field-report-issue"
                        dir="auto"
                        suggestions={readingNotesSuggestions}
                        value={draft.reportIssue}
                        onValueChange={(v) => onChange({ reportIssue: v })}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                        placeholder={isEn ? 'Optional operational note...' : 'أي ملاحظة عن العداد أو الضخ...'}
                      />
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        ) : (
        <>
        {/* نوع البلاغ: صف بطاقات أيقونات كامل أعلى النموذج (طلب يوسف 2026-12-18) */}
        {formModel.isCoreVisible('نوع البلاغ') && (
        <div className="mb-4" data-testid="report-type-row">
          <div className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
            {colLabel('نوع البلاغ', 'Report Type')} *
          </div>
          <ReportTypePicker
            value={draft.reportType}
            onChange={(v) => onChange({ reportType: v })}
          />
        </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* المقاول */}
          {formModel.isCoreVisible('المقاول') && (
          <div>
            <label
              htmlFor="field-contractor"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {colLabel('المقاول', 'Contractor')} *
            </label>
            <SuggestionInput
              id="field-contractor"
              testId="field-contractor-input"
              dir="auto"
              suggestions={contractorSuggestions}
              value={draft.contractor}
              onValueChange={(v) => onChange({ contractor: v })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
              placeholder={
                columnTitles?.['المقاول'] && columnTitles['المقاول'] !== 'المقاول'
                  ? (isEn ? `Enter ${columnTitles['المقاول']}...` : `أدخل ${columnTitles['المقاول']}...`)
                  : (isEn ? 'Enter contractor...' : 'الخريف')
              }
            />
          </div>
          )}

          {/* الموقع */}
          {formModel.isCoreVisible('الموقع') && (
          <div ref={locationContainerRef} className="relative">
            <label
              htmlFor="field-location"
              dir={isRtl ? 'rtl' : 'ltr'}
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              <span>{`${colLabel('الموقع', 'Location')} * (${isEn ? 'Autocomplete' : 'إكمال تلقائي'})`}</span>
            </label>
            <SuggestionInput
              id="field-location"
              testId="field-location-input"
              listboxTestId="location-suggestions-listbox"
              dir="auto"
              suggestions={rankedLocations}
              value={draft.location}
              onValueChange={(v) => onChange({ location: v })}
              onFocus={(e) => scrollFieldIntoVisualViewport(e.currentTarget)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
              placeholder={
                columnTitles?.['الموقع'] && columnTitles['الموقع'] !== 'الموقع'
                  ? (isEn ? `Enter ${columnTitles['الموقع']}...` : `أدخل ${columnTitles['الموقع']}...`)
                  : (isEn ? 'e.g., North Sector, Main Zone...' : 'مثال: حائل، الشملي، الشنان...')
              }
            />
          </div>
          )}

          {/* أمر العمل \ العملية */}
          {formModel.isCoreVisible('أمر العمل \\ العملية') && (
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="field-work-order"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                {colLabel('أمر العمل \\ العملية', 'Work Order / Process')} *
              </label>
              <span className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
                {flexibleWorkOrder ? `${draft.workOrder.length} ${isEn ? 'chars' : 'حرف'}` : `${draft.workOrder.length}/14`}
              </span>
            </div>
            <input
              id="field-work-order"
              dir="ltr"
              inputMode={flexibleWorkOrder ? 'text' : 'numeric'}
              maxLength={flexibleWorkOrder ? 40 : 14}
              value={draft.workOrder}
              onChange={(e) =>
                onChange({
                  workOrder: flexibleWorkOrder
                    ? e.target.value
                    : e.target.value.replace(/\D/g, ''),
                })
              }
              className={`w-full font-mono-num text-left rounded-lg border px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 ${
                duplicateWorkOrderRecord
                  ? 'border-amber-500 dark:border-amber-500 bg-amber-50/50 dark:bg-amber-950/20 focus:border-amber-600 focus:ring-amber-500/20'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20'
              }`}
              placeholder={
                columnTitles?.['أمر العمل \\ العملية'] &&
                columnTitles['أمر العمل \\ العملية'] !== 'أمر العمل \\ العملية'
                  ? (isEn ? `Enter ${columnTitles['أمر العمل \\ العملية']}...` : `أدخل ${columnTitles['أمر العمل \\ العملية']}...`)
                  : '15027062015550'
              }
            />
            {duplicateWorkOrderRecord && (
              <p className="mt-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                {isEn
                  ? `Already exists (${duplicateWorkOrderRecord.location} · ${duplicateWorkOrderRecord.operationDate})`
                  : `الرقم موجود مسبقاً (${duplicateWorkOrderRecord.location} · ${duplicateWorkOrderRecord.operationDate})`}
              </p>
            )}
          </div>
          )}

          {/* تاريخ العملية */}
          {formModel.isCoreVisible('تاريخ العملية') && (
          <div>
            <label
              htmlFor="field-op-date"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {colLabel('تاريخ العملية', 'Operation Date')} * (DD-MM-YYYY)
            </label>
            <CalendarDatePicker
              id="field-op-date"
              label={colLabel('تاريخ العملية', 'Operation Date')}
              value={draft.operationDate}
              onChange={(nextDate) => onChange({ operationDate: nextDate })}
              showTodayButton
            />
          </div>
          )}

          {/* وقت بدء العملية */}
          {formModel.isCoreVisible('وقت بدء العملية') && (
          <div>
            <label
              htmlFor="field-op-time"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {colLabel('وقت بدء العملية', 'Start Time')} * ({isEn ? '24h HH:MM' : '24 ساعة HH:MM'})
            </label>
            <input
              id="field-op-time"
              dir="ltr"
              maxLength={5}
              value={draft.operationStartTime}
              onChange={(e) => onChange({ operationStartTime: e.target.value })}
              className="w-full font-mono-num text-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
              placeholder="08:15"
            />
          </div>
          )}

          {/* وقت الاستلام بالواتساب */}
          {formModel.isCoreVisible('وقت الاستلام بالواتساب') && (
          <div>
            <label
              htmlFor="field-wa-time"
              dir={isRtl ? 'rtl' : 'ltr'}
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              <span>{`${colLabel('وقت الاستلام بالواتساب', 'WhatsApp Received Time')} (${isEn ? 'Optional' : 'اختياري'})`}</span>
            </label>
            <input
              id="field-wa-time"
              dir="ltr"
              maxLength={5}
              value={draft.whatsappReceivedTime}
              onChange={(e) => onChange({ whatsappReceivedTime: e.target.value })}
              className="w-full font-mono-num text-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
              placeholder="HH:MM"
            />
          </div>
          )}

          {/* تاريخ الإسناد */}
          {formModel.isCoreVisible('تاريخ الإسناد') && (
          <div>
            <label
              htmlFor="field-assign-date"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {colLabel('تاريخ الإسناد', 'Assignment Date')} * (DD-MM-YYYY)
            </label>
            <CalendarDatePicker
              id="field-assign-date"
              label={colLabel('تاريخ الإسناد', 'Assignment Date')}
              value={draft.assignmentDate}
              onChange={(nextDate) => onChange({ assignmentDate: nextDate }, true)}
            />
          </div>
          )}

          {/* وقت إسناد العملية */}
          {formModel.isCoreVisible('وقت إسناد العملية') && (
          <div>
            <label
              htmlFor="field-assign-time"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {colLabel('وقت إسناد العملية', 'Assignment Time')} * ({isEn ? '24h HH:MM' : '24 ساعة HH:MM'})
            </label>
            <input
              id="field-assign-time"
              dir="ltr"
              maxLength={5}
              value={draft.assignmentTime}
              onChange={(e) => onChange({ assignmentTime: e.target.value })}
              className="w-full font-mono-num text-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
              placeholder="08:47"
            />
          </div>
          )}

          {/* مشكلة البلاغ */}
          {formModel.isCoreVisible('مشكلة البلاغ') && (
          <div ref={reportIssueContainerRef} className="relative">
            <label
              htmlFor="field-report-issue"
              dir={isRtl ? 'rtl' : 'ltr'}
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              <span>{`${colLabel('مشكلة البلاغ', 'Report Issue')} (${isEn ? 'Editable' : 'قابل للكتابة'})`}</span>
            </label>
            <SuggestionInput
              id="field-report-issue"
              testId="field-report-issue-input"
              listboxTestId="report-issue-suggestions"
              dir="auto"
              suggestions={knownReportIssues}
              value={draft.reportIssue}
              onValueChange={(v) => onChange({ reportIssue: v })}
              onFocus={(e) => scrollFieldIntoVisualViewport(e.currentTarget)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
              placeholder={
                columnTitles?.['مشكلة البلاغ'] && columnTitles['مشكلة البلاغ'] !== 'مشكلة البلاغ'
                  ? (isEn ? `Enter ${columnTitles['مشكلة البلاغ']} (or leave blank)` : `أدخل ${columnTitles['مشكلة البلاغ']} (أو اتركه فارغاً)`)
                  : (isEn ? 'Enter report issue (or leave blank)' : 'اكتب مشكلة البلاغ (أو اتركه فارغاً)')
              }
            />
          </div>
          )}

          {/* مشكلة الإسناد */}
          {formModel.isCoreVisible('مشكلة الإسناد') && (
          <div className="lg:col-span-2 relative">
            {(() => {
              const effectiveThreshold = Math.min(
                15,
                alertSettings.maxDelayMinutesThreshold > 0
                  ? alertSettings.maxDelayMinutesThreshold
                  : 15
              );
              const isOverThreshold =
                liveMinutes !== null && liveMinutes > effectiveThreshold;
              const missingReason =
                isOverThreshold && !draft.assignmentIssue.trim();
              const assignIssueTitle = colLabel('مشكلة الإسناد', 'Assignment Issue');
              return (
                <>
                  <label
                    htmlFor="field-assign-issue"
                    className={`block text-xs font-semibold mb-1.5 ${
                      missingReason
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {isOverThreshold
                      ? (isEn
                          ? `Why did it exceed ${effectiveThreshold} min? (${assignIssueTitle}) *`
                          : `لماذا تجاوز ${effectiveThreshold} دقيقة؟ (${assignIssueTitle}) *`)
                      : (isEn
                          ? `${assignIssueTitle} (Editable — optional under ${effectiveThreshold}m)`
                          : `${assignIssueTitle} (قابل للكتابة — اختياري حتى ${effectiveThreshold} د)`)}
                  </label>
                  <div ref={assignIssueContainerRef} className="relative">
                    <SuggestionInput
                      id="field-assign-issue"
                      testId="field-assign-issue-input"
                      listboxTestId="assign-issue-suggestions"
                      dir="auto"
                      suggestions={knownAssignmentIssues}
                      value={draft.assignmentIssue}
                      onValueChange={(v) => onChange({ assignmentIssue: v })}
                      onFocus={(e) => scrollFieldIntoVisualViewport(e.currentTarget)}
                      className={`w-full rounded-lg border px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 ${
                        missingReason
                          ? 'border-amber-400 dark:border-amber-500 bg-amber-50/40 dark:bg-amber-950/20 focus:border-amber-600 focus:ring-amber-500/20'
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20'
                      }`}
                      placeholder={
                        isOverThreshold
                          ? (isEn
                              ? `Required: Enter reason for exceeding ${effectiveThreshold} min...`
                              : `إلزامي: اكتب مبرر تجاوز ${effectiveThreshold} دقيقة...`)
                          : (isEn
                              ? `Enter ${assignIssueTitle} (optional within limit)`
                              : `اكتب ${assignIssueTitle} (اختياري ضمن الحد)`)
                      }
                    />
                  </div>
                  {missingReason && (
                    <p
                      data-testid="assign-issue-required-hint"
                      className="mt-1 text-[11px] font-semibold text-red-700 dark:text-red-400"
                    >
                      {isEn
                        ? `Required: Delay (${liveMinutes} min) exceeded ${effectiveThreshold} min — please state a reason before saving.`
                        : `إلزامي: مدة الإسناد (${liveMinutes} دقيقة) تجاوزت ${effectiveThreshold} دقيقة — يجب كتابة المبرر قبل الحفظ.`}
                    </p>
                  )}
                  {isOverThreshold && knownAssignmentIssues.length > 0 && (
                    <div
                      data-testid="form-delay-reason-chips"
                      className="mt-1.5 flex flex-wrap items-center gap-1"
                    >
                      <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 ml-1">
                        {isEn ? 'Recent:' : 'مكتوبة سابقاً:'}
                      </span>
                      {knownAssignmentIssues.map((item) => (
                        <button
                          key={item}
                          type="button"
                          onClick={() => onChange({ assignmentIssue: item })}
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                            draft.assignmentIssue.trim() === item
                              ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white dark:border-sky-400 dark:bg-sky-600'
                              : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                          }`}
                        >
                          {item}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
          )}
        </div>
        </>
        )}

        {/* Custom Columns Inputs */}
        {extraVisibleCustomColumns.length > 0 && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
              {isEn ? 'Additional Custom Fields:' : 'الحقول الإضافية المخصصة:'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {extraVisibleCustomColumns.map((col) => {
                const title =
                  (columnTitles && columnTitles[col.id]) ||
                  (columnTitles && columnTitles[col.name]) ||
                  col.name;
                const val =
                  draft.customValues?.[col.id] ??
                  draft.customValues?.[col.name] ??
                  '';
                const colType = normalizeCustomColumnType(col.type);
                const updateCustomVal = (nextVal: string) => {
                  const nextCustom = {
                    ...(draft.customValues || {}),
                    [col.id]: nextVal,
                  };
                  onChange({ customValues: nextCustom });
                };

                if (colType === 'image') {
                  return (
                    <div
                      key={col.id}
                      data-testid={`custom-field-image-${col.id}`}
                      className="sm:col-span-2 lg:col-span-2"
                    >
                      <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        {title} ({isEn ? 'Image' : 'صورة'})
                      </span>
                      <div className="flex items-center gap-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 p-2.5">
                        <div className="w-16 h-12 rounded-md bg-slate-200 dark:bg-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                          {val && val.startsWith('data:image/') ? (
                            <img
                              src={val}
                              alt={`${title}`}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-[10px] text-slate-500 dark:text-slate-400">
                              {isEn ? 'None' : 'لا توجد'}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <input
                              id={`field-custom-${col.id}`}
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                const dataUrl = await fileToResizedDataUrl(file);
                                updateCustomVal(dataUrl);
                              }}
                            />
                            <label
                              htmlFor={`field-custom-${col.id}`}
                              className="cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                            >
                              <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                              {isEn ? `Attach ${title}` : `إرفاق ${title}`}
                            </label>
                            {val && (
                              <button
                                type="button"
                                aria-label={isEn ? `Remove ${title}` : `إزالة ${title}`}
                                onClick={() => updateCustomVal('')}
                                className="p-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-1">
                            {val ? (isEn ? 'Image attached successfully' : 'تم إرفاق الصورة بنجاح') : (isEn ? 'No image selected' : 'لم يتم اختيار صورة')}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                }

                if (colType === 'date') {
                  return (
                    <div key={col.id} data-testid={`custom-field-date-${col.id}`}>
                      <label
                        htmlFor={`field-custom-${col.id}`}
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        {title} ({isEn ? 'Date DD-MM-YYYY' : 'تاريخ DD-MM-YYYY'})
                      </label>
                      <CalendarDatePicker
                        id={`field-custom-${col.id}`}
                        label={title}
                        value={val}
                        onChange={(nextDate) => updateCustomVal(nextDate)}
                        showTodayButton
                      />
                    </div>
                  );
                }

                if (colType === 'time') {
                  return (
                    <div key={col.id} data-testid={`custom-field-time-${col.id}`}>
                      <label
                        htmlFor={`field-custom-${col.id}`}
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        {title} ({isEn ? 'Time HH:MM' : 'وقت HH:MM'})
                      </label>
                      <input
                        id={`field-custom-${col.id}`}
                        type="text"
                        dir="ltr"
                        maxLength={5}
                        value={val}
                        onChange={(e) => updateCustomVal(e.target.value)}
                        className="w-full font-mono-num text-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
                        placeholder="HH:MM"
                      />
                    </div>
                  );
                }

                if (colType === 'number') {
                  return (
                    <div key={col.id} data-testid={`custom-field-number-${col.id}`}>
                      <label
                        htmlFor={`field-custom-${col.id}`}
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        {title} ({isEn ? 'Number' : 'رقم'})
                      </label>
                      <SuggestionInput
                        id={`field-custom-${col.id}`}
                        suggestions={customColumnSuggestions(col)}
                        type="number"
                        dir="ltr"
                        inputMode="decimal"
                        value={val}
                        onValueChange={(v) => updateCustomVal(v)}
                        className="w-full font-mono-num text-left rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
                        placeholder="0"
                      />
                    </div>
                  );
                }

                return (
                  <div key={col.id} data-testid={`custom-field-text-${col.id}`}>
                    <label
                      htmlFor={`field-custom-${col.id}`}
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      {title}
                    </label>
                    <SuggestionInput
                      id={`field-custom-${col.id}`}
                      dir="auto"
                      suggestions={customColumnSuggestions(col)}
                      value={val}
                      onValueChange={(v) => updateCustomVal(v)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
                      placeholder={isEn ? `Enter ${title}...` : `أدخل ${title}...`}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Attachments & Actions */}
        <div
          className={`grid grid-cols-1 ${
            formModel.mode === 'flowmeter' ? '' : 'lg:grid-cols-3'
          } gap-4 pt-2 border-t border-slate-200/70 dark:border-white/10 items-stretch`}
        >
          {/* صورة قبل (مخفية هنا في وضع الفولوميتر لأنها مدمجة بالخطوة 3 أعلاه) */}
          {formModel.showBeforePhoto && formModel.mode !== 'flowmeter' && (
          <div className="flex items-center gap-3 rounded-xl border border-dashed border-slate-300/80 dark:border-white/15 glass-subtle p-3">
            <div className="w-16 h-12 rounded-md bg-slate-200 dark:bg-slate-700 overflow-hidden flex items-center justify-center shrink-0">
              {draft.beforeImageDataUrl ? (
                <img
                  src={draft.beforeImageDataUrl}
                  alt={colLabel('صورة قبل', 'Before Photo')}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-[10px] text-slate-500 dark:text-slate-400">
                  {isEn ? 'None' : 'لا توجد'}
                </span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <input
                  ref={beforeInputRef}
                  data-testid="before-photo-input"
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    await handleImagePick('before', file);
                  }}
                />
                <button
                  type="button"
                  onClick={() => beforeInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                  {isEn
                    ? `Attach ${colLabel('صورة قبل', 'Before Photo')}`
                    : `إرفاق ${colLabel('صورة قبل', 'Before Photo')}`}
                </button>
                {draft.beforeImageDataUrl && (
                  <button
                    type="button"
                    aria-label={isEn ? 'Remove photo' : 'إزالة الصورة'}
                    onClick={() =>
                      onChange({
                        beforeImageDataUrl: '',
                        beforeImageName: '',
                      })
                    }
                    className="p-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-1">
                {draft.beforeImageName || (isEn ? 'No photo selected' : 'لم يتم اختيار صورة')}
              </p>
            </div>
          </div>
          )}

          {/* صورة بعد */}
          {formModel.showAfterPhoto && (
          <div className="flex items-center gap-3 rounded-xl border border-dashed border-slate-300/80 dark:border-white/15 glass-subtle p-3">
            <div className="w-16 h-12 rounded-md bg-slate-200 dark:bg-slate-700 overflow-hidden flex items-center justify-center shrink-0">
              {draft.afterImageDataUrl ? (
                <img
                  src={draft.afterImageDataUrl}
                  alt={colLabel('صورة بعد', 'After Photo')}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-[10px] text-slate-500 dark:text-slate-400">
                  {isEn ? 'None' : 'لا توجد'}
                </span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <input
                  ref={afterInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) =>
                    handleImagePick('after', e.target.files?.[0])
                  }
                />
                <button
                  type="button"
                  onClick={() => afterInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-white/85 dark:bg-slate-800/85 border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                  {isEn ? `Attach ${colLabel('صورة بعد', 'After Photo')}` : `إرفاق ${colLabel('صورة بعد', 'After Photo')}`}
                </button>
                {draft.afterImageDataUrl && (
                  <button
                    type="button"
                    aria-label={isEn ? `Remove ${colLabel('صورة بعد', 'After Photo')}` : `إزالة ${colLabel('صورة بعد', 'After Photo')}`}
                    onClick={() =>
                      onChange({ afterImageDataUrl: '', afterImageName: '' })
                    }
                    className="p-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-1">
                {draft.afterImageName || (isEn ? 'No photo selected' : 'لم يتم اختيار صورة')}
              </p>
            </div>
          </div>
          )}

          {/* أزرار الحفظ */}
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onReset}
              className="flex-1 sm:flex-none min-h-[42px] whitespace-nowrap rounded-xl border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-800/80 px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              {isEn ? 'Clear Fields' : 'إفراغ الحقول'}
            </button>
            <button
              type="submit"
              disabled={Boolean(duplicateWorkOrderRecord)}
              title={
                duplicateWorkOrderRecord
                  ? (isEn
                      ? 'Work Order already registered — open existing report to view or edit'
                      : 'رقم أمر العمل مسجل مسبقاً — افتح الطلب المسجل للعرض أو التعديل')
                  : undefined
              }
              className="accent-btn flex-1 sm:flex-none min-h-[42px] whitespace-nowrap rounded-xl px-5 py-2 text-sm font-bold text-white disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm cursor-pointer"
            >
              {(() => {
                const labels = resolveTemplateLabels(
                  formModel.mode === 'flowmeter'
                    ? 'flowmeter'
                    : formModel.mode === 'custom_template'
                      ? 'custom'
                      : 'reports',
                  isEn
                );
                return editingId ? labels.saveEdit : labels.saveNew;
              })()}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
};
