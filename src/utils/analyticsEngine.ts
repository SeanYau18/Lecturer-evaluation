import type {
  EvaluationSubmission,
  HistoricalCourseBatch,
  LecturerAnalyticsRow,
  SessionSummary,
} from '../types/evaluation';

export const LEAD_DIM_LABELS = [
  'Subject Knowledge',
  'Clarity of Delivery',
  'Handling Questions',
  'Class Discussion',
  'Teaching Materials',
  'Time Management',
];

export const LEAD_DIM_SHORT = ['Knowledge', 'Clarity', 'Questions', 'Discussion', 'Materials', 'Time Mgmt'];

export const FAC_DIM_LABELS = [
  'Classroom & IT',
  'Cafe & Lounge',
  'Admin Support',
  'Panopto Videos',
  'Zoom Online',
  'Social Club',
];

function cloneSession(s: SessionSummary): SessionSummary {
  return {
    ...s,
    leadSums: [...(s.leadSums || [0, 0, 0, 0, 0, 0])],
    leadCnts: [...(s.leadCnts || [0, 0, 0, 0, 0, 0])],
    leadDistFlat:
      Array.isArray(s.leadDistFlat) && s.leadDistFlat.length === 30
        ? [...s.leadDistFlat]
        : new Array(30).fill(0),
    facSums: [...(s.facSums || [0, 0, 0, 0, 0, 0])],
    facCnts: [...(s.facCnts || [0, 0, 0, 0, 0, 0])],
    comments: [...(s.comments || [])],
    suggestions: [...(s.suggestions || [])],
    otherComments: [...(s.otherComments || [])],
    followUps: [...(s.followUps || [])],
  };
}

export function getSessionLeadAvg(s: SessionSummary): number {
  let sum = 0;
  let cnt = 0;
  for (let i = 0; i < 6; i++) {
    sum += s.leadSums[i] || 0;
    cnt += s.leadCnts[i] || 0;
  }
  return cnt > 0 ? sum / cnt : 0;
}

export function getSessionDimAvg(s: SessionSummary, idx: number): number | null {
  const cnt = s.leadCnts[idx] || 0;
  return cnt > 0 ? (s.leadSums[idx] || 0) / cnt : null;
}

export function getSessionFacAvg(s: SessionSummary): number | null {
  let sum = 0;
  let cnt = 0;
  for (let i = 0; i < 6; i++) {
    sum += s.facSums[i] || 0;
    cnt += s.facCnts[i] || 0;
  }
  return cnt > 0 ? sum / cnt : null;
}

export function getSessionRecRate(s: SessionSummary): number | null {
  const total = (s.recYes || 0) + (s.recNo || 0);
  return total > 0 ? (s.recYes / total) * 100 : null;
}

export function mergeHistoricalAndLiveSessions(
  batches: HistoricalCourseBatch[],
  liveEvaluations: EvaluationSubmission[]
): SessionSummary[] {
  const map = new Map<string, SessionSummary>();

  for (const batch of batches) {
    for (const s of batch.sessions || []) {
      const cloned = cloneSession(s);
      cloned.source = 'historical';
      cloned.liveCount = 0;
      map.set(cloned.key, cloned);
    }
  }

  for (const ev of liveEvaluations) {
    let s = map.get(ev.sessionKey);
    if (!s) {
      s = {
        key: ev.sessionKey,
        course: ev.course,
        intakeSerial: ev.intakeSerial || 0,
        intakeYm: ev.intakeYm || '2026-12',
        intakeLabel: ev.intakeLabel || 'Current',
        subject: ev.subject,
        lecturer: ev.lecturer,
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
        source: 'live',
        liveCount: 0,
      };
      map.set(ev.sessionKey, s);
    } else if (s.source === 'historical') {
      s.source = 'merged';
    }

    s.count += 1;
    s.liveCount = (s.liveCount || 0) + 1;

    for (let i = 0; i < 6; i++) {
      const lv = ev.leadScores?.[i];
      if (typeof lv === 'number' && lv > 0 && lv <= 5) {
        s.leadSums[i] += lv;
        s.leadCnts[i] += 1;
        const bucket = Math.max(1, Math.min(5, Math.round(lv))) - 1;
        s.leadDistFlat[i * 5 + bucket] += 1;
      }
      const fv = ev.facScores?.[i];
      if (typeof fv === 'number' && fv > 0 && fv <= 5) {
        s.facSums[i] += fv;
        s.facCnts[i] += 1;
      }
    }

    const rec = (ev.recommendProg || '').toLowerCase();
    if (rec === 'yes') s.recYes += 1;
    else if (rec === 'no') s.recNo += 1;

    if (ev.commentsLecturer?.trim()) s.comments.push(ev.commentsLecturer.trim());
    if (ev.suggestions?.trim()) s.suggestions.push(ev.suggestions.trim());
    if (ev.otherComments?.trim()) s.otherComments.push(ev.otherComments.trim());
    if (ev.followUpCourse?.trim()) s.followUps.push(ev.followUpCourse.trim());
  }

  return Array.from(map.values()).sort(
    (a, b) =>
      b.intakeYm.localeCompare(a.intakeYm) ||
      (b.liveCount || 0) - (a.liveCount || 0) ||
      b.count - a.count ||
      a.lecturer.localeCompare(b.lecturer)
  );
}

export function combineSessions(sessions: SessionSummary[]): SessionSummary {
  if (sessions.length === 1) return cloneSession(sessions[0]);
  const courses = Array.from(new Set(sessions.map((s) => s.course)));
  const intakes = Array.from(new Set(sessions.map((s) => s.intakeLabel)));
  const subjects = Array.from(new Set(sessions.map((s) => s.subject)));
  const lecturers = Array.from(new Set(sessions.map((s) => s.lecturer)));

  const combined: SessionSummary = {
    key: sessions.map((s) => s.key).join(' + '),
    course: courses.length === 1 ? courses[0] : `${courses.length} Courses (${courses.slice(0, 2).join(', ')})`,
    intakeSerial: sessions[0]?.intakeSerial || 0,
    intakeYm: sessions[0]?.intakeYm || '',
    intakeLabel:
      intakes.length === 1
        ? intakes[0]
        : `${intakes[intakes.length - 1]} – ${intakes[0]} (${intakes.length} Intakes)`,
    subject: subjects.length === 1 ? subjects[0] : `${subjects.length} Subjects (${subjects.slice(0, 3).join(', ')})`,
    lecturer: lecturers.length === 1 ? lecturers[0] : `${lecturers.length} Lecturers`,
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
    source: 'merged',
  };

  for (const s of sessions) {
    combined.count += s.count;
    for (let i = 0; i < 6; i++) {
      combined.leadSums[i] += s.leadSums[i] || 0;
      combined.leadCnts[i] += s.leadCnts[i] || 0;
      combined.facSums[i] += s.facSums[i] || 0;
      combined.facCnts[i] += s.facCnts[i] || 0;
    }
    for (let j = 0; j < 30; j++) {
      combined.leadDistFlat[j] += s.leadDistFlat[j] || 0;
    }
    combined.recYes += s.recYes || 0;
    combined.recNo += s.recNo || 0;
    combined.comments.push(...(s.comments || []));
    combined.suggestions.push(...(s.suggestions || []));
    combined.otherComments.push(...(s.otherComments || []));
    combined.followUps.push(...(s.followUps || []));
  }
  return combined;
}

export interface BenchmarkStats {
  totalResponses: number;
  totalSessions: number;
  uniqueLecturers: number;
  leadAvg: number;
  leadPct: number;
  facPct: number | null;
  recRate: number | null;
  dimAvgs: number[];
}

export function computeBenchmark(sessions: SessionSummary[]): BenchmarkStats {
  const leadSums = [0, 0, 0, 0, 0, 0];
  const leadCnts = [0, 0, 0, 0, 0, 0];
  let facSum = 0;
  let facCnt = 0;
  let recYes = 0;
  let recNo = 0;
  let totalResponses = 0;
  const lecturers = new Set<string>();

  for (const s of sessions) {
    totalResponses += s.count;
    lecturers.add(s.lecturer);
    for (let i = 0; i < 6; i++) {
      leadSums[i] += s.leadSums[i] || 0;
      leadCnts[i] += s.leadCnts[i] || 0;
      facSum += s.facSums[i] || 0;
      facCnt += s.facCnts[i] || 0;
    }
    recYes += s.recYes || 0;
    recNo += s.recNo || 0;
  }

  const totalLeadSum = leadSums.reduce((a, b) => a + b, 0);
  const totalLeadCnt = leadCnts.reduce((a, b) => a + b, 0);
  const leadAvg = totalLeadCnt > 0 ? totalLeadSum / totalLeadCnt : 0;
  const dimAvgs = leadSums.map((s, i) => (leadCnts[i] > 0 ? s / leadCnts[i] : 0));

  return {
    totalResponses,
    totalSessions: sessions.length,
    uniqueLecturers: lecturers.size,
    leadAvg,
    leadPct: (leadAvg / 5) * 100,
    facPct: facCnt > 0 ? (facSum / (facCnt * 5)) * 100 : null,
    recRate: recYes + recNo > 0 ? (recYes / (recYes + recNo)) * 100 : null,
    dimAvgs,
  };
}

export function computeLecturerLeaderboard(sessions: SessionSummary[]): LecturerAnalyticsRow[] {
  const grouped = new Map<string, SessionSummary[]>();
  for (const s of sessions) {
    const arr = grouped.get(s.lecturer) || [];
    arr.push(s);
    grouped.set(s.lecturer, arr);
  }

  const rows: LecturerAnalyticsRow[] = [];
  for (const [lecturer, list] of grouped.entries()) {
    const sorted = list.slice().sort((a, b) => b.intakeYm.localeCompare(a.intakeYm));
    const bench = computeBenchmark(sorted);
    const dimAvgs: Array<number | null> = [0, 1, 2, 3, 4, 5].map((i) => {
      const sum = sorted.reduce((acc, s) => acc + (s.leadSums[i] || 0), 0);
      const cnt = sorted.reduce((acc, s) => acc + (s.leadCnts[i] || 0), 0);
      return cnt > 0 ? sum / cnt : null;
    });

    let bestIdx = 0;
    let worstIdx = 0;
    let bestVal = -1;
    let worstVal = 99;
    dimAvgs.forEach((v, i) => {
      if (v === null) return;
      if (v > bestVal) {
        bestVal = v;
        bestIdx = i;
      }
      if (v < worstVal) {
        worstVal = v;
        worstIdx = i;
      }
    });

    // Trend: compare recent 3 unique intakes vs earlier intakes
    const uniqueIntakes = Array.from(new Set(sorted.map((s) => s.intakeYm))).sort().reverse();
    let trendDelta: number | null = null;
    if (uniqueIntakes.length >= 2) {
      const cut = Math.max(1, Math.min(3, Math.floor(uniqueIntakes.length / 2)));
      const recentSet = new Set(uniqueIntakes.slice(0, cut));
      const recentSess = sorted.filter((s) => recentSet.has(s.intakeYm));
      const olderSess = sorted.filter((s) => !recentSet.has(s.intakeYm));
      if (recentSess.length > 0 && olderSess.length > 0) {
        trendDelta = computeBenchmark(recentSess).leadAvg - computeBenchmark(olderSess).leadAvg;
      }
    }

    rows.push({
      lecturer,
      courses: Array.from(new Set(sorted.map((s) => s.course))).sort(),
      subjects: Array.from(new Set(sorted.map((s) => s.subject))).sort(),
      sessionCount: sorted.length,
      responseCount: bench.totalResponses,
      leadAvg: bench.leadAvg,
      leadPct: bench.leadPct,
      facPct: bench.facPct,
      recRate: bench.recRate,
      dimAvgs,
      strongestDim: LEAD_DIM_SHORT[bestIdx] || '-',
      weakestDim: LEAD_DIM_SHORT[worstIdx] || '-',
      trendDelta,
      latestIntake: sorted[0]?.intakeLabel || '-',
      latestIntakeYm: sorted[0]?.intakeYm || '',
    });
  }

  return rows.sort((a, b) => b.leadAvg - a.leadAvg || b.responseCount - a.responseCount);
}

export function computeIntakeTrend(
  sessions: SessionSummary[],
  lecturerFilter?: string
): Array<{ intakeYm: string; label: string; score: number; benchmark: number; responses: number }> {
  const allByIntake = new Map<string, { label: string; sum: number; cnt: number }>();
  const selByIntake = new Map<string, { label: string; sum: number; cnt: number; responses: number }>();

  for (const s of sessions) {
    if (!s.intakeYm || s.intakeYm === '0000-00') continue;
    const lSum = s.leadSums.reduce((a, b) => a + b, 0);
    const lCnt = s.leadCnts.reduce((a, b) => a + b, 0);

    const aEntry = allByIntake.get(s.intakeYm) || { label: s.intakeLabel, sum: 0, cnt: 0 };
    aEntry.sum += lSum;
    aEntry.cnt += lCnt;
    allByIntake.set(s.intakeYm, aEntry);

    if (!lecturerFilter || s.lecturer === lecturerFilter) {
      const sEntry = selByIntake.get(s.intakeYm) || { label: s.intakeLabel, sum: 0, cnt: 0, responses: 0 };
      sEntry.sum += lSum;
      sEntry.cnt += lCnt;
      sEntry.responses += s.count;
      selByIntake.set(s.intakeYm, sEntry);
    }
  }

  return Array.from(selByIntake.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([ym, v]) => {
      const bench = allByIntake.get(ym);
      return {
        intakeYm: ym,
        label: v.label,
        score: v.cnt > 0 ? Number((v.sum / v.cnt).toFixed(2)) : 0,
        benchmark: bench && bench.cnt > 0 ? Number((bench.sum / bench.cnt).toFixed(2)) : 0,
        responses: v.responses,
      };
    });
}

export function computeCourseBreakdown(
  sessions: SessionSummary[]
): Array<{ course: string; avg: number; pct: number; responses: number; sessions: number }> {
  const map = new Map<string, SessionSummary[]>();
  for (const s of sessions) {
    const arr = map.get(s.course) || [];
    arr.push(s);
    map.set(s.course, arr);
  }
  return Array.from(map.entries())
    .map(([course, list]) => {
      const b = computeBenchmark(list);
      return {
        course,
        avg: Number(b.leadAvg.toFixed(2)),
        pct: Number(b.leadPct.toFixed(1)),
        responses: b.totalResponses,
        sessions: list.length,
      };
    })
    .sort((a, b) => b.responses - a.responses);
}
