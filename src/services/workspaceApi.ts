import { auth } from './firebase';
import { fetchWorkspaceApi } from './googleAuth';
import type {
  EvaluationSubmission,
  HistoricalCourseBatch,
  LecturerProfile,
  SessionSummary,
} from '../types/evaluation';

function quoteTab(tabName: string): string {
  return `'${tabName.replace(/'/g, "''")}'`;
}

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'item'
  );
}

export function isValidAppsScriptUrl(url: string | undefined | null): boolean {
  const trimmed = (url || '').trim();
  return trimmed.startsWith('https://script.google.com/macros/s/') && trimmed.length > 45;
}

async function callAppsScriptBridge<T = Record<string, unknown>>(
  payload: Record<string, unknown>
): Promise<T> {
  const user = auth.currentUser;
  if (!user) throw new Error('You must be signed in as admin.');
  const idToken = await user.getIdToken();
  const res = await fetch('/api/admin/sheet-bridge', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Sheet bridge request failed (${res.status})`);
  }
  return data;
}

export async function testAppsScriptConnection(
  spreadsheetId: string,
  webhookUrlOverride?: string
): Promise<{ title: string; tabs: string[]; userEmail?: string }> {
  const res = await callAppsScriptBridge<{
    ok: boolean;
    title: string;
    tabs: string[];
    userEmail?: string;
  }>({
    action: 'ping',
    spreadsheetId,
    webhookUrlOverride,
  });
  return {
    title: res.title || 'Google Sheet',
    tabs: res.tabs || [],
    userEmail: res.userEmail,
  };
}

export interface SheetMetadata {
  title: string;
  tabs: Array<{ sheetId: number; title: string }>;
}

export async function getSpreadsheetMetadata(
  spreadsheetId: string,
  clientId?: string
): Promise<SheetMetadata> {
  const id = encodeURIComponent(spreadsheetId.trim());
  const meta = await fetchWorkspaceApi<{
    properties?: { title?: string };
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${id}?fields=properties.title,sheets.properties(sheetId,title)`,
    {},
    { interactive: true, clientId }
  );
  return {
    title: meta.properties?.title || 'Spreadsheet',
    tabs: (meta.sheets || []).map((s) => ({
      sheetId: s.properties?.sheetId ?? 0,
      title: s.properties?.title || 'Sheet1',
    })),
  };
}

function resolveTabName(meta: SheetMetadata, preferred: string): string {
  const exact = meta.tabs.find((t) => t.title.toLowerCase() === preferred.trim().toLowerCase());
  if (exact) return exact.title;
  return meta.tabs[0]?.title || preferred;
}

export function evaluationToSheetRow(ev: EvaluationSubmission): Array<string | number> {
  const customParts: string[] = [];
  if (ev.customAnswers) {
    for (const [k, v] of Object.entries(ev.customAnswers)) {
      if (v && v.trim()) customParts.push(`${k}: ${v.trim()}`);
    }
  }
  const combinedOther = [ev.otherComments, ...customParts].filter(Boolean).join(' | ');
  const fmt = (s: number | null | undefined) => (s === null || s === undefined ? '' : s);
  return [
    ev.course,
    '',
    ev.intakeSerial || ev.intakeLabel,
    ev.subject,
    ev.lecturer,
    fmt(ev.leadScores[0]),
    fmt(ev.leadScores[1]),
    fmt(ev.leadScores[2]),
    fmt(ev.leadScores[3]),
    fmt(ev.leadScores[4]),
    fmt(ev.leadScores[5]),
    ev.commentsLecturer || '',
    ev.suggestions || '',
    fmt(ev.facScores[0]),
    fmt(ev.facScores[1]),
    fmt(ev.facScores[2]),
    fmt(ev.facScores[3]),
    fmt(ev.facScores[4]),
    fmt(ev.facScores[5]),
    ev.followUpCourse || '',
    ev.recommendProg || '',
    combinedOther,
    ev.leadAvg > 0 ? Number(ev.leadAvg.toFixed(4)) : '',
    ev.leadPct > 0 ? Number(ev.leadPct.toFixed(4)) : '',
    ev.facPct > 0 ? Number(ev.facPct.toFixed(4)) : '',
    0,
    0,
    0,
    ev.sessionKey,
    0,
    0,
    0,
    0,
    0,
  ];
}

export async function appendEvaluationsToSheet(
  spreadsheetId: string,
  preferredTab: string,
  submissions: EvaluationSubmission[],
  opts?: { clientId?: string; appsScriptUrl?: string }
): Promise<{ updatedRows: number; tabTitle: string }> {
  if (submissions.length === 0) return { updatedRows: 0, tabTitle: preferredTab };
  const values = submissions.map(evaluationToSheetRow);

  if (isValidAppsScriptUrl(opts?.appsScriptUrl)) {
    const res = await callAppsScriptBridge<{ updatedRows?: number; tabTitle?: string }>({
      action: 'appendRows',
      spreadsheetId,
      sheetName: preferredTab,
      rows: values,
    });
    return {
      updatedRows: res.updatedRows ?? submissions.length,
      tabTitle: res.tabTitle || preferredTab,
    };
  }

  const meta = await getSpreadsheetMetadata(spreadsheetId, opts?.clientId);
  const tabTitle = resolveTabName(meta, preferredTab);
  const id = encodeURIComponent(spreadsheetId.trim());
  const range = encodeURIComponent(`${quoteTab(tabTitle)}!A1:AH1`);

  const res = await fetchWorkspaceApi<{ updates?: { updatedRows?: number } }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      body: JSON.stringify({ values }),
    },
    { interactive: true, clientId: opts?.clientId }
  );

  return {
    updatedRows: res.updates?.updatedRows ?? submissions.length,
    tabTitle,
  };
}

function parseSerialOrLabel(raw: string): { serial: number; ym: string; label: string } {
  const trimmed = (raw || '').trim();
  const num = Number(trimmed);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  if (Number.isFinite(num) && num > 30000 && num < 70000) {
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.round(num) * 86400000);
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth();
    return {
      serial: Math.round(num),
      ym: `${y}-${String(m + 1).padStart(2, '0')}`,
      label: `${months[m]} ${y}`,
    };
  }
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const mi = Number(isoMatch[2]) - 1;
    if (mi >= 0 && mi < 12) {
      const target = Date.UTC(y, mi, 1);
      const serial = Math.round((target - Date.UTC(1899, 11, 30)) / 86400000);
      return { serial, ym: `${y}-${String(mi + 1).padStart(2, '0')}`, label: `${months[mi]} ${y}` };
    }
  }
  const parts = trimmed.split(/[\s/-]+/);
  if (parts.length >= 2) {
    const mi = months.findIndex((m) => m.toLowerCase() === parts[0].slice(0, 3).toLowerCase());
    const y = Number(parts[1]);
    if (mi >= 0 && y >= 2000 && y <= 2100) {
      const target = Date.UTC(y, mi, 1);
      const serial = Math.round((target - Date.UTC(1899, 11, 30)) / 86400000);
      return { serial, ym: `${y}-${String(mi + 1).padStart(2, '0')}`, label: `${months[mi]} ${y}` };
    }
  }
  return { serial: 0, ym: trimmed || '0000-00', label: trimmed || 'Unknown' };
}

function isMeaningfulComment(txt: string | undefined): boolean {
  if (!txt) return false;
  const t = txt.trim();
  if (t.length <= 1) return false;
  const low = t.toLowerCase().replace(/[.!]+$/, '');
  return !['-', '--', 'nil', 'none', 'n/a', 'na', 'no', 'nothing', 'nope', 'no comment', 'no comments', 'n.a'].includes(
    low
  );
}

function aggregateRowsIntoBatches(rows: Array<Array<string | number>>): {
  batches: HistoricalCourseBatch[];
  totalRows: number;
} {
  if (rows.length <= 1) return { batches: [], totalRows: 0 };

  const sessionMap = new Map<string, SessionSummary>();
  let totalRows = 0;

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.length < 5) continue;
    const course = String(row[0] ?? '').trim();
    const intakeRaw = String(row[2] ?? '').trim();
    const subject = String(row[3] ?? '').trim();
    const lecturer = String(row[4] ?? '').trim();
    if (!course || !lecturer) continue;
    totalRows++;

    const { serial, ym, label } = parseSerialOrLabel(intakeRaw);
    const key = `${course}|${serial}|${subject}|${lecturer}`;

    let s = sessionMap.get(key);
    if (!s) {
      s = {
        key,
        course,
        intakeSerial: serial,
        intakeYm: ym,
        intakeLabel: label,
        subject,
        lecturer,
        count: 0,
        leadSums: [0, 0, 0, 0, 0, 0],
        leadCnts: [0, 0, 0, 0, 0, 0],
        leadDistFlat: new Array(30).fill(0),
        facSums: [0, 0, 0, 0, 0, 0],
        facCnts: [0, 0, 0, 0, 0, 0],
        recYes: 0,
        recNo: 0,
        comments: [],
        suggestions: [],
        otherComments: [],
        followUps: [],
      };
      sessionMap.set(key, s);
    }
    s.count++;
    for (let i = 0; i < 6; i++) {
      const lv = Number(row[5 + i]);
      if (Number.isFinite(lv) && lv > 0 && lv <= 5) {
        s.leadSums[i] += lv;
        s.leadCnts[i]++;
        const bucket = Math.max(1, Math.min(5, Math.round(lv))) - 1;
        s.leadDistFlat[i * 5 + bucket]++;
      }
      const fv = Number(row[13 + i]);
      if (Number.isFinite(fv) && fv > 0 && fv <= 5) {
        s.facSums[i] += fv;
        s.facCnts[i]++;
      }
    }
    const rec = String(row[20] ?? '').trim().toLowerCase();
    if (rec.startsWith('yes')) s.recYes++;
    else if (rec.startsWith('no')) s.recNo++;

    const c1 = String(row[11] ?? '').trim();
    const c2 = String(row[12] ?? '').trim();
    const c3 = String(row[21] ?? '').trim();
    const c4 = String(row[19] ?? '').trim();
    if (isMeaningfulComment(c1)) s.comments.push(c1);
    if (isMeaningfulComment(c2)) s.suggestions.push(c2);
    if (isMeaningfulComment(c3)) s.otherComments.push(c3);
    if (isMeaningfulComment(c4)) s.followUps.push(c4);
  }

  const byCourse = new Map<string, SessionSummary[]>();
  for (const s of sessionMap.values()) {
    s.leadSums = s.leadSums.map((x) => Math.round(x * 1000) / 1000);
    s.facSums = s.facSums.map((x) => Math.round(x * 1000) / 1000);
    const list = byCourse.get(s.course) || [];
    list.push(s);
    byCourse.set(s.course, list);
  }

  const now = new Date().toISOString();
  const batches: HistoricalCourseBatch[] = [];
  for (const [course, sessions] of byCourse.entries()) {
    sessions.sort(
      (a, b) =>
        b.intakeYm.localeCompare(a.intakeYm) ||
        a.subject.localeCompare(b.subject) ||
        a.lecturer.localeCompare(b.lecturer)
    );
    batches.push({
      id: slugify(course),
      course,
      sessionCount: sessions.length,
      responseCount: sessions.reduce((acc, x) => acc + x.count, 0),
      sessions,
      updatedAt: now,
    });
  }

  return { batches, totalRows };
}

export async function pullEvaluationsFromSheet(
  spreadsheetId: string,
  preferredTab: string,
  opts?: { clientId?: string; appsScriptUrl?: string }
): Promise<{ batches: HistoricalCourseBatch[]; totalRows: number; tabTitle: string }> {
  if (isValidAppsScriptUrl(opts?.appsScriptUrl)) {
    const res = await callAppsScriptBridge<{
      rows?: Array<Array<string | number>>;
      tabTitle?: string;
    }>({
      action: 'pullEvaluations',
      spreadsheetId,
      sheetName: preferredTab,
    });
    const { batches, totalRows } = aggregateRowsIntoBatches(res.rows || []);
    return { batches, totalRows, tabTitle: res.tabTitle || preferredTab };
  }

  const meta = await getSpreadsheetMetadata(spreadsheetId, opts?.clientId);
  const tabTitle = resolveTabName(meta, preferredTab);
  const id = encodeURIComponent(spreadsheetId.trim());
  const range = encodeURIComponent(`${quoteTab(tabTitle)}!A1:AH25000`);

  const data = await fetchWorkspaceApi<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${range}?valueRenderOption=UNFORMATTED_VALUE`,
    {},
    { interactive: true, clientId: opts?.clientId }
  );

  const { batches, totalRows } = aggregateRowsIntoBatches(data.values || []);
  return { batches, totalRows, tabTitle };
}

export async function syncLecturersToSheet(
  spreadsheetId: string,
  preferredTab: string,
  lecturers: LecturerProfile[],
  opts?: { clientId?: string; appsScriptUrl?: string }
): Promise<{ rowCount: number; tabTitle: string }> {
  const values: string[][] = [
    ['Lecturer', 'Email', 'Courses', 'Historical_Responses', 'Active'],
    ...lecturers
      .slice()
      .sort((a, b) => b.historicalResponses - a.historicalResponses || a.name.localeCompare(b.name))
      .map((l) => [
        l.name,
        l.email || '',
        (l.courses || []).join(', '),
        String(l.historicalResponses || 0),
        l.active ? 'Yes' : 'No',
      ]),
  ];

  if (isValidAppsScriptUrl(opts?.appsScriptUrl)) {
    const res = await callAppsScriptBridge<{ rowCount?: number; tabTitle?: string }>({
      action: 'pushLecturers',
      spreadsheetId,
      lecturersTab: preferredTab,
      values,
    });
    return { rowCount: res.rowCount ?? lecturers.length, tabTitle: res.tabTitle || preferredTab };
  }

  const meta = await getSpreadsheetMetadata(spreadsheetId, opts?.clientId);
  const tabTitle = resolveTabName(meta, preferredTab);
  const id = encodeURIComponent(spreadsheetId.trim());
  const range = encodeURIComponent(`${quoteTab(tabTitle)}!A1:E${values.length + 10}`);
  await fetchWorkspaceApi(
    `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${range}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      body: JSON.stringify({ values }),
    },
    { interactive: true, clientId: opts?.clientId }
  );
  return { rowCount: lecturers.length, tabTitle };
}

export async function pullLecturersFromSheet(
  spreadsheetId: string,
  preferredTab: string,
  opts?: { clientId?: string; appsScriptUrl?: string }
): Promise<Array<{ name: string; email: string; courses: string[]; active: boolean }>> {
  let rows: Array<Array<string | number>> = [];

  if (isValidAppsScriptUrl(opts?.appsScriptUrl)) {
    const res = await callAppsScriptBridge<{ rows?: Array<Array<string | number>> }>({
      action: 'pullLecturers',
      spreadsheetId,
      lecturersTab: preferredTab,
    });
    rows = res.rows || [];
  } else {
    const meta = await getSpreadsheetMetadata(spreadsheetId, opts?.clientId);
    const tabTitle = resolveTabName(meta, preferredTab);
    const id = encodeURIComponent(spreadsheetId.trim());
    const range = encodeURIComponent(`${quoteTab(tabTitle)}!A2:E500`);
    const data = await fetchWorkspaceApi<{ values?: string[][] }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${range}`,
      {},
      { interactive: true, clientId: opts?.clientId }
    );
    rows = data.values || [];
  }

  return rows
    .map((r) => ({
      name: String(r[0] ?? '').trim(),
      email: String(r[1] ?? '').trim(),
      courses: String(r[2] ?? '')
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean),
      active: String(r[4] ?? 'Yes').trim().toLowerCase() !== 'no',
    }))
    .filter((l) => l.name);
}

function encodeBase64UrlUtf8(mime: string): string {
  const bytes = new TextEncoder().encode(mime);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function wrapBase64(b64: string): string {
  return b64.replace(/(.{76})/g, '$1\r\n');
}

export async function sendPdfReportEmail(
  params: {
    to: string;
    cc?: string;
    subject: string;
    bodyText: string;
    pdfFilename: string;
    pdfBase64: string;
  },
  opts?: { clientId?: string; appsScriptUrl?: string }
): Promise<{ id: string; threadId?: string }> {
  if (isValidAppsScriptUrl(opts?.appsScriptUrl)) {
    const res = await callAppsScriptBridge<{ ok: boolean; id?: string }>({
      action: 'sendPdfEmail',
      to: params.to.trim(),
      cc: params.cc?.trim() || '',
      subject: params.subject.trim(),
      bodyText: params.bodyText,
      pdfFilename: params.pdfFilename,
      pdfBase64: params.pdfBase64,
    });
    return { id: res.id || `gas_${Date.now()}` };
  }

  const boundary = `noesis_eval_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const safeFilename = params.pdfFilename.replace(/["\r\n]/g, '');
  const cleanSubject = params.subject.replace(/[\r\n]/g, ' ');
  const headers = [
    `To: ${params.to.trim()}`,
    ...(params.cc && params.cc.trim() ? [`Cc: ${params.cc.trim()}`] : []),
    `Subject: =?UTF-8?B?${btoa(unescape(encodeURIComponent(cleanSubject)))}?=`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
  ];

  const mime = [
    ...headers,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 7bit',
    '',
    params.bodyText,
    '',
    `--${boundary}`,
    `Content-Type: application/pdf; name="${safeFilename}"`,
    'Content-Transfer-Encoding: base64',
    `Content-Disposition: attachment; filename="${safeFilename}"`,
    '',
    wrapBase64(params.pdfBase64),
    '',
    `--${boundary}--`,
  ].join('\r\n');

  const raw = encodeBase64UrlUtf8(mime);
  return fetchWorkspaceApi<{ id: string; threadId?: string }>(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    {
      method: 'POST',
      body: JSON.stringify({ raw }),
    },
    { interactive: true, clientId: opts?.clientId }
  );
}
