import React, { useEffect, useState } from 'react';
import { ClipboardCheck, Shield } from 'lucide-react';
import { StudentEvaluationForm } from './components/StudentEvaluationForm';
import { AdminPortal } from './components/AdminPortal';

type ViewMode = 'student' | 'admin';

function detectInitialView(): ViewMode {
  if (typeof window === 'undefined') return 'student';
  return window.location.pathname.startsWith('/admin') ? 'admin' : 'student';
}

export function App() {
  const [view, setView] = useState<ViewMode>(detectInitialView);

  useEffect(() => {
    const onPop = () => setView(detectInitialView());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  function navigate(next: ViewMode) {
    setView(next);
    const targetPath = next === 'admin' ? '/admin' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <>
      <header className="site-header">
        <div className="site-header-inner">
          <a
            href="/"
            className="brand-mark"
            onClick={(e) => {
              e.preventDefault();
              navigate('student');
            }}
          >
            <span className="brand-monogram" aria-hidden="true">
              N
            </span>
            <div>
              <div className="brand-title">Noesis Evaluation Portal</div>
              <div className="brand-subtitle">Lecturer Feedback &amp; Teaching Excellence</div>
            </div>
          </a>

          <nav className="header-nav" aria-label="Primary navigation">
            <button
              type="button"
              id="nav-student-btn"
              className={`nav-btn${view === 'student' ? ' active' : ''}`}
              onClick={() => navigate('student')}
            >
              <ClipboardCheck size={16} /> Student Evaluation
            </button>
            <button
              type="button"
              id="nav-admin-btn"
              className={`nav-btn${view === 'admin' ? ' active' : ''}`}
              onClick={() => navigate('admin')}
            >
              <Shield size={16} /> Admin Portal
            </button>
          </nav>
        </div>
      </header>

      {view === 'student' ? <StudentEvaluationForm /> : <AdminPortal />}
    </>
  );
}

export default App;
