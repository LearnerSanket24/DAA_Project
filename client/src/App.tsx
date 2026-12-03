import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutDashboard,
  FolderOpen,
  FlaskConical,
  BarChart2,
  LogOut,
  Shield,
  Box,
  ShieldAlert,
  KeyRound,
} from 'lucide-react';
import type { AnalyticsSummary, DriveFileRecord, FolderRecord, UserRole } from '../../shared/src/types.js';
import { type AuthSession, createApiClient } from './api/client.js';
import { AdminView } from './components/AdminView.js';
import { AnalyticsSettingsView } from './components/AnalyticsSettingsView.js';
import { AuthView } from './components/AuthView.js';
import { CompressionLabView } from './components/CompressionLabView.js';
import { DashboardView } from './components/DashboardView.js';
import { DriveView } from './components/DriveView.js';
import { AmbientCityBackdrop } from './components/landing/AmbientCityBackdrop.js';
import { isSupabaseConfigured, supabaseClient } from './lib/supabase.js';

const LazyLanding = lazy(() =>
  import('./pages/Landing.js').then((mod) => ({ default: mod.Landing }))
);

type PublicRoute = 'landing' | 'signin' | 'signup' | 'reset';

function getRouteFromPath(): PublicRoute {
  if (typeof window === 'undefined') return 'landing';
  const p = window.location.pathname.toLowerCase();
  if (p === '/signin' || p === '/login') return 'signin';
  if (p === '/signup' || p === '/register') return 'signup';
  if (p === '/forgot-password' || p === '/reset-password') return 'reset';
  return 'landing';
}

const SESSION_STORAGE_KEY = 'smartvault_session_v1';

type Tab = 'dashboard' | 'drive' | 'lab' | 'analytics' | 'admin';

function loadStoredSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    if (parsed?.accessToken && parsed?.user?.email) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export const App: React.FC = () => {
  const [session, setSession] = useState<AuthSession | null>(() => loadStoredSession());
  const [recoveryMode, setRecoveryMode] = useState<boolean>(
    () => typeof window !== 'undefined' && window.location.hash.includes('type=recovery')
  );
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryConfirm, setRecoveryConfirm] = useState('');
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recoverySaving, setRecoverySaving] = useState(false);
  const [publicRoute, setPublicRoute] = useState<PublicRoute>(() => getRouteFromPath());
  const [tab, setTab] = useState<Tab>('dashboard');
  const [userRole, setUserRole] = useState<UserRole>('user');
  const [ambient3d, setAmbient3d] = useState(true);
  const [storageMode, setStorageMode] = useState<string>('local');

  const [files, setFiles] = useState<DriveFileRecord[]>([]);
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const tokenRef = useRef<string | null>(session?.accessToken ?? null);
  tokenRef.current = session?.accessToken ?? null;

  const handleUnauthorized = useCallback(() => {
    localStorage.removeItem(SESSION_STORAGE_KEY);
    setSession(null);
    if (isSupabaseConfigured && supabaseClient) {
      void supabaseClient.auth.signOut().catch(() => undefined);
    }
  }, []);

  const api = useMemo(
    () => createApiClient(() => tokenRef.current, handleUnauthorized),
    [handleUnauthorized]
  );

  // Sync Supabase auth state when Supabase client is configured
  useEffect(() => {
    if (!isSupabaseConfigured || !supabaseClient) return;
    supabaseClient.auth.getSession().then(({ data }) => {
      if (data.session?.user) {
        const s: AuthSession = {
          user: { id: data.session.user.id, email: data.session.user.email ?? '' },
          accessToken: data.session.access_token,
        };
        localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(s));
        setSession(s);
      }
    });
    const { data: listener } = supabaseClient.auth.onAuthStateChange((event, sbSession) => {
      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryMode(true);
      }
      if (sbSession?.user) {
        const s: AuthSession = {
          user: { id: sbSession.user.id, email: sbSession.user.email ?? '' },
          accessToken: sbSession.access_token,
        };
        localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(s));
        setSession(s);
      } else {
        localStorage.removeItem(SESSION_STORAGE_KEY);
        setSession(null);
      }
    });
    return () => {
      listener.subscription.unsubscribe();
    };
  }, []);

  const refreshAll = useCallback(async () => {
    if (!tokenRef.current) return;
    setLoading(true);
    setGlobalError(null);
    try {
      const [meRes, filesRes, foldersRes, analyticsRes] = await Promise.all([
        api.me(),
        api.listFiles(),
        api.listFolders(),
        api.getAnalytics(),
      ]);
      setStorageMode(meRes.storageMode);
      setUserRole(meRes.user.role ?? 'user');
      setFiles(filesRes.files);
      setFolders(foldersRes.folders);
      setAnalytics(analyticsRes.analytics);
    } catch (err) {
      setGlobalError(
        err instanceof Error ? err.message : 'Unable to reach SmartVault API. Check connection.'
      );
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    if (session) {
      void refreshAll();
    }
  }, [session, refreshAll]);

  const navigatePublic = useCallback((next: PublicRoute) => {
    setPublicRoute(next);
    const targetPath =
      next === 'signin'
        ? '/signin'
        : next === 'signup'
          ? '/signup'
          : next === 'reset'
            ? '/forgot-password'
            : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPopState = () => setPublicRoute(getRouteFromPath());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  function handleAuthenticated(newSession: AuthSession) {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(newSession));
    setSession(newSession);
    if (window.location.pathname !== '/') {
      window.history.replaceState({}, '', '/');
    }
  }

  async function handleLogout() {
    try {
      if (isSupabaseConfigured && supabaseClient) {
        await supabaseClient.auth.signOut();
      } else {
        await api.logout();
      }
    } catch {
      // Clear local session regardless
    } finally {
      localStorage.removeItem(SESSION_STORAGE_KEY);
      setSession(null);
      setUserRole('user');
      setTab('dashboard');
      setPublicRoute('landing');
      setFiles([]);
      setFolders([]);
      setAnalytics(null);
    }
  }

  async function handleCompleteSupabaseRecovery(e: React.FormEvent) {
    e.preventDefault();
    setRecoveryError(null);
    if (recoveryPassword.length < 6) {
      setRecoveryError('Password must be at least 6 characters.');
      return;
    }
    if (recoveryPassword !== recoveryConfirm) {
      setRecoveryError('Passwords do not match.');
      return;
    }
    if (!supabaseClient) return;
    setRecoverySaving(true);
    try {
      const { error } = await supabaseClient.auth.updateUser({ password: recoveryPassword });
      if (error) throw new Error(error.message);
      setRecoveryMode(false);
      setRecoveryPassword('');
      setRecoveryConfirm('');
      if (window.location.hash || window.location.pathname !== '/') {
        window.history.replaceState({}, '', '/');
      }
    } catch (err) {
      setRecoveryError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setRecoverySaving(false);
    }
  }

  if (recoveryMode && session && isSupabaseConfigured && supabaseClient) {
    return (
      <div style={{ position: 'relative', minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
        <AmbientCityBackdrop enabled={ambient3d} progress={0.15} softOverlayOpacity={0.55} />
        <div className="card" style={{ position: 'relative', zIndex: 2, maxWidth: 440, width: '100%', padding: 28 }}>
          <h2 style={{ margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 8 }}>
            <KeyRound size={20} color="#007bff" /> Set New Password
          </h2>
          <p className="muted" style={{ margin: '0 0 16px', fontSize: '0.88rem' }}>
            Recovery link verified for <strong className="mono">{session.user.email}</strong>.
          </p>
          {recoveryError && (
            <div className="alert alert-error" role="alert">
              {recoveryError}
            </div>
          )}
          <form onSubmit={handleCompleteSupabaseRecovery} style={{ display: 'grid', gap: 12 }}>
            <label style={{ display: 'grid', gap: 6 }}>
              <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>New Password</span>
              <input
                className="input"
                type="password"
                required
                minLength={6}
                placeholder="At least 6 characters"
                value={recoveryPassword}
                onChange={(e) => setRecoveryPassword(e.target.value)}
              />
            </label>
            <label style={{ display: 'grid', gap: 6 }}>
              <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Confirm Password</span>
              <input
                className="input"
                type="password"
                required
                minLength={6}
                placeholder="Re-enter new password"
                value={recoveryConfirm}
                onChange={(e) => setRecoveryConfirm(e.target.value)}
              />
            </label>
            <button type="submit" className="btn btn-primary" disabled={recoverySaving}>
              {recoverySaving ? 'Updating Password...' : 'Save New Password & Continue'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (!session) {
    if (publicRoute === 'signin' || publicRoute === 'signup' || publicRoute === 'reset') {
      return (
        <AuthView
          api={api}
          initialMode={
            publicRoute === 'signup' ? 'register' : publicRoute === 'reset' ? 'reset' : 'login'
          }
          onBackToHome={() => navigatePublic('landing')}
          onAuthenticated={handleAuthenticated}
        />
      );
    }

    return (
      <Suspense
        fallback={
          <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#F0F5FA', color: '#102A43' }}>
            Loading SmartVault…
          </div>
        }
      >
        <LazyLanding
          onNavigateAuth={(mode) => navigatePublic(mode === 'register' ? 'signup' : 'signin')}
        />
      </Suspense>
    );
  }

  const tabProgress =
    tab === 'dashboard' ? 0.05 : tab === 'drive' ? 0.45 : tab === 'lab' ? 0.28 : 0.72;

  return (
    <>
      <AmbientCityBackdrop enabled={ambient3d} progress={tabProgress} softOverlayOpacity={0.62} />
      <div className="app-shell">
        <aside className="sidebar" aria-label="Main navigation">
          <div className="brand">
            <div className="brand-icon">SV</div>
            <div>
              <div style={{ fontWeight: 700, fontSize: '1rem' }}>SmartVault</div>
              <div className="muted" style={{ fontSize: '0.72rem' }}>Lossless DAA Drive</div>
            </div>
          </div>

          <button
            type="button"
            className={`nav-btn ${tab === 'dashboard' ? 'active' : ''}`}
            onClick={() => setTab('dashboard')}
          >
            <LayoutDashboard size={17} /> Dashboard
          </button>
          <button
            type="button"
            className={`nav-btn ${tab === 'drive' ? 'active' : ''}`}
            onClick={() => setTab('drive')}
          >
            <FolderOpen size={17} /> My Drive
          </button>
          <button
            type="button"
            className={`nav-btn ${tab === 'lab' ? 'active' : ''}`}
            onClick={() => setTab('lab')}
          >
            <FlaskConical size={17} /> Compression Lab
          </button>
          <button
            type="button"
            className={`nav-btn ${tab === 'analytics' ? 'active' : ''}`}
            onClick={() => setTab('analytics')}
          >
            <BarChart2 size={17} /> Analytics &amp; Settings
          </button>
          {userRole === 'admin' && (
            <button
              type="button"
              className={`nav-btn ${tab === 'admin' ? 'active' : ''}`}
              onClick={() => setTab('admin')}
            >
              <ShieldAlert size={17} /> Admin Console
            </button>
          )}

          <div style={{ marginTop: 'auto', paddingTop: 14, borderTop: '1px solid rgba(197, 211, 224, 0.75)', display: 'grid', gap: 6 }}>
            <button
              type="button"
              className="nav-btn"
              onClick={() => setAmbient3d((v) => !v)}
              title="Toggle 3D Cloud City backdrop"
            >
              <Box size={15} color="#007bff" /> 3D Backdrop: {ambient3d ? 'On' : 'Off'}
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', padding: '4px 10px' }} className="muted">
              <Shield size={13} color="#059669" />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{session.user.email}</span>
              {userRole === 'admin' && <span className="badge badge-amber">ADMIN</span>}
            </div>
            <button type="button" className="nav-btn" onClick={() => void handleLogout()}>
              <LogOut size={16} /> Sign Out
            </button>
          </div>
        </aside>

      <main className="main-content">
        {globalError && (
          <div className="alert alert-error" role="alert">
            {globalError}{' '}
            <button type="button" className="btn btn-sm" style={{ marginLeft: 10 }} onClick={() => void refreshAll()}>
              Retry
            </button>
          </div>
        )}

        {tab === 'dashboard' && (
          <DashboardView
            analytics={analytics}
            recentFiles={files}
            loading={loading}
            onNavigate={(next) => setTab(next)}
          />
        )}

        {tab === 'drive' && (
          <DriveView
            api={api}
            files={files}
            folders={folders}
            loading={loading}
            onRefresh={refreshAll}
          />
        )}

        {tab === 'lab' && <CompressionLabView api={api} />}

        {tab === 'analytics' && (
          <AnalyticsSettingsView
            api={api}
            userEmail={session.user.email}
            storageMode={storageMode}
            analytics={analytics}
            onRefresh={refreshAll}
            onLogout={handleLogout}
          />
        )}

        {tab === 'admin' && userRole === 'admin' && (
          <AdminView api={api} currentUserId={session.user.id} />
        )}
      </main>
    </div>
    </>
  );
};

export default App;
