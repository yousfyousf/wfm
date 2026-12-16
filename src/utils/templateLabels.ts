/**
 * تسميات كل قالب خاصة به — مصدر واحد لمصطلحات الواجهة حتى لا تتسرب
 * مصطلحات البلاغات (تسريب/نوع البلاغ/مقاول/إسناد) إلى قالب القراءة،
 * ولا مصطلحات القراءة (منطقة/قراءة قبل/بعد/كمية) إلى غير محلها.
 */

export type TemplateKind = 'reports' | 'flowmeter' | 'custom';

export interface TemplateLabels {
  kind: TemplateKind;
  /** مفرد: بلاغ / قراءة / سجل */
  noun: string;
  /** جمع: بلاغات / قراءات / سجلات */
  nounPlural: string;
  tableTitle: string;
  saveNew: string;
  saveEdit: string;
  newEntry: string;
  csvFilenameBase: string;
  selectedCount: (n: number) => string;
  deleteSelected: (n: number) => string;
  deleteSelectedConfirm: (n: number) => string;
  deleteOneConfirm: string;
  exportedSelectedCsv: (n: number) => string;
  emptyTitle: string;
  emptyHint: string;
  noMatchTitle: (scope: string) => string;
  selectAllAria: string;
  selectOneAria: (id: string) => string;
  editAria: (id: string) => string;
  deleteAria: (id: string) => string;
  exportOneAria: (id: string) => string;
  beforePhotoAlt: (id: string) => string;
  afterPhotoAlt: (id: string) => string;
  sortAria: string;
  quickFiltersAria: string;
  searchPlaceholder: string;
}

export function resolveTemplateLabels(kind: TemplateKind, isEn = false): TemplateLabels {
  if (kind === 'flowmeter') {
    return isEn
      ? {
          kind,
          noun: 'reading',
          nounPlural: 'readings',
          tableTitle: 'Registered Flowmeter Readings Table',
          saveNew: 'Save Reading',
          saveEdit: 'Update Reading',
          newEntry: 'Register New Reading',
          csvFilenameBase: 'selected_readings',
          selectedCount: (n) => `${n} readings selected`,
          deleteSelected: (n) => `Delete Selected Readings (${n})`,
          deleteSelectedConfirm: (n) =>
            `Are you sure you want to permanently delete ${n} selected readings?`,
          deleteOneConfirm: 'Delete this reading?',
          exportedSelectedCsv: (n) => `Exported ${n} selected readings to CSV.`,
          emptyTitle: 'No readings registered yet',
          emptyHint:
            'Start by importing an Excel file or registering a new reading (area, before/after, quantity).',
          noMatchTitle: (scope) => `No matching readings found ${scope}`,
          selectAllAria: 'Select all displayed readings',
          selectOneAria: (id) => `Select reading ${id}`,
          editAria: (id) => `Edit reading ${id}`,
          deleteAria: (id) => `Delete reading ${id}`,
          exportOneAria: (id) => `Export reading ${id} to Excel`,
          beforePhotoAlt: (id) => `Reading photo ${id}`,
          afterPhotoAlt: (id) => `Reading photo ${id}`,
          sortAria: 'Sort readings',
          quickFiltersAria: 'Quick filters for readings',
          searchPlaceholder: 'Search by area or date…',
        }
      : {
          kind,
          noun: 'قراءة',
          nounPlural: 'قراءات',
          tableTitle: 'جدول قراءات الفلوميتر المسجلة',
          saveNew: 'حفظ القراءة',
          saveEdit: 'تحديث القراءة',
          newEntry: 'تسجيل قراءة جديدة',
          csvFilenameBase: 'قراءات_محددة',
          selectedCount: (n) => `تم تحديد ${n} قراءة`,
          deleteSelected: (n) => `حذف القراءات المحددة (${n})`,
          deleteSelectedConfirm: (n) =>
            `هل أنت متأكد من حذف ${n} قراءة محددة نهائياً من النظام والمزامنة؟`,
          deleteOneConfirm: 'حذف هذه القراءة؟',
          exportedSelectedCsv: (n) => `تم تصدير ${n} قراءة محددة بصيغة CSV.`,
          emptyTitle: 'لا توجد قراءات مسجلة حتى الآن',
          emptyHint:
            'يمكنك استيراد ملف إكسيل (.xlsx) أو البدء بتسجيل قراءة جديدة (منطقة، قراءة قبل/بعد، كمية).',
          noMatchTitle: (scope) => `لا توجد قراءات مطابقة ${scope}`,
          selectAllAria: 'تحديد كل القراءات المعروضة',
          selectOneAria: (id) => `تحديد قراءة ${id}`,
          editAria: (id) => `تعديل قراءة ${id}`,
          deleteAria: (id) => `حذف قراءة ${id}`,
          exportOneAria: (id) => `تصدير قراءة ${id} إلى Excel`,
          beforePhotoAlt: (id) => `صورة قراءة ${id}`,
          afterPhotoAlt: (id) => `صورة قراءة ${id}`,
          sortAria: 'ترتيب القراءات',
          quickFiltersAria: 'تصفية سريعة للقراءات',
          searchPlaceholder: 'بحث بالمنطقة أو التاريخ…',
        };
  }

  if (kind === 'custom') {
    return isEn
      ? {
          kind,
          noun: 'record',
          nounPlural: 'records',
          tableTitle: 'Registered Template Records Table',
          saveNew: 'Save Record',
          saveEdit: 'Update Record',
          newEntry: 'Register New Record',
          csvFilenameBase: 'selected_records',
          selectedCount: (n) => `${n} records selected`,
          deleteSelected: (n) => `Delete Selected Records (${n})`,
          deleteSelectedConfirm: (n) =>
            `Are you sure you want to permanently delete ${n} selected records?`,
          deleteOneConfirm: 'Delete this record?',
          exportedSelectedCsv: (n) => `Exported ${n} selected records to CSV.`,
          emptyTitle: 'No records registered yet',
          emptyHint: 'Start by importing an Excel file or registering a new record.',
          noMatchTitle: (scope) => `No matching records found ${scope}`,
          selectAllAria: 'Select all displayed records',
          selectOneAria: (id) => `Select record ${id}`,
          editAria: (id) => `Edit record ${id}`,
          deleteAria: (id) => `Delete record ${id}`,
          exportOneAria: (id) => `Export record ${id} to Excel`,
          beforePhotoAlt: (id) => `Photo ${id}`,
          afterPhotoAlt: (id) => `Photo ${id}`,
          sortAria: 'Sort records',
          quickFiltersAria: 'Quick filters for records',
          searchPlaceholder: 'Search records…',
        }
      : {
          kind,
          noun: 'سجل',
          nounPlural: 'سجلات',
          tableTitle: 'جدول سجلات القالب المسجلة',
          saveNew: 'حفظ السجل',
          saveEdit: 'تحديث السجل',
          newEntry: 'تسجيل سجل جديد',
          csvFilenameBase: 'سجلات_محددة',
          selectedCount: (n) => `تم تحديد ${n} سجل`,
          deleteSelected: (n) => `حذف السجلات المحددة (${n})`,
          deleteSelectedConfirm: (n) =>
            `هل أنت متأكد من حذف ${n} سجلاً محدداً نهائياً من النظام والمزامنة؟`,
          deleteOneConfirm: 'حذف هذا السجل؟',
          exportedSelectedCsv: (n) => `تم تصدير ${n} سجل محدد بصيغة CSV.`,
          emptyTitle: 'لا توجد سجلات مسجلة حتى الآن',
          emptyHint: 'يمكنك استيراد ملف إكسيل (.xlsx) أو البدء بتسجيل سجل جديد من النموذج.',
          noMatchTitle: (scope) => `لا توجد سجلات مطابقة ${scope}`,
          selectAllAria: 'تحديد كل السجلات المعروضة',
          selectOneAria: (id) => `تحديد سجل ${id}`,
          editAria: (id) => `تعديل سجل ${id}`,
          deleteAria: (id) => `حذف سجل ${id}`,
          exportOneAria: (id) => `تصدير سجل ${id} إلى Excel`,
          beforePhotoAlt: (id) => `صورة ${id}`,
          afterPhotoAlt: (id) => `صورة ${id}`,
          sortAria: 'ترتيب السجلات',
          quickFiltersAria: 'تصفية سريعة للسجلات',
          searchPlaceholder: 'بحث في السجلات…',
        };
  }

  return isEn
    ? {
        kind,
        noun: 'report',
        nounPlural: 'reports',
        tableTitle: 'Registered Reports Preview Table',
        saveNew: 'Save Report',
        saveEdit: 'Update Report',
        newEntry: 'Register New Report',
        csvFilenameBase: 'selected_reports',
        selectedCount: (n) => `${n} selected`,
        deleteSelected: (n) => `Delete Selected (${n})`,
        deleteSelectedConfirm: (n) =>
          `Are you sure you want to delete ${n} selected reports from local storage?`,
        deleteOneConfirm: 'Delete this report?',
        exportedSelectedCsv: (n) => `Exported ${n} selected reports to CSV.`,
        emptyTitle: 'No reports registered yet',
        emptyHint: 'Start by importing Excel or registering a new report.',
        noMatchTitle: (scope) => `No matching reports found ${scope}`,
        selectAllAria: 'Select all displayed reports',
        selectOneAria: (id) => `Select report ${id}`,
        editAria: (id) => `Edit ${id}`,
        deleteAria: (id) => `Delete ${id}`,
        exportOneAria: (id) => `Export ${id} to Excel`,
        beforePhotoAlt: (id) => `Before ${id}`,
        afterPhotoAlt: (id) => `After ${id}`,
        sortAria: 'Sort reports',
        quickFiltersAria: 'Quick filters',
        searchPlaceholder: 'Search reports…',
      }
    : {
        kind,
        noun: 'بلاغ',
        nounPlural: 'بلاغات',
        tableTitle: 'جدول معاينة البلاغات المسجلة',
        saveNew: 'حفظ البلاغ',
        saveEdit: 'تحديث البلاغ',
        newEntry: 'تسجيل بلاغ جديد',
        csvFilenameBase: 'بلاغات_محددة',
        selectedCount: (n) => `تم تحديد ${n} بلاغ`,
        deleteSelected: (n) => `حذف المحدد (${n})`,
        deleteSelectedConfirm: (n) =>
          `هل أنت متأكد من حذف ${n} بلاغاً محدداً نهائياً من النظام والمزامنة؟`,
        deleteOneConfirm: 'حذف هذا البلاغ؟',
        exportedSelectedCsv: (n) => `تم تصدير ${n} بلاغات محددة بصيغة CSV.`,
        emptyTitle: 'لا توجد بلاغات مسجلة حتى الآن',
        emptyHint:
          'يمكنك استيراد ملف إكسيل (.xlsx) أو البدء بإضافة بلاغ جديد من النموذج.',
        noMatchTitle: (scope) => `لا توجد بلاغات مطابقة ${scope}`,
        selectAllAria: 'تحديد كل البلاغات المعروضة',
        selectOneAria: (id) => `تحديد البلاغ ${id}`,
        editAria: (id) => `تعديل البلاغ ${id}`,
        deleteAria: (id) => `حذف البلاغ ${id}`,
        exportOneAria: (id) => `تصدير البلاغ ${id} إلى Excel`,
        beforePhotoAlt: (id) => `صورة قبل للبلاغ ${id}`,
        afterPhotoAlt: (id) => `صورة بعد للبلاغ ${id}`,
        sortAria: 'ترتيب البلاغات',
        quickFiltersAria: 'تصفية سريعة للبلاغات',
        searchPlaceholder: 'بحث في البلاغات…',
      };
}

/** مصطلحات محظورة التسرب إلى كل قالب (للفحص والاختبارات). */
export const TEMPLATE_BANNED_TERMS: Record<TemplateKind, string[]> = {
  flowmeter: [
    'بلاغ',
    'تسريب',
    'تسرب',
    'مقاول',
    'إسناد',
    'اسناد',
    'أمر العمل',
    'واتساب',
    'report type',
    'contractor',
    'assignment',
  ],
  reports: ['قراءة قبل', 'قراءة بعد', 'صورة قراءة', 'مؤشرات منطقة', 'فلوميتر'],
  custom: ['بلاغ', 'تسريب', 'تسرب', 'فلوميتر', 'قراءة قبل', 'قراءة بعد'],
};

export function findTemplateLabelLeaks(texts: string[], kind: TemplateKind): string[] {
  const banned = TEMPLATE_BANNED_TERMS[kind];
  const leaks: string[] = [];
  for (const text of texts) {
    const lower = (text || '').toLowerCase();
    for (const term of banned) {
      if (lower.includes(term.toLowerCase())) leaks.push(`${term} ← ${text}`);
    }
  }
  return leaks;
}

/** كل نصوص التسميات لقالب ما (للفحص الشامل في الاختبارات). */
export function allTemplateLabelTexts(kind: TemplateKind, isEn = false): string[] {
  const l = resolveTemplateLabels(kind, isEn);
  return [
    l.noun,
    l.nounPlural,
    l.tableTitle,
    l.saveNew,
    l.saveEdit,
    l.newEntry,
    l.csvFilenameBase,
    l.selectedCount(3),
    l.deleteSelected(3),
    l.deleteSelectedConfirm(3),
    l.deleteOneConfirm,
    l.exportedSelectedCsv(3),
    l.emptyTitle,
    l.emptyHint,
    l.noMatchTitle(''),
    l.selectAllAria,
    l.selectOneAria('x'),
    l.editAria('x'),
    l.deleteAria('x'),
    l.exportOneAria('x'),
    l.beforePhotoAlt('x'),
    l.afterPhotoAlt('x'),
    l.sortAria,
    l.quickFiltersAria,
    l.searchPlaceholder,
  ];
}
