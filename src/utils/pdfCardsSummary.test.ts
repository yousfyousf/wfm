import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildActiveFilterTags,
  buildFilteredCardsPdfSummary,
  buildStructuredCardsPdfDocumentHtml,
  escapeHtml,
  sanitizeImageSrc,
} from './pdfCardsSummary';
import { INITIAL_SEED_REPORTS, type CustomColumn } from './reportLogic';

test('buildActiveFilterTags builds bilingual filter tags for multi-select contractors, delay sliders, and date boundaries', () => {
  const arTags = buildActiveFilterTags(
    {
      scopeLabel: '12-2026',
      selectedContractors: ['الخريف', 'اليمامة'],
      reportTypeFilter: 'تسرب عداد',
      delayStatusFilter: 'exceeded',
      minDelayMinutes: 15,
      maxDelayMinutes: 60,
      dateFrom: '2026-12-01',
      dateTo: '2026-12-10',
      searchQuery: 'حائل',
    },
    'ar'
  );
  assert.ok(arTags.some((t) => t.includes('12-2026')));
  assert.ok(arTags.some((t) => t.includes('المقاولون (2): الخريف، اليمامة')));
  assert.ok(arTags.some((t) => t.includes('تسرب عداد')));
  assert.ok(arTags.some((t) => t.includes('نطاق التأخير: 15 - 60 د')));
  assert.ok(arTags.some((t) => t.includes('2026-12-01')));
  assert.ok(arTags.some((t) => t.includes('حائل')));

  const enTags = buildActiveFilterTags(
    {
      contractorFilter: 'الخريف',
      minDelayMinutes: 20,
      quickFilterMode: 'delayed',
    },
    'en'
  );
  assert.ok(enTags.some((t) => t.includes('Contractor: الخريف')));
  assert.ok(enTags.some((t) => t.includes('Delay Range: 20 - ∞ min')));
  assert.ok(enTags.some((t) => t.includes('Quick Filter: Delayed Only')));
});

test('buildFilteredCardsPdfSummary aggregates KPIs, contractor breakdown, and structured cards accurately', () => {
  const sample = [
    {
      ...INITIAL_SEED_REPORTS[0],
      id: 'c1',
      contractor: 'الخريف',
      reportType: 'تسرب عداد',
      workOrder: '15027062015550',
      assignmentDelayMinutes: 25,
      beforeImageDataUrl: 'data:image/png;base64,AAAA',
      afterImageDataUrl: '',
      customValues: { c_note: 'تم الإسناد بصعوبة' },
    },
    {
      ...INITIAL_SEED_REPORTS[0],
      id: 'c2',
      contractor: 'الخريف',
      reportType: 'طفح صرف صحي',
      workOrder: '15027062015551',
      assignmentDelayMinutes: 5,
      beforeImageDataUrl: '',
      afterImageDataUrl: '',
    },
    {
      ...INITIAL_SEED_REPORTS[0],
      id: 'c3',
      contractor: 'اليمامة',
      reportType: 'طفح صرف صحي',
      workOrder: '15027062015552',
      assignmentDelayMinutes: 15,
      beforeImageDataUrl: '',
      afterImageDataUrl: 'data:image/jpeg;base64,BBBB',
    },
  ];
  const customCols: CustomColumn[] = [{ id: 'c_note', name: 'ملاحظة خاصة', type: 'text' }];

  const summary = buildFilteredCardsPdfSummary(sample, {
    language: 'ar',
    customColumns: customCols,
    filterContext: {
      scopeLabel: 'جميع الأشهر',
      maxDelayThreshold: 15,
      selectedContractors: ['الخريف', 'اليمامة'],
      minDelayMinutes: 5,
      maxDelayMinutes: 30,
    },
  });

  assert.equal(summary.kpis.totalCount, 3);
  assert.equal(summary.kpis.exceededCount, 1); // only c1 (25 > 15)
  assert.equal(summary.kpis.onTimeCount, 2);
  assert.equal(summary.kpis.slaComplianceRate, 67);
  assert.equal(summary.kpis.avgDelayMinutes, 15);
  assert.equal(summary.kpis.maxDelayMinutes, 25);
  assert.equal(summary.kpis.minDelayMinutes, 5);
  assert.equal(summary.kpis.withImagesCount, 2);
  assert.equal(summary.kpis.contractorsCount, 2);

  assert.equal(summary.contractorBreakdown[0].contractor, 'الخريف');
  assert.equal(summary.contractorBreakdown[0].count, 2);
  assert.equal(summary.contractorBreakdown[0].exceededCount, 1);
  assert.equal(summary.contractorBreakdown[0].slaRate, 50);

  assert.equal(summary.cards.length, 3);
  assert.equal(summary.cards[0].index, 1);
  assert.equal(summary.cards[0].isExceeded, true);
  assert.deepEqual(summary.cards[0].customFields, [
    { label: 'ملاحظة خاصة', value: 'تم الإسناد بصعوبة', isImage: false },
  ]);
});

test('buildStructuredCardsPdfDocumentHtml escapes unsafe HTML and filters invalid image URIs', () => {
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  assert.equal(sanitizeImageSrc('javascript:alert(1)'), '');
  assert.equal(sanitizeImageSrc('data:image/png;base64,ABC123'), 'data:image/png;base64,ABC123');

  const summary = buildFilteredCardsPdfSummary(
    [
      {
        ...INITIAL_SEED_REPORTS[0],
        id: 'xss-1',
        contractor: '<img src=x onerror=alert(1)>',
        location: 'حي الشفاء',
        beforeImageDataUrl: 'javascript:alert(1)',
        afterImageDataUrl: 'data:image/png;base64,VALIDIMG',
      },
    ],
    { language: 'ar' }
  );

  const html = buildStructuredCardsPdfDocumentHtml(summary, {
    language: 'ar',
    includeImages: true,
    columns: 2,
  });

  assert.ok(!html.includes('<img src=x onerror=alert(1)>'));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(!html.includes('javascript:alert(1)'));
  assert.ok(html.includes('data:image/png;base64,VALIDIMG'));
  assert.ok(html.includes('حي الشفاء'));
});

test('audit 2.0.77: PDF SLA null on zero reports, undated not on time, negative clamped', () => {
  const empty = buildFilteredCardsPdfSummary([], {});
  assert.equal(empty.kpis.slaComplianceRate, null);
  const rows = [
    { ...INITIAL_SEED_REPORTS[0], id: 'p1', assignmentDelayMinutes: -60 },
    { ...INITIAL_SEED_REPORTS[0], id: 'p2', operationDate: '', assignmentDate: '', assignmentDelayMinutes: 5 },
  ];
  const summary = buildFilteredCardsPdfSummary(rows, {});
  assert.equal(summary.kpis.onTimeCount, 1);
  assert.equal(summary.kpis.slaComplianceRate, 50);
  assert.equal(summary.kpis.avgDelayMinutes, 3); // (0 + 5) / 2 rounded
  const html = buildStructuredCardsPdfDocumentHtml(empty, { language: 'ar' });
  assert.ok(html.includes('—'));
  assert.ok(!html.includes('null%'));
});
