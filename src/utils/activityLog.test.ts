import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareReportChanges,
  createActivityEntry,
  formatLogsForTextExport,
  localizeActivityFieldLabel,
  localizeActivityTitle,
  type ActivityLogEntry,
} from './activityLog';
import { INITIAL_SEED_REPORTS, type ReportRecord } from './reportLogic';

test('createActivityEntry creates valid create, update, delete, and import entries', () => {
  const createEntry = createActivityEntry({
    action: 'create',
    workOrder: '15027062015550',
    contractor: 'الخريف',
    location: 'حائل',
    reportType: 'تسرب عداد',
    monthYear: '11-2026',
    operatorName: 'م. أحمد الشمري',
    operatorPhone: '0501234567',
  });

  assert.equal(createEntry.action, 'create');
  assert.equal(createEntry.workOrder, '15027062015550');
  assert.equal(createEntry.operatorName, 'م. أحمد الشمري');
  assert.equal(createEntry.operatorPhone, '0501234567');
  assert.ok(createEntry.title.includes('إضافة بلاغ جديد'));
  assert.ok(createEntry.displayDate.length >= 8);
  assert.ok(createEntry.displayTime.length >= 6);

  const deleteEntry = createActivityEntry({
    action: 'delete',
    workOrder: '15027062015550',
    location: 'حائل',
  });
  assert.equal(deleteEntry.action, 'delete');
  assert.ok(deleteEntry.title.includes('حذف البلاغ'));
});

test('compareReportChanges accurately detects modified fields between two reports', () => {
  const oldRec = INITIAL_SEED_REPORTS[0];
  const newRec: ReportRecord = {
    ...oldRec,
    location: 'الودي',
    assignmentTime: '08:50',
    assignmentDelayMinutes: 40,
    reportIssue: 'انسداد في العداد وتلف التوصيلة',
    beforeImageName: 'صورة_معدلة.jpg',
    beforeImageDataUrl: 'data:image/jpeg;base64,1234',
  };

  const changes = compareReportChanges(oldRec, newRec);
  assert.ok(changes.length >= 4);

  const locChange = changes.find((c) => c.field === 'location');
  assert.ok(locChange);
  assert.equal(locChange.oldValue, 'حائل');
  assert.equal(locChange.newValue, 'الودي');

  const timeChange = changes.find((c) => c.field === 'assignmentTime');
  assert.ok(timeChange);
  assert.equal(timeChange.oldValue, '08:42');
  assert.equal(timeChange.newValue, '08:50');

  const delayChange = changes.find((c) => c.field === 'assignmentDelayMinutes');
  assert.ok(delayChange);
  assert.equal(delayChange.oldValue, '32');
  assert.equal(delayChange.newValue, '40');
});

test('formatLogsForTextExport formats multiple activities into clear Arabic report', () => {
  const entries: ActivityLogEntry[] = [
    createActivityEntry({
      action: 'create',
      workOrder: '15027062015550',
      contractor: 'الخريف',
      location: 'حائل',
      reportType: 'تسرب عداد',
    }),
    createActivityEntry({
      action: 'update',
      workOrder: '15027062015550',
      changes: [
        {
          field: 'location',
          label: 'الموقع',
          oldValue: 'حائل',
          newValue: 'الودي',
        },
      ],
    }),
  ];

  const exported = formatLogsForTextExport(entries);
  assert.ok(exported.includes('سجل النشاطات وتتبع التعديلات'));
  assert.ok(exported.includes('15027062015550'));
  assert.ok(exported.includes('الموقع: من "حائل" إلى "الودي"'));
});

test('activity localization translates generated labels while preserving summaries, values, and custom labels', () => {
  const entry = createActivityEntry({
    action: 'update',
    workOrder: 'WO-123',
    summary: 'ملخص حر كما أدخله المستخدم',
    changes: [
      { field: 'location', label: 'الموقع', oldValue: 'حائل', newValue: 'الودي' },
      { field: 'custom_neighborhood', label: 'اسم عمود خاص', oldValue: 'حي قديم', newValue: 'حي جديد' },
    ],
  });
  assert.equal(localizeActivityTitle(entry, false), 'تعديل البلاغ (WO-123)');
  assert.equal(localizeActivityTitle(entry, true), 'Update report (WO-123)');
  assert.equal(localizeActivityFieldLabel('location', 'الموقع', true), 'Location');
  assert.equal(localizeActivityFieldLabel('custom_neighborhood', 'اسم عمود خاص', true), 'اسم عمود خاص');

  const english = formatLogsForTextExport([entry], 'en');
  assert.ok(english.includes('Title: Update report (WO-123)'));
  assert.ok(english.includes('Details: ملخص حر كما أدخله المستخدم'));
  assert.ok(english.includes('Location: from "حائل" to "الودي"'));
  assert.ok(english.includes('اسم عمود خاص: from "حي قديم" to "حي جديد"'));

  const customEntry: ActivityLogEntry = { ...entry, title: 'عنوان حر من إصدار سابق' };
  assert.equal(localizeActivityTitle(customEntry, true), 'عنوان حر من إصدار سابق');
});
