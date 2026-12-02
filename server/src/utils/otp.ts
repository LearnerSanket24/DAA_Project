import crypto from 'node:crypto';

export const MAX_OTP_ATTEMPTS = 5;

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

export function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashOtp(email: string, otp: string, secret: string): string {
  const normalized = `${email.trim().toLowerCase()}:${otp.trim()}`;
  return crypto.createHmac('sha256', secret).update(normalized).digest('hex');
}

export function verifyOtpHash(
  email: string,
  otp: string,
  expectedHash: string,
  secret: string
): boolean {
  const candidateHex = hashOtp(email, otp, secret);
  const a = Buffer.from(candidateHex, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export type OtpCheckOutcome =
  | { ok: true }
  | {
      ok: false;
      code: 'OTP_EXPIRED' | 'OTP_ATTEMPTS_EXCEEDED' | 'INVALID_OTP';
      message: string;
      statusCode: 400 | 429;
      nextAttempts: number;
      invalidate: boolean;
    };

export function evaluateOtpCheck(input: {
  email: string;
  otp: string;
  otpHash: string;
  expiresAtMs: number;
  attempts: number;
  secret: string;
}): OtpCheckOutcome {
  if (input.expiresAtMs <= Date.now()) {
    return {
      ok: false,
      code: 'OTP_EXPIRED',
      message: 'Verification code has expired. Please request a new OTP.',
      statusCode: 400,
      nextAttempts: input.attempts,
      invalidate: true,
    };
  }
  if (input.attempts >= MAX_OTP_ATTEMPTS) {
    return {
      ok: false,
      code: 'OTP_ATTEMPTS_EXCEEDED',
      message: 'Too many incorrect OTP attempts. Please request a new verification code.',
      statusCode: 429,
      nextAttempts: input.attempts,
      invalidate: true,
    };
  }
  if (!verifyOtpHash(input.email, input.otp, input.otpHash, input.secret)) {
    const nextAttempts = input.attempts + 1;
    const exhausted = nextAttempts >= MAX_OTP_ATTEMPTS;
    const remaining = MAX_OTP_ATTEMPTS - nextAttempts;
    return {
      ok: false,
      code: exhausted ? 'OTP_ATTEMPTS_EXCEEDED' : 'INVALID_OTP',
      message: exhausted
        ? 'Too many incorrect OTP attempts. Please request a new verification code.'
        : `Incorrect OTP code (${remaining} attempt${remaining === 1 ? '' : 's'} remaining)`,
      statusCode: exhausted ? 429 : 400,
      nextAttempts,
      invalidate: exhausted,
    };
  }
  return { ok: true };
}

export function signResetToken(input: {
  userId: string;
  email: string;
  secret: string;
  ttlSeconds: number;
}): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      typ: 'pwd_reset',
      sub: input.userId,
      email: input.email.trim().toLowerCase(),
      jti: crypto.randomUUID(),
      exp: Math.floor(Date.now() / 1000) + input.ttlSeconds,
    })
  );
  const sig = crypto.createHmac('sha256', input.secret).update(`${header}.${payload}`).digest();
  return `${header}.${payload}.${base64UrlEncode(sig)}`;
}

export function verifyResetToken(
  token: string,
  expectedEmail: string,
  secret: string,
  consumedJtis: Set<string>
): { userId: string; email: string; jti: string } | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', secret).update(`${header}.${payload}`).digest()
  );
  const a = Buffer.from(signature);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const claims = JSON.parse(base64UrlDecode(payload).toString('utf8')) as {
      typ?: string;
      sub?: string;
      email?: string;
      jti?: string;
      exp?: number;
    };
    if (
      claims.typ !== 'pwd_reset' ||
      !claims.sub ||
      !claims.email ||
      !claims.jti ||
      !claims.exp ||
      claims.exp < Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    if (claims.email.toLowerCase() !== expectedEmail.trim().toLowerCase()) {
      return null;
    }
    if (consumedJtis.has(claims.jti)) {
      return null;
    }
    return { userId: claims.sub, email: claims.email, jti: claims.jti };
  } catch {
    return null;
  }
}
