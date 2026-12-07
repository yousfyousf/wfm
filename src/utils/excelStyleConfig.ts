import { sanitizeHexColor } from './appearance';

export type ExcelStylePresetId =
  | 'formal'
  | 'zebra'
  | 'summary_totals'
  | 'clean_minimal';

export interface ExcelTableStyleConfig {
  presetId: ExcelStylePresetId;
  headerColor: string;
  syncHeaderWithTheme: boolean;
  showGridlines: boolean;
  zebraStriping: boolean;
  freezeHeader: boolean;
  autoColumnWidth: boolean;
  includeSummaryRow: boolean;
}

export interface ExcelStylePresetMeta {
  id: ExcelStylePresetId;
  labelAr: string;
  labelEn: string;
  descriptionAr: string;
  descriptionEn: string;
  config: ExcelTableStyleConfig;
}

export const EXCEL_STYLE_STORAGE_KEY = 'balaghat_excel_table_style_v2';

export const DEFAULT_EXCEL_STYLE_CONFIG: ExcelTableStyleConfig = {
  presetId: 'formal',
  headerColor: '#1E3A5F',
  syncHeaderWithTheme: false,
  showGridlines: true,
  zebraStriping: true,
  freezeHeader: true,
  autoColumnWidth: true,
  includeSummaryRow: false,
};

export const EXCEL_STYLE_PRESETS: ExcelStylePresetMeta[] = [
  {
    id: 'formal',
    labelAr: 'جدول رسمي قياسي',
    labelEn: 'Formal Standard Grid',
    descriptionAr: 'ترويسة كحلية رسمية، حدود واضحة لكل الخلايا، وتجميد صف العناوين.',
    descriptionEn: 'Official navy header, crisp cell borders, and frozen header row.',
    config: {
      presetId: 'formal',
      headerColor: '#1E3A5F',
      syncHeaderWithTheme: false,
      showGridlines: true,
      zebraStriping: false,
      freezeHeader: true,
      autoColumnWidth: true,
      includeSummaryRow: false,
    },
  },
  {
    id: 'zebra',
    labelAr: 'صفوف متناوبة (Zebra)',
    labelEn: 'Alternating Zebra Stripes',
    descriptionAr: 'تظليل متناوب للصفوف يسهل تتبع البيانات الطويلة بصرياً.',
    descriptionEn: 'Soft alternating row shading for scanning large datasets easily.',
    config: {
      presetId: 'zebra',
      headerColor: '#0F766E',
      syncHeaderWithTheme: false,
      showGridlines: true,
      zebraStriping: true,
      freezeHeader: true,
      autoColumnWidth: true,
      includeSummaryRow: false,
    },
  },
  {
    id: 'summary_totals',
    labelAr: 'جدول ملخص مع الإجمالي',
    labelEn: 'Summary Table + Totals Row',
    descriptionAr: 'يضيف صفاً ختامياً لإجمالي السجلات ومتوسط دقائق الإسناد في أسفل كل ورقة.',
    descriptionEn: 'Adds a styled footer row showing total count & average delay.',
    config: {
      presetId: 'summary_totals',
      headerColor: '#1D4ED8',
      syncHeaderWithTheme: false,
      showGridlines: true,
      zebraStriping: true,
      freezeHeader: true,
      autoColumnWidth: true,
      includeSummaryRow: true,
    },
  },
  {
    id: 'clean_minimal',
    labelAr: 'تنسيق هادئ ومبسّط',
    labelEn: 'Clean Minimal Table',
    descriptionAr: 'مظهر خفيف بدون خطوط شبكة خارجية مزدحمة وتباعد مريح للطباعة.',
    descriptionEn: 'Light uncluttered styling with subtle dividers and generous widths.',
    config: {
      presetId: 'clean_minimal',
      headerColor: '#334155',
      syncHeaderWithTheme: false,
      showGridlines: false,
      zebraStriping: true,
      freezeHeader: true,
      autoColumnWidth: true,
      includeSummaryRow: false,
    },
  },
];

export function normalizeExcelStyleConfig(
  raw?: Partial<ExcelTableStyleConfig> | null
): ExcelTableStyleConfig {
  const presetCandidate = raw?.presetId;
  const presetId: ExcelStylePresetId =
    presetCandidate === 'formal' ||
    presetCandidate === 'zebra' ||
    presetCandidate === 'summary_totals' ||
    presetCandidate === 'clean_minimal'
      ? presetCandidate
      : DEFAULT_EXCEL_STYLE_CONFIG.presetId;

  return {
    presetId,
    headerColor: sanitizeHexColor(raw?.headerColor, DEFAULT_EXCEL_STYLE_CONFIG.headerColor),
    syncHeaderWithTheme:
      typeof raw?.syncHeaderWithTheme === 'boolean'
        ? raw.syncHeaderWithTheme
        : DEFAULT_EXCEL_STYLE_CONFIG.syncHeaderWithTheme,
    showGridlines:
      typeof raw?.showGridlines === 'boolean'
        ? raw.showGridlines
        : DEFAULT_EXCEL_STYLE_CONFIG.showGridlines,
    zebraStriping:
      typeof raw?.zebraStriping === 'boolean'
        ? raw.zebraStriping
        : DEFAULT_EXCEL_STYLE_CONFIG.zebraStriping,
    freezeHeader:
      typeof raw?.freezeHeader === 'boolean'
        ? raw.freezeHeader
        : DEFAULT_EXCEL_STYLE_CONFIG.freezeHeader,
    autoColumnWidth:
      typeof raw?.autoColumnWidth === 'boolean'
        ? raw.autoColumnWidth
        : DEFAULT_EXCEL_STYLE_CONFIG.autoColumnWidth,
    includeSummaryRow:
      typeof raw?.includeSummaryRow === 'boolean'
        ? raw.includeSummaryRow
        : DEFAULT_EXCEL_STYLE_CONFIG.includeSummaryRow,
  };
}

export function loadExcelStyleConfig(): ExcelTableStyleConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_EXCEL_STYLE_CONFIG };
  try {
    const raw = window.localStorage.getItem(EXCEL_STYLE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ExcelTableStyleConfig>;
      return normalizeExcelStyleConfig(parsed);
    }
  } catch {
    // ignore storage read error
  }
  return { ...DEFAULT_EXCEL_STYLE_CONFIG };
}

export function saveExcelStyleConfig(
  config: Partial<ExcelTableStyleConfig>
): ExcelTableStyleConfig {
  const normalized = normalizeExcelStyleConfig(config);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(EXCEL_STYLE_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore storage write error
    }
  }
  return normalized;
}

export function resetExcelStyleConfig(): ExcelTableStyleConfig {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(EXCEL_STYLE_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  return { ...DEFAULT_EXCEL_STYLE_CONFIG };
}

export function resolveEffectiveExcelHeaderColor(
  config: ExcelTableStyleConfig,
  activeAccentColor?: string
): string {
  if (config.syncHeaderWithTheme && activeAccentColor) {
    return sanitizeHexColor(activeAccentColor, config.headerColor);
  }
  return sanitizeHexColor(config.headerColor, '#1E3A5F');
}


/**
 * Excel formatting is isolated per target: the main reports board ("workspace") keeps using the
 * legacy key, and every template tab gets its own entry, so formats never merge across templates.
 */
export const EXCEL_STYLE_BY_TARGET_KEY = 'balaghat_excel_style_by_target_v1';
export const EXCEL_STYLE_WORKSPACE_TARGET = 'workspace';

function readTargetMap(): Record<string, Partial<ExcelTableStyleConfig>> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(EXCEL_STYLE_BY_TARGET_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeTargetMap(map: Record<string, Partial<ExcelTableStyleConfig>>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(EXCEL_STYLE_BY_TARGET_KEY, JSON.stringify(map));
  } catch {
    // ignore storage write error
  }
}

export function loadExcelStyleConfigFor(targetId: string): ExcelTableStyleConfig {
  if (!targetId || targetId === EXCEL_STYLE_WORKSPACE_TARGET) return loadExcelStyleConfig();
  const entry = readTargetMap()[targetId];
  return entry ? normalizeExcelStyleConfig(entry) : { ...DEFAULT_EXCEL_STYLE_CONFIG };
}

export function saveExcelStyleConfigFor(
  targetId: string,
  config: Partial<ExcelTableStyleConfig>
): ExcelTableStyleConfig {
  if (!targetId || targetId === EXCEL_STYLE_WORKSPACE_TARGET) return saveExcelStyleConfig(config);
  const normalized = normalizeExcelStyleConfig(config);
  const map = readTargetMap();
  map[targetId] = normalized;
  writeTargetMap(map);
  return normalized;
}

export function resetExcelStyleConfigFor(targetId: string): ExcelTableStyleConfig {
  if (!targetId || targetId === EXCEL_STYLE_WORKSPACE_TARGET) return resetExcelStyleConfig();
  const map = readTargetMap();
  delete map[targetId];
  writeTargetMap(map);
  return { ...DEFAULT_EXCEL_STYLE_CONFIG };
}
