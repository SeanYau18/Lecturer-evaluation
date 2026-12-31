import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  BarChart,
  Bar,
  Legend,
  ReferenceLine,
} from 'recharts';
import {
  ArrowDown,
  ArrowUp,
  Award,
  FileText,
  Search,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type { SessionSummary } from '../types/evaluation';
import {
  LEAD_DIM_SHORT,
  computeBenchmark,
  computeCourseBreakdown,
  computeIntakeTrend,
  computeLecturerLeaderboard,
  getSessionLeadAvg,
} from '../utils/analyticsEngine';

interface AdminAnalyticsPanelProps {
  sessions: SessionSummary[];
  onGenerateReportForLecturer: (lecturerName: string) => void;
}

type SortField = 'leadAvg' | 'responseCount' | 'sessionCount' | 'trendDelta' | 'lecturer';

export function AdminAnalyticsPanel({
  sessions,
  onGenerateReportForLecturer,
}: AdminAnalyticsPanelProps) {
  const [courseFilter, setCourseFilter] = useState('');
  const [yearFrom, setYearFrom] = useState('');
  const [minResponses, setMinResponses] = useState(5);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState<SortField>('leadAvg');
  const [sortAsc, setSortAsc] = useState(false);

  // Selected lecturer for deep-dive & side-by-side comparison
  const [focusLecturer, setFocusLecturer] = useState<string>('');
  const [compareLecturer, setCompareLecturer] = useState<string>('');
  const [commentSearch, setCommentSearch] = useState('');

  const courses = useMemo(
    () => Array.from(new Set(sessions.map((s) => s.course))).sort(),
    [sessions]
  );

  const years = useMemo(() => {
    const yrs = new Set<string>();
    sessions.forEach((s) => {
      if (s.intakeYm && /^\d{4}/.test(s.intakeYm)) yrs.add(s.intakeYm.slice(0, 4));
    });
    return Array.from(yrs).sort().reverse();
  }, [sessions]);

  const scopedSessions = useMemo(() => {
    return sessions.filter((s) => {
      if (courseFilter && s.course !== courseFilter) return false;
      if (yearFrom && s.intakeYm && s.intakeYm.slice(0, 4) < yearFrom) return false;
      return true;
    });
  }, [sessions, courseFilter, yearFrom]);

  const overallBenchmark = useMemo(() => computeBenchmark(scopedSessions), [scopedSessions]);
  const courseBreakdown = useMemo(() => computeCourseBreakdown(scopedSessions), [scopedSessions]);
  const fullLeaderboard = useMemo(
    () => computeLecturerLeaderboard(scopedSessions),
    [scopedSessions]
  );

  const effectiveFocusLecturer = useMemo(() => {
    if (focusLecturer && fullLeaderboard.some((r) => r.lecturer === focusLecturer)) {
      return focusLecturer;
    }
    return fullLeaderboard[0]?.lecturer || '';
  }, [focusLecturer, fullLeaderboard]);

  const leaderboard = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return fullLeaderboard
      .filter((r) => {
        if (r.responseCount < minResponses) return false;
        if (q) {
          const hay = `${r.lecturer} ${r.courses.join(' ')} ${r.subjects.join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        let diff = 0;
        if (sortField === 'lecturer') diff = a.lecturer.localeCompare(b.lecturer);
        else if (sortField === 'trendDelta') diff = (a.trendDelta ?? -99) - (b.trendDelta ?? -99);
        else diff = a[sortField] - b[sortField];
        return sortAsc ? diff : -diff;
      });
  }, [fullLeaderboard, minResponses, searchQuery, sortField, sortAsc]);

  const trendData = useMemo(() => {
    const raw = computeIntakeTrend(scopedSessions, effectiveFocusLecturer || undefined);
    return raw.slice(-24);
  }, [scopedSessions, effectiveFocusLecturer]);

  const focusRow = useMemo(
    () => fullLeaderboard.find((r) => r.lecturer === effectiveFocusLecturer) || null,
    [fullLeaderboard, effectiveFocusLecturer]
  );

  const compareRow = useMemo(
    () => (compareLecturer ? fullLeaderboard.find((r) => r.lecturer === compareLecturer) || null : null),
    [fullLeaderboard, compareLecturer]
  );

  const dimensionComparisonData = useMemo(() => {
    return LEAD_DIM_SHORT.map((label, i) => ({
      dimension: label,
      benchmark: Number((overallBenchmark.dimAvgs[i] || 0).toFixed(2)),
      selected: focusRow?.dimAvgs[i] ? Number(focusRow.dimAvgs[i]!.toFixed(2)) : 0,
      ...(compareRow
        ? { compare: compareRow.dimAvgs[i] ? Number(compareRow.dimAvgs[i]!.toFixed(2)) : 0 }
        : {}),
    }));
  }, [overallBenchmark, focusRow, compareRow]);

  const focusSessions = useMemo(() => {
    if (!effectiveFocusLecturer) return [];
    return scopedSessions
      .filter((s) => s.lecturer === effectiveFocusLecturer)
      .sort((a, b) => b.intakeYm.localeCompare(a.intakeYm));
  }, [scopedSessions, effectiveFocusLecturer]);

  const focusSubjectStats = useMemo(() => {
    const map = new Map<string, SessionSummary[]>();
    for (const s of focusSessions) {
      const key = `${s.course} · ${s.subject}`;
      const arr = map.get(key) || [];
      arr.push(s);
      map.set(key, arr);
    }
    return Array.from(map.entries())
      .map(([label, list]) => {
        const b = computeBenchmark(list);
        return {
          label,
          sessions: list.length,
          responses: b.totalResponses,
          avg: b.leadAvg,
          pct: b.leadPct,
        };
      })
      .sort((a, b) => b.responses - a.responses);
  }, [focusSessions]);

  const focusComments = useMemo(() => {
    const q = commentSearch.trim().toLowerCase();
    const out: Array<{ intake: string; subject: string; type: 'comment' | 'suggestion'; text: string }> = [];
    for (const s of focusSessions) {
      for (const c of s.comments) {
        if (!q || c.toLowerCase().includes(q) || s.subject.toLowerCase().includes(q)) {
          out.push({ intake: s.intakeLabel, subject: s.subject, type: 'comment', text: c });
        }
      }
      for (const sg of s.suggestions) {
        if (!q || sg.toLowerCase().includes(q) || s.subject.toLowerCase().includes(q)) {
          out.push({ intake: s.intakeLabel, subject: s.subject, type: 'suggestion', text: sg });
        }
      }
    }
    return out.slice(0, 80);
  }, [focusSessions, commentSearch]);

  function toggleSort(field: SortField) {
    if (sortField === field) setSortAsc(!sortAsc);
    else {
      setSortField(field);
      setSortAsc(field === 'lecturer');
    }
  }

  function renderSortIcon(field: SortField) {
    if (sortField !== field) return null;
    return sortAsc ? <ArrowUp size={12} style={{ marginLeft: 4 }} /> : <ArrowDown size={12} style={{ marginLeft: 4 }} />;
  }

  return (
    <div className="stack">
      {/* Scope Filter Bar */}
      <section className="card card-compact">
        <div className="form-grid-4">
          <div className="field">
            <label htmlFor="an-course">Programme / Course</label>
            <select
              id="an-course"
              className="select"
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
            >
              <option value="">All Programmes</option>
              {courses.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="an-year">From Year</label>
            <select
              id="an-year"
              className="select"
              value={yearFrom}
              onChange={(e) => setYearFrom(e.target.value)}
            >
              <option value="">All Years (2014–Present)</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y} onwards
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="an-focus">Spotlight Lecturer</label>
            <select
              id="an-focus"
              className="select"
              value={effectiveFocusLecturer}
              onChange={(e) => setFocusLecturer(e.target.value)}
            >
              {fullLeaderboard.map((r) => (
                <option key={r.lecturer} value={r.lecturer}>
                  {r.lecturer} ({r.leadAvg.toFixed(2)} · {r.responseCount} resp)
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="an-compare">Compare Against (Optional)</label>
            <select
              id="an-compare"
              className="select"
              value={compareLecturer}
              onChange={(e) => setCompareLecturer(e.target.value)}
            >
              <option value="">Academy Benchmark Only</option>
              {fullLeaderboard
                .filter((r) => r.lecturer !== effectiveFocusLecturer)
                .map((r) => (
                  <option key={r.lecturer} value={r.lecturer}>
                    {r.lecturer} ({r.leadAvg.toFixed(2)})
                  </option>
                ))}
            </select>
          </div>
        </div>
      </section>

      {/* Executive KPI Strip */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Total Evaluations</div>
          <div className="kpi-value">{overallBenchmark.totalResponses.toLocaleString()}</div>
          <div className="kpi-sub tabular">{overallBenchmark.totalSessions.toLocaleString()} class sessions</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Overall Lecturer Score</div>
          <div className="kpi-value">{overallBenchmark.leadAvg.toFixed(2)} / 5</div>
          <div className="kpi-sub tabular">{overallBenchmark.leadPct.toFixed(1)}% composite rating</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Active Lecturers</div>
          <div className="kpi-value">{overallBenchmark.uniqueLecturers}</div>
          <div className="kpi-sub">Across {courseBreakdown.length} programmes</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Recommend Rate</div>
          <div className="kpi-value">
            {overallBenchmark.recRate !== null ? `${overallBenchmark.recRate.toFixed(1)}%` : 'N/A'}
          </div>
          <div className="kpi-sub">Students recommending programme</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Facilities Score</div>
          <div className="kpi-value">
            {overallBenchmark.facPct !== null ? `${overallBenchmark.facPct.toFixed(1)}%` : 'N/A'}
          </div>
          <div className="kpi-sub">Classroom, Panopto, Zoom &amp; Admin</div>
        </div>
      </div>

      {/* Interactive Charts Row */}
      <div className="charts-grid-2">
        <section className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">
                Rating Trajectory Across Intakes{effectiveFocusLecturer ? ` — ${effectiveFocusLecturer}` : ''}
              </h3>
              <p className="card-desc">
                Intake mean rating compared against academy benchmark over recent intakes.
              </p>
            </div>
          </div>
          <div style={{ width: '100%', height: 270 }}>
            <ResponsiveContainer>
              <LineChart data={trendData} margin={{ top: 10, right: 16, left: -12, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e4e0d8" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#485668' }} interval="preserveStartEnd" />
                <YAxis domain={[3, 5]} tick={{ fontSize: 11, fill: '#485668' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <ReferenceLine
                  y={Number(overallBenchmark.leadAvg.toFixed(2))}
                  stroke="#b57e1f"
                  strokeDasharray="4 4"
                />
                <Line
                  type="monotone"
                  dataKey="score"
                  name={effectiveFocusLecturer || 'Overall Mean'}
                  stroke="#14263d"
                  strokeWidth={2.5}
                  dot={{ r: 3.5 }}
                  activeDot={{ r: 5 }}
                />
                <Line
                  type="monotone"
                  dataKey="benchmark"
                  name="Intake Benchmark"
                  stroke="#b57e1f"
                  strokeWidth={1.8}
                  strokeDasharray="5 4"
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">6-Dimension Competency Comparison</h3>
              <p className="card-desc">
                {focusRow ? focusRow.lecturer : 'Selected lecturer'} vs.{' '}
                {compareRow ? `${compareRow.lecturer} & ` : ''}Academy Benchmark.
              </p>
            </div>
          </div>
          <div style={{ width: '100%', height: 270 }}>
            <ResponsiveContainer>
              <BarChart
                data={dimensionComparisonData}
                margin={{ top: 10, right: 12, left: -14, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e4e0d8" />
                <XAxis dataKey="dimension" tick={{ fontSize: 11, fill: '#485668' }} />
                <YAxis domain={[3, 5]} tick={{ fontSize: 11, fill: '#485668' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="selected" name={focusRow?.lecturer || 'Selected'} fill="#14263d" radius={[4, 4, 0, 0]} />
                {compareRow && (
                  <Bar dataKey="compare" name={compareRow.lecturer} fill="#167a48" radius={[4, 4, 0, 0]} />
                )}
                <Bar dataKey="benchmark" name="Benchmark" fill="#c9a86a" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Individual Lecturer Deep-Dive Scorecard */}
      {focusRow && (
        <section className="card">
          <div className="card-header">
            <div>
              <div className="row" style={{ marginBottom: 4 }}>
                <Award size={18} color="var(--accent-gold)" />
                <span style={{ fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--accent-gold)' }}>
                  Lecturer Deep-Dive Profile
                </span>
              </div>
              <h3 className="editorial-heading" style={{ fontSize: '1.55rem' }}>
                {focusRow.lecturer}
              </h3>
              <p className="card-desc">
                Teaches {focusRow.courses.join(', ')} · {focusRow.sessionCount} sessions ·{' '}
                {focusRow.responseCount.toLocaleString()} student responses · Latest intake: {focusRow.latestIntake}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onGenerateReportForLecturer(focusRow.lecturer)}
            >
              <FileText size={15} /> Open in PDF &amp; Email Studio
            </button>
          </div>

          <div className="form-grid-3" style={{ marginBottom: '1.25rem' }}>
            <div className="alert alert-info" style={{ marginBottom: 0 }}>
              <div>
                <div style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--ink-muted)' }}>
                  Overall Performance
                </div>
                <div style={{ fontSize: '1.25rem', fontWeight: 700, marginTop: 2 }} className="tabular">
                  {focusRow.leadAvg.toFixed(2)} / 5.00 ({focusRow.leadPct.toFixed(1)}%)
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)' }}>
                  {focusRow.leadAvg - overallBenchmark.leadAvg >= 0 ? '+' : ''}
                  {(focusRow.leadAvg - overallBenchmark.leadAvg).toFixed(2)} vs scope average
                </div>
              </div>
            </div>
            <div className="alert alert-success" style={{ marginBottom: 0 }}>
              <div>
                <div style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase' }}>
                  Top Strength
                </div>
                <div style={{ fontSize: '1.15rem', fontWeight: 700, marginTop: 2 }}>
                  {focusRow.strongestDim}
                </div>
                <div style={{ fontSize: '0.8rem' }}>
                  Highest rated teaching dimension across sessions
                </div>
              </div>
            </div>
            <div className="alert alert-warn" style={{ marginBottom: 0 }}>
              <div>
                <div style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase' }}>
                  Focus Area &amp; Momentum
                </div>
                <div style={{ fontSize: '1.15rem', fontWeight: 700, marginTop: 2 }}>
                  {focusRow.weakestDim}{' '}
                  {focusRow.trendDelta !== null && (
                    <span style={{ fontSize: '0.88rem', fontWeight: 600 }} className="tabular">
                      ({focusRow.trendDelta >= 0 ? '+' : ''}
                      {focusRow.trendDelta.toFixed(2)} recent trend)
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '0.8rem' }}>
                  Lowest relative score across the 6 criteria
                </div>
              </div>
            </div>
          </div>

          <div className="charts-grid-2" style={{ marginBottom: 0 }}>
            <div>
              <h4 style={{ fontSize: '0.92rem', marginBottom: '0.6rem' }}>
                Subject Breakdown ({focusSubjectStats.length})
              </h4>
              <div className="table-wrap" style={{ maxHeight: 270, overflowY: 'auto' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Course · Subject</th>
                      <th>Sessions</th>
                      <th>Responses</th>
                      <th>Mean</th>
                    </tr>
                  </thead>
                  <tbody>
                    {focusSubjectStats.map((row) => (
                      <tr key={row.label}>
                        <td style={{ fontWeight: 600 }}>{row.label}</td>
                        <td className="tabular">{row.sessions}</td>
                        <td className="tabular">{row.responses}</td>
                        <td className="tabular">
                          <span
                            className={`badge ${
                              row.avg >= 4.4 ? 'badge-success' : row.avg >= 3.9 ? 'badge-navy' : 'badge-warn'
                            }`}
                          >
                            {row.avg.toFixed(2)} ({row.pct.toFixed(0)}%)
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <div className="row-between" style={{ marginBottom: '0.55rem' }}>
                <h4 style={{ fontSize: '0.92rem' }}>
                  Student Feedback Feed ({focusComments.length})
                </h4>
                <div style={{ position: 'relative', width: 200 }}>
                  <input
                    className="input"
                    style={{ padding: '0.32rem 0.65rem', fontSize: '0.82rem' }}
                    placeholder="Filter comments..."
                    value={commentSearch}
                    onChange={(e) => setCommentSearch(e.target.value)}
                  />
                  {commentSearch && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ position: 'absolute', right: 2, top: 2, padding: 3 }}
                      onClick={() => setCommentSearch('')}
                      aria-label="Clear comment search"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              </div>
              <div className="comment-list" style={{ maxHeight: 232 }}>
                {focusComments.length === 0 ? (
                  <p style={{ fontSize: '0.84rem', color: 'var(--ink-muted)' }}>No matching comments.</p>
                ) : (
                  focusComments.map((c, idx) => (
                    <div
                      key={idx}
                      className={`comment-item${c.type === 'suggestion' ? ' suggestion' : ''}`}
                    >
                      <div style={{ fontSize: '0.73rem', color: 'var(--ink-muted)', marginBottom: 3 }}>
                        <strong>{c.subject}</strong> · {c.intake} ·{' '}
                        {c.type === 'suggestion' ? 'Suggestion' : 'Comment'}
                      </div>
                      {c.text}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Course Overview Chart */}
      <section className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Programme Volume &amp; Average Score Breakdown</h3>
            <p className="card-desc">Comparison of evaluation volume and average lecturer rating across courses.</p>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Programme</th>
                <th>Sessions</th>
                <th>Total Responses</th>
                <th>Mean Rating</th>
                <th style={{ width: '32%' }}>Score Bar</th>
              </tr>
            </thead>
            <tbody>
              {courseBreakdown.map((c) => (
                <tr key={c.course}>
                  <td style={{ fontWeight: 700 }}>{c.course}</td>
                  <td className="tabular">{c.sessions}</td>
                  <td className="tabular">{c.responses.toLocaleString()}</td>
                  <td className="tabular" style={{ fontWeight: 700 }}>
                    {c.avg.toFixed(2)} / 5.00 ({c.pct.toFixed(1)}%)
                  </td>
                  <td>
                    <div className="score-bar-track">
                      <div
                        className={`score-bar-fill ${c.avg >= 4.4 ? 'high' : c.avg >= 3.9 ? 'mid' : 'low'}`}
                        style={{ width: `${c.pct}%` }}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Lecturer Performance Leaderboard */}
      <section className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Lecturer Performance Leaderboard</h3>
            <p className="card-desc">
              Click any lecturer row to inspect their full trajectory, subject breakdown, and student feedback above.
            </p>
          </div>
          <div className="row">
            <div style={{ position: 'relative' }}>
              <Search
                size={14}
                style={{ position: 'absolute', left: 10, top: 11, color: 'var(--ink-muted)' }}
              />
              <input
                className="input"
                style={{ paddingLeft: 30, width: 220 }}
                placeholder="Search lecturer or subject..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <select
              className="select"
              style={{ width: 'auto' }}
              value={minResponses}
              onChange={(e) => setMinResponses(Number(e.target.value))}
              aria-label="Minimum responses filter"
            >
              <option value={1}>Min 1 response</option>
              <option value={5}>Min 5 responses</option>
              <option value={20}>Min 20 responses</option>
              <option value={50}>Min 50 responses</option>
              <option value={100}>Min 100 responses</option>
            </select>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th className="sortable" onClick={() => toggleSort('lecturer')}>
                  Lecturer {renderSortIcon('lecturer')}
                </th>
                <th className="sortable" onClick={() => toggleSort('leadAvg')}>
                  Mean Score {renderSortIcon('leadAvg')}
                </th>
                <th className="sortable" onClick={() => toggleSort('responseCount')}>
                  Responses {renderSortIcon('responseCount')}
                </th>
                <th className="sortable" onClick={() => toggleSort('sessionCount')}>
                  Sessions {renderSortIcon('sessionCount')}
                </th>
                <th>Strongest / Focus</th>
                <th className="sortable" onClick={() => toggleSort('trendDelta')}>
                  Recent Trend {renderSortIcon('trendDelta')}
                </th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {leaderboard.map((row, idx) => {
                const isFocused = row.lecturer === effectiveFocusLecturer;
                return (
                  <tr
                    key={row.lecturer}
                    style={{
                      cursor: 'pointer',
                      background: isFocused ? 'var(--accent-gold-soft)' : undefined,
                    }}
                    onClick={() => setFocusLecturer(row.lecturer)}
                  >
                    <td className="tabular" style={{ color: 'var(--ink-muted)', fontWeight: 600 }}>
                      {idx + 1}
                    </td>
                    <td>
                      <div style={{ fontWeight: 700 }}>{row.lecturer}</div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                        {row.courses.slice(0, 3).join(', ')}
                      </div>
                    </td>
                    <td className="tabular">
                      <span
                        className={`badge ${
                          row.leadAvg >= 4.5
                            ? 'badge-success'
                            : row.leadAvg >= 4.0
                            ? 'badge-navy'
                            : 'badge-warn'
                        }`}
                      >
                        {row.leadAvg.toFixed(2)} ({row.leadPct.toFixed(1)}%)
                      </span>
                    </td>
                    <td className="tabular">{row.responseCount.toLocaleString()}</td>
                    <td className="tabular">{row.sessionCount}</td>
                    <td style={{ fontSize: '0.82rem' }}>
                      <span style={{ color: 'var(--success)', fontWeight: 600 }}>{row.strongestDim}</span>
                      {' / '}
                      <span style={{ color: 'var(--ink-secondary)' }}>{row.weakestDim}</span>
                    </td>
                    <td className="tabular">
                      {row.trendDelta === null ? (
                        <span style={{ color: 'var(--ink-muted)' }}>—</span>
                      ) : row.trendDelta >= 0.02 ? (
                        <span className="badge badge-success">
                          <TrendingUp size={12} /> +{row.trendDelta.toFixed(2)}
                        </span>
                      ) : row.trendDelta <= -0.02 ? (
                        <span className="badge badge-warn">
                          <TrendingDown size={12} /> {row.trendDelta.toFixed(2)}
                        </span>
                      ) : (
                        <span className="badge badge-neutral">Stable</span>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          onGenerateReportForLecturer(row.lecturer);
                        }}
                      >
                        PDF Report
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
