import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ADMIN_EMAIL = 'sean.me91@gmail.com';
const DEFAULT_SPREADSHEET_ID = '10NYSwzluGuXJGpcc2mrVhllqObqZsbpX7QTQ27-iKT0';
const DEFAULT_SPREADSHEET_TITLE = 'Lecturer Evaluation Database';

const firebaseConfig = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8')
);
const seedData = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'data', 'seed_data.json'), 'utf8')
);

const adminApp =
  getApps().length > 0
    ? getApps()[0]
    : initializeApp({ projectId: firebaseConfig.projectId });

const db = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);
const adminAuth = getAdminAuth(adminApp);

const DEFAULT_LEAD_QUESTIONS = [
  {
    id: 'lead_1',
    columnKey: 'Lead_1_Knowledge',
    label: 'Subject Knowledge & Mastery',
    description: 'Demonstrates deep command of the syllabus and real-world financial/professional context.',
    required: true,
    allowNA: true,
    enabled: true,
  },
  {
    id: 'lead_2',
    columnKey: 'Lead_2_Clarity',
    label: 'Clarity of Explanation & Delivery',
    description: 'Explains complex concepts clearly, logically, and at an understandable pace.',
    required: true,
    allowNA: true,
    enabled: true,
  },
  {
    id: 'lead_3',
    columnKey: 'Lead_3_Questions',
    label: 'Handling of Questions & Doubts',
    description: 'Encourages questions and resolves student doubts thoroughly and patiently.',
    required: true,
    allowNA: true,
    enabled: true,
  },
  {
    id: 'lead_4',
    columnKey: 'Lead_4_Discussion',
    label: 'Class Engagement & Discussion',
    description: 'Keeps the class interactive, engaging, and focused on exam-relevant discussions.',
    required: true,
    allowNA: true,
    enabled: true,
  },
  {
    id: 'lead_5',
    columnKey: 'Lead_5_Materials',
    label: 'Quality of Teaching Materials & Slides',
    description: 'Notes, worked examples, and practice questions effectively support exam preparation.',
    required: true,
    allowNA: true,
    enabled: true,
  },
  {
    id: 'lead_6',
    columnKey: 'Lead_6_TimeMgmt',
    label: 'Time Management & Pacing',
    description: 'Starts and finishes punctually while covering all scheduled syllabus topics.',
    required: true,
    allowNA: true,
    enabled: true,
  },
];

const DEFAULT_FAC_QUESTIONS = [
  {
    id: 'fac_1',
    columnKey: 'Fac_1_Classroom_IT',
    label: 'Classroom & AV / IT Setup',
    description: 'Physical classroom comfort, projector, whiteboard visibility, and audio clarity.',
    required: false,
    allowNA: true,
    enabled: true,
  },
  {
    id: 'fac_2',
    columnKey: 'Fac_2_Cafe',
    label: 'Cafe & Refreshments',
    description: 'Refreshment area cleanliness, availability, and student lounge comfort.',
    required: false,
    allowNA: true,
    enabled: true,
  },
  {
    id: 'fac_3',
    columnKey: 'Fac_3_Admin',
    label: 'Administration & Student Support',
    description: 'Responsiveness of programme coordinators, scheduling, and registration support.',
    required: false,
    allowNA: true,
    enabled: true,
  },
  {
    id: 'fac_4',
    columnKey: 'Fac_4_Panopto',
    label: 'Panopto Lecture Recordings',
    description: 'Timeliness, video/audio clarity, and ease of reviewing recorded classes.',
    required: false,
    allowNA: true,
    enabled: true,
  },
  {
    id: 'fac_5',
    columnKey: 'Fac_5_Zoom',
    label: 'Zoom Live Online Experience',
    description: 'Stability, screen sharing, and responsiveness to online participants.',
    required: false,
    allowNA: true,
    enabled: true,
  },
  {
    id: 'fac_6',
    columnKey: 'Fac_6_Social_Club',
    label: 'Student Community & Social Club',
    description: 'Networking events, peer study groups, and overall candidate community.',
    required: false,
    allowNA: true,
    enabled: true,
  },
];

function buildDefaultFormConfig() {
  const now = new Date().toISOString();
  return {
    title: 'Lecturer & Programme Evaluation',
    subtitle: 'Noesis Academy — Candidate Feedback Survey',
    welcomeNote:
      'Your candid, anonymous feedback helps our lecturers refine teaching delivery and improve every upcoming intake. This form takes under 2 minutes to complete.',
    thankYouTitle: 'Thank you for your evaluation',
    thankYouMessage:
      'Your scores and comments have been recorded securely. We truly appreciate you taking time to help elevate the learning experience.',
    showFacilitiesSection: true,
    showProgrammeSection: true,
    courses: seedData.courses,
    subjectsByCourse: seedData.subjectsByCourse,
    intakes: seedData.intakes.slice(0, 36),
    leadQuestions: DEFAULT_LEAD_QUESTIONS,
    facQuestions: DEFAULT_FAC_QUESTIONS,
    customQuestions: [],
    updatedAt: now,
    updatedBy: ADMIN_EMAIL,
  };
}

function buildDefaultSettings() {
  const now = new Date().toISOString();
  return {
    spreadsheetId: DEFAULT_SPREADSHEET_ID,
    spreadsheetTitle: DEFAULT_SPREADSHEET_TITLE,
    evaluationsTab: 'Evaluations',
    lecturersTab: 'Lecturers',
    googleClientId: '',
    appsScriptWebhookUrl: '',
    senderOrgName: 'Noesis Academy',
    defaultEmailSubject: 'Lecturer Evaluation Summary — {{course}} {{subject}} ({{intake}})',
    defaultEmailBody:
      'Dear {{lecturer}},\n\nThank you for teaching {{course}} — {{subject}} ({{intake}}). Please find attached your detailed student evaluation summary report based on {{responses}} student responses (Overall Rating: {{leadAvg}} / 5.00, {{leadPct}}%).\n\nWe sincerely appreciate your dedication to our candidates and welcome any thoughts or follow-up discussion.\n\nWarm regards,\nProgramme Management\nNoesis Academy',
    lastSheetSyncAt: now,
    updatedAt: now,
  };
}

let seedPromise = null;

async function ensureSeeded() {
  if (seedPromise) return seedPromise;
  seedPromise = (async () => {
    const now = new Date().toISOString();
    const formRef = db.collection('formConfigs').doc('active');
    const settingsRef = db.collection('settings').doc('workspace');

    const [formSnap, settingsSnap, batchSnap, lecSnap] = await Promise.all([
      formRef.get(),
      settingsRef.get(),
      db.collection('historicalCourseBatches').limit(1).get(),
      db.collection('lecturers').limit(1).get(),
    ]);

    if (!formSnap.exists) {
      await formRef.set(buildDefaultFormConfig());
    }

    if (!settingsSnap.exists) {
      await settingsRef.set(buildDefaultSettings());
    }

    if (batchSnap.empty) {
      for (const cb of seedData.courseBatches) {
        await db.collection('historicalCourseBatches').doc(cb.id).set({
          course: cb.course,
          sessionCount: cb.sessionCount,
          responseCount: cb.responseCount,
          sessions: cb.sessions,
          updatedAt: now,
        });
      }
    }

    if (lecSnap.empty) {
      const batch = db.batch();
      for (const lec of seedData.lecturers) {
        const ref = db.collection('lecturers').doc(lec.id);
        batch.set(ref, {
          name: lec.name,
          fullName: lec.name,
          email: lec.email || '',
          courses: lec.courses || [],
          historicalResponses: lec.historicalResponses || 0,
          active: true,
          updatedAt: now,
        });
      }
      await batch.commit();
    }
  })().catch((err) => {
    seedPromise = null;
    throw err;
  });
  return seedPromise;
}

function dateLabelToSerial(intakeYm, intakeLabel) {
  let year = 0;
  let month = 1;
  if (typeof intakeYm === 'string' && /^\d{4}-\d{2}$/.test(intakeYm)) {
    const [y, m] = intakeYm.split('-').map(Number);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12) {
      year = y;
      month = m;
    }
  } else if (typeof intakeLabel === 'string') {
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const parts = intakeLabel.trim().split(/\s+/);
    if (parts.length === 2) {
      const mi = months.indexOf(parts[0].slice(0, 3).toLowerCase());
      const y = Number(parts[1]);
      if (mi >= 0 && y >= 2000 && y <= 2100) {
        year = y;
        month = mi + 1;
      }
    }
  }
  if (!year) {
    const now = new Date();
    year = now.getUTCFullYear();
    month = now.getUTCMonth() + 1;
  }
  const target = Date.UTC(year, month - 1, 1);
  const epoch = Date.UTC(1899, 11, 30);
  const serial = Math.round((target - epoch) / 86400000);
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const label = `${monthNames[month - 1]} ${year}`;
  return { serial, ym, label };
}

function sanitizeScoreArray(raw, expectedLen) {
  const arr = Array.isArray(raw) ? raw.slice(0, expectedLen) : [];
  const out = [];
  for (let i = 0; i < expectedLen; i++) {
    const v = arr[i];
    if (v === null || v === undefined || v === '' || v === 'N/A') {
      out.push(null);
    } else {
      const n = Number(v);
      if (Number.isFinite(n) && n >= 1 && n <= 5) {
        out.push(Math.round(n * 10) / 10);
      } else {
        out.push(null);
      }
    }
  }
  return out;
}

function sanitizeText(val, maxLen) {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

// Lightweight per-IP rate limiter for public submissions
const submitBuckets = new Map();
function isRateLimited(ip) {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const maxReqs = 40;
  const entry = submitBuckets.get(ip) || [];
  const recent = entry.filter((t) => now - t < windowMs);
  if (recent.length >= maxReqs) {
    submitBuckets.set(ip, recent);
    return true;
  }
  recent.push(now);
  submitBuckets.set(ip, recent);
  if (submitBuckets.size > 2000) {
    for (const [k, v] of submitBuckets.entries()) {
      if (v.every((t) => now - t >= windowMs)) submitBuckets.delete(k);
    }
  }
  return false;
}

function buildSheetRowFromEvaluation(ev) {
  const customParts = [];
  if (ev.customAnswers && typeof ev.customAnswers === 'object') {
    for (const [k, v] of Object.entries(ev.customAnswers)) {
      if (v !== null && v !== undefined && String(v).trim() !== '') {
        customParts.push(`${k}: ${String(v).trim()}`);
      }
    }
  }
  const combinedOther = [ev.otherComments, ...customParts].filter(Boolean).join(' | ');
  const fmtScore = (s) => (s === null || s === undefined ? '' : s);
  return [
    ev.course,
    '',
    ev.intakeSerial || ev.intakeLabel,
    ev.subject,
    ev.lecturer,
    fmtScore(ev.leadScores[0]),
    fmtScore(ev.leadScores[1]),
    fmtScore(ev.leadScores[2]),
    fmtScore(ev.leadScores[3]),
    fmtScore(ev.leadScores[4]),
    fmtScore(ev.leadScores[5]),
    ev.commentsLecturer || '',
    ev.suggestions || '',
    fmtScore(ev.facScores[0]),
    fmtScore(ev.facScores[1]),
    fmtScore(ev.facScores[2]),
    fmtScore(ev.facScores[3]),
    fmtScore(ev.facScores[4]),
    fmtScore(ev.facScores[5]),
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

async function verifyAdminToken(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      return res.status(401).json({ error: 'Missing Authorization Bearer token' });
    }
    const decoded = await adminAuth.verifyIdToken(match[1]);
    if (!decoded.email_verified || (decoded.email || '').toLowerCase() !== ADMIN_EMAIL) {
      return res.status(403).json({ error: 'Admin access restricted to authorized coordinator account.' });
    }
    req.adminUser = decoded;
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired authentication token' });
  }
}

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '10mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, timestamp: new Date().toISOString() });
});

app.get('/api/public/form-config', async (_req, res) => {
  try {
    await ensureSeeded();
    const [formSnap, lecSnap] = await Promise.all([
      db.collection('formConfigs').doc('active').get(),
      db.collection('lecturers').where('active', '==', true).get(),
    ]);
    const formConfig = formSnap.exists ? formSnap.data() : buildDefaultFormConfig();
    const lecturers = lecSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          name: data.name || '',
          courses: Array.isArray(data.courses) ? data.courses : [],
          historicalResponses: Number(data.historicalResponses || 0),
        };
      })
      .filter((l) => l.name)
      .sort((a, b) => b.historicalResponses - a.historicalResponses || a.name.localeCompare(b.name));

    res.json({ formConfig, lecturers });
  } catch (err) {
    console.error('GET /api/public/form-config error:', err);
    res.status(500).json({ error: 'Failed to load evaluation form configuration.' });
  }
});

app.post('/api/public/evaluations', async (req, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (isRateLimited(ip)) {
      return res.status(429).json({ error: 'Too many submissions from this network. Please wait a few minutes.' });
    }

    await ensureSeeded();
    const body = req.body || {};

    // Honeypot anti-spam check
    if (typeof body.website === 'string' && body.website.trim() !== '') {
      return res.status(200).json({ ok: true, id: 'accepted' });
    }

    const course = sanitizeText(body.course, 100);
    const subject = sanitizeText(body.subject, 120);
    const lecturer = sanitizeText(body.lecturer, 120);
    if (!course || !subject || !lecturer) {
      return res.status(400).json({ error: 'Course, Subject, and Lecturer are required.' });
    }

    const { serial, ym, label } = dateLabelToSerial(body.intakeYm, body.intakeLabel);
    const leadScores = sanitizeScoreArray(body.leadScores, 6);
    const facScores = sanitizeScoreArray(body.facScores, 6);

    const validLead = leadScores.filter((v) => v !== null);
    if (validLead.length === 0) {
      return res.status(400).json({ error: 'Please rate at least one lecturer evaluation criterion.' });
    }

    const validFac = facScores.filter((v) => v !== null);
    const leadAvg = validLead.reduce((a, b) => a + b, 0) / validLead.length;
    const leadPct = leadAvg / 5;
    const facPct = validFac.length > 0 ? validFac.reduce((a, b) => a + b, 0) / (validFac.length * 5) : 0;

    const commentsLecturer = sanitizeText(body.commentsLecturer, 3000);
    const suggestions = sanitizeText(body.suggestions, 3000);
    const followUpCourse = sanitizeText(body.followUpCourse, 200);
    const rawRec = sanitizeText(body.recommendProg, 20);
    const recommendProg = ['Yes', 'No', 'N/A'].includes(rawRec) ? rawRec : '';
    const otherComments = sanitizeText(body.otherComments, 3000);

    const customAnswers = {};
    if (body.customAnswers && typeof body.customAnswers === 'object' && !Array.isArray(body.customAnswers)) {
      const entries = Object.entries(body.customAnswers).slice(0, 20);
      for (const [k, v] of entries) {
        const cleanK = sanitizeText(String(k), 120);
        const cleanV = sanitizeText(String(v ?? ''), 1000);
        if (cleanK && cleanV) customAnswers[cleanK] = cleanV;
      }
    }

    const submittedAt = new Date().toISOString();
    const sessionKey = `${course}|${serial}|${subject}|${lecturer}`.slice(0, 260);

    const docData = {
      course,
      intakeLabel: label,
      intakeYm: ym,
      intakeSerial: serial,
      subject,
      lecturer,
      leadScores,
      facScores,
      commentsLecturer,
      suggestions,
      followUpCourse,
      recommendProg,
      otherComments,
      customAnswers,
      leadAvg: Number(leadAvg.toFixed(4)),
      leadPct: Number(leadPct.toFixed(4)),
      facPct: Number(facPct.toFixed(4)),
      sessionKey,
      submittedAt,
      syncedToSheet: false,
      syncedAt: '',
    };

    const docRef = await db.collection('evaluations').add(docData);

    // Real-time Apps Script bridge push when configured by Admin
    let syncedToSheet = false;
    try {
      const settingsSnap = await db.collection('settings').doc('workspace').get();
      const webhookUrl = settingsSnap.exists ? sanitizeText(settingsSnap.data()?.appsScriptWebhookUrl, 500) : '';
      if (webhookUrl && webhookUrl.startsWith('https://script.google.com/macros/s/')) {
        const row = buildSheetRowFromEvaluation(docData);
        const hookRes = await fetch(webhookUrl, {
          method: 'POST',
          redirect: 'follow',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'appendRows',
            spreadsheetId: settingsSnap.data()?.spreadsheetId || DEFAULT_SPREADSHEET_ID,
            sheetName: settingsSnap.data()?.evaluationsTab || 'Evaluations',
            rows: [row],
            row,
          }),
          signal: AbortSignal.timeout(12000),
        });
        const hookText = await hookRes.text();
        let hookJson = null;
        try {
          hookJson = JSON.parse(hookText);
        } catch {
          hookJson = null;
        }
        if (hookRes.ok && (!hookJson || hookJson.ok !== false)) {
          syncedToSheet = true;
          await docRef.update({ syncedToSheet: true, syncedAt: new Date().toISOString() });
        }
      }
    } catch (hookErr) {
      console.warn('Apps Script auto-sync skipped/failed (saved safely in Firestore):', hookErr.message);
    }

    return res.status(201).json({
      ok: true,
      id: docRef.id,
      sessionKey,
      leadAvg: docData.leadAvg,
      syncedToSheet,
    });
  } catch (err) {
    console.error('POST /api/public/evaluations error:', err);
    return res.status(500).json({ error: 'Failed to submit evaluation. Please try again.' });
  }
});

app.post('/api/admin/ensure-seed', verifyAdminToken, async (_req, res) => {
  try {
    await ensureSeeded();
    return res.json({ ok: true, seeded: true });
  } catch (err) {
    console.error('POST /api/admin/ensure-seed error:', err);
    return res.status(500).json({ error: 'Failed to initialize evaluation database.' });
  }
});

const ALLOWED_BRIDGE_ACTIONS = new Set([
  'ping',
  'appendRows',
  'pullEvaluations',
  'pushLecturers',
  'pullLecturers',
  'sendPdfEmail',
]);

app.post('/api/admin/sheet-bridge', verifyAdminToken, async (req, res) => {
  try {
    const { action, webhookUrlOverride, ...rest } = req.body || {};
    if (!ALLOWED_BRIDGE_ACTIONS.has(action)) {
      return res.status(400).json({ error: 'Unsupported bridge action.' });
    }

    const settingsSnap = await db.collection('settings').doc('workspace').get();
    const settings = settingsSnap.exists ? settingsSnap.data() : buildDefaultSettings();
    const webhookUrl = sanitizeText(webhookUrlOverride || settings.appsScriptWebhookUrl, 500);

    if (!webhookUrl || !webhookUrl.startsWith('https://script.google.com/macros/s/')) {
      return res.status(400).json({
        error:
          'Google Apps Script Web App URL is not configured yet. Follow the 1-minute setup in Sheet Sync & Directory.',
      });
    }

    const bridgePayload = {
      action,
      spreadsheetId: rest.spreadsheetId || settings.spreadsheetId || DEFAULT_SPREADSHEET_ID,
      sheetName: rest.sheetName || settings.evaluationsTab || 'Evaluations',
      lecturersTab: rest.lecturersTab || settings.lecturersTab || 'Lecturers',
      ...rest,
    };

    const bridgeRes = await fetch(webhookUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bridgePayload),
      signal: AbortSignal.timeout(45000),
    });

    const rawText = await bridgeRes.text();
    let parsed = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return res.status(502).json({
        error:
          'The Google Apps Script URL did not return JSON. Make sure you deployed it as a Web App with "Who has access: Anyone" and copied the /exec URL.',
      });
    }

    if (!bridgeRes.ok || parsed?.ok === false) {
      return res.status(502).json({
        error: parsed?.error || `Apps Script returned status ${bridgeRes.status}`,
      });
    }

    return res.json(parsed);
  } catch (err) {
    console.error('POST /api/admin/sheet-bridge error:', err);
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to communicate with Google Apps Script bridge.',
    });
  }
});

// Serve Vite production build
const distDir = path.join(__dirname, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir, { index: false }));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'API route not found' });
    }
    return res.sendFile(path.join(distDir, 'index.html'));
  });
}

const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.listen(port, host, () => {
  console.log(`Lecturer Evaluation server listening at http://localhost:${port}`);
});
