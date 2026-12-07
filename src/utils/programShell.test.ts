import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { ReportsTable } from '../components/ReportsTable';
import { getFixedSystemBrandTitle, upsertAppliedTemplateTab } from './programProfile';

test('Top system brand stays permanently fixed on «نظام المتابعة» and added templates appear beside «لوحة البلاغات» in lower nav bar', () => {
  assert.equal(getFixedSystemBrandTitle('ar'), 'نظام المتابعة');
  assert.equal(getFixedSystemBrandTitle('en'), 'Follow-Up System');

  // Adding a new template appends it safely as a navigation tab without duplicates
  const firstAdd = upsertAppliedTemplateTab([], {
    id: 'pumping_1',
    name: 'نظام مراقبة كميات الضخ والتشغيل',
    programName: 'نظام مراقبة كميات الضخ والتشغيل',
  });
  assert.equal(firstAdd.tabs.length, 1);
  assert.equal(firstAdd.tabs[0].name, 'نظام مراقبة كميات الضخ والتشغيل');

  // Adding another template preserves the first alongside it; updating same template updates in place
  const duplicateAdd = upsertAppliedTemplateTab(firstAdd.tabs, {
    id: 'pumping_1',
    name: 'نظام مراقبة كميات الضخ والتشغيل',
    programName: 'نظام مراقبة كميات الضخ والتشغيل',
  });
  assert.equal(duplicateAdd.tabs.length, 1);

  const secondAdd = upsertAppliedTemplateTab(duplicateAdd.tabs, {
    id: 'levels_1',
    name: 'نظام مراقبة المناسيب والليفل',
    programName: 'نظام مراقبة المناسيب والليفل',
  });
  assert.equal(secondAdd.tabs.length, 2);

  // Verify App.tsx renders fixed header brand AND renders appliedTemplateTabs immediately beside nav-workspace-btn inside bottom-nav-bar
  const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.ok(appSource.includes('data-testid="header-system-brand-title"'));
  assert.ok(appSource.includes('getFixedSystemBrandTitle(language)'));
  assert.ok(appSource.includes('data-testid="bottom-nav-bar"'));

  const workspaceIdx = appSource.indexOf('data-testid="nav-workspace-btn"');
  const templateTabsIdx = appSource.indexOf('orderTemplateTabs(appliedTemplateTabs, pinnedTemplateId).map(');
  const analyticsIdx = appSource.indexOf("id: 'analytics'");
  assert.ok(workspaceIdx > 0 && templateTabsIdx > workspaceIdx && analyticsIdx > templateTabsIdx,
    'Added template tabs must render in the lower nav bar directly beside «لوحة البلاغات»');
});

test('ReportsTable supports Low-Spec Mode without animation stutter', () => {
  const tableHtml = renderToString(
    React.createElement(ReportsTable, {
      reports: [],
      alertSettings: {
        alertsEnabled: true,
        maxDelayMinutesThreshold: 15,
        approachingMinutesWindow: 5,
      },
      months: ['2026-12'],
      selectedMonth: '2026-12',
      searchQuery: '',
      exportMode: 'selected_month',
      onMonthChange: () => {},
      onSearchChange: () => {},
      onExportModeChange: () => {},
      onEdit: () => {},
      onDelete: () => {},
      onExportExcel: () => {},
      onExportSummaryMonth: () => {},
      onImportExcel: () => {},
      onOpenPdfPreview: () => {},
      onOpenWhatsAppShare: () => {},
      onShareMonthExcel: () => {},
      lowSpecMode: true,
    })
  );

  assert.ok(tableHtml.includes('data-low-spec="true"'));
});

test('template tabs: pinned template goes first, tabs can be reordered, board hides only with a template', async () => {
  const { orderTemplateTabs, moveTemplateTab, canHideWorkspaceTab } = await import('./programProfile');
  const tabs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual(orderTemplateTabs(tabs, 'c').map((t) => t.id), ['c', 'a', 'b']);
  assert.deepEqual(orderTemplateTabs(tabs, null).map((t) => t.id), ['a', 'b', 'c']);
  assert.deepEqual(orderTemplateTabs(tabs, 'zzz').map((t) => t.id), ['a', 'b', 'c']);
  assert.deepEqual(moveTemplateTab(tabs, 'b', -1).map((t) => t.id), ['b', 'a', 'c']);
  assert.deepEqual(moveTemplateTab(tabs, 'a', -1).map((t) => t.id), ['a', 'b', 'c']);
  assert.equal(canHideWorkspaceTab(0), false);
  assert.equal(canHideWorkspaceTab(2), true);
});

test('Excel formatting is isolated per target (board vs each template)', async () => {
  const store = new Map<string, string>();
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  };
  const m = await import('./excelStyleConfig');
  m.saveExcelStyleConfigFor('tpl_a', { headerColor: '#112233' });
  m.saveExcelStyleConfigFor('tpl_b', { headerColor: '#445566' });
  m.saveExcelStyleConfigFor('workspace', { headerColor: '#778899' });
  assert.equal(m.loadExcelStyleConfigFor('tpl_a').headerColor, '#112233');
  assert.equal(m.loadExcelStyleConfigFor('tpl_b').headerColor, '#445566');
  assert.equal(m.loadExcelStyleConfigFor('workspace').headerColor, '#778899');
  m.resetExcelStyleConfigFor('tpl_a');
  assert.notEqual(m.loadExcelStyleConfigFor('tpl_a').headerColor, '#112233');
  assert.equal(m.loadExcelStyleConfigFor('tpl_b').headerColor, '#445566');
  delete (globalThis as unknown as { window?: unknown }).window;
});
