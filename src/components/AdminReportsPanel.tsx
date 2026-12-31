import React, { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, doc, setDoc } from 'firebase/firestore';
import {
  Download,
  Eye,
  FileText,
  Mail,
  Search,
  CheckSquare,
  Square,
  AlertCircle,
  CheckCircle2,
  UserPlus,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../services/firebase';
import { hasValidAccessToken, resolveClientId } from '../services/googleAuth';
import { isValidAppsScriptUrl, sendPdfReportEmail } from '../services/workspaceApi';
import type {
  LecturerProfile,
  SessionSummary,
  WorkspaceSettings,
} from '../types/evaluation';
import {
  LEAD_DIM_LABELS,
  combineSessions,
  computeBenchmark,
  getSessionDimAvg,
  getSessionLeadAvg,
  getSessionRecRate,
} from '../utils/analyticsEngine';
import { generateEvaluationPdf, type GeneratedPdfResult } from '../utils/pdfGenerator';
import { ConfirmModal } from './ConfirmModal';
import { GoogleAuthorizeButton } from './GoogleAuthorizeButton';

interface AdminReportsPanelProps {
  sessions: SessionSummary[];
  lecturers: LecturerProfile[];
  settings: WorkspaceSettings;
  adminEmail: string;
  adminUid: string;
  workspaceAuthorized: boolean;
  onAuthorizeWorkspace: () => Promise<void>;
  preselectedLecturer?: string | null;
  onClearPreselectedLecturer?: () => void;
}

function interpolateTemplate(
  tpl: string,
  vars: Record<string, string>
): string {
  let out = tpl;
  for (const [k, v] of Object.entries(vars)) {
    out = out.replaceAll(`{{${k}}}`, v);
  }
  return out;
}

export function AdminReportsPanel({
  sessions,
  lecturers,
  settings,
  adminEmail,
  adminUid,
  workspaceAuthorized,
  onAuthorizeWorkspace,
  preselectedLecturer,
  onClearPreselectedLecturer,
}: AdminReportsPanelProps) {
  const [courseFilter, setCourseFilter] = useState('');
  const [intakeFilter, setIntakeFilter] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [lecturerFilter, setLecturerFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'live' | 'historical'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [includeFacilities, setIncludeFacilities] = useState(true);
  const [includeOtherComments, setIncludeOtherComments] = useState(false);

  // Email composer state
  const [recipientEmail, setRecipientEmail] = useState('');
  const [ccEmail, setCcEmail] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [savingLecturerEmail, setSavingLecturerEmail] = useState(false);

  // Confirmation modal & status
  const [pendingPdf, setPendingPdf] = useState<GeneratedPdfResult | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (preselectedLecturer) {
      setLecturerFilter(preselectedLecturer);
      onClearPreselectedLecturer?.();
    }
  }, [preselectedLecturer, onClearPreselectedLecturer]);

  // Distinct dropdown options
  const courses = useMemo(
    () => Array.from(new Set(sessions.map((s) => s.course))).sort(),
    [sessions]
  );
  const intakes = useMemo(() => {
    const map = new Map<string, string>();
    sessions.forEach((s) => {
      if (s.intakeYm) map.set(s.intakeYm, s.intakeLabel);
    });
    return Array.from(map.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([, label]) => label);
  }, [sessions]);
  const subjects = useMemo(() => {
    const list = courseFilter ? sessions.filter((s) => s.course === courseFilter) : sessions;
    return Array.from(new Set(list.map((s) => s.subject))).sort();
  }, [sessions, courseFilter]);
  const lecturerNames = useMemo(
    () => Array.from(new Set(sessions.map((s) => s.lecturer))).sort((a, b) => a.localeCompare(b)),
    [sessions]
  );

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sessions.filter((s) => {
      if (courseFilter && s.course !== courseFilter) return false;
      if (intakeFilter && s.intakeLabel !== intakeFilter) return false;
      if (subjectFilter && s.subject !== subjectFilter) return false;
      if (lecturerFilter && s.lecturer !== lecturerFilter) return false;
      if (sourceFilter === 'live' && !(s.liveCount && s.liveCount > 0)) return false;
      if (sourceFilter === 'historical' && s.source === 'live') return false;
      if (q) {
        const hay = `${s.course} ${s.intakeLabel} ${s.subject} ${s.lecturer}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sessions, courseFilter, intakeFilter, subjectFilter, lecturerFilter, sourceFilter, searchQuery]);

  // Default select first filtered session if selection empty
  useEffect(() => {
    if (selectedKeys.length === 0 && filteredSessions.length > 0) {
      setSelectedKeys([filteredSessions[0].key]);
    }
  }, [filteredSessions]);

  const selectedSessions = useMemo(() => {
    const keySet = new Set(selectedKeys);
    return sessions.filter((s) => keySet.has(s.key));
  }, [sessions, selectedKeys]);

  const activeSummary = useMemo(() => {
    if (selectedSessions.length === 0) return null;
    return combineSessions(selectedSessions);
  }, [selectedSessions]);

  const courseBenchmark = useMemo(() => {
    if (!activeSummary) return computeBenchmark(sessions);
    const sameCourse = sessions.filter((s) => s.course === activeSummary.course);
    return computeBenchmark(sameCourse.length > 0 ? sameCourse : sessions);
  }, [activeSummary, sessions]);

  const lecturerHistoricalAvg = useMemo(() => {
    if (!activeSummary || selectedSessions.length === 0) return null;
    const uniqueLecs = Array.from(new Set(selectedSessions.map((s) => s.lecturer)));
    if (uniqueLecs.length !== 1) return null;
    const lecSessions = sessions.filter((s) => s.lecturer === uniqueLecs[0]);
    if (lecSessions.length === 0) return null;
    return computeBenchmark(lecSessions).leadAvg;
  }, [activeSummary, selectedSessions, sessions]);

  const matchedLecturerProfile = useMemo(() => {
    if (!activeSummary) return null;
    const uniqueLecs = Array.from(new Set(selectedSessions.map((s) => s.lecturer)));
    if (uniqueLecs.length !== 1) return null;
    return lecturers.find((l) => l.name.toLowerCase() === uniqueLecs[0].toLowerCase()) || null;
  }, [activeSummary, selectedSessions, lecturers]);

  // Auto-populate email fields when selection changes
  useEffect(() => {
    if (!activeSummary) return;
    const leadAvg = getSessionLeadAvg(activeSummary);
    const leadPct = (leadAvg / 5) * 100;
    const vars = {
      lecturer: activeSummary.lecturer,
      course: activeSummary.course,
      subject: activeSummary.subject,
      intake: activeSummary.intakeLabel,
      responses: String(activeSummary.count),
      leadAvg: leadAvg.toFixed(2),
      leadPct: leadPct.toFixed(1),
    };
    setRecipientEmail(matchedLecturerProfile?.email || '');
    setEmailSubject(
      interpolateTemplate(
        settings.defaultEmailSubject ||
          'Lecturer Evaluation Summary — {{course}} {{subject}} ({{intake}})',
        vars
      )
    );
    setEmailBody(
      interpolateTemplate(
        settings.defaultEmailBody ||
          'Dear {{lecturer}},\n\nPlease find attached your evaluation summary report for {{course}} — {{subject}} ({{intake}}) based on {{responses}} responses (Overall: {{leadAvg}} / 5.00, {{leadPct}}%).\n\nWarm regards,\nProgramme Management',
        vars
      )
    );
    setStatusMessage('');
    setErrorMessage('');
  }, [activeSummary?.key, matchedLecturerProfile?.email, settings.defaultEmailSubject, settings.defaultEmailBody]);

  function toggleSelection(key: string, multi: boolean) {
    setSelectedKeys((prev) => {
      if (!multi) return [key];
      if (prev.includes(key)) {
        return prev.length === 1 ? prev : prev.filter((k) => k !== key);
      }
      return [...prev, key];
    });
  }

  function buildPdf(): GeneratedPdfResult | null {
    if (!activeSummary) return null;
    return generateEvaluationPdf({
      session: activeSummary,
      courseBenchmark,
      lecturerHistoricalAvg,
      orgName: settings.senderOrgName || 'Noesis Academy',
      includeFacilities,
      includeOtherComments,
    });
  }

  function handleDownloadPdf() {
    const pdf = buildPdf();
    if (!pdf) return;
    pdf.doc.save(pdf.filename);
    URL.revokeObjectURL(pdf.blobUrl);
    setStatusMessage(`Downloaded ${pdf.filename} (${pdf.sizeKb} KB).`);
  }

  function handlePreviewPdf() {
    const pdf = buildPdf();
    if (!pdf) return;
    window.open(pdf.blobUrl, '_blank', 'noopener,noreferrer');
  }

  async function handleSaveLecturerEmail() {
    if (!activeSummary || !recipientEmail.trim()) return;
    setSavingLecturerEmail(true);
    setErrorMessage('');
    try {
      const lecName = activeSummary.lecturer;
      const existing = lecturers.find((l) => l.name.toLowerCase() === lecName.toLowerCase());
      const docId =
        existing?.id ||
        lecName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') ||
        `lec-${Date.now()}`;
      await setDoc(
        doc(db, 'lecturers', docId),
        {
          name: existing?.name || lecName,
          fullName: existing?.fullName || lecName,
          email: recipientEmail.trim(),
          courses: existing?.courses || [activeSummary.course],
          historicalResponses: existing?.historicalResponses || activeSummary.count,
          active: existing?.active ?? true,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      setStatusMessage(`Saved ${recipientEmail.trim()} to ${lecName}'s directory profile.`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'lecturers');
      } catch (wrapped) {
        setErrorMessage(wrapped instanceof Error ? wrapped.message : 'Could not save lecturer email.');
      }
    } finally {
      setSavingLecturerEmail(false);
    }
  }

  function handleRequestEmailSend() {
    setErrorMessage('');
    setStatusMessage('');
    const emailTrim = recipientEmail.trim();
    if (!emailTrim || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrim)) {
      setErrorMessage('Please enter a valid recipient email address for the lecturer.');
      return;
    }
    if (!emailSubject.trim()) {
      setErrorMessage('Please enter an email subject.');
      return;
    }
    const appsScriptUrl = (settings.appsScriptWebhookUrl || '').trim();
    const clientId = resolveClientId(settings.googleClientId);
    if (!isValidAppsScriptUrl(appsScriptUrl) && !clientId) {
      setErrorMessage(
        'Connect your Google Sheet & Gmail bridge first under the "Sheet Sync & Directory" tab (1-minute setup, no Cloud Console needed), or download the PDF directly.'
      );
      return;
    }
    const pdf = buildPdf();
    if (!pdf) return;
    setPendingPdf(pdf);
    setConfirmOpen(true);
  }

  async function handleConfirmEmailSend() {
    if (!pendingPdf || !activeSummary) return;
    setSendingEmail(true);
    setErrorMessage('');
    try {
      const clientId = resolveClientId(settings.googleClientId);
      const appsScriptUrl = (settings.appsScriptWebhookUrl || '').trim();
      await sendPdfReportEmail(
        {
          to: recipientEmail.trim(),
          cc: ccEmail.trim() || undefined,
          subject: emailSubject.trim(),
          bodyText: emailBody,
          pdfFilename: pendingPdf.filename,
          pdfBase64: pendingPdf.base64,
        },
        { clientId, appsScriptUrl }
      );

      // Write immutable audit record to Firestore emailLogs
      const leadAvg = getSessionLeadAvg(activeSummary);
      await addDoc(collection(db, 'emailLogs'), {
        lecturer: activeSummary.lecturer,
        recipientEmail: recipientEmail.trim(),
        sessionKey: activeSummary.key.slice(0, 290),
        sessionLabel: `${activeSummary.course} · ${activeSummary.subject} · ${activeSummary.intakeLabel}`.slice(
          0,
          230
        ),
        subject: emailSubject.trim().slice(0, 230),
        responseCount: activeSummary.count,
        leadAvg: Number(leadAvg.toFixed(2)),
        sentAt: new Date().toISOString(),
        sentByEmail: adminEmail,
        sentByUid: adminUid,
      });

      setStatusMessage(
        `Email with ${pendingPdf.filename} sent to ${recipientEmail.trim()} via Gmail and recorded in Sent History.`
      );
      URL.revokeObjectURL(pendingPdf.blobUrl);
      setPendingPdf(null);
      setConfirmOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send email via Gmail.';
      setErrorMessage(msg);
      setConfirmOpen(false);
    } finally {
      setSendingEmail(false);
    }
  }

  const activeLeadAvg = activeSummary ? getSessionLeadAvg(activeSummary) : 0;
  const activeRecRate = activeSummary ? getSessionRecRate(activeSummary) : null;
  const hasAppsScriptBridge = isValidAppsScriptUrl(settings.appsScriptWebhookUrl);
  const hasWorkspaceClient = Boolean(resolveClientId(settings.googleClientId));
  const hasEmailTransport = hasAppsScriptBridge || hasWorkspaceClient;
  const isTokenReady = hasAppsScriptBridge || workspaceAuthorized || hasValidAccessToken();

  return (
    <div className="stack">
      {/* Multi-Facet Session Filter Bar */}
      <section className="card card-compact">
        <div className="form-grid-4" style={{ marginBottom: '0.85rem' }}>
          <div className="field">
            <label htmlFor="rep-course">Course</label>
            <select
              id="rep-course"
              className="select"
              value={courseFilter}
              onChange={(e) => {
                setCourseFilter(e.target.value);
                setSubjectFilter('');
              }}
            >
              <option value="">All Courses ({courses.length})</option>
              {courses.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="rep-intake">Intake</label>
            <select
              id="rep-intake"
              className="select"
              value={intakeFilter}
              onChange={(e) => setIntakeFilter(e.target.value)}
            >
              <option value="">All Intakes ({intakes.length})</option>
              {intakes.map((i) => (
                <option key={i} value={i}>
                  {i}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="rep-subject">Subject / Class</label>
            <select
              id="rep-subject"
              className="select"
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
            >
              <option value="">All Subjects ({subjects.length})</option>
              {subjects.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="rep-lecturer">Lecturer</label>
            <select
              id="rep-lecturer"
              className="select"
              value={lecturerFilter}
              onChange={(e) => setLecturerFilter(e.target.value)}
            >
              <option value="">All Lecturers ({lecturerNames.length})</option>
              {lecturerNames.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="row-between">
          <div className="row" style={{ flex: 1 }}>
            <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 340 }}>
              <Search
                size={15}
                style={{ position: 'absolute', left: 10, top: 12, color: 'var(--ink-muted)' }}
              />
              <input
                className="input"
                style={{ paddingLeft: 32 }}
                placeholder="Search course, intake, subject, or lecturer..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <select
              className="select"
              style={{ width: 'auto' }}
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as 'all' | 'live' | 'historical')}
              aria-label="Filter by source"
            >
              <option value="all">All Records</option>
              <option value="live">Has Live Submissions</option>
              <option value="historical">Historical Archive</option>
            </select>
            {(courseFilter || intakeFilter || subjectFilter || lecturerFilter || searchQuery) && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setCourseFilter('');
                  setIntakeFilter('');
                  setSubjectFilter('');
                  setLecturerFilter('');
                  setSearchQuery('');
                  setSourceFilter('all');
                }}
              >
                Clear filters
              </button>
            )}
          </div>
          <div className="row">
            <span style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
              Showing <strong className="tabular">{filteredSessions.length}</strong> sessions ·{' '}
              <strong className="tabular">{selectedSessions.length}</strong> selected
            </span>
            {filteredSessions.length > 1 && filteredSessions.length <= 30 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setSelectedKeys(filteredSessions.map((s) => s.key))}
              >
                Select All Filtered ({filteredSessions.length})
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Split Workspace: Session Selector List + PDF & Email Studio */}
      <div className="reports-split">
        {/* Left: Session Picker */}
        <section className="card card-compact">
          <div className="row-between" style={{ marginBottom: '0.75rem' }}>
            <h3 className="card-title">Select Evaluation Session</h3>
            <span style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
              Check boxes to combine
            </span>
          </div>

          {filteredSessions.length === 0 ? (
            <div className="empty-state">No evaluation sessions match your filters.</div>
          ) : (
            <div className="session-list">
              {filteredSessions.slice(0, 150).map((s) => {
                const isSelected = selectedKeys.includes(s.key);
                const avg = getSessionLeadAvg(s);
                return (
                  <div
                    key={s.key}
                    className={`session-row${isSelected ? ' selected' : ''}`}
                    onClick={() => toggleSelection(s.key, false)}
                  >
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: 2, marginTop: 1 }}
                      aria-label={`Toggle ${s.lecturer} ${s.subject}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelection(s.key, true);
                      }}
                    >
                      {isSelected ? (
                        <CheckSquare size={17} color="var(--bg-navy)" />
                      ) : (
                        <Square size={17} color="var(--ink-muted)" />
                      )}
                    </button>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="row-between" style={{ gap: '0.4rem' }}>
                        <strong style={{ fontSize: '0.92rem' }}>{s.lecturer}</strong>
                        <span
                          className={`badge tabular ${
                            avg >= 4.4 ? 'badge-success' : avg >= 3.9 ? 'badge-navy' : 'badge-warn'
                          }`}
                        >
                          {avg.toFixed(2)}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', marginTop: 2 }}>
                        {s.course} · <strong>{s.subject}</strong>
                      </div>
                      <div className="row" style={{ marginTop: 4, gap: '0.45rem' }}>
                        <span className="badge badge-neutral">{s.intakeLabel}</span>
                        <span style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }} className="tabular">
                          {s.count} resp · {s.comments.length} comments
                        </span>
                        {s.liveCount && s.liveCount > 0 ? (
                          <span className="badge badge-success">+{s.liveCount} new</span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
              {filteredSessions.length > 150 && (
                <div style={{ padding: '0.75rem', textAlign: 'center', fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                  Showing top 150 of {filteredSessions.length} sessions — narrow filters above to locate earlier records.
                </div>
              )}
            </div>
          )}
        </section>

        {/* Right: Report Preview, PDF Export & Gmail Delivery */}
        <section className="stack">
          {!activeSummary ? (
            <div className="card empty-state">Select a session on the left to preview and generate a PDF summary.</div>
          ) : (
            <>
              {statusMessage && (
                <div className="alert alert-success">
                  <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{statusMessage}</span>
                </div>
              )}
              {errorMessage && (
                <div className="alert alert-error" role="alert">
                  <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{errorMessage}</span>
                </div>
              )}

              {/* Summary Preview & PDF Generation */}
              <div className="card">
                <div className="card-header">
                  <div>
                    <div className="row" style={{ marginBottom: '0.3rem' }}>
                      <span className="badge badge-navy">{activeSummary.course}</span>
                      <span className="badge badge-neutral">{activeSummary.intakeLabel}</span>
                      {selectedSessions.length > 1 && (
                        <span className="badge badge-warn">
                          Consolidated ({selectedSessions.length} sessions)
                        </span>
                      )}
                    </div>
                    <h3 className="editorial-heading" style={{ fontSize: '1.5rem' }}>
                      {activeSummary.lecturer} — {activeSummary.subject}
                    </h3>
                  </div>

                  <div className="row">
                    <button type="button" className="btn btn-secondary" onClick={handlePreviewPdf}>
                      <Eye size={15} /> Preview PDF
                    </button>
                    <button type="button" className="btn btn-primary" onClick={handleDownloadPdf}>
                      <Download size={15} /> Download PDF
                    </button>
                  </div>
                </div>

                {/* Mini KPI row */}
                <div className="kpi-grid" style={{ marginBottom: '1rem' }}>
                  <div className="kpi-card" style={{ boxShadow: 'none' }}>
                    <div className="kpi-label">Overall Score</div>
                    <div className="kpi-value">{activeLeadAvg.toFixed(2)}</div>
                    <div className="kpi-sub tabular">
                      {((activeLeadAvg / 5) * 100).toFixed(1)}% · {activeSummary.count} responses
                    </div>
                  </div>
                  <div className="kpi-card" style={{ boxShadow: 'none' }}>
                    <div className="kpi-label">vs. Course Avg</div>
                    <div
                      className="kpi-value"
                      style={{
                        color:
                          activeLeadAvg - courseBenchmark.leadAvg >= 0
                            ? 'var(--success)'
                            : 'var(--warn)',
                      }}
                    >
                      {activeLeadAvg - courseBenchmark.leadAvg >= 0 ? '+' : ''}
                      {(activeLeadAvg - courseBenchmark.leadAvg).toFixed(2)}
                    </div>
                    <div className="kpi-sub tabular">Course avg {courseBenchmark.leadAvg.toFixed(2)}</div>
                  </div>
                  <div className="kpi-card" style={{ boxShadow: 'none' }}>
                    <div className="kpi-label">Recommend Rate</div>
                    <div className="kpi-value">
                      {activeRecRate !== null ? `${activeRecRate.toFixed(0)}%` : 'N/A'}
                    </div>
                    <div className="kpi-sub tabular">
                      {activeSummary.recYes} Yes / {activeSummary.recNo} No
                    </div>
                  </div>
                </div>

                {/* 6-Dimension Visual Bars */}
                <div className="stack" style={{ gap: '0.6rem', marginBottom: '1.1rem' }}>
                  {LEAD_DIM_LABELS.map((label, i) => {
                    const avg = getSessionDimAvg(activeSummary, i);
                    const pct = avg !== null ? (avg / 5) * 100 : 0;
                    const tone = avg !== null && avg >= 4.4 ? 'high' : avg !== null && avg >= 3.8 ? 'mid' : 'low';
                    return (
                      <div key={label}>
                        <div className="row-between" style={{ fontSize: '0.84rem', marginBottom: 4 }}>
                          <span style={{ fontWeight: 600 }}>{label}</span>
                          <span className="tabular" style={{ color: 'var(--ink-secondary)', fontWeight: 600 }}>
                            {avg !== null ? `${avg.toFixed(2)} / 5.00 (${pct.toFixed(0)}%)` : 'N/A'}
                          </span>
                        </div>
                        <div className="score-bar-track">
                          <div className={`score-bar-fill ${tone}`} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* PDF inclusion toggles */}
                <div className="row" style={{ gap: '1.25rem', marginBottom: '1rem', fontSize: '0.84rem' }}>
                  <label className="row" style={{ cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={includeFacilities}
                      onChange={(e) => setIncludeFacilities(e.target.checked)}
                    />
                    Include Facilities ratings in PDF
                  </label>
                  <label className="row" style={{ cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={includeOtherComments}
                      onChange={(e) => setIncludeOtherComments(e.target.checked)}
                    />
                    Include General Programme comments in PDF
                  </label>
                </div>

                {/* Comments & Suggestions Preview */}
                <div className="form-grid-2">
                  <div>
                    <h4 style={{ fontSize: '0.86rem', marginBottom: '0.5rem' }}>
                      Student Comments ({activeSummary.comments.length})
                    </h4>
                    {activeSummary.comments.length === 0 ? (
                      <p style={{ fontSize: '0.83rem', color: 'var(--ink-muted)' }}>No written comments.</p>
                    ) : (
                      <div className="comment-list">
                        {activeSummary.comments.map((c, idx) => (
                          <div className="comment-item" key={idx}>
                            {c}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div>
                    <h4 style={{ fontSize: '0.86rem', marginBottom: '0.5rem' }}>
                      Suggestions for Improvement ({activeSummary.suggestions.length})
                    </h4>
                    {activeSummary.suggestions.length === 0 ? (
                      <p style={{ fontSize: '0.83rem', color: 'var(--ink-muted)' }}>No suggestions recorded.</p>
                    ) : (
                      <div className="comment-list">
                        {activeSummary.suggestions.map((s, idx) => (
                          <div className="comment-item suggestion" key={idx}>
                            {s}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Email PDF Directly to Lecturer */}
              <div className="card">
                <div className="card-header">
                  <div>
                    <h3 className="card-title">
                      <Mail size={17} style={{ verticalAlign: '-3px', marginRight: 6 }} />
                      Email PDF Summary to Lecturer
                    </h3>
                    <p className="card-desc">
                      Sends this PDF summary directly as an attachment from your connected Gmail account.
                    </p>
                  </div>
                  {hasAppsScriptBridge ? (
                    <span className="badge badge-success">Gmail Connected</span>
                  ) : (
                    !isTokenReady &&
                    hasWorkspaceClient && (
                      <GoogleAuthorizeButton
                        onClick={() => {
                          onAuthorizeWorkspace().catch((err) =>
                            setErrorMessage(err instanceof Error ? err.message : 'Authorization failed.')
                          );
                        }}
                        label="Authorize Gmail & Sheets"
                      />
                    )
                  )}
                </div>

                {!hasEmailTransport && (
                  <div className="alert alert-info">
                    <FileText size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <strong>One-time setup for 1-click Gmail sending:</strong> You can already download or preview the PDF above anytime. To enable direct emailing from your Gmail, complete the 1-minute Google Sheet script setup under the <strong>Sheet Sync &amp; Directory</strong> tab.
                    </div>
                  </div>
                )}

                <div className="stack">
                  <div className="form-grid-2">
                    <div className="field">
                      <label htmlFor="mail-to">Lecturer Email *</label>
                      <div className="row" style={{ gap: '0.45rem' }}>
                        <input
                          id="mail-to"
                          type="email"
                          className="input"
                          style={{ flex: 1 }}
                          placeholder="lecturer@example.com"
                          value={recipientEmail}
                          onChange={(e) => setRecipientEmail(e.target.value)}
                        />
                        {selectedSessions.length === 1 &&
                          recipientEmail.trim() &&
                          recipientEmail.trim() !== (matchedLecturerProfile?.email || '') && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={handleSaveLecturerEmail}
                              disabled={savingLecturerEmail}
                              title="Save email to Lecturer Directory"
                            >
                              <UserPlus size={14} /> Save
                            </button>
                          )}
                      </div>
                    </div>

                    <div className="field">
                      <label htmlFor="mail-cc">CC (optional)</label>
                      <input
                        id="mail-cc"
                        type="email"
                        className="input"
                        placeholder="coordinator@example.com"
                        value={ccEmail}
                        onChange={(e) => setCcEmail(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="field">
                    <label htmlFor="mail-subject">Email Subject *</label>
                    <input
                      id="mail-subject"
                      type="text"
                      className="input"
                      value={emailSubject}
                      onChange={(e) => setEmailSubject(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="mail-body">Email Message</label>
                    <textarea
                      id="mail-body"
                      className="textarea"
                      style={{ minHeight: 120 }}
                      value={emailBody}
                      onChange={(e) => setEmailBody(e.target.value)}
                    />
                  </div>

                  <div className="row-between">
                    <span style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                      Attachment: auto-generated PDF report for {activeSummary.lecturer}
                    </span>
                    <button
                      type="button"
                      className="btn btn-gold"
                      onClick={handleRequestEmailSend}
                      disabled={sendingEmail}
                    >
                      <Mail size={15} /> Send PDF via Gmail
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Mandatory Confirmation Modal before Gmail send */}
      <ConfirmModal
        open={confirmOpen}
        title="Confirm Email Delivery"
        description="This will send the generated Lecturer Evaluation PDF report from your Gmail account. Please verify the recipient and attachment details."
        actionLabel="Send Email with PDF Attachment (Gmail)"
        targetLabel={recipientEmail.trim()}
        itemCountLabel={`1 email + 1 PDF (${pendingPdf?.sizeKb || 0} KB)`}
        extraDetails={[
          { label: 'Lecturer', value: activeSummary?.lecturer || '' },
          { label: 'Subject', value: emailSubject.trim() },
          { label: 'PDF Attachment', value: pendingPdf?.filename || '' },
          ...(ccEmail.trim() ? [{ label: 'CC', value: ccEmail.trim() }] : []),
        ]}
        confirmText="Send Email Now"
        busy={sendingEmail}
        onConfirm={handleConfirmEmailSend}
        onCancel={() => {
          if (pendingPdf) URL.revokeObjectURL(pendingPdf.blobUrl);
          setPendingPdf(null);
          setConfirmOpen(false);
        }}
      />
    </div>
  );
}
