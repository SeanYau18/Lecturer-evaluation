import React, { useEffect, useMemo, useState } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { collection, doc, onSnapshot, orderBy, query } from 'firebase/firestore';
import {
  AlertCircle,
  BarChart3,
  ExternalLink,
  FileText,
  LogOut,
  Settings2,
  ShieldCheck,
  Sheet,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from '../services/firebase';
import {
  clearAccessToken,
  getAccessToken,
  hasValidAccessToken,
  initGoogleAuth,
  resolveClientId,
} from '../services/googleAuth';
import type {
  EmailLog,
  EvaluationSubmission,
  FormConfig,
  HistoricalCourseBatch,
  LecturerProfile,
  WorkspaceSettings,
} from '../types/evaluation';
import { mergeHistoricalAndLiveSessions } from '../utils/analyticsEngine';
import { AdminAnalyticsPanel } from './AdminAnalyticsPanel';
import { AdminFormEditor } from './AdminFormEditor';
import { AdminReportsPanel } from './AdminReportsPanel';
import { AdminSyncDirectoryPanel } from './AdminSyncDirectoryPanel';
import { GoogleAuthorizeButton } from './GoogleAuthorizeButton';

type AdminTab = 'analytics' | 'reports' | 'form-editor' | 'sync-directory';

export function AdminPortal() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState('');
  const [showBrowserLink, setShowBrowserLink] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('analytics');
  const [preselectedLecturer, setPreselectedLecturer] = useState<string | null>(null);

  // Live Firestore collections
  const [seeding, setSeeding] = useState(false);
  const [dataError, setDataError] = useState('');
  const [formConfig, setFormConfig] = useState<FormConfig | null>(null);
  const [settings, setSettings] = useState<WorkspaceSettings | null>(null);
  const [batches, setBatches] = useState<HistoricalCourseBatch[]>([]);
  const [evaluations, setEvaluations] = useState<EvaluationSubmission[]>([]);
  const [lecturers, setLecturers] = useState<LecturerProfile[]>([]);
  const [emailLogs, setEmailLogs] = useState<EmailLog[]>([]);
  const [workspaceAuthorized, setWorkspaceAuthorized] = useState(false);

  const isEmbedded = typeof window !== 'undefined' && window.self !== window.top;
  const standaloneUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const u = new URL(window.location.href);
    if (u.hostname === '127.0.0.1') u.hostname = 'localhost';
    return u.toString();
  }, []);

  const isVerifiedAdmin = Boolean(
    user && user.emailVerified && (user.email || '').toLowerCase() === ADMIN_EMAIL
  );

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (current) => {
      setUser(current);
      setAuthReady(true);
      if (!current) {
        clearAccessToken();
        setWorkspaceAuthorized(false);
      }
    });
    return () => unsubAuth();
  }, []);

  // Gate all Firestore listeners strictly inside verified admin auth state
  useEffect(() => {
    if (!user || !isVerifiedAdmin) {
      setFormConfig(null);
      setSettings(null);
      setBatches([]);
      setEvaluations([]);
      setLecturers([]);
      setEmailLogs([]);
      return;
    }

    let cancelled = false;
    const unsubs: Array<() => void> = [];

    async function bootstrap() {
      setSeeding(true);
      setDataError('');
      try {
        const idToken = await user!.getIdToken();
        const seedRes = await fetch('/api/admin/ensure-seed', {
          method: 'POST',
          headers: { Authorization: `Bearer ${idToken}` },
        });
        if (!seedRes.ok) {
          const payload = (await seedRes.json().catch(() => ({}))) as { error?: string };
          throw new Error(payload.error || 'Failed to initialize evaluation database.');
        }
      } catch (err) {
        if (!cancelled) {
          setDataError(err instanceof Error ? err.message : 'Unable to initialize database.');
        }
      } finally {
        if (!cancelled) setSeeding(false);
      }

      if (cancelled) return;

      unsubs.push(
        onSnapshot(
          doc(db, 'formConfigs', 'active'),
          (snap) => {
            if (snap.exists()) setFormConfig(snap.data() as FormConfig);
          },
          (err) => {
            try {
              handleFirestoreError(err, OperationType.GET, 'formConfigs/active');
            } catch (wrapped) {
              setDataError(wrapped instanceof Error ? wrapped.message : String(err));
            }
          }
        )
      );

      unsubs.push(
        onSnapshot(
          doc(db, 'settings', 'workspace'),
          (snap) => {
            if (snap.exists()) {
              const s = snap.data() as WorkspaceSettings;
              setSettings(s);
              if (resolveClientId(s.googleClientId)) {
                initGoogleAuth(s.googleClientId);
              }
            }
          },
          (err) => {
            try {
              handleFirestoreError(err, OperationType.GET, 'settings/workspace');
            } catch (wrapped) {
              setDataError(wrapped instanceof Error ? wrapped.message : String(err));
            }
          }
        )
      );

      unsubs.push(
        onSnapshot(
          collection(db, 'historicalCourseBatches'),
          (snap) => {
            const list: HistoricalCourseBatch[] = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<HistoricalCourseBatch, 'id'>),
            }));
            setBatches(list);
          },
          (err) => {
            try {
              handleFirestoreError(err, OperationType.LIST, 'historicalCourseBatches');
            } catch (wrapped) {
              setDataError(wrapped instanceof Error ? wrapped.message : String(err));
            }
          }
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'evaluations'), orderBy('submittedAt', 'desc')),
          (snap) => {
            const list: EvaluationSubmission[] = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<EvaluationSubmission, 'id'>),
            }));
            setEvaluations(list);
          },
          (err) => {
            try {
              handleFirestoreError(err, OperationType.LIST, 'evaluations');
            } catch (wrapped) {
              setDataError(wrapped instanceof Error ? wrapped.message : String(err));
            }
          }
        )
      );

      unsubs.push(
        onSnapshot(
          collection(db, 'lecturers'),
          (snap) => {
            const list: LecturerProfile[] = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<LecturerProfile, 'id'>),
            }));
            setLecturers(list);
          },
          (err) => {
            try {
              handleFirestoreError(err, OperationType.LIST, 'lecturers');
            } catch (wrapped) {
              setDataError(wrapped instanceof Error ? wrapped.message : String(err));
            }
          }
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'emailLogs'), orderBy('sentAt', 'desc')),
          (snap) => {
            const list: EmailLog[] = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<EmailLog, 'id'>),
            }));
            setEmailLogs(list);
          },
          (err) => {
            try {
              handleFirestoreError(err, OperationType.LIST, 'emailLogs');
            } catch (wrapped) {
              setDataError(wrapped instanceof Error ? wrapped.message : String(err));
            }
          }
        )
      );
    }

    bootstrap();

    return () => {
      cancelled = true;
      unsubs.forEach((u) => u());
    };
  }, [user, isVerifiedAdmin]);

  async function handleGoogleSignIn() {
    setAuthError('');
    setShowBrowserLink(false);

    // Normalize 127.0.0.1 to localhost before popup auth
    const url = new URL(window.location.href);
    if (url.hostname === '127.0.0.1') {
      url.hostname = 'localhost';
      window.location.replace(url.toString());
      return;
    }

    setSigningIn(true);
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (
        [
          'auth/popup-blocked',
          'auth/popup-closed-by-user',
          'auth/cancelled-popup-request',
          'auth/unauthorized-domain',
        ].includes(code)
      ) {
        setShowBrowserLink(true);
      }
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSignOut() {
    clearAccessToken();
    setWorkspaceAuthorized(false);
    await signOut(auth);
  }

  async function handleAuthorizeWorkspace() {
    const clientId = resolveClientId(settings?.googleClientId);
    await getAccessToken({ interactive: true, clientId });
    setWorkspaceAuthorized(hasValidAccessToken());
  }

  const mergedSessions = useMemo(
    () => mergeHistoricalAndLiveSessions(batches, evaluations),
    [batches, evaluations]
  );

  const pendingSyncCount = useMemo(
    () => evaluations.filter((e) => !e.syncedToSheet).length,
    [evaluations]
  );

  if (!authReady) {
    return (
      <main className="page-shell">
        <div className="card" style={{ textAlign: 'center', padding: '3rem' }}>
          <span className="spinner" style={{ width: 24, height: 24 }} />
          <p style={{ marginTop: '0.75rem', color: 'var(--ink-secondary)' }}>Checking admin session...</p>
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="student-shell" style={{ maxWidth: 540 }}>
        <section className="card" style={{ textAlign: 'center', padding: '2.5rem 1.75rem' }}>
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: 12,
              background: 'var(--bg-navy)',
              color: '#ffffff',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '1rem',
            }}
          >
            <ShieldCheck size={26} />
          </div>
          <h1 style={{ fontSize: '1.75rem', marginBottom: '0.5rem' }}>Coordinator Admin Portal</h1>
          <p style={{ color: 'var(--ink-secondary)', marginBottom: '1.5rem' }}>
            Sign in with your coordinator Google account (<strong>{ADMIN_EMAIL}</strong>) to edit the evaluation form, generate and email PDF lecturer summaries, sync Google Sheets, and analyze lecturer performance.
          </p>

          {authError && (
            <div className="alert alert-error" role="alert" style={{ textAlign: 'left' }}>
              <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{authError}</span>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.85rem' }}>
            <GoogleAuthorizeButton
              onClick={handleGoogleSignIn}
              disabled={signingIn}
              label={signingIn ? 'Signing in...' : 'Sign in with Google'}
            />

            {(isEmbedded || showBrowserLink) && (
              <a
                href={standaloneUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
              >
                <ExternalLink size={14} /> Open in Browser to Sign In
              </a>
            )}
          </div>
        </section>
      </main>
    );
  }

  if (!isVerifiedAdmin) {
    return (
      <main className="student-shell" style={{ maxWidth: 540 }}>
        <section className="card" style={{ textAlign: 'center', padding: '2.25rem 1.75rem' }}>
          <AlertCircle size={32} color="var(--danger)" style={{ marginBottom: '0.75rem' }} />
          <h1 style={{ fontSize: '1.55rem', marginBottom: '0.5rem' }}>Unauthorized Account</h1>
          <p style={{ color: 'var(--ink-secondary)', marginBottom: '1.25rem' }}>
            Signed in as <strong>{user.email}</strong>. Admin access is restricted to{' '}
            <strong>{ADMIN_EMAIL}</strong>.
          </p>
          <button type="button" className="btn btn-secondary" onClick={handleSignOut}>
            <LogOut size={15} /> Sign Out &amp; Switch Account
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="page-shell">
      {/* Admin Top Context Bar */}
      <div className="row-between" style={{ marginBottom: '1rem' }}>
        <div>
          <h1 style={{ fontSize: '1.85rem', lineHeight: 1.18 }}>Coordinator Admin Workspace</h1>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
            Signed in as <strong>{user.email}</strong> · {mergedSessions.length.toLocaleString()} sessions indexed
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={handleSignOut}>
          <LogOut size={14} /> Sign Out
        </button>
      </div>

      {/* Sub-navigation Tabs */}
      <nav className="admin-tabs" aria-label="Admin sections">
        <button
          type="button"
          className={`admin-tab${activeTab === 'analytics' ? ' active' : ''}`}
          onClick={() => setActiveTab('analytics')}
        >
          <BarChart3 size={16} /> Performance Analytics
        </button>
        <button
          type="button"
          className={`admin-tab${activeTab === 'reports' ? ' active' : ''}`}
          onClick={() => setActiveTab('reports')}
        >
          <FileText size={16} /> PDF Summary &amp; Email
        </button>
        <button
          type="button"
          className={`admin-tab${activeTab === 'form-editor' ? ' active' : ''}`}
          onClick={() => setActiveTab('form-editor')}
        >
          <Settings2 size={16} /> Form Builder &amp; QR
        </button>
        <button
          type="button"
          className={`admin-tab${activeTab === 'sync-directory' ? ' active' : ''}`}
          onClick={() => setActiveTab('sync-directory')}
        >
          <Sheet size={16} /> Sheet Sync &amp; Directory
          {pendingSyncCount > 0 && (
            <span className="badge badge-warn" style={{ marginLeft: 4 }}>
              {pendingSyncCount}
            </span>
          )}
        </button>
      </nav>

      {dataError && (
        <div className="alert alert-error" role="alert">
          <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{dataError}</span>
        </div>
      )}

      {seeding || !formConfig || !settings ? (
        <div className="card" style={{ textAlign: 'center', padding: '3rem' }}>
          <span className="spinner" style={{ width: 26, height: 26 }} />
          <p style={{ marginTop: '0.85rem', color: 'var(--ink-secondary)' }}>
            Loading historical evaluations and configuration...
          </p>
        </div>
      ) : (
        <>
          {activeTab === 'analytics' && (
            <AdminAnalyticsPanel
              sessions={mergedSessions}
              onGenerateReportForLecturer={(lec) => {
                setPreselectedLecturer(lec);
                setActiveTab('reports');
              }}
            />
          )}

          {activeTab === 'reports' && (
            <AdminReportsPanel
              sessions={mergedSessions}
              lecturers={lecturers}
              settings={settings}
              adminEmail={user.email || ADMIN_EMAIL}
              adminUid={user.uid}
              workspaceAuthorized={workspaceAuthorized}
              onAuthorizeWorkspace={handleAuthorizeWorkspace}
              preselectedLecturer={preselectedLecturer}
              onClearPreselectedLecturer={() => setPreselectedLecturer(null)}
            />
          )}

          {activeTab === 'form-editor' && (
            <AdminFormEditor
              formConfig={formConfig}
              lecturers={lecturers}
              adminEmail={user.email || ADMIN_EMAIL}
            />
          )}

          {activeTab === 'sync-directory' && (
            <AdminSyncDirectoryPanel
              settings={settings}
              evaluations={evaluations}
              lecturers={lecturers}
              emailLogs={emailLogs}
              workspaceAuthorized={workspaceAuthorized}
              onAuthorizeWorkspace={handleAuthorizeWorkspace}
              onWorkspaceRevoked={() => setWorkspaceAuthorized(false)}
            />
          )}
        </>
      )}
    </main>
  );
}
