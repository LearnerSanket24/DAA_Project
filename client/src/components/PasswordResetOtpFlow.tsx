import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, Mail, RefreshCw, ShieldCheck } from 'lucide-react';
import type { SmartVaultApi } from '../api/client.js';

interface PasswordResetOtpFlowProps {
  api: SmartVaultApi;
  initialEmail?: string;
  lockedEmail?: boolean;
  onSuccess: (email: string, message: string) => void;
  onCancel?: () => void;
}

type ResetStep = 'email' | 'otp' | 'password';

function formatTimer(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const PasswordResetOtpFlow: React.FC<PasswordResetOtpFlowProps> = ({
  api,
  initialEmail = '',
  lockedEmail = false,
  onSuccess,
  onCancel,
}) => {
  const [step, setStep] = useState<ResetStep>('email');
  const [email, setEmail] = useState(initialEmail);
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [deliveryMode, setDeliveryMode] = useState<'email' | 'supabase' | 'dev_preview' | null>(null);

  const [expiryRemaining, setExpiryRemaining] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (initialEmail && !email) {
      setEmail(initialEmail);
    }
  }, [initialEmail, email]);

  useEffect(() => {
    if (expiryRemaining <= 0 && resendCooldown <= 0) return;
    const id = window.setInterval(() => {
      setExpiryRemaining((v) => Math.max(0, v - 1));
      setResendCooldown((v) => Math.max(0, v - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [expiryRemaining, resendCooldown]);

  const otpValue = otpDigits.join('');

  async function sendOtpRequest(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setError(null);
    setNotice(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.forgotPassword(cleanEmail);
      setEmail(cleanEmail);
      setDeliveryMode(res.deliveryMode);
      setDevOtp(res.devOtp ?? null);
      setNotice(res.message);
      setOtpDigits(['', '', '', '', '', '']);
      setExpiryRemaining(res.expiresInSeconds || 600);
      setResendCooldown(30);
      setStep('otp');
      window.setTimeout(() => inputRefs.current[0]?.focus(), 40);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send OTP verification code.');
    } finally {
      setLoading(false);
    }
  }

  function handleDigitChange(index: number, raw: string) {
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) {
      setOtpDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }

    // Handle multi-digit paste/autofill into any slot
    if (cleaned.length > 1) {
      const chars = cleaned.slice(0, 6).split('');
      setOtpDigits((prev) => {
        const next = [...prev];
        for (let i = 0; i < 6; i++) {
          next[i] = chars[i] ?? '';
        }
        return next;
      });
      const focusIdx = Math.min(chars.length, 5);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    setOtpDigits((prev) => {
      const next = [...prev];
      next[index] = cleaned;
      return next;
    });
    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handleDigitKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!/^\d{6}$/.test(otpValue)) {
      setError('Please enter all 6 digits of your verification code.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.verifyResetOtp(email.trim().toLowerCase(), otpValue);
      setResetToken(res.resetToken);
      setDevOtp(null);
      setNotice('OTP verified! Choose your new password below.');
      setStep('password');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmNewPassword(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.confirmPasswordReset({
        email: email.trim().toLowerCase(),
        newPassword,
        resetToken,
      });
      onSuccess(email.trim().toLowerCase(), res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setLoading(false);
    }
  }

  const steps: Array<{ id: ResetStep; label: string }> = [
    { id: 'email', label: '1. Email' },
    { id: 'otp', label: '2. 6-Digit OTP' },
    { id: 'password', label: '3. New Password' },
  ];

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {/* Step progress pills */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {steps.map((s) => {
          const isCurrent = step === s.id;
          const isDone =
            (s.id === 'email' && (step === 'otp' || step === 'password')) ||
            (s.id === 'otp' && step === 'password');
          return (
            <span
              key={s.id}
              className="badge"
              style={{
                flex: 1,
                justifyContent: 'center',
                padding: '6px 8px',
                background: isCurrent
                  ? 'rgba(0, 123, 255, 0.14)'
                  : isDone
                    ? 'rgba(5, 150, 105, 0.12)'
                    : 'rgba(240, 245, 250, 0.8)',
                borderColor: isCurrent
                  ? 'rgba(0, 123, 255, 0.45)'
                  : isDone
                    ? 'rgba(5, 150, 105, 0.35)'
                    : undefined,
                color: isCurrent ? '#0056b3' : isDone ? '#059669' : 'var(--text-muted)',
              }}
            >
              {isDone && <CheckCircle2 size={12} />} {s.label}
            </span>
          );
        })}
      </div>

      {error && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: 0 }}>
          {error}
        </div>
      )}
      {notice && (
        <div className="alert alert-success" role="status" style={{ marginBottom: 0 }}>
          {notice}
        </div>
      )}

      {step === 'email' && (
        <form onSubmit={sendOtpRequest} style={{ display: 'grid', gap: 12 }}>
          <label style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Account Email</span>
            <input
              className="input"
              type="email"
              required
              readOnly={lockedEmail}
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <p className="muted" style={{ margin: 0, fontSize: '0.82rem', lineHeight: 1.5 }}>
            We will send a 6-digit one-time verification code to verify your account before updating
            your password.
          </p>
          <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
            <button type="submit" className="btn btn-primary" disabled={loading} style={{ flex: 1 }}>
              <Mail size={15} /> {loading ? 'Sending OTP...' : 'Send 6-Digit OTP'}
            </button>
            {onCancel && (
              <button type="button" className="btn" onClick={onCancel} disabled={loading}>
                Cancel
              </button>
            )}
          </div>
        </form>
      )}

      {step === 'otp' && (
        <form onSubmit={handleVerifyOtp} style={{ display: 'grid', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="muted" style={{ fontSize: '0.84rem' }}>
              Code sent to <strong className="mono">{email}</strong>
            </span>
            {!lockedEmail && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setStep('email');
                  setError(null);
                  setNotice(null);
                  setDevOtp(null);
                }}
              >
                Change email
              </button>
            )}
          </div>

          {devOtp && (
            <div
              className="badge badge-amber"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '10px 12px',
                borderRadius: 10,
                fontSize: '0.82rem',
              }}
            >
              <span>
                Local dev preview OTP: <strong className="mono">{devOtp}</strong>
              </span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setOtpDigits(devOtp.split('').slice(0, 6));
                }}
              >
                Autofill Code
              </button>
            </div>
          )}

          {deliveryMode === 'supabase' && !devOtp && (
            <div
              className="badge badge-amber"
              style={{
                display: 'grid',
                gap: 4,
                padding: '10px 12px',
                borderRadius: 10,
                fontSize: '0.8rem',
                lineHeight: 1.45,
                whiteSpace: 'normal',
              }}
            >
              <strong>Supabase Auth Email Sent</strong>
              <span>
                Enter the 6-digit code from your email if your Supabase Reset Password template
                includes <code className="mono">{'{{ .Token }}'}</code>. If the email only has a{' '}
                <em>&ldquo;Reset password&rdquo;</em> link (Supabase default when SMTP/Resend is
                not configured), click that link in your inbox to set your new password directly.
              </span>
            </div>
          )}

          <div style={{ display: 'grid', gap: 8 }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              Enter 6-Digit Verification Code
            </span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 8 }}>
              {otpDigits.map((digit, idx) => (
                <input
                  key={idx}
                  ref={(el) => {
                    inputRefs.current[idx] = el;
                  }}
                  aria-label={`OTP digit ${idx + 1}`}
                  className="input mono"
                  type="text"
                  inputMode="numeric"
                  autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                  maxLength={6}
                  value={digit}
                  onChange={(e) => handleDigitChange(idx, e.target.value)}
                  onKeyDown={(e) => handleDigitKeyDown(idx, e)}
                  style={{
                    textAlign: 'center',
                    fontSize: '1.25rem',
                    fontWeight: 700,
                    padding: '10px 4px',
                  }}
                />
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem' }}>
            <span className="muted">
              {expiryRemaining > 0
                ? `Expires in ${formatTimer(expiryRemaining)}`
                : 'Code expired — please resend'}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              disabled={loading || resendCooldown > 0}
              onClick={() => void sendOtpRequest()}
            >
              <RefreshCw size={13} />{' '}
              {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend OTP'}
            </button>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={loading || otpValue.length < 6}
              style={{ flex: 1 }}
            >
              <ShieldCheck size={15} /> {loading ? 'Verifying...' : 'Verify OTP Code'}
            </button>
            {onCancel && (
              <button type="button" className="btn" onClick={onCancel} disabled={loading}>
                Cancel
              </button>
            )}
          </div>
        </form>
      )}

      {step === 'password' && (
        <form onSubmit={handleConfirmNewPassword} style={{ display: 'grid', gap: 12 }}>
          <label style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>New Password</span>
            <div style={{ position: 'relative' }}>
              <input
                className="input"
                type={showNewPwd ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete="new-password"
                placeholder="At least 6 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                style={{ paddingRight: 40 }}
              />
              <button
                type="button"
                aria-label={showNewPwd ? 'Hide new password' : 'Show new password'}
                onClick={() => setShowNewPwd((v) => !v)}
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
                {showNewPwd ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </label>

          <label style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              Confirm New Password
            </span>
            <div style={{ position: 'relative' }}>
              <input
                className="input"
                type={showConfirmPwd ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete="new-password"
                placeholder="Re-enter new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                style={{ paddingRight: 40 }}
              />
              <button
                type="button"
                aria-label={showConfirmPwd ? 'Hide confirm password' : 'Show confirm password'}
                onClick={() => setShowConfirmPwd((v) => !v)}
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
                {showConfirmPwd ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </label>

          <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
            <button type="submit" className="btn btn-primary" disabled={loading} style={{ flex: 1 }}>
              <KeyRound size={15} /> {loading ? 'Updating...' : 'Update Password'}
            </button>
            {onCancel && (
              <button type="button" className="btn" onClick={onCancel} disabled={loading}>
                Cancel
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
};
