import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Lock, RotateCcw, Send, AlertCircle } from 'lucide-react';
import type { FormConfig, PublicLecturerOption } from '../types/evaluation';

type RatingValue = number | 'N/A' | null;

function buildMonthOptions(): Array<{ ym: string; label: string }> {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const now = new Date();
  const baseYear = now.getFullYear();
  const opts: Array<{ ym: string; label: string }> = [];
  for (let y = baseYear + 1; y >= baseYear - 2; y--) {
    for (let m = 11; m >= 0; m--) {
      opts.push({ ym: `${y}-${String(m + 1).padStart(2, '0')}`, label: `${months[m]} ${y}` });
    }
  }
  return opts;
}

export function StudentEvaluationForm() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [formConfig, setFormConfig] = useState<FormConfig | null>(null);
  const [lecturers, setLecturers] = useState<PublicLecturerOption[]>([]);

  // Session fields
  const [course, setCourse] = useState('');
  const [intakeYm, setIntakeYm] = useState('');
  const [intakeLabel, setIntakeLabel] = useState('');
  const [subject, setSubject] = useState('');
  const [customSubject, setCustomSubject] = useState('');
  const [lecturer, setLecturer] = useState('');
  const [customLecturer, setCustomLecturer] = useState('');
  const [sessionLocked, setSessionLocked] = useState(false);

  // Scores & text responses
  const [leadScores, setLeadScores] = useState<RatingValue[]>([null, null, null, null, null, null]);
  const [facScores, setFacScores] = useState<RatingValue[]>([null, null, null, null, null, null]);
  const [commentsLecturer, setCommentsLecturer] = useState('');
  const [suggestions, setSuggestions] = useState('');
  const [followUpCourse, setFollowUpCourse] = useState('');
  const [recommendProg, setRecommendProg] = useState<'Yes' | 'No' | 'N/A' | ''>('');
  const [otherComments, setOtherComments] = useState('');
  const [customAnswers, setCustomAnswers] = useState<Record<string, string>>({});
  const [honeypot, setHoneypot] = useState('');

  // Submission state
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submittedReceipt, setSubmittedReceipt] = useState<{
    id: string;
    lecturer: string;
    course: string;
    subject: string;
    intakeLabel: string;
    leadAvg: number;
  } | null>(null);

  const monthOptions = useMemo(() => buildMonthOptions(), []);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await fetch('/api/public/form-config');
        if (!res.ok) throw new Error('Unable to load the evaluation form.');
        const data = (await res.json()) as {
          formConfig: FormConfig;
          lecturers: PublicLecturerOption[];
        };
        if (!active) return;
        setFormConfig(data.formConfig);
        setLecturers(data.lecturers || []);

        // Apply URL pre-fill parameters if provided by Admin QR/link
        const params = new URLSearchParams(window.location.search);
        const qCourse = params.get('course') || '';
        const qIntake = params.get('intake') || '';
        const qIntakeYm = params.get('intakeYm') || '';
        const qSubject = params.get('subject') || '';
        const qLecturer = params.get('lecturer') || '';
        const qLock = params.get('lock') === '1';

        const defaultCourse = qCourse || data.formConfig.courses[0] || '';
        setCourse(defaultCourse);

        if (qIntakeYm) {
          setIntakeYm(qIntakeYm);
          const found = monthOptions.find((m) => m.ym === qIntakeYm);
          setIntakeLabel(qIntake || found?.label || qIntakeYm);
        } else if (qIntake) {
          const found = monthOptions.find((m) => m.label.toLowerCase() === qIntake.toLowerCase());
          setIntakeYm(found?.ym || '');
          setIntakeLabel(found?.label || qIntake);
        } else {
          const now = new Date();
          const curYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
          const curOpt = monthOptions.find((m) => m.ym === curYm) || monthOptions[0];
          setIntakeYm(curOpt.ym);
          setIntakeLabel(curOpt.label);
        }

        if (qSubject) {
          const subList = data.formConfig.subjectsByCourse?.[defaultCourse] || [];
          if (subList.includes(qSubject)) {
            setSubject(qSubject);
          } else {
            setSubject('__custom__');
            setCustomSubject(qSubject);
          }
        }

        if (qLecturer) {
          const lecNames = (data.lecturers || []).map((l) => l.name);
          if (lecNames.includes(qLecturer)) {
            setLecturer(qLecturer);
          } else {
            setLecturer('__custom__');
            setCustomLecturer(qLecturer);
          }
        }

        if (qLock && qCourse && qSubject && qLecturer) {
          setSessionLocked(true);
        }
      } catch (err) {
        if (active) {
          setLoadError(err instanceof Error ? err.message : 'Unable to load evaluation form.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [monthOptions]);

  const subjectOptions = useMemo(() => {
    if (!formConfig || !course) return [];
    return formConfig.subjectsByCourse?.[course] || [];
  }, [formConfig, course]);

  const filteredLecturers = useMemo(() => {
    if (!course) return lecturers;
    const forCourse = lecturers.filter((l) => l.courses.includes(course));
    const others = lecturers.filter((l) => !l.courses.includes(course));
    return [...forCourse, ...others];
  }, [lecturers, course]);

  const enabledLeadQuestions = useMemo(
    () => (formConfig?.leadQuestions || []).map((q, idx) => ({ ...q, idx })).filter((q) => q.enabled),
    [formConfig]
  );

  const enabledFacQuestions = useMemo(
    () => (formConfig?.facQuestions || []).map((q, idx) => ({ ...q, idx })).filter((q) => q.enabled),
    [formConfig]
  );

  const enabledCustomQuestions = useMemo(
    () => (formConfig?.customQuestions || []).filter((q) => q.enabled),
    [formConfig]
  );

  const resolvedSubject = subject === '__custom__' ? customSubject.trim() : subject.trim();
  const resolvedLecturer = lecturer === '__custom__' ? customLecturer.trim() : lecturer.trim();

  const completionPct = useMemo(() => {
    const requiredChecks: boolean[] = [
      Boolean(course),
      Boolean(intakeLabel),
      Boolean(resolvedSubject),
      Boolean(resolvedLecturer),
      ...enabledLeadQuestions
        .filter((q) => q.required)
        .map((q) => leadScores[q.idx] !== null),
    ];
    if (requiredChecks.length === 0) return 100;
    const done = requiredChecks.filter(Boolean).length;
    return Math.round((done / requiredChecks.length) * 100);
  }, [course, intakeLabel, resolvedSubject, resolvedLecturer, enabledLeadQuestions, leadScores]);

  function resetFormForAnother() {
    setLeadScores([null, null, null, null, null, null]);
    setFacScores([null, null, null, null, null, null]);
    setCommentsLecturer('');
    setSuggestions('');
    setFollowUpCourse('');
    setRecommendProg('');
    setOtherComments('');
    setCustomAnswers({});
    setSubmitError('');
    setSubmittedReceipt(null);
    if (!sessionLocked) {
      setSubject('');
      setCustomSubject('');
      setLecturer('');
      setCustomLecturer('');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError('');

    if (!course || !intakeLabel || !resolvedSubject || !resolvedLecturer) {
      setSubmitError('Please select Course, Intake, Subject, and Lecturer before submitting.');
      return;
    }

    for (const q of enabledLeadQuestions) {
      if (q.required && leadScores[q.idx] === null) {
        setSubmitError(`Please provide a rating for "${q.label}".`);
        return;
      }
    }

    for (const cq of enabledCustomQuestions) {
      if (cq.required && !(customAnswers[cq.label] || '').trim()) {
        setSubmitError(`Please answer "${cq.label}".`);
        return;
      }
    }

    const numericLeadCount = leadScores.filter((v) => typeof v === 'number').length;
    if (numericLeadCount === 0) {
      setSubmitError('Please provide at least one numeric rating (1–5) in the Lecturer Evaluation section.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/public/evaluations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          course,
          intakeYm,
          intakeLabel,
          subject: resolvedSubject,
          lecturer: resolvedLecturer,
          leadScores: leadScores.map((v) => (v === 'N/A' ? null : v)),
          facScores: facScores.map((v) => (v === 'N/A' ? null : v)),
          commentsLecturer,
          suggestions,
          followUpCourse,
          recommendProg,
          otherComments,
          customAnswers,
          website: honeypot,
        }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        id?: string;
        leadAvg?: number;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(payload.error || 'Submission failed. Please try again.');
      }
      setSubmittedReceipt({
        id: payload.id || 'recorded',
        lecturer: resolvedLecturer,
        course,
        subject: resolvedSubject,
        intakeLabel,
        leadAvg: payload.leadAvg || 0,
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit evaluation.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <main className="student-shell">
        <div className="card" style={{ textAlign: 'center', padding: '3rem 1.5rem' }}>
          <span className="spinner" style={{ width: 26, height: 26 }} />
          <p style={{ marginTop: '0.85rem', color: 'var(--ink-secondary)' }}>Loading evaluation form...</p>
        </div>
      </main>
    );
  }

  if (loadError || !formConfig) {
    return (
      <main className="student-shell">
        <div className="alert alert-error" role="alert">
          <AlertCircle size={20} />
          <div>
            <strong>Could not load evaluation form.</strong>
            <div>{loadError || 'Please refresh the page and try again.'}</div>
          </div>
        </div>
      </main>
    );
  }

  if (submittedReceipt) {
    return (
      <main className="student-shell">
        <div className="card" style={{ textAlign: 'center', padding: '2.75rem 1.75rem' }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: '50%',
              background: 'var(--success-soft)',
              color: 'var(--success)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '1rem',
            }}
          >
            <CheckCircle2 size={30} />
          </div>
          <h1 style={{ fontSize: '1.85rem', marginBottom: '0.5rem' }}>
            {formConfig.thankYouTitle || 'Thank you for your evaluation'}
          </h1>
          <p style={{ color: 'var(--ink-secondary)', maxWidth: '52ch', margin: '0 auto 1.5rem' }}>
            {formConfig.thankYouMessage}
          </p>

          <div
            className="modal-meta"
            style={{ maxWidth: 440, margin: '0 auto 1.75rem', textAlign: 'left' }}
          >
            <div className="modal-meta-row">
              <span className="modal-meta-label">Course</span>
              <span className="modal-meta-val">{submittedReceipt.course}</span>
            </div>
            <div className="modal-meta-row">
              <span className="modal-meta-label">Intake</span>
              <span className="modal-meta-val">{submittedReceipt.intakeLabel}</span>
            </div>
            <div className="modal-meta-row">
              <span className="modal-meta-label">Subject</span>
              <span className="modal-meta-val">{submittedReceipt.subject}</span>
            </div>
            <div className="modal-meta-row">
              <span className="modal-meta-label">Lecturer</span>
              <span className="modal-meta-val">{submittedReceipt.lecturer}</span>
            </div>
            <div className="modal-meta-row">
              <span className="modal-meta-label">Average Rating Given</span>
              <span className="modal-meta-val tabular">{submittedReceipt.leadAvg.toFixed(2)} / 5.00</span>
            </div>
          </div>

          <button type="button" className="btn btn-primary" onClick={resetFormForAnother}>
            <RotateCcw size={16} />
            Evaluate Another Lecturer
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="student-shell">
      <section className="eval-hero">
        <div className="eval-hero-eyebrow">{formConfig.subtitle || 'Candidate Feedback Survey'}</div>
        <h1>{formConfig.title}</h1>
        <p>{formConfig.welcomeNote}</p>
      </section>

      <div className="progress-strip" aria-label="Form completion progress">
        <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--ink-secondary)' }}>
          Required Progress
        </span>
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${completionPct}%` }} />
        </div>
        <span className="tabular" style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--ink-primary)' }}>
          {completionPct}%
        </span>
      </div>

      <form onSubmit={handleSubmit} noValidate>
        {/* Invisible anti-bot honeypot */}
        <div className="sr-only" aria-hidden="true">
          <label htmlFor="hp-website">Website</label>
          <input
            id="hp-website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={honeypot}
            onChange={(e) => setHoneypot(e.target.value)}
          />
        </div>

        {/* Section 1: Class Session */}
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">1. Class &amp; Lecturer Details</h2>
              <p className="card-desc">
                Select the course, intake, subject, and lecturer you are evaluating.
              </p>
            </div>
            {sessionLocked && (
              <span className="badge badge-navy">
                <Lock size={13} /> Pre-filled by Coordinator
              </span>
            )}
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="eval-course">Course *</label>
              <select
                id="eval-course"
                className="select"
                value={course}
                disabled={sessionLocked}
                onChange={(e) => {
                  setCourse(e.target.value);
                  setSubject('');
                  setCustomSubject('');
                }}
              >
                <option value="">Select course...</option>
                {formConfig.courses.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="eval-intake">Intake *</label>
              <select
                id="eval-intake"
                className="select"
                value={intakeYm}
                disabled={sessionLocked}
                onChange={(e) => {
                  const ym = e.target.value;
                  setIntakeYm(ym);
                  const found = monthOptions.find((m) => m.ym === ym);
                  setIntakeLabel(found ? found.label : ym);
                }}
              >
                {!monthOptions.some((m) => m.ym === intakeYm) && intakeLabel && (
                  <option value={intakeYm}>{intakeLabel}</option>
                )}
                {monthOptions.map((m) => (
                  <option key={m.ym} value={m.ym}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="eval-subject">Subject / Module *</label>
              <select
                id="eval-subject"
                className="select"
                value={subject}
                disabled={sessionLocked}
                onChange={(e) => setSubject(e.target.value)}
              >
                <option value="">Select subject...</option>
                {subjectOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
                <option value="__custom__">Other (specify below)...</option>
              </select>
              {subject === '__custom__' && (
                <input
                  id="eval-subject-custom"
                  type="text"
                  className="input"
                  placeholder="Enter subject name"
                  value={customSubject}
                  disabled={sessionLocked}
                  onChange={(e) => setCustomSubject(e.target.value)}
                  maxLength={120}
                />
              )}
            </div>

            <div className="field">
              <label htmlFor="eval-lecturer">Lecturer *</label>
              <select
                id="eval-lecturer"
                className="select"
                value={lecturer}
                disabled={sessionLocked}
                onChange={(e) => setLecturer(e.target.value)}
              >
                <option value="">Select lecturer...</option>
                {filteredLecturers.map((l) => (
                  <option key={l.name} value={l.name}>
                    {l.name}
                  </option>
                ))}
                <option value="__custom__">Other lecturer (specify below)...</option>
              </select>
              {lecturer === '__custom__' && (
                <input
                  id="eval-lecturer-custom"
                  type="text"
                  className="input"
                  placeholder="Enter lecturer name"
                  value={customLecturer}
                  disabled={sessionLocked}
                  onChange={(e) => setCustomLecturer(e.target.value)}
                  maxLength={120}
                />
              )}
            </div>
          </div>
        </section>

        {/* Section 2: Lecturer Evaluation */}
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">2. Lecturer Evaluation</h2>
              <p className="card-desc">Rate the lecturer across each teaching criterion below.</p>
            </div>
          </div>

          <div className="scale-legend">
            <span><strong>1</strong> Poor</span>
            <span><strong>2</strong> Below Average</span>
            <span><strong>3</strong> Satisfactory</span>
            <span><strong>4</strong> Very Good</span>
            <span><strong>5</strong> Excellent</span>
            <span><strong>N/A</strong> Not Applicable</span>
          </div>

          {enabledLeadQuestions.map((q) => (
            <div className="rating-item" key={q.id}>
              <div className="rating-text">
                <div className="rating-label">
                  {q.label} {q.required && <span style={{ color: 'var(--danger)' }}>*</span>}
                </div>
                {q.description && <div className="rating-desc">{q.description}</div>}
              </div>
              <div className="rating-pills" role="group" aria-label={q.label}>
                {[1, 2, 3, 4, 5].map((val) => (
                  <button
                    key={val}
                    type="button"
                    className={`rating-pill${leadScores[q.idx] === val ? ' selected' : ''}`}
                    aria-pressed={leadScores[q.idx] === val}
                    onClick={() =>
                      setLeadScores((prev) => {
                        const next = [...prev];
                        next[q.idx] = val;
                        return next;
                      })
                    }
                  >
                    {val}
                  </button>
                ))}
                {q.allowNA && (
                  <button
                    type="button"
                    className={`rating-pill na-pill${leadScores[q.idx] === 'N/A' ? ' selected' : ''}`}
                    aria-pressed={leadScores[q.idx] === 'N/A'}
                    onClick={() =>
                      setLeadScores((prev) => {
                        const next = [...prev];
                        next[q.idx] = 'N/A';
                        return next;
                      })
                    }
                  >
                    N/A
                  </button>
                )}
              </div>
            </div>
          ))}

          <div className="divider" />

          <div className="stack">
            <div className="field">
              <label htmlFor="eval-comments-lecturer">Comments for the Lecturer</label>
              <textarea
                id="eval-comments-lecturer"
                className="textarea"
                placeholder="What did the lecturer do particularly well? Which explanations or examples helped most?"
                value={commentsLecturer}
                onChange={(e) => setCommentsLecturer(e.target.value)}
                maxLength={3000}
              />
            </div>

            <div className="field">
              <label htmlFor="eval-suggestions">Suggestions for Improvement</label>
              <textarea
                id="eval-suggestions"
                className="textarea"
                placeholder="How could future sessions, materials, or pacing be improved?"
                value={suggestions}
                onChange={(e) => setSuggestions(e.target.value)}
                maxLength={3000}
              />
            </div>
          </div>
        </section>

        {/* Section 3: Facilities (Optional / Configurable) */}
        {formConfig.showFacilitiesSection && enabledFacQuestions.length > 0 && (
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">3. Learning Environment &amp; Support Facilities</h2>
                <p className="card-desc">
                  Optional — select N/A for any facility or platform you did not use.
                </p>
              </div>
            </div>

            {enabledFacQuestions.map((q) => (
              <div className="rating-item" key={q.id}>
                <div className="rating-text">
                  <div className="rating-label">{q.label}</div>
                  {q.description && <div className="rating-desc">{q.description}</div>}
                </div>
                <div className="rating-pills" role="group" aria-label={q.label}>
                  {[1, 2, 3, 4, 5].map((val) => (
                    <button
                      key={val}
                      type="button"
                      className={`rating-pill${facScores[q.idx] === val ? ' selected' : ''}`}
                      aria-pressed={facScores[q.idx] === val}
                      onClick={() =>
                        setFacScores((prev) => {
                          const next = [...prev];
                          next[q.idx] = val;
                          return next;
                        })
                      }
                    >
                      {val}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={`rating-pill na-pill${facScores[q.idx] === 'N/A' ? ' selected' : ''}`}
                    aria-pressed={facScores[q.idx] === 'N/A'}
                    onClick={() =>
                      setFacScores((prev) => {
                        const next = [...prev];
                        next[q.idx] = 'N/A';
                        return next;
                      })
                    }
                  >
                    N/A
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}

        {/* Section 4: Programme Feedback & Custom Questions */}
        {(formConfig.showProgrammeSection || enabledCustomQuestions.length > 0) && (
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">
                  {formConfig.showFacilitiesSection ? '4.' : '3.'} Programme Feedback
                </h2>
                <p className="card-desc">Share any additional thoughts about the programme.</p>
              </div>
            </div>

            <div className="stack">
              {formConfig.showProgrammeSection && (
                <>
                  <div className="form-grid-2">
                    <div className="field">
                      <label>Would you recommend this programme to peers?</label>
                      <div className="rating-pills" style={{ marginTop: '0.2rem' }}>
                        {(['Yes', 'No', 'N/A'] as const).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            className={`rating-pill${recommendProg === opt ? ' selected' : ''}`}
                            style={{ minWidth: 64 }}
                            onClick={() => setRecommendProg(opt)}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="field">
                      <label htmlFor="eval-followup">Follow-up Course / Topic Interest</label>
                      <input
                        id="eval-followup"
                        type="text"
                        className="input"
                        placeholder="e.g., CFA Level II, Financial Modeling, Revision Bootcamp"
                        value={followUpCourse}
                        onChange={(e) => setFollowUpCourse(e.target.value)}
                        maxLength={200}
                      />
                    </div>
                  </div>

                  <div className="field">
                    <label htmlFor="eval-other-comments">Other General Comments</label>
                    <textarea
                      id="eval-other-comments"
                      className="textarea"
                      placeholder="Any other feedback for the academic & administration team..."
                      value={otherComments}
                      onChange={(e) => setOtherComments(e.target.value)}
                      maxLength={3000}
                    />
                  </div>
                </>
              )}

              {enabledCustomQuestions.map((cq) => (
                <div className="field" key={cq.id}>
                  <label htmlFor={`custom-${cq.id}`}>
                    {cq.label} {cq.required && <span style={{ color: 'var(--danger)' }}>*</span>}
                  </label>
                  {cq.type === 'text' && (
                    <input
                      id={`custom-${cq.id}`}
                      type="text"
                      className="input"
                      value={customAnswers[cq.label] || ''}
                      onChange={(e) =>
                        setCustomAnswers((prev) => ({ ...prev, [cq.label]: e.target.value }))
                      }
                      maxLength={500}
                    />
                  )}
                  {cq.type === 'textarea' && (
                    <textarea
                      id={`custom-${cq.id}`}
                      className="textarea"
                      value={customAnswers[cq.label] || ''}
                      onChange={(e) =>
                        setCustomAnswers((prev) => ({ ...prev, [cq.label]: e.target.value }))
                      }
                      maxLength={1000}
                    />
                  )}
                  {cq.type === 'rating' && (
                    <div className="rating-pills">
                      {['1', '2', '3', '4', '5'].map((v) => (
                        <button
                          key={v}
                          type="button"
                          className={`rating-pill${customAnswers[cq.label] === v ? ' selected' : ''}`}
                          onClick={() => setCustomAnswers((prev) => ({ ...prev, [cq.label]: v }))}
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                  )}
                  {cq.type === 'choice' && (
                    <select
                      id={`custom-${cq.id}`}
                      className="select"
                      value={customAnswers[cq.label] || ''}
                      onChange={(e) =>
                        setCustomAnswers((prev) => ({ ...prev, [cq.label]: e.target.value }))
                      }
                    >
                      <option value="">Select an option...</option>
                      {(cq.options || []).map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {submitError && (
          <div className="alert alert-error" role="alert" style={{ marginTop: '1.25rem' }}>
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{submitError}</span>
          </div>
        )}

        <div className="row-between" style={{ marginTop: '1.4rem' }}>
          <span style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
            Responses are anonymous and aggregated for lecturer feedback.
          </span>
          <button type="submit" className="btn btn-primary btn-lg" disabled={submitting}>
            {submitting ? <span className="spinner" /> : <Send size={17} />}
            {submitting ? 'Submitting...' : 'Submit Evaluation'}
          </button>
        </div>
      </form>
    </main>
  );
}
