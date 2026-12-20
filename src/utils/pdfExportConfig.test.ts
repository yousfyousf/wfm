import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_PDF_EXPORT_CONFIG,
  PDF_EXPORT_CONFIG_STORAGE_KEY,
  PDF_MARGIN_PRESETS,
  buildPdfPageCss,
  clampPdfMarginMm,
  formatPdfMarginSummary,
  isDefaultPdfExportConfig,
  loadPdfExportConfig,
  normalizePdfExportConfig,
  persistPdfExportConfig,
} from './pdfExportConfig';
import {
  buildFilteredCardsPdfSummary,
  buildStructuredCardsPdfDocumentHtml,
} from './pdfCardsSummary';
import { buildFlowmeterPdfSummaryHtml } from './flowmeterPdfSummary';
import {
  parseTemplateFormattingBundle,
  serializeTemplateFormattingBundle,
} from './excelExportStability';
import { DEFAULT_EXCEL_STYLE_CONFIG } from './excelStyleConfig';
import type { ReportRecord } from './reportLogic';

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => {
      map.clear();
    },
  };
}

test('pdfExportConfig: clamps margins, sanitizes colors/text, and builds valid @page CSS', () => {
  assert.equal(clampPdfMarginMm(-5), 0);
  assert.equal(clampPdfMarginMm(99), 40);
  assert.equal(clampPdfMarginMm(12.3), 12.5);
  assert.equal(clampPdfMarginMm('not-a-num', 10), 10);

  const normalized = normalizePdfExportConfig({
    pageOrientation: 'portrait',
    paperSize: 'Letter',
    marginTopMm: 15,
    marginRightMm: -3,
    marginBottomMm: 50,
    marginLeftMm: 12.4,
    headerTitle: '  تقرير التشغيل\u0000  ',
    headerSubtitle: 'القطاع الشمالي',
    showProgramName: false,
    showExportDate: false,
    footerText: 'سري للاستخدام الداخلي',
    headerBorderColor: 'not-a-hex',
    headerTextAlign: 'center',
  });

  assert.equal(normalized.pageOrientation, 'portrait');
  assert.equal(normalized.paperSize, 'Letter');
  assert.equal(normalized.marginTopMm, 15);
  assert.equal(normalized.marginRightMm, 0);
  assert.equal(normalized.marginBottomMm, 40);
  assert.equal(normalized.marginLeftMm, 12.5);
  assert.equal(normalized.headerTitle, 'تقرير التشغيل');
  assert.equal(normalized.headerSubtitle, 'القطاع الشمالي');
  assert.equal(normalized.showProgramName, false);
  assert.equal(normalized.showExportDate, false);
  assert.equal(normalized.footerText, 'سري للاستخدام الداخلي');
  assert.equal(normalized.headerBorderColor, '#1E3A5F');
  assert.equal(normalized.headerTextAlign, 'center');

  assert.equal(
    buildPdfPageCss(normalized),
    '@page { size: Letter portrait; margin: 15mm 0mm 40mm 12.5mm; }'
  );
  assert.equal(formatPdfMarginSummary(normalized), '15mm · 0mm · 40mm · 12.5mm');
  assert.equal(isDefaultPdfExportConfig(DEFAULT_PDF_EXPORT_CONFIG), true);
  assert.equal(isDefaultPdfExportConfig(normalized), false);
  assert.ok(PDF_MARGIN_PRESETS.length === 4);
});

test('pdfExportConfig: persists and reloads safely from localStorage', () => {
  const prevStorage = (globalThis as { localStorage?: unknown }).localStorage;
  const mem = makeMemoryStorage();
  (globalThis as { localStorage?: unknown }).localStorage = mem;
  try {
    assert.deepEqual(loadPdfExportConfig(), DEFAULT_PDF_EXPORT_CONFIG);

    persistPdfExportConfig({
      ...DEFAULT_PDF_EXPORT_CONFIG,
      marginTopMm: 14,
      marginRightMm: 20,
      headerTitle: 'ترويسة مخصصة',
      footerText: 'تذييل مخصص',
      headerBorderColor: '#0F766E',
      headerTextAlign: 'end',
    });

    const raw = mem.getItem(PDF_EXPORT_CONFIG_STORAGE_KEY);
    assert.ok(raw && raw.includes('ترويسة مخصصة'));

    const loaded = loadPdfExportConfig();
    assert.equal(loaded.marginTopMm, 14);
    assert.equal(loaded.marginRightMm, 20);
    assert.equal(loaded.headerTitle, 'ترويسة مخصصة');
    assert.equal(loaded.footerText, 'تذييل مخصص');
    assert.equal(loaded.headerBorderColor, '#0F766E');
    assert.equal(loaded.headerTextAlign, 'end');

    mem.setItem(PDF_EXPORT_CONFIG_STORAGE_KEY, '{broken json');
    assert.deepEqual(loadPdfExportConfig(), DEFAULT_PDF_EXPORT_CONFIG);
  } finally {
    (globalThis as { localStorage?: unknown }).localStorage = prevStorage;
  }
});

test('pdfCardsSummary & flowmeterPdfSummary apply configured PDF margins and headers safely', () => {
  const reports: ReportRecord[] = [
    {
      id: 'r1',
      contractor: 'المقاول أ',
      reportType: 'انقطاع',
      location: 'الموقع 1',
      workOrder: 'WO-100',
      operationDate: '19-12-2026',
      operationStartTime: '10:00',
      whatsappReceivedTime: '',
      assignmentDate: '19-12-2026',
      assignmentTime: '10:20',
      assignmentDelayMinutes: 20,
      reportIssue: '',
      assignmentIssue: '',
      beforeImageDataUrl: '',
      afterImageDataUrl: '',
      beforeImageName: '',
      afterImageName: '',
      monthYear: '12-2026',
      createdAt: '2026-12-19T10:00:00.000Z',
    },
  ];
  const summary = buildFilteredCardsPdfSummary(reports, {
    language: 'ar',
    filterContext: { scopeLabel: 'ديسمبر 2026', maxDelayThreshold: 15 },
  });

  // Default behavior unchanged when omitted
  const defaultHtml = buildStructuredCardsPdfDocumentHtml(summary, { language: 'ar' });
  assert.ok(defaultHtml.includes('@page { size: A4 landscape; margin: 10mm; }'));
  assert.ok(!defaultHtml.includes('<footer class="sheet-foot">'));

  // Custom margins + header/footer escaped cleanly
  const customHtml = buildStructuredCardsPdfDocumentHtml(summary, {
    language: 'ar',
    programName: 'نظام العمليات',
    pdfConfig: {
      paperSize: 'A3',
      pageOrientation: 'portrait',
      marginTopMm: 16,
      marginRightMm: 12,
      marginBottomMm: 18,
      marginLeftMm: 12,
      headerTitle: 'تقرير <خاص>',
      headerSubtitle: 'إشراف التشغيل',
      showProgramName: false,
      showExportDate: false,
      footerText: 'إدارة الصيانة',
      headerBorderColor: '#0F766E',
      headerTextAlign: 'center',
    },
  });

  assert.ok(
    customHtml.includes('@page { size: A3 portrait; margin: 16mm 12mm 18mm 12mm; }')
  );
  assert.ok(customHtml.includes('تقرير &lt;خاص&gt;'));
  assert.ok(customHtml.includes('إشراف التشغيل'));
  assert.ok(!customHtml.includes('نظام العمليات — '));
  assert.ok(customHtml.includes('#0F766E'));
  assert.ok(customHtml.includes('text-align: center;'));
  assert.ok(customHtml.includes('<footer class="sheet-foot">'));
  assert.ok(customHtml.includes('إدارة الصيانة'));

  // Flowmeter summary respects optional pdfConfig and falls back to A4 / 14mm
  const fmDefault = buildFlowmeterPdfSummaryHtml({
    year: 2026,
    month: 12,
    regions: [{ name: 'الرياض', city: 'Riyadh' }],
    data: {},
  });
  assert.ok(fmDefault.includes('@page { size: A4; margin: 14mm; }'));

  const fmCustom = buildFlowmeterPdfSummaryHtml({
    year: 2026,
    month: 12,
    regions: [{ name: 'الرياض', city: 'Riyadh' }],
    data: {},
    pdfConfig: {
      paperSize: 'Letter',
      pageOrientation: 'landscape',
      marginTopMm: 8,
      marginRightMm: 14,
      marginBottomMm: 8,
      marginLeftMm: 14,
      headerTitle: 'ملخص الفلوميتر المعتمد',
      footerText: 'معتمد للإدارة',
    },
  });
  assert.ok(
    fmCustom.includes('@page { size: Letter landscape; margin: 8mm 14mm 8mm 14mm; }')
  );
  assert.ok(fmCustom.includes('ملخص الفلوميتر المعتمد'));
  assert.ok(fmCustom.includes('معتمد للإدارة'));
});

test('template formatting JSON bundle round-trips pdfExportConfig safely', () => {
  const json = serializeTemplateFormattingBundle({
    templateName: 'تقرير التشغيل',
    excelStyle: DEFAULT_EXCEL_STYLE_CONFIG,
    pdfExportConfig: {
      ...DEFAULT_PDF_EXPORT_CONFIG,
      marginTopMm: 12,
      marginBottomMm: 16,
      headerTitle: 'ترويسة PDF الموحدة',
      footerText: 'تذييل PDF',
      paperSize: 'A3',
      pageOrientation: 'portrait',
    },
  });

  const parsed = parseTemplateFormattingBundle(json);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.bundle.pdfExportConfig?.marginTopMm, 12);
  assert.equal(parsed.bundle.pdfExportConfig?.marginBottomMm, 16);
  assert.equal(parsed.bundle.pdfExportConfig?.headerTitle, 'ترويسة PDF الموحدة');
  assert.equal(parsed.bundle.pdfExportConfig?.footerText, 'تذييل PDF');
  assert.equal(parsed.bundle.pdfExportConfig?.paperSize, 'A3');
  assert.equal(parsed.bundle.pdfExportConfig?.pageOrientation, 'portrait');
});
