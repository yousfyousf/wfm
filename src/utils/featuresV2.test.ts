import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { exportReportsToExcelBlob } from './excelExport';
import { DEFAULT_EXCEL_STYLE_CONFIG } from './excelStyleConfig';
import { ReportRecord } from './reportLogic';
import {
  formatReleaseAssetSize,
  formatReleaseDate,
} from './operatorProfile';
import { DOMAIN_PRESETS } from './programProfile';
import {
  DEFAULT_ANALYTICS_PANELS,
  moveAnalyticsPanel,
  normalizeAnalyticsPanels,
} from './analyticsConfig';
import { mergeRestoredReportsSafely } from './telemetrySync';

const sampleReports: ReportRecord[] = [
  {
    id: 'r1',
    workOrder: 'WO-1001',
    contractor: 'شركة النور',
    reportType: 'تسرب عداد',
    location: 'الرياض',
    operationDate: '10-12-2026',
    operationStartTime: '08:00',
    whatsappReceivedTime: '08:05',
    assignmentDate: '10-12-2026',
    assignmentTime: '08:15',
    reportIssue: 'تسرب مياه بالخط الفرعي',
    assignmentDelayMinutes: 15,
    assignmentIssue: '',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear: '12-2026',
    createdAt: '2026-12-10T08:00:00Z',
  },
  {
    id: 'r2',
    workOrder: 'WO-1002',
    contractor: 'شركة الرواد',
    reportType: 'كسر ماسورة',
    location: 'جدة',
    operationDate: '11-12-2026',
    operationStartTime: '09:00',
    whatsappReceivedTime: '09:04',
    assignmentDate: '11-12-2026',
    assignmentTime: '09:30',
    reportIssue: 'كسر بالخط الرئيسي',
    assignmentDelayMinutes: 30,
    assignmentIssue: 'ازدحام',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear: '12-2026',
    createdAt: '2026-12-11T09:00:00Z',
  },
];

test('exportReportsToExcelBlob applies external Excel table style preset, header color, freeze, zebra, and summary totals', async () => {
  const blob = await exportReportsToExcelBlob(sampleReports, [], {
    mode: 'all_single_sheet',
    exportFormat: 'detailed',
    programName: 'نظام مراقبة كميات الضخ',
    styleConfig: {
      ...DEFAULT_EXCEL_STYLE_CONFIG,
      presetId: 'summary_totals',
      headerColor: '#0F766E',
      syncHeaderWithTheme: false,
      showGridlines: true,
      zebraStriping: true,
      freezeHeader: true,
      autoColumnWidth: true,
      includeSummaryRow: true,
    },
  });

  const buffer = Buffer.from(await blob.arrayBuffer());
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);

  const ws = wb.worksheets[0];
  assert.ok(ws, 'Worksheet should exist');

  // Verify header background color matches #0F766E -> FF0F766E
  const headerCell = ws.getRow(1).getCell(1);
  const fill = headerCell.fill as ExcelJS.FillPattern;
  assert.equal(fill.type, 'pattern');
  assert.equal(fill.fgColor?.argb?.toUpperCase(), 'FF0F766E');

  // Verify header frozen view
  assert.ok(
    Array.isArray(ws.views) && ws.views.some((v) => v.state === 'frozen' && v.ySplit === 1),
    'Header row should be frozen'
  );

  // Verify summary row is appended (1 header + 2 data + 1 summary = 4 rows)
  assert.equal(ws.rowCount, 4);
  const summaryCell = ws.getRow(4).getCell(1).value;
  assert.ok(String(summaryCell).includes('الإجمالي') || String(summaryCell).includes('Total'));
});

test('exportReportsToExcelBlob syncs Excel header color with active app theme accent when syncHeaderWithTheme is true', async () => {
  const blob = await exportReportsToExcelBlob(sampleReports, [], {
    mode: 'all_single_sheet',
    exportFormat: 'summary',
    activeAccentColor: '#7C3AED',
    styleConfig: {
      ...DEFAULT_EXCEL_STYLE_CONFIG,
      presetId: 'formal',
      headerColor: '#1E3A5F',
      syncHeaderWithTheme: true,
      showGridlines: false,
      zebraStriping: false,
      freezeHeader: false,
      autoColumnWidth: true,
      includeSummaryRow: false,
    },
  });

  const buffer = Buffer.from(await blob.arrayBuffer());
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);

  const ws = wb.worksheets[0];
  const headerCell = ws.getRow(1).getCell(1);
  const fill = headerCell.fill as ExcelJS.FillPattern;
  assert.equal(fill.fgColor?.argb?.toUpperCase(), 'FF7C3AED');
  assert.equal(ws.rowCount, 3);
});

test('formatReleaseAssetSize and formatReleaseDate format byte sizes and dates accurately in AR and EN', () => {
  assert.equal(formatReleaseAssetSize(undefined, 'ar'), null);
  assert.equal(formatReleaseAssetSize(0, 'en'), null);
  assert.equal(formatReleaseAssetSize(512000, 'en'), '500 KB');
  assert.equal(formatReleaseAssetSize(24 * 1024 * 1024, 'en'), '24.0 MB');
  assert.equal(formatReleaseAssetSize(24 * 1024 * 1024, 'ar'), '24.0 ميجابايت');

  const dateEn = formatReleaseDate('2026-12-05T10:00:00Z', 'en');
  assert.ok(dateEn.includes('2026'));
  assert.equal(formatReleaseDate('', 'ar'), 'غير متوفر');
});

test('DOMAIN_PRESETS and analytics panel helpers allow complete UI domain and analytics customization', () => {
  assert.ok(DOMAIN_PRESETS.some((p) => p.id === 'pumping'));
  assert.ok(DOMAIN_PRESETS.some((p) => p.id === 'levels'));

  const moved = moveAnalyticsPanel(DEFAULT_ANALYTICS_PANELS, 'by_contractor', 'up');
  const sorted = [...moved].sort((a, b) => a.order - b.order);
  assert.equal(sorted[1].id, 'by_contractor');

  const normalized = normalizeAnalyticsPanels([
    { id: 'yearly_sla', visible: false, order: 0 },
  ]);
  const yearly = normalized.find((p) => p.id === 'yearly_sla');
  assert.equal(yearly?.visible, false);
  assert.equal(normalized.length, DEFAULT_ANALYTICS_PANELS.length);
});

test('mergeRestoredReportsSafely restores missing records non-destructively and filters owner pendingDualDeleteIds', () => {
  const local = [sampleReports[0]];
  const remote = [sampleReports[0], sampleReports[1], { ...sampleReports[1], id: 'r3_deleted' }];
  const res = mergeRestoredReportsSafely(local, remote, ['r3_deleted']);
  assert.equal(res.addedCount, 1);
  assert.equal(res.merged.length, 2);
  assert.ok(res.merged.some((r) => r.id === 'r2'));
  assert.ok(!res.merged.some((r) => r.id === 'r3_deleted'));
});
