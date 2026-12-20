import { sanitizeHexColor } from './appearance';

export type PdfPageOrientation = 'landscape' | 'portrait';
export type PdfPaperSizeId = 'A4' | 'A3' | 'Letter';
export type PdfHeaderTextAlign = 'start' | 'center' | 'end';

export interface PdfExportConfig {
  pageOrientation: PdfPageOrientation;
  paperSize: PdfPaperSizeId;
  marginTopMm: number;
  marginRightMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  headerTitle: string;
  headerSubtitle: string;
  showProgramName: boolean;
  showExportDate: boolean;
  footerText: string;
  headerBorderColor: string;
  headerTextAlign: PdfHeaderTextAlign;
}

export interface PdfMarginPresetMeta {
  id: 'narrow' | 'standard' | 'wide' | 'binding';
  labelAr: string;
  labelEn: string;
  margins: Pick<
    PdfExportConfig,
    'marginTopMm' | 'marginRightMm' | 'marginBottomMm' | 'marginLeftMm'
  >;
}

export const PDF_EXPORT_CONFIG_STORAGE_KEY = 'balaghat_pdf_export_config_v1';
export const PDF_EXPORT_CONFIG_EVENT = 'balaghat:pdf-export-config-changed';
export const PDF_PAGE_STYLE_ELEMENT_ID = 'balaghat-pdf-page-style';

export const PDF_MARGIN_MIN_MM = 0;
export const PDF_MARGIN_MAX_MM = 40;

export const DEFAULT_PDF_EXPORT_CONFIG: PdfExportConfig = {
  pageOrientation: 'landscape',
  paperSize: 'A4',
  marginTopMm: 10,
  marginRightMm: 10,
  marginBottomMm: 10,
  marginLeftMm: 10,
  headerTitle: '',
  headerSubtitle: '',
  showProgramName: true,
  showExportDate: true,
  footerText: '',
  headerBorderColor: '#1E3A5F',
  headerTextAlign: 'start',
};

export const PDF_MARGIN_PRESETS: PdfMarginPresetMeta[] = [
  {
    id: 'narrow',
    labelAr: 'ضيق (6 مم)',
    labelEn: 'Narrow (6 mm)',
    margins: { marginTopMm: 6, marginRightMm: 6, marginBottomMm: 6, marginLeftMm: 6 },
  },
  {
    id: 'standard',
    labelAr: 'قياسي (10 مم)',
    labelEn: 'Standard (10 mm)',
    margins: { marginTopMm: 10, marginRightMm: 10, marginBottomMm: 10, marginLeftMm: 10 },
  },
  {
    id: 'wide',
    labelAr: 'واسع (18 مم)',
    labelEn: 'Wide (18 mm)',
    margins: { marginTopMm: 18, marginRightMm: 18, marginBottomMm: 18, marginLeftMm: 18 },
  },
  {
    id: 'binding',
    labelAr: 'للتجليد',
    labelEn: 'Binding',
    margins: { marginTopMm: 12, marginRightMm: 18, marginBottomMm: 12, marginLeftMm: 10 },
  },
];

export function clampPdfMarginMm(raw: unknown, fallback = 10): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.min(PDF_MARGIN_MAX_MM, Math.max(PDF_MARGIN_MIN_MM, num));
  return Math.round(clamped * 2) / 2;
}

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

export function normalizePdfExportConfig(raw: unknown): PdfExportConfig {
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Partial<Record<keyof PdfExportConfig, unknown>>)
      : {};

  const pageOrientation: PdfPageOrientation =
    obj.pageOrientation === 'portrait' ? 'portrait' : 'landscape';

  const paperSize: PdfPaperSizeId =
    obj.paperSize === 'A3' || obj.paperSize === 'Letter' ? obj.paperSize : 'A4';

  const headerTextAlign: PdfHeaderTextAlign =
    obj.headerTextAlign === 'center' || obj.headerTextAlign === 'end'
      ? obj.headerTextAlign
      : 'start';

  return {
    pageOrientation,
    paperSize,
    marginTopMm: clampPdfMarginMm(obj.marginTopMm, DEFAULT_PDF_EXPORT_CONFIG.marginTopMm),
    marginRightMm: clampPdfMarginMm(obj.marginRightMm, DEFAULT_PDF_EXPORT_CONFIG.marginRightMm),
    marginBottomMm: clampPdfMarginMm(obj.marginBottomMm, DEFAULT_PDF_EXPORT_CONFIG.marginBottomMm),
    marginLeftMm: clampPdfMarginMm(obj.marginLeftMm, DEFAULT_PDF_EXPORT_CONFIG.marginLeftMm),
    headerTitle: cleanText(obj.headerTitle, 140),
    headerSubtitle: cleanText(obj.headerSubtitle, 200),
    showProgramName:
      typeof obj.showProgramName === 'boolean'
        ? obj.showProgramName
        : DEFAULT_PDF_EXPORT_CONFIG.showProgramName,
    showExportDate:
      typeof obj.showExportDate === 'boolean'
        ? obj.showExportDate
        : DEFAULT_PDF_EXPORT_CONFIG.showExportDate,
    footerText: cleanText(obj.footerText, 160),
    headerBorderColor: sanitizeHexColor(
      typeof obj.headerBorderColor === 'string' ? obj.headerBorderColor : '',
      DEFAULT_PDF_EXPORT_CONFIG.headerBorderColor
    ),
    headerTextAlign,
  };
}

export function loadPdfExportConfig(): PdfExportConfig {
  try {
    if (typeof localStorage === 'undefined') {
      return { ...DEFAULT_PDF_EXPORT_CONFIG };
    }
    const raw = localStorage.getItem(PDF_EXPORT_CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PDF_EXPORT_CONFIG };
    return normalizePdfExportConfig(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_PDF_EXPORT_CONFIG };
  }
}

export function persistPdfExportConfig(config: PdfExportConfig): PdfExportConfig {
  const normalized = normalizePdfExportConfig(config);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PDF_EXPORT_CONFIG_STORAGE_KEY, JSON.stringify(normalized));
    }
  } catch {
    // Ignore storage quota errors
  }
  applyPdfPageStyleToDocument(normalized);
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(PDF_EXPORT_CONFIG_EVENT, { detail: normalized }));
    }
  } catch {
    // Ignore non-browser environments
  }
  return normalized;
}

export function buildPdfPageCss(config: PdfExportConfig): string {
  const c = normalizePdfExportConfig(config);
  return `@page { size: ${c.paperSize} ${c.pageOrientation}; margin: ${c.marginTopMm}mm ${c.marginRightMm}mm ${c.marginBottomMm}mm ${c.marginLeftMm}mm; }`;
}

export function formatPdfMarginSummary(config: PdfExportConfig): string {
  const c = normalizePdfExportConfig(config);
  return `${c.marginTopMm}mm · ${c.marginRightMm}mm · ${c.marginBottomMm}mm · ${c.marginLeftMm}mm`;
}

export function applyPdfPageStyleToDocument(config: PdfExportConfig): void {
  if (typeof document === 'undefined' || !document.head) return;
  try {
    let el = document.getElementById(PDF_PAGE_STYLE_ELEMENT_ID) as HTMLStyleElement | null;
    if (!el) {
      el = document.createElement('style');
      el.id = PDF_PAGE_STYLE_ELEMENT_ID;
      document.head.appendChild(el);
    }
    el.textContent = buildPdfPageCss(config);
  } catch {
    // Ignore DOM errors
  }
}

export function isDefaultPdfExportConfig(config: PdfExportConfig): boolean {
  const c = normalizePdfExportConfig(config);
  return (
    c.pageOrientation === DEFAULT_PDF_EXPORT_CONFIG.pageOrientation &&
    c.paperSize === DEFAULT_PDF_EXPORT_CONFIG.paperSize &&
    c.marginTopMm === DEFAULT_PDF_EXPORT_CONFIG.marginTopMm &&
    c.marginRightMm === DEFAULT_PDF_EXPORT_CONFIG.marginRightMm &&
    c.marginBottomMm === DEFAULT_PDF_EXPORT_CONFIG.marginBottomMm &&
    c.marginLeftMm === DEFAULT_PDF_EXPORT_CONFIG.marginLeftMm &&
    c.headerTitle === DEFAULT_PDF_EXPORT_CONFIG.headerTitle &&
    c.headerSubtitle === DEFAULT_PDF_EXPORT_CONFIG.headerSubtitle &&
    c.showProgramName === DEFAULT_PDF_EXPORT_CONFIG.showProgramName &&
    c.showExportDate === DEFAULT_PDF_EXPORT_CONFIG.showExportDate &&
    c.footerText === DEFAULT_PDF_EXPORT_CONFIG.footerText &&
    c.headerBorderColor.toUpperCase() ===
      DEFAULT_PDF_EXPORT_CONFIG.headerBorderColor.toUpperCase() &&
    c.headerTextAlign === DEFAULT_PDF_EXPORT_CONFIG.headerTextAlign
  );
}
