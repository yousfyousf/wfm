import { SupportedLanguage } from './i18n';

export const PROGRAM_NAME_STORAGE_KEY = 'balaghat_custom_program_name_v2';
export const COLUMN_TITLES_STORAGE_KEY = 'balaghat_custom_column_titles_v2';
export const PROGRAM_PROFILE_EVENT = 'balaghat:program-profile-change';

export const DEFAULT_PROGRAM_NAME_AR = 'نظام متابعة البلاغات';
export const DEFAULT_PROGRAM_NAME_EN = 'Work Order Reports System';

const memoryStore = new Map<string, string>();

export interface DomainPreset {
  id: 'complaints' | 'pumping' | 'levels' | 'custom';
  nameAr: string;
  nameEn: string;
  programNameAr: string;
  programNameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  columnTitlesAr: Record<string, string>;
  columnTitlesEn: Record<string, string>;
}

export const DOMAIN_PRESETS: DomainPreset[] = [
  {
    id: 'complaints',
    nameAr: 'متابعة البلاغات الميدانية (الافتراضي)',
    nameEn: 'Field Reports (Default)',
    programNameAr: 'نظام متابعة البلاغات',
    programNameEn: 'Work Order Reports System',
    descriptionAr: 'متابعة بلاغات الصيانة الميدانية، أوامر العمل، وسرعة الإسناد للمقاولين.',
    descriptionEn: 'Tracking maintenance reports, work orders, and contractor velocity.',
    columnTitlesAr: {
      'المقاول': 'المقاول المعني',
      'نوع البلاغ': 'نوع البلاغ',
      'الموقع': 'الموقع / العنوان',
      'أمر العمل \\ العملية': 'أمر العمل \\ العملية',
      'مشكلة البلاغ': 'مشكلة البلاغ',
      'مشكلة الإسناد': 'سبب تأخير الإسناد',
    },
    columnTitlesEn: {
      'المقاول': 'Contractor',
      'نوع البلاغ': 'Report Type',
      'الموقع': 'Location',
      'أمر العمل \\ العملية': 'Work Order #',
      'مشكلة البلاغ': 'Issue Details',
      'مشكلة الإسناد': 'Delay Reason',
    },
  },
  {
    id: 'pumping',
    nameAr: 'مراقبة كميات الضخ وتشغيل الآبار',
    nameEn: 'Pumping & Well Volumes',
    programNameAr: 'نظام مراقبة كميات الضخ والتشغيل',
    programNameEn: 'Pumping & Water Operations System',
    descriptionAr: 'تسجيل ومتابعة كميات ضخ المياه، ساعات التشغيل، وقراءات العدادات اليومية.',
    descriptionEn: 'Monitoring water pumping volumes, operating hours, and meter readings.',
    columnTitlesAr: {
      'المقاول': 'المحطة / فريق التشغيل',
      'نوع البلاغ': 'نوع الضخ / المصدر',
      'الموقع': 'موقع المحطة / البئر',
      'أمر العمل \\ العملية': 'رقم العداد / دورة الضخ',
      'مشكلة البلاغ': 'كمية الضخ الإجمالية (م³)',
      'مشكلة الإسناد': 'ملاحظات الضخ وحالة التشغيل',
    },
    columnTitlesEn: {
      'المقاول': 'Station / Operating Team',
      'نوع البلاغ': 'Pumping Source',
      'الموقع': 'Well / Station Site',
      'أمر العمل \\ العملية': 'Meter / Cycle ID',
      'مشكلة البلاغ': 'Pumping Volume (m³)',
      'مشكلة الإسناد': 'Operational Notes',
    },
  },
  {
    id: 'levels',
    nameAr: 'مراقبة المناسيب والليفل (الخزانات والشبكات)',
    nameEn: 'Tank & Water Levels Monitoring',
    programNameAr: 'نظام مراقبة المناسيب والليفل',
    programNameEn: 'Reservoir & Level Monitoring System',
    descriptionAr: 'متابعة مناسيب الخزانات الأرضية والعلوية، سعات الامتلاء، وحالات الفائض.',
    descriptionEn: 'Tracking water levels in ground & elevated reservoirs, capacity, and overflow.',
    columnTitlesAr: {
      'المقاول': 'المنشأة / الخزان المستهدف',
      'نوع البلاغ': 'نوع الخزان / المنسوب',
      'الموقع': 'موقع الخزان / الشبكة',
      'أمر العمل \\ العملية': 'رقم الخزان / الحساس',
      'مشكلة البلاغ': 'منسوب المياه الحالي (متر / %)',
      'مشكلة الإسناد': 'ملاحظات المنسوب والمحابس',
    },
    columnTitlesEn: {
      'المقاول': 'Target Reservoir / Facility',
      'نوع البلاغ': 'Level / Tank Type',
      'الموقع': 'Network / Reservoir Site',
      'أمر العمل \\ العملية': 'Sensor / Tank ID',
      'مشكلة البلاغ': 'Current Water Level (m / %)',
      'مشكلة الإسناد': 'Level & Valve Notes',
    },
  },
];

export function getStoredProgramName(lang: SupportedLanguage = 'ar'): string {
  const defaultName = lang === 'en' ? DEFAULT_PROGRAM_NAME_EN : DEFAULT_PROGRAM_NAME_AR;
  if (typeof window === 'undefined') {
    return memoryStore.get(PROGRAM_NAME_STORAGE_KEY) || defaultName;
  }
  try {
    const raw = localStorage.getItem(PROGRAM_NAME_STORAGE_KEY);
    if (raw && raw.trim()) return raw.trim().slice(0, 70);
  } catch {
    // ignore
  }
  return memoryStore.get(PROGRAM_NAME_STORAGE_KEY) || defaultName;
}

export function setStoredProgramName(name: string): void {
  const clean = (name || '').trim().slice(0, 70);
  if (!clean) return;
  memoryStore.set(PROGRAM_NAME_STORAGE_KEY, clean);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(PROGRAM_NAME_STORAGE_KEY, clean);
      window.dispatchEvent(
        new CustomEvent(PROGRAM_PROFILE_EVENT, { detail: { programName: clean } })
      );
    } catch {
      // ignore
    }
  }
}

export function resetStoredProgramName(lang: SupportedLanguage = 'ar'): void {
  const defaultName = lang === 'en' ? DEFAULT_PROGRAM_NAME_EN : DEFAULT_PROGRAM_NAME_AR;
  memoryStore.delete(PROGRAM_NAME_STORAGE_KEY);
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem(PROGRAM_NAME_STORAGE_KEY);
      window.dispatchEvent(
        new CustomEvent(PROGRAM_PROFILE_EVENT, { detail: { programName: defaultName } })
      );
    } catch {
      // ignore
    }
  }
}

export function getStoredColumnTitles(): Record<string, string> {
  if (typeof window === 'undefined') {
    try {
      const raw = memoryStore.get(COLUMN_TITLES_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }
  try {
    const raw = localStorage.getItem(COLUMN_TITLES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  try {
    const raw = memoryStore.get(COLUMN_TITLES_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function setStoredColumnTitles(titles: Record<string, string>): void {
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(titles || {})) {
    if (k && typeof v === 'string') {
      const t = v.trim().slice(0, 50);
      if (t) clean[k] = t;
    }
  }
  const json = JSON.stringify(clean);
  memoryStore.set(COLUMN_TITLES_STORAGE_KEY, json);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(COLUMN_TITLES_STORAGE_KEY, json);
      window.dispatchEvent(
        new CustomEvent(PROGRAM_PROFILE_EVENT, { detail: { columnTitles: clean } })
      );
    } catch {
      // ignore
    }
  }
}

export function resetStoredColumnTitles(): void {
  memoryStore.delete(COLUMN_TITLES_STORAGE_KEY);
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem(COLUMN_TITLES_STORAGE_KEY);
      window.dispatchEvent(
        new CustomEvent(PROGRAM_PROFILE_EVENT, { detail: { columnTitles: {} } })
      );
    } catch {
      // ignore
    }
  }
}

export function applyDomainPreset(
  presetId: 'complaints' | 'pumping' | 'levels',
  lang: SupportedLanguage = 'ar'
): { programName: string; columnTitles: Record<string, string> } {
  const preset = DOMAIN_PRESETS.find((p) => p.id === presetId) || DOMAIN_PRESETS[0];
  const programName = lang === 'en' ? preset.programNameEn : preset.programNameAr;
  const columnTitles = lang === 'en' ? preset.columnTitlesEn : preset.columnTitlesAr;

  setStoredProgramName(programName);
  setStoredColumnTitles(columnTitles);

  return { programName, columnTitles };
}

export const FIXED_SYSTEM_BRAND_AR = 'نظام المتابعة';
export const FIXED_SYSTEM_BRAND_EN = 'Follow-Up System';

export function getFixedSystemBrandTitle(lang: SupportedLanguage = 'ar'): string {
  return lang === 'en' ? FIXED_SYSTEM_BRAND_EN : FIXED_SYSTEM_BRAND_AR;
}

export interface AppliedTemplateTabItem<TTemplate = Record<string, unknown>> {
  id: string;
  name: string;
  template: TTemplate;
}

export function upsertAppliedTemplateTab<
  TTemplate extends { id?: string; name?: string; programName?: string }
>(
  prev: Array<AppliedTemplateTabItem<TTemplate>>,
  tpl: TTemplate
): {
  tabs: Array<AppliedTemplateTabItem<TTemplate>>;
  targetTabId: string;
} {
  const displayName = (tpl.name || tpl.programName || 'قالب مخصص').trim();
  const existing = prev.find(
    (item) =>
      (tpl.id && item.template?.id === tpl.id) ||
      item.name.trim() === displayName
  );
  if (existing) {
    return {
      tabs: prev.map((item) =>
        item.id === existing.id
          ? { ...item, name: displayName, template: tpl }
          : item
      ),
      targetTabId: existing.id,
    };
  }
  const safeSuffix =
    (tpl.id || displayName)
      .replace(/[^\p{L}\p{N}_-]+/gu, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || String(Date.now());
  const targetTabId = `tpl_${safeSuffix}`;
  return {
    tabs: [
      ...prev,
      {
        id: targetTabId,
        name: displayName,
        template: tpl,
      },
    ],
    targetTabId,
  };
}


/** Pinned (primary) template first, otherwise keep the user's own order. */
export function orderTemplateTabs<T extends { id: string }>(tabs: T[], pinnedId: string | null): T[] {
  if (!pinnedId) return tabs;
  const pinned = tabs.find((t) => t.id === pinnedId);
  if (!pinned) return tabs;
  return [pinned, ...tabs.filter((t) => t.id !== pinnedId)];
}

/** Move one template tab left (-1) or right (+1) inside the given order. */
export function moveTemplateTab<T extends { id: string }>(tabs: T[], id: string, dir: -1 | 1): T[] {
  const i = tabs.findIndex((t) => t.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= tabs.length) return tabs;
  const next = tabs.slice();
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** The default reports board may only be hidden while another tab can take its place. */
export function canHideWorkspaceTab(templateTabCount: number): boolean {
  return templateTabCount > 0;
}
