import React, { useEffect, useMemo, useState } from 'react';
import { doc, setDoc } from 'firebase/firestore';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  Plus,
  QrCode,
  Save,
  Trash2,
  ArrowUp,
  ArrowDown,
  ExternalLink,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../services/firebase';
import type { CustomQuestion, FormConfig, LecturerProfile } from '../types/evaluation';

interface AdminFormEditorProps {
  formConfig: FormConfig;
  lecturers: LecturerProfile[];
  adminEmail: string;
}

export function AdminFormEditor({ formConfig, lecturers, adminEmail }: AdminFormEditorProps) {
  const [draft, setDraft] = useState<FormConfig>(formConfig);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [saveError, setSaveError] = useState('');

  // Catalog management helpers
  const [newCourseName, setNewCourseName] = useState('');
  const [selectedCatalogCourse, setSelectedCatalogCourse] = useState(formConfig.courses[0] || '');
  const [newSubjectName, setNewSubjectName] = useState('');

  // Custom question creator
  const [newQLabel, setNewQLabel] = useState('');
  const [newQType, setNewQType] = useState<CustomQuestion['type']>('text');
  const [newQOptions, setNewQOptions] = useState('');
  const [newQRequired, setNewQRequired] = useState(false);

  // Shareable Link & QR Studio
  const [qrCourse, setQrCourse] = useState(formConfig.courses[0] || '');
  const [qrIntake, setQrIntake] = useState(() => {
    const now = new Date();
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[now.getMonth()]} ${now.getFullYear()}`;
  });
  const [qrSubject, setQrSubject] = useState('');
  const [qrLecturer, setQrLecturer] = useState(lecturers[0]?.name || '');
  const [qrLock, setQrLock] = useState(true);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setDraft(formConfig);
    if (!selectedCatalogCourse && formConfig.courses[0]) {
      setSelectedCatalogCourse(formConfig.courses[0]);
    }
    if (!qrCourse && formConfig.courses[0]) {
      setQrCourse(formConfig.courses[0]);
    }
  }, [formConfig]);

  const shareUrl = useMemo(() => {
    const url = new URL(window.location.origin + '/');
    if (qrCourse) url.searchParams.set('course', qrCourse);
    if (qrIntake) url.searchParams.set('intake', qrIntake);
    if (qrSubject) url.searchParams.set('subject', qrSubject);
    if (qrLecturer) url.searchParams.set('lecturer', qrLecturer);
    if (qrLock && qrCourse && qrSubject && qrLecturer) url.searchParams.set('lock', '1');
    return url.toString();
  }, [qrCourse, qrIntake, qrSubject, qrLecturer, qrLock]);

  useEffect(() => {
    let mounted = true;
    QRCode.toDataURL(shareUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#14263d', light: '#ffffff' },
    })
      .then((dataUrl) => {
        if (mounted) setQrDataUrl(dataUrl);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [shareUrl]);

  async function handleSave() {
    setSaving(true);
    setSaveMessage('');
    setSaveError('');
    try {
      const updated: FormConfig = {
        ...draft,
        updatedAt: new Date().toISOString(),
        updatedBy: adminEmail,
      };
      await setDoc(doc(db, 'formConfigs', 'active'), updated);
      setSaveMessage('Evaluation form changes saved and published live to the student page.');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'formConfigs/active');
      } catch (wrapped) {
        setSaveError(wrapped instanceof Error ? wrapped.message : 'Failed to save form configuration.');
      }
    } finally {
      setSaving(false);
    }
  }

  function addCourse() {
    const clean = newCourseName.trim();
    if (!clean || draft.courses.includes(clean)) return;
    setDraft((prev) => ({
      ...prev,
      courses: [...prev.courses, clean],
      subjectsByCourse: { ...prev.subjectsByCourse, [clean]: [] },
    }));
    setSelectedCatalogCourse(clean);
    setNewCourseName('');
  }

  function removeCourse(c: string) {
    setDraft((prev) => {
      const nextSub = { ...prev.subjectsByCourse };
      delete nextSub[c];
      return {
        ...prev,
        courses: prev.courses.filter((x) => x !== c),
        subjectsByCourse: nextSub,
      };
    });
  }

  function addSubject() {
    const clean = newSubjectName.trim();
    if (!clean || !selectedCatalogCourse) return;
    const current = draft.subjectsByCourse[selectedCatalogCourse] || [];
    if (current.includes(clean)) return;
    setDraft((prev) => ({
      ...prev,
      subjectsByCourse: {
        ...prev.subjectsByCourse,
        [selectedCatalogCourse]: [...current, clean].sort(),
      },
    }));
    setNewSubjectName('');
  }

  function removeSubject(subj: string) {
    if (!selectedCatalogCourse) return;
    const current = draft.subjectsByCourse[selectedCatalogCourse] || [];
    setDraft((prev) => ({
      ...prev,
      subjectsByCourse: {
        ...prev.subjectsByCourse,
        [selectedCatalogCourse]: current.filter((x) => x !== subj),
      },
    }));
  }

  function addCustomQuestion() {
    const clean = newQLabel.trim();
    if (!clean) return;
    const q: CustomQuestion = {
      id: `custom_${Date.now().toString(36)}`,
      label: clean,
      type: newQType,
      options:
        newQType === 'choice'
          ? newQOptions
              .split(',')
              .map((x) => x.trim())
              .filter(Boolean)
          : undefined,
      required: newQRequired,
      enabled: true,
    };
    setDraft((prev) => ({
      ...prev,
      customQuestions: [...(prev.customQuestions || []), q],
    }));
    setNewQLabel('');
    setNewQOptions('');
    setNewQRequired(false);
  }

  function moveCustomQuestion(idx: number, dir: -1 | 1) {
    setDraft((prev) => {
      const arr = [...(prev.customQuestions || [])];
      const target = idx + dir;
      if (target < 0 || target >= arr.length) return prev;
      [arr[idx], arr[target]] = [arr[target], arr[idx]];
      return { ...prev, customQuestions: arr };
    });
  }

  async function copyShareLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored
    }
  }

  const qrSubjects = draft.subjectsByCourse[qrCourse] || [];

  return (
    <div className="stack">
      {/* Top Save Bar */}
      <div className="card card-compact row-between">
        <div>
          <h2 className="card-title">Evaluation Form Builder &amp; Classroom QR Studio</h2>
          <p className="card-desc">
            Customize student evaluation questions, sections, and dropdown lists. Changes publish immediately to the student link.
          </p>
        </div>
        <div className="row">
          <a href="/" target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
            <ExternalLink size={15} /> Preview Student Page
          </a>
          <button type="button" className="btn btn-primary" onClick={handleSave} disabled={saving}>
            {saving ? <span className="spinner" /> : <Save size={15} />}
            {saving ? 'Saving...' : 'Save & Publish Form'}
          </button>
        </div>
      </div>

      {saveMessage && <div className="alert alert-success">{saveMessage}</div>}
      {saveError && (
        <div className="alert alert-error" role="alert">
          {saveError}
        </div>
      )}

      {/* Shareable Session Link & QR Code Studio */}
      <section className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Shareable Student Link &amp; Classroom QR Code</h3>
            <p className="card-desc">
              Pre-fill a class session and display or share the QR code at the end of class so students submit directly into the right session.
            </p>
          </div>
          <QrCode size={22} color="var(--accent-gold)" />
        </div>

        <div className="reports-split" style={{ gridTemplateColumns: 'minmax(0, 1fr) 240px' }}>
          <div className="stack">
            <div className="form-grid-2">
              <div className="field">
                <label htmlFor="qr-course">Course</label>
                <select
                  id="qr-course"
                  className="select"
                  value={qrCourse}
                  onChange={(e) => {
                    setQrCourse(e.target.value);
                    setQrSubject('');
                  }}
                >
                  <option value="">Any (let student pick)</option>
                  {draft.courses.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="qr-intake">Intake (e.g., Dec 2026)</label>
                <input
                  id="qr-intake"
                  className="input"
                  value={qrIntake}
                  onChange={(e) => setQrIntake(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="qr-subject">Subject</label>
                <select
                  id="qr-subject"
                  className="select"
                  value={qrSubject}
                  onChange={(e) => setQrSubject(e.target.value)}
                >
                  <option value="">Any (let student pick)</option>
                  {qrSubjects.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="qr-lecturer">Lecturer</label>
                <select
                  id="qr-lecturer"
                  className="select"
                  value={qrLecturer}
                  onChange={(e) => setQrLecturer(e.target.value)}
                >
                  <option value="">Any (let student pick)</option>
                  {lecturers
                    .filter((l) => l.active)
                    .map((l) => (
                      <option key={l.id} value={l.name}>
                        {l.name}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <label className="row" style={{ fontSize: '0.88rem', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={qrLock}
                onChange={(e) => setQrLock(e.target.checked)}
              />
              Lock pre-filled Course, Intake, Subject &amp; Lecturer fields on the student form
            </label>

            <div className="field">
              <label htmlFor="qr-url-out">Shareable Student URL</label>
              <div className="row">
                <input
                  id="qr-url-out"
                  type="text"
                  className="input"
                  readOnly
                  value={shareUrl}
                  style={{ flex: 1 }}
                />
                <button type="button" className="btn btn-secondary" onClick={copyShareLink}>
                  {copied ? <Check size={15} /> : <Copy size={15} />}
                  {copied ? 'Copied' : 'Copy Link'}
                </button>
              </div>
            </div>
          </div>

          <div
            style={{
              textAlign: 'center',
              padding: '0.85rem',
              border: '1px solid var(--border-hairline)',
              borderRadius: 'var(--radius-md)',
              background: '#ffffff',
            }}
          >
            {qrDataUrl && (
              <img
                src={qrDataUrl}
                alt="QR code for student evaluation form"
                style={{ width: 196, height: 196, display: 'block', margin: '0 auto 0.65rem' }}
              />
            )}
            <a
              href={qrDataUrl}
              download={`QR_${qrCourse || 'Eval'}_${qrSubject || 'Form'}_${qrLecturer || ''}.png`}
              className="btn btn-secondary btn-sm"
              style={{ width: '100%' }}
            >
              <Download size={14} /> Download QR PNG
            </a>
          </div>
        </div>
      </section>

      {/* Form Branding & Section Toggles */}
      <section className="card">
        <h3 className="card-title" style={{ marginBottom: '1rem' }}>
          Form Copy &amp; Section Visibility
        </h3>
        <div className="stack">
          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="cfg-title">Form Heading</label>
              <input
                id="cfg-title"
                className="input"
                maxLength={160}
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="cfg-subtitle">Institution / Subtitle</label>
              <input
                id="cfg-subtitle"
                className="input"
                maxLength={400}
                value={draft.subtitle}
                onChange={(e) => setDraft({ ...draft, subtitle: e.target.value })}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="cfg-welcome">Welcome Message</label>
            <textarea
              id="cfg-welcome"
              className="textarea"
              maxLength={800}
              value={draft.welcomeNote}
              onChange={(e) => setDraft({ ...draft, welcomeNote: e.target.value })}
            />
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="cfg-ty-title">Confirmation Heading</label>
              <input
                id="cfg-ty-title"
                className="input"
                maxLength={160}
                value={draft.thankYouTitle}
                onChange={(e) => setDraft({ ...draft, thankYouTitle: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="cfg-ty-msg">Confirmation Message</label>
              <input
                id="cfg-ty-msg"
                className="input"
                maxLength={600}
                value={draft.thankYouMessage}
                onChange={(e) => setDraft({ ...draft, thankYouMessage: e.target.value })}
              />
            </div>
          </div>

          <div className="row" style={{ gap: '1.5rem', marginTop: '0.25rem' }}>
            <label className="row" style={{ cursor: 'pointer', fontSize: '0.9rem' }}>
              <input
                type="checkbox"
                checked={draft.showFacilitiesSection}
                onChange={(e) => setDraft({ ...draft, showFacilitiesSection: e.target.checked })}
              />
              Show Facilities &amp; Learning Environment section
            </label>
            <label className="row" style={{ cursor: 'pointer', fontSize: '0.9rem' }}>
              <input
                type="checkbox"
                checked={draft.showProgrammeSection}
                onChange={(e) => setDraft({ ...draft, showProgrammeSection: e.target.checked })}
              />
              Show Programme Follow-up &amp; Recommendation section
            </label>
          </div>
        </div>
      </section>

      {/* Lecturer Rating Criteria Editor */}
      <section className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Lecturer Rating Criteria (Synced to Sheet Columns F–K)</h3>
            <p className="card-desc">
              Edit question wording, helper guidance, required flag, or toggle criteria on/off while preserving structured spreadsheet columns.
            </p>
          </div>
        </div>

        <div className="stack">
          {draft.leadQuestions.map((q, i) => (
            <div
              key={q.id}
              style={{
                padding: '0.9rem 1rem',
                border: '1px solid var(--border-hairline)',
                borderRadius: 'var(--radius-md)',
                background: q.enabled ? '#ffffff' : 'var(--bg-subtle)',
              }}
            >
              <div className="row-between" style={{ marginBottom: '0.55rem' }}>
                <span className="badge badge-navy">{q.columnKey}</span>
                <div className="row" style={{ gap: '1rem', fontSize: '0.84rem' }}>
                  <label className="row" style={{ cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={q.enabled}
                      onChange={(e) =>
                        setDraft((prev) => {
                          const next = [...prev.leadQuestions];
                          next[i] = { ...next[i], enabled: e.target.checked };
                          return { ...prev, leadQuestions: next };
                        })
                      }
                    />
                    Visible
                  </label>
                  <label className="row" style={{ cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={q.required}
                      onChange={(e) =>
                        setDraft((prev) => {
                          const next = [...prev.leadQuestions];
                          next[i] = { ...next[i], required: e.target.checked };
                          return { ...prev, leadQuestions: next };
                        })
                      }
                    />
                    Required
                  </label>
                  <label className="row" style={{ cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={q.allowNA}
                      onChange={(e) =>
                        setDraft((prev) => {
                          const next = [...prev.leadQuestions];
                          next[i] = { ...next[i], allowNA: e.target.checked };
                          return { ...prev, leadQuestions: next };
                        })
                      }
                    />
                    Allow N/A
                  </label>
                </div>
              </div>
              <div className="form-grid-2">
                <input
                  className="input"
                  value={q.label}
                  aria-label={`${q.columnKey} label`}
                  onChange={(e) =>
                    setDraft((prev) => {
                      const next = [...prev.leadQuestions];
                      next[i] = { ...next[i], label: e.target.value };
                      return { ...prev, leadQuestions: next };
                    })
                  }
                />
                <input
                  className="input"
                  value={q.description}
                  placeholder="Helper description..."
                  aria-label={`${q.columnKey} description`}
                  onChange={(e) =>
                    setDraft((prev) => {
                      const next = [...prev.leadQuestions];
                      next[i] = { ...next[i], description: e.target.value };
                      return { ...prev, leadQuestions: next };
                    })
                  }
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Facilities Rating Criteria Editor */}
      <section className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Facilities &amp; Platform Criteria (Synced to Sheet Columns N–S)</h3>
            <p className="card-desc">Customize wording or hide specific facility ratings.</p>
          </div>
        </div>
        <div className="stack">
          {draft.facQuestions.map((q, i) => (
            <div
              key={q.id}
              style={{
                padding: '0.85rem 1rem',
                border: '1px solid var(--border-hairline)',
                borderRadius: 'var(--radius-md)',
                background: q.enabled ? '#ffffff' : 'var(--bg-subtle)',
              }}
            >
              <div className="row-between" style={{ marginBottom: '0.5rem' }}>
                <span className="badge badge-neutral">{q.columnKey}</span>
                <label className="row" style={{ cursor: 'pointer', fontSize: '0.84rem' }}>
                  <input
                    type="checkbox"
                    checked={q.enabled}
                    onChange={(e) =>
                      setDraft((prev) => {
                        const next = [...prev.facQuestions];
                        next[i] = { ...next[i], enabled: e.target.checked };
                        return { ...prev, facQuestions: next };
                      })
                    }
                  />
                  Visible
                </label>
              </div>
              <div className="form-grid-2">
                <input
                  className="input"
                  value={q.label}
                  onChange={(e) =>
                    setDraft((prev) => {
                      const next = [...prev.facQuestions];
                      next[i] = { ...next[i], label: e.target.value };
                      return { ...prev, facQuestions: next };
                    })
                  }
                />
                <input
                  className="input"
                  value={q.description}
                  placeholder="Helper description..."
                  onChange={(e) =>
                    setDraft((prev) => {
                      const next = [...prev.facQuestions];
                      next[i] = { ...next[i], description: e.target.value };
                      return { ...prev, facQuestions: next };
                    })
                  }
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Custom Additional Questions */}
      <section className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Custom Additional Questions</h3>
            <p className="card-desc">
              Add extra survey questions (text, paragraph, 1–5 rating, or dropdown). Answers are recorded and included in spreadsheet exports.
            </p>
          </div>
        </div>

        {(draft.customQuestions || []).length > 0 && (
          <div className="stack" style={{ marginBottom: '1.15rem' }}>
            {draft.customQuestions.map((cq, idx) => (
              <div
                key={cq.id}
                className="row-between"
                style={{
                  padding: '0.7rem 0.9rem',
                  border: '1px solid var(--border-hairline)',
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                <div>
                  <strong>{cq.label}</strong>{' '}
                  <span className="badge badge-neutral" style={{ marginLeft: 6 }}>
                    {cq.type}
                  </span>
                  {cq.required && (
                    <span className="badge badge-warn" style={{ marginLeft: 6 }}>
                      Required
                    </span>
                  )}
                </div>
                <div className="row">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => moveCustomQuestion(idx, -1)}
                    disabled={idx === 0}
                    aria-label="Move up"
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => moveCustomQuestion(idx, 1)}
                    disabled={idx === draft.customQuestions.length - 1}
                    aria-label="Move down"
                  >
                    <ArrowDown size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        customQuestions: prev.customQuestions.filter((x) => x.id !== cq.id),
                      }))
                    }
                    aria-label="Remove question"
                  >
                    <Trash2 size={14} color="var(--danger)" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="form-grid-3">
          <div className="field">
            <label htmlFor="new-cq-label">Question Prompt</label>
            <input
              id="new-cq-label"
              className="input"
              placeholder="e.g., How helpful were the mock exam walkthroughs?"
              value={newQLabel}
              onChange={(e) => setNewQLabel(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="new-cq-type">Input Type</label>
            <select
              id="new-cq-type"
              className="select"
              value={newQType}
              onChange={(e) => setNewQType(e.target.value as CustomQuestion['type'])}
            >
              <option value="text">Short Text</option>
              <option value="textarea">Long Paragraph</option>
              <option value="rating">1–5 Rating</option>
              <option value="choice">Dropdown Choice</option>
            </select>
          </div>
          <div className="field" style={{ justifyContent: 'flex-end' }}>
            <div className="row">
              <label className="row" style={{ fontSize: '0.85rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={newQRequired}
                  onChange={(e) => setNewQRequired(e.target.checked)}
                />
                Required
              </label>
              <button type="button" className="btn btn-secondary" onClick={addCustomQuestion}>
                <Plus size={15} /> Add Question
              </button>
            </div>
          </div>
        </div>
        {newQType === 'choice' && (
          <div className="field" style={{ marginTop: '0.75rem' }}>
            <label htmlFor="new-cq-opts">Dropdown Options (comma-separated)</label>
            <input
              id="new-cq-opts"
              className="input"
              placeholder="Option A, Option B, Option C"
              value={newQOptions}
              onChange={(e) => setNewQOptions(e.target.value)}
            />
          </div>
        )}
      </section>

      {/* Course & Subject Catalog Manager */}
      <section className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Courses &amp; Subjects Dropdown Catalog</h3>
            <p className="card-desc">Add new programmes or subjects available on the student form.</p>
          </div>
        </div>

        <div className="form-grid-2">
          <div className="stack">
            <div className="row">
              <input
                className="input"
                placeholder="New course name (e.g., FRM Part I)"
                value={newCourseName}
                onChange={(e) => setNewCourseName(e.target.value)}
                style={{ flex: 1 }}
              />
              <button type="button" className="btn btn-secondary" onClick={addCourse}>
                <Plus size={15} /> Add
              </button>
            </div>
            <div className="row" style={{ gap: '0.45rem' }}>
              {draft.courses.map((c) => (
                <span
                  key={c}
                  className={`badge ${selectedCatalogCourse === c ? 'badge-navy' : 'badge-neutral'}`}
                  style={{ cursor: 'pointer', padding: '0.32rem 0.65rem' }}
                  onClick={() => setSelectedCatalogCourse(c)}
                >
                  {c}
                  <button
                    type="button"
                    aria-label={`Remove ${c}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      removeCourse(c);
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      marginLeft: 4,
                      cursor: 'pointer',
                      color: 'inherit',
                      fontWeight: 700,
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>

          <div className="stack">
            <div className="row">
              <input
                className="input"
                placeholder={
                  selectedCatalogCourse
                    ? `Add subject under ${selectedCatalogCourse}`
                    : 'Select a course first'
                }
                value={newSubjectName}
                onChange={(e) => setNewSubjectName(e.target.value)}
                style={{ flex: 1 }}
                disabled={!selectedCatalogCourse}
              />
              <button
                type="button"
                className="btn btn-secondary"
                onClick={addSubject}
                disabled={!selectedCatalogCourse}
              >
                <Plus size={15} /> Add
              </button>
            </div>
            <div
              className="row"
              style={{
                gap: '0.4rem',
                maxHeight: 165,
                overflowY: 'auto',
                alignContent: 'flex-start',
              }}
            >
              {(draft.subjectsByCourse[selectedCatalogCourse] || []).map((subj) => (
                <span key={subj} className="badge badge-neutral" style={{ padding: '0.28rem 0.6rem' }}>
                  {subj}
                  <button
                    type="button"
                    aria-label={`Remove ${subj}`}
                    onClick={() => removeSubject(subj)}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      marginLeft: 4,
                      cursor: 'pointer',
                      color: 'inherit',
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
