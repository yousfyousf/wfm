import test from 'node:test';
import assert from 'node:assert/strict';
import type { ReportRecord } from './reportLogic.js';
import {
  createFollowupCalendarEvent,
  exportReportsToUserSheet,
  isValidEmailAddress,
  isValidLocalDateTime,
  sendSummaryViaUserGmail,
} from './googleWorkspaceApi.js';

const report = {
  id: 'report-1',
  contractor: 'الخريف',
  reportType: 'تسرب عداد',
  location: '=1+1',
  workOrder: 'WO-1001',
  operationDate: '2026-12-01',
  operationStartTime: '08:00',
  whatsappReceivedTime: '08:05',
  assignmentDate: '2026-12-01',
  assignmentTime: '08:15',
  reportIssue: '',
  assignmentDelayMinutes: 10,
  assignmentIssue: '',
  beforeImageDataUrl: '',
  beforeImageName: '',
  afterImageDataUrl: '',
  afterImageName: '',
  monthYear: '12-2026',
  createdAt: '2026-12-01T08:15:00.000Z',
} as ReportRecord;

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function withMockFetch<T>(
  mock: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
  run: () => Promise<T>
): Promise<T> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mock as typeof fetch;
  try {
    return await run();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test('Google Sheets export rejects empty reports before making any request', async () => {
  let requests = 0;
  await withMockFetch(async () => {
    requests += 1;
    return jsonResponse({});
  }, async () => {
    await assert.rejects(
      exportReportsToUserSheet('mock-token', {
        title: 'Empty',
        reports: [],
        thresholdMinutes: 15,
      }),
      /دون وجود بلاغات/
    );
  });
  assert.equal(requests, 0);
});

test('Google Sheets writes spreadsheet-like report text with RAW input mode', async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  await withMockFetch(async (input, init) => {
    calls.push({ url: String(input), init });
    return calls.length === 1
      ? jsonResponse({
          spreadsheetId: 'sheet-1',
          spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sheet-1',
          sheets: [{ properties: { title: 'Reports' } }],
        })
      : jsonResponse({ updatedRows: 2 });
  }, async () => {
    const result = await exportReportsToUserSheet('mock-token', {
      title: 'Reports',
      reports: [report],
      thresholdMinutes: 15,
    });
    assert.equal(result.rowsWritten, 1);
  });

  assert.equal(calls.length, 2);
  assert.match(calls[1].url, /valueInputOption=RAW/);
  assert.doesNotMatch(calls[1].url, /USER_ENTERED/);
  const values = JSON.parse(String(calls[1].init?.body)).values as unknown[][];
  assert.equal(values[1][3], '=1+1');
});

test('Gmail rejects invalid recipient addresses before sending', async () => {
  let requests = 0;
  await withMockFetch(async () => {
    requests += 1;
    return jsonResponse({ id: 'unexpected' });
  }, async () => {
    await assert.rejects(
      sendSummaryViaUserGmail('mock-token', {
        to: 'not-an-email@',
        subject: 'Summary',
        body: 'Body',
      }),
      /عنوان بريد إلكتروني صحيح/
    );
  });
  assert.equal(requests, 0);
  assert.equal(isValidEmailAddress('person@example.com'), true);
  assert.equal(isValidEmailAddress('person@localhost'), false);
  assert.equal(isValidEmailAddress('.person@example.com'), false);
  assert.equal(isValidEmailAddress('person.@example.com'), false);
});

test('Gmail sends to a valid, trimmed address using the mocked endpoint', async () => {
  let requestUrl = '';
  let requestBody: Record<string, unknown> = {};
  await withMockFetch(async (input, init) => {
    requestUrl = String(input);
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return jsonResponse({ id: 'message-1' });
  }, async () => {
    const result = await sendSummaryViaUserGmail('mock-token', {
      to: ' person@example.com ',
      subject: 'Summary',
      body: 'Body',
    });
    assert.equal(result.id, 'message-1');
  });
  assert.match(requestUrl, /gmail\.googleapis\.com/);
  assert.equal(typeof requestBody.raw, 'string');
  const raw = String(requestBody.raw).replace(/-/g, '+').replace(/_/g, '/');
  const decoded = Buffer.from(raw, 'base64').toString('utf8');
  assert.match(decoded, /To: person@example\.com/);
});

test('Calendar rejects malformed timestamps or non-increasing event times before sending', async () => {
  let requests = 0;
  await withMockFetch(async () => {
    requests += 1;
    return jsonResponse({ id: 'unexpected' });
  }, async () => {
    await assert.rejects(
      createFollowupCalendarEvent('mock-token', {
        summary: 'Follow up',
        description: '',
        startIso: 'not-a-date',
        endIso: '2026-12-22T10:30:00.000Z',
      }),
      /تاريخ ووقت صالحين/
    );
    await assert.rejects(
      createFollowupCalendarEvent('mock-token', {
        summary: 'Follow up',
        description: '',
        startIso: '2026-12-22T10:30:00.000Z',
        endIso: '2026-12-22T10:00:00.000Z',
      }),
      /وقت الانتهاء بعد وقت البدء/
    );
  });
  assert.equal(requests, 0);
});

test('Calendar sends only valid, ordered ISO timestamps through the mocked endpoint', async () => {
  let requestBody: Record<string, unknown> = {};
  await withMockFetch(async (_input, init) => {
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return jsonResponse({ id: 'event-1' });
  }, async () => {
    const result = await createFollowupCalendarEvent('mock-token', {
      summary: 'Follow up',
      description: 'Summary',
      startIso: '2026-12-22T10:00:00.000Z',
      endIso: '2026-12-22T10:30:00.000Z',
    });
    assert.equal(result.id, 'event-1');
  });
  assert.deepEqual(requestBody.start, { dateTime: '2026-12-22T10:00:00.000Z' });
  assert.deepEqual(requestBody.end, { dateTime: '2026-12-22T10:30:00.000Z' });
});

test('Calendar form validation rejects impossible dates and invalid times', () => {
  assert.equal(isValidLocalDateTime('2026-02-28', '10:00'), true);
  assert.equal(isValidLocalDateTime('2026-02-30', '10:00'), false);
  assert.equal(isValidLocalDateTime('2026-12-22', '25:00'), false);
});
