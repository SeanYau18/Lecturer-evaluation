import React, { useEffect, useMemo, useState } from 'react';
import { deleteDoc, doc, setDoc, updateDoc } from 'firebase/firestore';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sheet,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { db, GCP_PROJECT_ID, handleFirestoreError, OperationType } from '../services/firebase';
import {
  hasValidAccessToken,
  initGoogleAuth,
  resolveClientId,
  revokeAccessToken,
} from '../services/googleAuth';
import {
  appendEvaluationsToSheet,
  isValidAppsScriptUrl,
  pullEvaluationsFromSheet,
  pullLecturersFromSheet,
  syncLecturersToSheet,
  testAppsScriptConnection,
} from '../services/workspaceApi';
import type {
  EmailLog,
  EvaluationSubmission,
  LecturerProfile,
  WorkspaceSettings,
} from '../types/evaluation';
import { ConfirmModal } from './ConfirmModal';
import { GoogleAuthorizeButton } from './GoogleAuthorizeButton';

interface AdminSyncDirectoryPanelProps {
  settings: WorkspaceSettings;
  evaluations: EvaluationSubmission[];
  lecturers: LecturerProfile[];
  emailLogs: EmailLog[];
  workspaceAuthorized: boolean;
  onAuthorizeWorkspace: () => Promise<void>;
  onWorkspaceRevoked: () => void;
}

const APPS_SCRIPT_SNIPPET = `function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    var action = data.action || 'appendRows';
    var ss = SpreadsheetApp.openById(data.spreadsheetId);

    if (action === 'ping') {
      return jsonOut({
        ok: true,
        title: ss.getName(),
        tabs: ss.getSheets().map(function(s) { return s.getName(); }),
        userEmail: Session.getActiveUser().getEmail()
      });
    }

    if (action === 'appendRows') {
      var evalSheet = ss.getSheetByName(data.sheetName || 'Evaluations') || ss.getSheets()[0];
      var rows = data.rows || (data.row ? [data.row] : []);
      if (rows.length > 0) {
        evalSheet.getRange(evalSheet.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
      }
      return jsonOut({ ok: true, updatedRows: rows.length, tabTitle: evalSheet.getName() });
    }

    if (action === 'pullEvaluations') {
      var srcSheet = ss.getSheetByName(data.sheetName || 'Evaluations') || ss.getSheets()[0];
      var lastRow = srcSheet.getLastRow();
      var lastCol = Math.min(34, srcSheet.getLastColumn() || 34);
      var rawRows = lastRow > 0 ? srcSheet.getRange(1, 1, lastRow, lastCol).getValues() : [];
      var formatted = rawRows.map(function(r) {
        return r.map(function(cell) {
          if (cell instanceof Date) {
            return Utilities.formatDate(cell, Session.getScriptTimeZone(), 'yyyy-MM');
          }
          return cell === null || cell === undefined ? '' : cell;
        });
      });
      return jsonOut({ ok: true, rows: formatted, tabTitle: srcSheet.getName() });
    }

    if (action === 'pushLecturers') {
      var lecTab = data.lecturersTab || 'Lecturers';
      var lecSheet = ss.getSheetByName(lecTab) || ss.insertSheet(lecTab);
      var values = data.values || [];
      lecSheet.clearContents();
      if (values.length > 0) {
        lecSheet.getRange(1, 1, values.length, values[0].length).setValues(values);
      }
      return jsonOut({ ok: true, rowCount: Math.max(0, values.length - 1), tabTitle: lecSheet.getName() });
    }

    if (action === 'pullLecturers') {
      var lTab = ss.getSheetByName(data.lecturersTab || 'Lecturers');
      if (!lTab || lTab.getLastRow() < 2) return jsonOut({ ok: true, rows: [] });
      var lRows = lTab.getRange(2, 1, lTab.getLastRow() - 1, 5).getValues();
      return jsonOut({ ok: true, rows: lRows });
    }

    if (action === 'sendPdfEmail') {
      var bytes = Utilities.base64Decode(data.pdfBase64);
      var pdfBlob = Utilities.newBlob(bytes, 'application/pdf', data.pdfFilename || 'Evaluation_Summary.pdf');
      var opts = { attachments: [pdfBlob] };
      if (data.cc) opts.cc = data.cc;
      GmailApp.sendEmail(data.to, data.subject, data.bodyText, opts);
      return jsonOut({ ok: true, id: 'gmail_' + Date.now() });
    }

    return jsonOut({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonOut({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}`;

type ConfirmAction =
  | { kind: 'push-evals' }
  | { kind: 'pull-evals' }
  | { kind: 'push-lecturers' }
  | { kind: 'pull-lecturers' }
  | { kind: 'delete-eval'; evalItem: EvaluationSubmission };

export function AdminSyncDirectoryPanel({
  settings,
  evaluations,
  lecturers,
  emailLogs,
  workspaceAuthorized,
  onAuthorizeWorkspace,
  onWorkspaceRevoked,
}: AdminSyncDirectoryPanelProps) {
  const [settingsDraft, setSettingsDraft] = useState<WorkspaceSettings>(settings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [testingBridge, setTestingBridge] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [copiedScript, setCopiedScript] = useState(false);
  const [showScriptCode, setShowScriptCode] = useState(false);

  // Lecturer Directory editing
  const [lecSearch, setLecSearch] = useState('');
  const [lecEmailEdits, setLecEmailEdits] = useState<Record<string, string>>({});
  const [newLecName, setNewLecName] = useState('');
  const [newLecEmail, setNewLecEmail] = useState('');
  const [newLecCourses, setNewLecCourses] = useState('');
  const [savingLecId, setSavingLecId] = useState('');

  useEffect(() => {
    setSettingsDraft(settings);
  }, [settings]);

  const unsyncedEvaluations = useMemo(
    () => evaluations.filter((e) => !e.syncedToSheet),
    [evaluations]
  );

  const filteredLecturers = useMemo(() => {
    const q = lecSearch.trim().toLowerCase();
    return lecturers
      .slice()
      .sort((a, b) => b.historicalResponses - a.historicalResponses || a.name.localeCompare(b.name))
      .filter((l) => {
        if (!q) return true;
        return (
          l.name.toLowerCase().includes(q) ||
          l.email.toLowerCase().includes(q) ||
          l.courses.join(' ').toLowerCase().includes(q)
        );
      });
  }, [lecturers, lecSearch]);

  const appsScriptUrl = (settingsDraft.appsScriptWebhookUrl || settings.appsScriptWebhookUrl || '').trim();
  const hasAppsScript = isValidAppsScriptUrl(appsScriptUrl);
  const effectiveClientId = resolveClientId(settingsDraft.googleClientId || settings.googleClientId);
  const hasAnySheetConnection = hasAppsScript || Boolean(effectiveClientId);
  const isWorkspaceOAuthConnected = workspaceAuthorized || hasValidAccessToken();
  const sheetUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
    settingsDraft.spreadsheetId || settings.spreadsheetId
  )}/edit`;

  async function saveSettingsToFirestore(nextDraft: WorkspaceSettings) {
    const updated: WorkspaceSettings = {
      ...nextDraft,
      spreadsheetId: nextDraft.spreadsheetId.trim(),
      evaluationsTab: nextDraft.evaluationsTab.trim() || 'Evaluations',
      lecturersTab: nextDraft.lecturersTab.trim() || 'Lecturers',
      googleClientId: (nextDraft.googleClientId || '').trim(),
      appsScriptWebhookUrl: (nextDraft.appsScriptWebhookUrl || '').trim(),
      updatedAt: new Date().toISOString(),
    };
    await setDoc(doc(db, 'settings', 'workspace'), updated, { merge: true });
    if (updated.googleClientId) {
      initGoogleAuth(updated.googleClientId);
    }
    return updated;
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    setStatusMsg('');
    setErrorMsg('');
    try {
      await saveSettingsToFirestore(settingsDraft);
      setStatusMsg('Settings saved.');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'settings/workspace');
      } catch (wrapped) {
        setErrorMsg(wrapped instanceof Error ? wrapped.message : 'Failed to save settings.');
      }
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSaveAndTestBridge() {
    setTestingBridge(true);
    setStatusMsg('');
    setErrorMsg('');
    try {
      const url = (settingsDraft.appsScriptWebhookUrl || '').trim();
      if (!isValidAppsScriptUrl(url)) {
        throw new Error('Please paste a valid Google Apps Script Web App URL starting with https://script.google.com/macros/s/ and ending with /exec');
      }
      await saveSettingsToFirestore(settingsDraft);
      const info = await testAppsScriptConnection(
        settingsDraft.spreadsheetId || settings.spreadsheetId,
        url
      );
      setStatusMsg(
        `Connected! Verified spreadsheet "${info.title}" (tabs: ${info.tabs.join(', ')}). Auto-sync & Gmail PDF sending are now active!`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Connection test failed.');
    } finally {
      setTestingBridge(false);
    }
  }

  async function handleSaveLecturer(lec: LecturerProfile, overrides?: Partial<LecturerProfile>) {
    setSavingLecId(lec.id);
    setErrorMsg('');
    try {
      const updatedEmail =
        overrides?.email !== undefined
          ? overrides.email
          : lecEmailEdits[lec.id] !== undefined
          ? lecEmailEdits[lec.id]
          : lec.email;
      await setDoc(
        doc(db, 'lecturers', lec.id),
        {
          name: lec.name,
          fullName: lec.fullName || lec.name,
          email: updatedEmail.trim(),
          courses: overrides?.courses ?? lec.courses,
          historicalResponses: lec.historicalResponses || 0,
          active: overrides?.active ?? lec.active,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      setStatusMsg(`Updated ${lec.name} in Lecturer Directory.`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `lecturers/${lec.id}`);
      } catch (wrapped) {
        setErrorMsg(wrapped instanceof Error ? wrapped.message : 'Failed to save lecturer.');
      }
    } finally {
      setSavingLecId('');
    }
  }

  async function handleAddLecturer(e: React.FormEvent) {
    e.preventDefault();
    const name = newLecName.trim();
    if (!name) return;
    setErrorMsg('');
    const id =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || `lec-${Date.now()}`;
    try {
      await setDoc(doc(db, 'lecturers', id), {
        name,
        fullName: name,
        email: newLecEmail.trim(),
        courses: newLecCourses
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean),
        historicalResponses: 0,
        active: true,
        updatedAt: new Date().toISOString(),
      });
      setNewLecName('');
      setNewLecEmail('');
      setNewLecCourses('');
      setStatusMsg(`Added ${name} to Lecturer Directory.`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `lecturers/${id}`);
      } catch (wrapped) {
        setErrorMsg(wrapped instanceof Error ? wrapped.message : 'Failed to add lecturer.');
      }
    }
  }

  async function executeConfirmedAction() {
    if (!confirmAction) return;
    setBusyAction(true);
    setErrorMsg('');
    setStatusMsg('');
    const opts = {
      clientId: effectiveClientId,
      appsScriptUrl,
    };
    const sheetId = settingsDraft.spreadsheetId || settings.spreadsheetId;

    try {
      if (confirmAction.kind === 'push-evals') {
        const res = await appendEvaluationsToSheet(
          sheetId,
          settingsDraft.evaluationsTab || 'Evaluations',
          unsyncedEvaluations,
          opts
        );
        const now = new Date().toISOString();
        for (const ev of unsyncedEvaluations) {
          await updateDoc(doc(db, 'evaluations', ev.id), {
            syncedToSheet: true,
            syncedAt: now,
          });
        }
        await setDoc(
          doc(db, 'settings', 'workspace'),
          { lastSheetSyncAt: now, updatedAt: now },
          { merge: true }
        );
        setStatusMsg(
          `Synced ${res.updatedRows} student evaluation(s) to "${settingsDraft.spreadsheetTitle}" (${res.tabTitle} tab).`
        );
      } else if (confirmAction.kind === 'pull-evals') {
        const pulled = await pullEvaluationsFromSheet(
          sheetId,
          settingsDraft.evaluationsTab || 'Evaluations',
          opts
        );
        for (const b of pulled.batches) {
          await setDoc(doc(db, 'historicalCourseBatches', b.id), {
            course: b.course,
            sessionCount: b.sessionCount,
            responseCount: b.responseCount,
            sessions: b.sessions,
            updatedAt: b.updatedAt || new Date().toISOString(),
          });
        }
        const now = new Date().toISOString();
        await setDoc(
          doc(db, 'settings', 'workspace'),
          { lastSheetSyncAt: now, updatedAt: now },
          { merge: true }
        );
        setStatusMsg(
          `Refreshed analytics cache from Google Sheet "${pulled.tabTitle}" (${pulled.totalRows.toLocaleString()} rows across ${pulled.batches.length} courses).`
        );
      } else if (confirmAction.kind === 'push-lecturers') {
        const res = await syncLecturersToSheet(
          sheetId,
          settingsDraft.lecturersTab || 'Lecturers',
          lecturers,
          opts
        );
        setStatusMsg(`Exported ${res.rowCount} lecturers to Google Sheet (${res.tabTitle} tab).`);
      } else if (confirmAction.kind === 'pull-lecturers') {
        const rows = await pullLecturersFromSheet(
          sheetId,
          settingsDraft.lecturersTab || 'Lecturers',
          opts
        );
        let updatedCount = 0;
        const now = new Date().toISOString();
        for (const row of rows) {
          const match = lecturers.find((l) => l.name.toLowerCase() === row.name.toLowerCase());
          const id =
            match?.id ||
            row.name
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-+|-+$/g, '');
          if (!id) continue;
          await setDoc(
            doc(db, 'lecturers', id),
            {
              name: match?.name || row.name,
              fullName: match?.fullName || row.name,
              email: row.email || match?.email || '',
              courses: row.courses.length > 0 ? row.courses : match?.courses || [],
              historicalResponses: match?.historicalResponses || 0,
              active: row.active,
              updatedAt: now,
            },
            { merge: true }
          );
          updatedCount++;
        }
        setStatusMsg(`Imported ${updatedCount} lecturer entries from Google Sheet.`);
      } else if (confirmAction.kind === 'delete-eval') {
        await deleteDoc(doc(db, 'evaluations', confirmAction.evalItem.id));
        setStatusMsg('Deleted evaluation submission.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setBusyAction(false);
      setConfirmAction(null);
    }
  }

  function buildConfirmProps() {
    if (!confirmAction) return null;
    const targetSheet = `${settingsDraft.spreadsheetTitle || 'Lecturer Evaluation Database'} (${
      settingsDraft.evaluationsTab || 'Evaluations'
    })`;
    if (confirmAction.kind === 'push-evals') {
      return {
        title: 'Sync Pending Evaluations to Google Sheet',
        description:
          'Append all unsynced student evaluation submissions directly to your Google Drive spreadsheet in Agent Folder → Noesis.',
        actionLabel: 'Append rows to Google Sheet',
        targetLabel: targetSheet,
        itemCountLabel: `${unsyncedEvaluations.length} new evaluation row(s)`,
        confirmText: 'Sync to Sheet',
        tone: 'primary' as const,
      };
    }
    if (confirmAction.kind === 'pull-evals') {
      return {
        title: 'Refresh Analytics from Google Sheet',
        description:
          'Reads all rows from your Google Sheet Evaluations tab and refreshes the analytics & report cache with any edits made in Sheets.',
        actionLabel: 'Read Google Sheet & refresh analytics cache',
        targetLabel: targetSheet,
        itemCountLabel: 'All rows in Evaluations tab',
        confirmText: 'Refresh from Sheet',
        tone: 'primary' as const,
      };
    }
    if (confirmAction.kind === 'push-lecturers') {
      return {
        title: 'Sync Lecturer Directory to Google Sheet',
        description: 'Writes your current Lecturer Directory and email addresses to the Lecturers tab.',
        actionLabel: 'Update Lecturers tab in Google Sheet',
        targetLabel: `${settingsDraft.spreadsheetTitle} (${settingsDraft.lecturersTab || 'Lecturers'})`,
        itemCountLabel: `${lecturers.length} lecturer profiles`,
        confirmText: 'Update Sheet Tab',
        tone: 'primary' as const,
      };
    }
    if (confirmAction.kind === 'pull-lecturers') {
      return {
        title: 'Import Lecturer Emails from Google Sheet',
        description: 'Imports lecturer email addresses and active status from the Lecturers tab into the Admin Directory.',
        actionLabel: 'Import from Lecturers tab',
        targetLabel: `${settingsDraft.spreadsheetTitle} (${settingsDraft.lecturersTab || 'Lecturers'})`,
        itemCountLabel: 'All rows in Lecturers tab',
        confirmText: 'Import Directory',
        tone: 'primary' as const,
      };
    }
    return {
      title: 'Delete Student Submission',
      description: 'Permanently delete this live submission from the portal database.',
      actionLabel: 'Delete submission record',
      targetLabel: `${confirmAction.evalItem.course} · ${confirmAction.evalItem.subject} · ${confirmAction.evalItem.lecturer}`,
      itemCountLabel: '1 evaluation submission',
      confirmText: 'Delete',
      tone: 'danger' as const,
    };
  }

  const modalProps = buildConfirmProps();

  return (
    <div className="stack">
      {statusMsg && (
        <div className="alert alert-success">
          <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{statusMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="alert alert-error" role="alert">
          <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Google Sheet & Gmail Direct Connection Card */}
      <section className="card">
        <div className="card-header">
          <div>
            <div className="row" style={{ marginBottom: 4 }}>
              <Sheet size={18} color="var(--success)" />
              <span className="badge badge-success">Agent Folder → Noesis</span>
              {hasAppsScript ? (
                <span className="badge badge-success">Live Auto-Sync &amp; Gmail Connected</span>
              ) : (
                <span className="badge badge-warn">Setup Required (1 Minute)</span>
              )}
              {unsyncedEvaluations.length > 0 && (
                <span className="badge badge-warn">
                  {unsyncedEvaluations.length} Pending Sheet Sync
                </span>
              )}
            </div>
            <h2 className="card-title">{settingsDraft.spreadsheetTitle || 'Lecturer Evaluation Database'}</h2>
            <p className="card-desc">
              Connect directly through your Google Sheet&apos;s built-in Apps Script so every student evaluation syncs automatically in real time and PDF reports email straight from your Gmail.
            </p>
          </div>
          <div className="row">
            <a href={sheetUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
              <ExternalLink size={15} /> Open Google Sheet
            </a>
          </div>
        </div>

        {/* Simple 1-Minute Apps Script Setup Box */}
        <div
          style={{
            padding: '1.1rem 1.15rem',
            background: hasAppsScript ? 'var(--bg-canvas)' : 'var(--accent-gold-soft)',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-hairline)',
            marginBottom: '1.25rem',
          }}
        >
          <div className="row-between" style={{ marginBottom: '0.6rem' }}>
            <div className="row">
              <Sparkles size={16} color="var(--accent-gold)" />
              <strong style={{ fontSize: '0.94rem' }}>
                {hasAppsScript
                  ? 'Google Sheet & Gmail Bridge Active'
                  : '1-Minute Setup: Connect Google Sheet & Gmail (No Cloud Console Needed)'}
              </strong>
            </div>
            <div className="row">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={async () => {
                  await navigator.clipboard.writeText(APPS_SCRIPT_SNIPPET);
                  setCopiedScript(true);
                  window.setTimeout(() => setCopiedScript(false), 2500);
                }}
              >
                {copiedScript ? <Check size={14} /> : <Copy size={14} />}
                {copiedScript ? 'Copied Script!' : '1. Copy Script'}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowScriptCode((v) => !v)}
              >
                {showScriptCode ? 'Hide Code' : 'View Code'}
              </button>
            </div>
          </div>

          <ol style={{ margin: '0 0 0.85rem', paddingLeft: '1.25rem', fontSize: '0.86rem', lineHeight: 1.65, color: 'var(--ink-primary)' }}>
            <li>
              Click <strong>1. Copy Script</strong> above, then open{' '}
              <a href={sheetUrl} target="_blank" rel="noopener noreferrer">
                <strong>Lecturer Evaluation Database</strong>
              </a>{' '}
              in Google Sheets.
            </li>
            <li>
              In the Google Sheet top menu, click <strong>Extensions → Apps Script</strong>, delete any existing text in <code>Code.gs</code>, paste the copied script, and press <strong>Save</strong>.
            </li>
            <li>
              Click the blue <strong>Deploy → New deployment</strong> button → click the gear icon → choose <strong>Web app</strong> → set <em>Execute as</em>: <strong>Me</strong> and <em>Who has access</em>: <strong>Anyone</strong> → click <strong>Deploy</strong> and approve Google&apos;s permission popup.
            </li>
            <li>
              Copy the <strong>Web app URL</strong> (ends with <code>/exec</code>), paste it below, and click <strong>Save &amp; Test Connection</strong>.
            </li>
          </ol>

          {showScriptCode && <pre className="code-block" style={{ marginBottom: '0.85rem' }}>{APPS_SCRIPT_SNIPPET}</pre>}

          <div className="row" style={{ alignItems: 'flex-end' }}>
            <div className="field" style={{ flex: '1 1 320px' }}>
              <label htmlFor="set-webhook">Google Apps Script Web App URL</label>
              <input
                id="set-webhook"
                className="input"
                placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                value={settingsDraft.appsScriptWebhookUrl || ''}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, appsScriptWebhookUrl: e.target.value })
                }
              />
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleSaveAndTestBridge}
              disabled={testingBridge}
            >
              {testingBridge ? <span className="spinner" /> : <CheckCircle2 size={15} />}
              {testingBridge ? 'Testing...' : 'Save & Test Connection'}
            </button>
          </div>
        </div>

        {/* Action buttons */}
        <div className="row" style={{ gap: '0.75rem', marginBottom: '1.15rem' }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={unsyncedEvaluations.length === 0 || !hasAnySheetConnection}
            onClick={() => setConfirmAction({ kind: 'push-evals' })}
          >
            <Upload size={15} /> Sync Pending to Google Sheet ({unsyncedEvaluations.length})
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!hasAnySheetConnection}
            onClick={() => setConfirmAction({ kind: 'pull-evals' })}
          >
            <RefreshCw size={15} /> Refresh Analytics from Google Sheet
          </button>
        </div>

        <form onSubmit={handleSaveSettings} className="stack">
          <div className="form-grid-3">
            <div className="field">
              <label htmlFor="set-sheet-id">Google Spreadsheet ID</label>
              <input
                id="set-sheet-id"
                className="input"
                value={settingsDraft.spreadsheetId}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, spreadsheetId: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="set-eval-tab">Evaluations Tab Name</label>
              <input
                id="set-eval-tab"
                className="input"
                value={settingsDraft.evaluationsTab}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, evaluationsTab: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="set-lec-tab">Lecturers Tab Name</label>
              <input
                id="set-lec-tab"
                className="input"
                value={settingsDraft.lecturersTab}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, lecturersTab: e.target.value })}
              />
            </div>
          </div>

          <details style={{ fontSize: '0.85rem', color: 'var(--ink-secondary)' }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
              Advanced Alternative: Browser OAuth Client ID (only if not using Apps Script above)
            </summary>
            <div className="stack" style={{ marginTop: '0.75rem' }}>
              <div className="row" style={{ alignItems: 'flex-end' }}>
                <div className="field" style={{ flex: 1 }}>
                  <label htmlFor="set-client-id">Google OAuth 2.0 Web Client ID</label>
                  <input
                    id="set-client-id"
                    className="input"
                    placeholder="1234567890-xxxx.apps.googleusercontent.com"
                    value={settingsDraft.googleClientId || ''}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, googleClientId: e.target.value })
                    }
                  />
                </div>
                {effectiveClientId && !isWorkspaceOAuthConnected && (
                  <GoogleAuthorizeButton
                    onClick={() => {
                      setErrorMsg('');
                      onAuthorizeWorkspace().catch((err) =>
                        setErrorMsg(err instanceof Error ? err.message : 'Workspace authorization failed.')
                      );
                    }}
                    label="Authorize Browser OAuth"
                  />
                )}
                {isWorkspaceOAuthConnected && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      revokeAccessToken();
                      onWorkspaceRevoked();
                    }}
                  >
                    Disconnect OAuth Token
                  </button>
                )}
              </div>
              <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                Manage clients in{' '}
                <a
                  href={`https://console.cloud.google.com/auth/clients?project=${GCP_PROJECT_ID}&utm_source=antigravity`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Google Cloud OAuth Clients
                </a>
                .
              </span>
            </div>
          </details>

          <div className="row-between">
            <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
              {settings.lastSheetSyncAt
                ? `Last synced: ${new Date(settings.lastSheetSyncAt).toLocaleString()}`
                : 'Ready to connect'}
            </span>
            <button type="submit" className="btn btn-secondary" disabled={savingSettings}>
              {savingSettings ? <span className="spinner" /> : <Save size={15} />}
              Save Sheet Settings
            </button>
          </div>
        </form>
      </section>

      {/* Recent Live Student Submissions */}
      <section className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Live Student Submissions ({evaluations.length})</h3>
            <p className="card-desc">
              New evaluations collected through the shareable student evaluation page.
            </p>
          </div>
        </div>
        {evaluations.length === 0 ? (
          <div className="empty-state">
            No live submissions collected yet. Share your student link or QR code from the Form Builder tab to start collecting responses.
          </div>
        ) : (
          <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Submitted</th>
                  <th>Course · Subject</th>
                  <th>Intake</th>
                  <th>Lecturer</th>
                  <th>Avg Score</th>
                  <th>Sheet Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {evaluations.slice(0, 50).map((ev) => (
                  <tr key={ev.id}>
                    <td style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)' }} className="tabular">
                      {new Date(ev.submittedAt).toLocaleString()}
                    </td>
                    <td>
                      <strong>{ev.course}</strong> · {ev.subject}
                    </td>
                    <td>{ev.intakeLabel}</td>
                    <td style={{ fontWeight: 600 }}>{ev.lecturer}</td>
                    <td className="tabular">
                      <span className="badge badge-navy">{ev.leadAvg.toFixed(2)}</span>
                    </td>
                    <td>
                      {ev.syncedToSheet ? (
                        <span className="badge badge-success">Synced</span>
                      ) : (
                        <span className="badge badge-warn">Pending</span>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        aria-label="Delete submission"
                        onClick={() => setConfirmAction({ kind: 'delete-eval', evalItem: ev })}
                      >
                        <Trash2 size={14} color="var(--danger)" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Lecturer Email Directory */}
      <section className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Lecturer Email Directory ({lecturers.length})</h3>
            <p className="card-desc">
              Maintain each lecturer&apos;s email address for 1-click PDF report emailing. You can edit emails here or sync with the Lecturers tab in Google Sheets.
            </p>
          </div>
          <div className="row">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={!hasAnySheetConnection}
              onClick={() => setConfirmAction({ kind: 'pull-lecturers' })}
            >
              <Download size={14} /> Import from Sheet
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={!hasAnySheetConnection}
              onClick={() => setConfirmAction({ kind: 'push-lecturers' })}
            >
              <Upload size={14} /> Push to Sheet
            </button>
          </div>
        </div>

        {/* Add New Lecturer Row */}
        <form onSubmit={handleAddLecturer} className="form-grid-4" style={{ marginBottom: '1rem' }}>
          <input
            className="input"
            placeholder="New lecturer name *"
            value={newLecName}
            onChange={(e) => setNewLecName(e.target.value)}
            required
          />
          <input
            type="email"
            className="input"
            placeholder="lecturer@example.com"
            value={newLecEmail}
            onChange={(e) => setNewLecEmail(e.target.value)}
          />
          <input
            className="input"
            placeholder="Courses (comma-separated)"
            value={newLecCourses}
            onChange={(e) => setNewLecCourses(e.target.value)}
          />
          <button type="submit" className="btn btn-primary">
            <Plus size={15} /> Add Lecturer
          </button>
        </form>

        <div style={{ position: 'relative', maxWidth: 320, marginBottom: '0.85rem' }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--ink-muted)' }} />
          <input
            className="input"
            style={{ paddingLeft: 30 }}
            placeholder="Search lecturer by name, email, or course..."
            value={lecSearch}
            onChange={(e) => setLecSearch(e.target.value)}
          />
        </div>

        <div className="table-wrap" style={{ maxHeight: 400, overflowY: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Lecturer</th>
                <th>Courses</th>
                <th>Responses</th>
                <th style={{ minWidth: 250 }}>Email Address</th>
                <th>Active</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filteredLecturers.map((lec) => {
                const editedEmail = lecEmailEdits[lec.id] ?? lec.email;
                const dirty = editedEmail.trim() !== (lec.email || '').trim();
                return (
                  <tr key={lec.id}>
                    <td style={{ fontWeight: 700 }}>{lec.name}</td>
                    <td style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)' }}>
                      {(lec.courses || []).join(', ') || '—'}
                    </td>
                    <td className="tabular">{lec.historicalResponses}</td>
                    <td>
                      <input
                        type="email"
                        className="input"
                        style={{ padding: '0.4rem 0.65rem', fontSize: '0.86rem' }}
                        placeholder="Add email..."
                        value={editedEmail}
                        onChange={(e) =>
                          setLecEmailEdits((prev) => ({ ...prev, [lec.id]: e.target.value }))
                        }
                      />
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        checked={lec.active}
                        aria-label={`Active status for ${lec.name}`}
                        onChange={(e) => handleSaveLecturer(lec, { active: e.target.checked })}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`btn btn-sm ${dirty ? 'btn-primary' : 'btn-secondary'}`}
                        disabled={!dirty || savingLecId === lec.id}
                        onClick={() => handleSaveLecturer(lec)}
                      >
                        {savingLecId === lec.id ? '...' : 'Save'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Sent Email Audit Log */}
      <section className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Sent PDF Evaluation Reports History ({emailLogs.length})</h3>
            <p className="card-desc">Audit record of evaluation summaries emailed to lecturers.</p>
          </div>
        </div>
        {emailLogs.length === 0 ? (
          <div className="empty-state">No PDF reports have been emailed from the portal yet.</div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Sent At</th>
                  <th>Lecturer</th>
                  <th>Recipient</th>
                  <th>Session</th>
                  <th>Score</th>
                </tr>
              </thead>
              <tbody>
                {emailLogs.slice(0, 50).map((log) => (
                  <tr key={log.id}>
                    <td style={{ fontSize: '0.8rem' }} className="tabular">
                      {new Date(log.sentAt).toLocaleString()}
                    </td>
                    <td style={{ fontWeight: 600 }}>{log.lecturer}</td>
                    <td>{log.recipientEmail}</td>
                    <td style={{ fontSize: '0.82rem' }}>{log.sessionLabel}</td>
                    <td className="tabular">
                      <span className="badge badge-navy">{log.leadAvg.toFixed(2)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {modalProps && (
        <ConfirmModal
          open={Boolean(confirmAction)}
          title={modalProps.title}
          description={modalProps.description}
          actionLabel={modalProps.actionLabel}
          targetLabel={modalProps.targetLabel}
          itemCountLabel={modalProps.itemCountLabel}
          confirmText={modalProps.confirmText}
          tone={modalProps.tone}
          busy={busyAction}
          onConfirm={executeConfirmedAction}
          onCancel={() => setConfirmAction(null)}
        />
      )}
    </div>
  );
}
