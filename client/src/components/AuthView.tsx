import React, { useEffect, useState } from 'react';
import { ShieldCheck, Cpu, HardDrive, GitCompare, ArrowLeft, Cloud, Eye, EyeOff } from 'lucide-react';
import type { AuthSession, SmartVaultApi } from '../api/client.js';
import { isSupabaseConfigured, supabaseClient } from '../lib/supabase.js';
import { AmbientCityBackdrop } from './landing/AmbientCityBackdrop.js';
import { PasswordResetOtpFlow } from './PasswordResetOtpFlow.js';

interface AuthViewProps {
  api: SmartVaultApi;
  initialMode?: 'login' | 'register' | 'reset';
  onBackToHome?: () => void;
  onAuthenticated: (session: AuthSession) => void;
}

export const AuthView: React.FC<AuthViewProps> = ({
  api,
  initialMode = 'login',
  onBackToHome,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>(initialMode);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!email.trim() || !email.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (mode !== 'reset' && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    try {
      if (isSupabaseConfigured && supabaseClient) {
        if (mode === 'login') {
          const { data, error: sbErr } = await supabaseClient.auth.signInWithPassword({
            email: email.trim(),
            password,
          });
          if (sbErr || !data.session || !data.user) {
            throw new Error(sbErr?.message ?? 'Invalid email or password');
          }
          // Verify token & account status (e.g. suspended check) against backend before entering app
          try {
            await api.verifyToken(data.session.access_token);
          } catch (verifyErr) {
            await supabaseClient.auth.signOut().catch(() => undefined);
            throw verifyErr;
          }
          onAuthenticated({
            user: { id: data.user.id, email: data.user.email ?? email.trim() },
            accessToken: data.session.access_token,
          });
          return;
        }
        if (mode === 'register') {
          const { data, error: sbErr } = await supabaseClient.auth.signUp({
            email: email.trim(),
            password,
          });
          if (sbErr) throw new Error(sbErr.message);
          if (data.session && data.user) {
            onAuthenticated({
              user: { id: data.user.id, email: data.user.email ?? email.trim() },
              accessToken: data.session.access_token,
            });
            return;
          }
          setNotice('Account created! Check your email to confirm your address before signing in.');
          setMode('login');
          return;
        }
      }

      if (mode === 'login') {
        const session = await api.login(email.trim(), password);
        onAuthenticated(session);
      } else if (mode === 'register') {
        const session = await api.register(email.trim(), password);
        onAuthenticated(session);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication request failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      style={{
        position: 'relative',
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: 24,
      }}
    >
      <AmbientCityBackdrop progress={0.1} softOverlayOpacity={0.52} />

      <div
        style={{
          position: 'relative',
          zIndex: 2,
          maxWidth: 1000,
          width: '100%',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
          gap: 28,
          alignItems: 'center',
        }}
      >
        <div className="card" style={{ padding: 28 }}>
          {onBackToHome && (
            <button
              type="button"
              className="btn btn-sm"
              style={{ marginBottom: 16 }}
              onClick={onBackToHome}
            >
              <ArrowLeft size={14} /> Back to SmartVault Home
            </button>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <div className="brand-icon" style={{ width: 32, height: 32 }}>
              <Cloud size={16} />
            </div>
            <span className="badge">SmartVault • Cloud Storage Digital City</span>
          </div>
          <h1 style={{ fontSize: '2.1rem', margin: '8px 0 12px', lineHeight: 1.15, color: 'var(--text)' }}>
            Intelligent Cloud Storage &amp; Lossless Compression
          </h1>
          <p className="muted" style={{ lineHeight: 1.6, marginBottom: 20 }}>
            Upload, deduplicate, organize, and version files with automatic codec benchmarking
            across our C++17 Huffman, LZW, and RLE engine — backed by five core DAA syllabus
            algorithms.
          </p>

          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <Cpu size={18} color="#007bff" style={{ marginTop: 2, flexShrink: 0 }} />
              <div>
                <strong>C++17 Huffman + Codec Selector</strong>
                <div className="muted" style={{ fontSize: '0.84rem' }}>
                  Round-trip verified lossless storage; automatic STORE fallback prevents expansion.
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <HardDrive size={18} color="#059669" style={{ marginTop: 2, flexShrink: 0 }} />
              <div>
                <strong>Per-User SHA-256 Deduplication &amp; DFS Folders</strong>
                <div className="muted" style={{ fontSize: '0.84rem' }}>
                  Custom Merge Sort, Binary Search index, and cycle-safe DFS folder traversal.
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <GitCompare size={18} color="#d97706" style={{ marginTop: 2, flexShrink: 0 }} />
              <div>
                <strong>Immutable Versioning &amp; Line-Level LCS Diff</strong>
                <div className="muted" style={{ fontSize: '0.84rem' }}>
                  Compare UTF-8 text versions with dynamic programming and restore any snapshot.
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <ShieldCheck size={18} color="#007bff" style={{ marginTop: 2, flexShrink: 0 }} />
              <div>
                <strong>Private Owner-Scoped Vault</strong>
                <div className="muted" style={{ fontSize: '0.84rem' }}>
                  Verified Bearer sessions, atomic quota enforcement, and strict integrity checks.
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="card" style={{ padding: 28 }}>
          <div style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
            <button
              type="button"
              className={`btn ${mode === 'login' ? 'btn-primary' : ''}`}
              style={{ flex: 1 }}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              className={`btn ${mode === 'register' ? 'btn-primary' : ''}`}
              style={{ flex: 1 }}
              onClick={() => {
                setMode('register');
                setError(null);
              }}
            >
              Register
            </button>
            <button
              type="button"
              className={`btn ${mode === 'reset' ? 'btn-primary' : ''}`}
              onClick={() => {
                setMode('reset');
                setError(null);
                setNotice(null);
              }}
            >
              Forgot / OTP
            </button>
          </div>

          {error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}
          {notice && (
            <div className="alert alert-success" role="status">
              {notice}
            </div>
          )}

          {mode === 'reset' ? (
            <PasswordResetOtpFlow
              api={api}
              initialEmail={email}
              onSuccess={(resetEmail, message) => {
                setEmail(resetEmail);
                setPassword('');
                setError(null);
                setNotice(message);
                setMode('login');
              }}
              onCancel={() => {
                setMode('login');
                setError(null);
              }}
            />
          ) : (
            <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 14 }}>
              <label style={{ display: 'grid', gap: 6 }}>
                <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Email</span>
                <input
                  className="input"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>

              <label style={{ display: 'grid', gap: 6 }}>
                <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Password</span>
                <div style={{ position: 'relative' }}>
                  <input
                    className="input"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    placeholder="At least 6 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    style={{ paddingRight: 40 }}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((v) => !v)}
                    style={{
                      position: 'absolute',
                      right: 10,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--text-muted)',
                      display: 'flex',
                    }}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </label>

              {mode === 'login' && (
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: -4 }}>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('reset');
                      setError(null);
                      setNotice(null);
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      cursor: 'pointer',
                      color: 'var(--accent)',
                      fontSize: '0.83rem',
                      fontWeight: 500,
                    }}
                  >
                    Forgot password? Reset via OTP
                  </button>
                </div>
              )}

              <button type="submit" className="btn btn-primary" disabled={loading} style={{ marginTop: 4 }}>
                {loading
                  ? 'Please wait...'
                  : mode === 'login'
                    ? 'Sign In to SmartVault'
                    : 'Create Account'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
