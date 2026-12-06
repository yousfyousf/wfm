import test from 'node:test';
import assert from 'node:assert/strict';
import { processAssistantQuery, AssistantContext } from './inAppAssistantLogic';
import { ReportRecord } from './reportLogic';
import {
  getStoredAssistantName,
  setStoredAssistantName,
  DEFAULT_ASSISTANT_NAME_AR,
} from '../components/InAppAssistant';

const mockReports: ReportRecord[] = [
  {
    id: '1001',
    workOrder: 'WO-5544',
    contractor: 'شركة الكهرباء الوطنية',
    reportType: 'كهرباء',
    location: 'الرياض',
    operationDate: '2026-12-01',
    operationStartTime: '10:00',
    whatsappReceivedTime: '10:05',
    assignmentDate: '2026-12-01',
    assignmentTime: '10:10',
    reportIssue: 'انقطاع التيار الكهربائي في الموقع الرئيسي',
    assignmentDelayMinutes: 5,
    assignmentIssue: '',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear: '2026-12',
    createdAt: '2026-12-01T10:00:00Z',
  },
  {
    id: '1002',
    workOrder: 'WO-7788',
    contractor: 'مؤسسة المياه السريعة',
    reportType: 'مياه',
    location: 'جدة',
    operationDate: '2026-12-02',
    operationStartTime: '11:00',
    whatsappReceivedTime: '11:05',
    assignmentDate: '2026-12-02',
    assignmentTime: '11:30',
    reportIssue: 'تسرب مياه رئيسي',
    assignmentDelayMinutes: 25,
    assignmentIssue: 'ازدحام مروري',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear: '2026-12',
    createdAt: '2026-12-02T11:00:00Z',
  },
];

const mockContext: AssistantContext = {
  reports: mockReports,
  isOwner: true,
  currentVersion: '2.0.0',
};

test('processAssistantQuery handles empty query with helpful welcome and suggestions', () => {
  const res = processAssistantQuery('', mockContext);
  assert.ok(res.text.includes('المساعد الذكي'));
  assert.ok(Array.isArray(res.suggestionChips));
  assert.ok(res.suggestionChips!.length > 0);
});

test('processAssistantQuery explains feature knowledge base items like delete modes and multi-select', () => {
  const delRes = processAssistantQuery('ما هي طريقتا الحذف؟', mockContext);
  assert.ok(delRes.text.includes('طريقتان للحذف'));
  assert.ok(delRes.text.includes('dashboard_only'));

  const multiRes = processAssistantQuery('تحديد متعدد', mockContext);
  assert.ok(multiRes.text.includes('التحديد المتعدد'));
});

test('processAssistantQuery searches and finds matching reports by ID, work order, or contractor', () => {
  const idRes = processAssistantQuery('بلاغ 1001', mockContext);
  assert.ok(idRes.text.includes('1001'));
  assert.ok(idRes.reportCards);
  assert.equal(idRes.reportCards!.length, 1);
  assert.equal(idRes.reportCards![0].workOrder, 'WO-5544');

  const contractorRes = processAssistantQuery('المياه', mockContext);
  assert.ok(contractorRes.text.includes('1002'));
  assert.ok(contractorRes.reportCards);
  assert.equal(contractorRes.reportCards![0].contractor, 'مؤسسة المياه السريعة');
});

test('processAssistantQuery handles unmatched report searches gracefully', () => {
  const res = processAssistantQuery('بلاغ 99999', mockContext);
  assert.ok(res.text.includes('لم أجد أي بلاغ'));
  assert.ok(res.suggestionChips);
});

test('custom assistant name stores, retrieves, and validates correctly', () => {
  setStoredAssistantName('مساعد البلاغات الميداني');
  assert.equal(getStoredAssistantName(), 'مساعد البلاغات الميداني');

  setStoredAssistantName('   ');
  assert.equal(getStoredAssistantName(), 'مساعد البلاغات الميداني');

  setStoredAssistantName(DEFAULT_ASSISTANT_NAME_AR);
  assert.equal(getStoredAssistantName(), DEFAULT_ASSISTANT_NAME_AR);
});
