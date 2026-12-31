# Noesis Lecturer Evaluation Portal

A full-stack lecturer evaluation web application built for collecting anonymous student course evaluations, editing forms dynamically, syncing responses to Google Sheets, generating executive A4 PDF summary reports with 1-click Gmail delivery, and analyzing multi-year lecturer performance across 10,830+ historical evaluations.

## Live Application

- **Student Evaluation Form:** https://lecturer-evaluation-823423737363.asia-south1.run.app
- **Coordinator Admin Portal:** https://lecturer-evaluation-823423737363.asia-south1.run.app/admin

## Key Features

### 1. Shareable Student Evaluation Page (`/`)
- Clean, mobile-responsive anonymous evaluation form supporting pre-filled and optionally locked class sessions via URL parameters (`?course=...&intake=...&subject=...&lecturer=...&lock=1`).
- Live dynamic rendering driven by the Admin Form Builder (6 lecturer criteria, 6 facilities/platform criteria, comments & suggestions, programme recommendation, and custom questions).
- Instant completion progress indicator and submission receipt.

### 2. Coordinator Admin Portal (`/admin`)
Protected by Google Sign-In for authorized coordinator access:
- **Performance Analytics:** Interactive intake trajectory trends, 6-dimension competency comparison (including side-by-side lecturer comparison against academy benchmarks), course breakdown, sortable lecturer leaderboard, and individual lecturer deep-dive scorecards with searchable student comments.
- **PDF Summary & Email Studio:** Filter evaluations by Course, Intake, Subject/Class, or Lecturer (single session or consolidated multi-session), preview/download publication-grade A4 PDF summaries, and email the PDF directly to the lecturer via Gmail API with a confirmation dialog and audit trail.
- **Form Builder & Classroom QR Studio:** Edit form wording, toggle sections, customize rating criteria, add custom questions, manage Courses & Subjects catalogs, and generate copyable session links + downloadable classroom QR codes.
- **Google Sheet Sync & Lecturer Directory:** Pre-configured to sync with `Google Drive → Agent Folder → Noesis → Lecturer Evaluation Database`, supporting 1-click append of new submissions, live pull from Sheets to refresh analytics, an optional real-time Apps Script auto-sync bridge, two-way Lecturer Email Directory sync, and sent email history.

## Local Development

```bash
npm install
npm run build
npm start
```

The server listens on `PORT` (default `8080`) at `http://localhost:8080`.

### Environment Variables

Copy `.env.example` to `.env` if you want to bake a Google OAuth 2.0 Web Client ID at build time (or configure it directly in the Admin Portal under **Sheet Sync & Directory**):

```env
VITE_GOOGLE_CLIENT_ID=YOUR_CLIENT_ID.apps.googleusercontent.com
```
