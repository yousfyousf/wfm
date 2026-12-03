import type { ReportRecord } from './reportLogic';

export interface WorkspaceDriveUploadResult {
  id: string;
  name: string;
  webViewLink?: string;
}

export interface WorkspaceSheetExportResult {
  spreadsheetId: string;
  spreadsheetUrl: string;
  rowsWritten: number;
}

export interface WorkspaceGmailSendResult {
  id: string;
  threadId?: string;
}

export interface WorkspaceCalendarEventResult {
  id: string;
  htmlLink?: string;
  summary?: string;
}

export async function uploadReportSummaryToUserDrive(
  accessToken: string,
  params: { filename: string; content: string; mimeType?: string }
): Promise<WorkspaceDriveUploadResult> {
  const boundary = `balaghat_${Date.now()}`;
  const metadata = {
    name: params.filename,
    mimeType: params.mimeType || 'text/plain; charset=utf-8',
  };

  const body =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${params.mimeType || 'text/plain; charset=utf-8'}\r\n\r\n` +
    `${params.content}\r\n` +
    `--${boundary}--`;

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );

  const data = (await res.json()) as WorkspaceDriveUploadResult & {
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(data.error?.message || `تعذر رفع الملف إلى Google Drive (HTTP ${res.status}).`);
  }
  return data;
}

export async function exportReportsToUserSheet(
  accessToken: string,
  params: { title: string; reports: ReportRecord[]; thresholdMinutes: number }
): Promise<WorkspaceSheetExportResult> {
  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: { title: params.title },
    }),
  });

  const created = (await createRes.json()) as {
    spreadsheetId?: string;
    spreadsheetUrl?: string;
    sheets?: Array<{ properties?: { title?: string } }>;
    error?: { message?: string };
  };
  if (!createRes.ok || !created.spreadsheetId) {
    throw new Error(
      created.error?.message || `تعذر إنشاء جدول Google Sheets (HTTP ${createRes.status}).`
    );
  }

  // Always read the actual first sheet tab title instead of hardcoding 'Sheet1'
  const firstSheetTitle = created.sheets?.[0]?.properties?.title || 'Sheet1';
  const rows: Array<Array<string | number>> = [
    [
      'م',
      'المقاول',
      'نوع البلاغ',
      'الموقع',
      'أمر العمل',
      'تاريخ العملية',
      'وقت البدء',
      'وقت الإسناد',
      'مدة التأخير (د)',
      'الحالة',
      'مشكلة الإسناد',
    ],
    ...params.reports.map((r, idx) => [
      idx + 1,
      r.contractor,
      r.reportType,
      r.location,
      r.workOrder,
      r.operationDate,
      r.operationStartTime,
      r.assignmentTime,
      Number(r.assignmentDelayMinutes) || 0,
      (Number(r.assignmentDelayMinutes) || 0) > params.thresholdMinutes ? 'متجاوز' : 'ضمن الحد',
      r.assignmentIssue || r.reportIssue || '',
    ]),
  ];

  const range = encodeURIComponent(`'${firstSheetTitle}'!A1`);
  const updateRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      created.spreadsheetId
    )}/values/${range}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values: rows }),
    }
  );
  if (!updateRes.ok) {
    const errBody = (await updateRes.json().catch(() => ({}))) as {
      error?: { message?: string };
    };
    throw new Error(
      errBody.error?.message || `تم إنشاء الجدول ولكن تعذر كتابة الصفوف (HTTP ${updateRes.status}).`
    );
  }

  return {
    spreadsheetId: created.spreadsheetId,
    spreadsheetUrl:
      created.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}`,
    rowsWritten: params.reports.length,
  };
}

function encodeBase64UrlUtf8(raw: string): string {
  const bytes = new TextEncoder().encode(raw);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeMimeHeaderUtf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

export async function sendSummaryViaUserGmail(
  accessToken: string,
  params: { to: string; subject: string; body: string }
): Promise<WorkspaceGmailSendResult> {
  const mimeMessage = [
    `To: ${params.to.trim()}`,
    `Subject: ${encodeMimeHeaderUtf8(params.subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    params.body,
  ].join('\r\n');

  const raw = encodeBase64UrlUtf8(mimeMessage);
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  const data = (await res.json()) as WorkspaceGmailSendResult & {
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(data.error?.message || `تعذر إرسال البريد عبر Gmail (HTTP ${res.status}).`);
  }
  return data;
}

export async function createFollowupCalendarEvent(
  accessToken: string,
  params: {
    summary: string;
    description: string;
    startIso: string;
    endIso: string;
  }
): Promise<WorkspaceCalendarEventResult> {
  const res = await fetch(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        summary: params.summary,
        description: params.description,
        start: { dateTime: params.startIso },
        end: { dateTime: params.endIso },
      }),
    }
  );

  const data = (await res.json()) as WorkspaceCalendarEventResult & {
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(
      data.error?.message || `تعذر إنشاء الموعد في Google Calendar (HTTP ${res.status}).`
    );
  }
  return data;
}
