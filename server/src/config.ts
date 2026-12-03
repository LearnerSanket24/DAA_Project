import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function findRepoRoot(startDir: string): string {
  let cur = startDir;
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(cur, 'engine')) && fs.existsSync(path.join(cur, 'server'))) {
      return cur;
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return path.resolve(startDir, '..', '..');
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = findRepoRoot(__dirname);

for (const envCandidate of [
  path.join(repoRoot, 'server', '.env'),
  path.join(repoRoot, '.env'),
]) {
  if (fs.existsSync(envCandidate)) {
    dotenv.config({
      path: envCandidate,
      override: process.env.NODE_ENV !== 'production',
    });
  }
}
dotenv.config();

export type StorageMode = 'local' | 'supabase';

export interface AppConfig {
  port: number;
  nodeEnv: string;
  storageMode: StorageMode;
  allowedOrigins: string[];
  enginePath: string;
  clientDistDir: string;
  localDataDir: string;
  maxFileBytes: number;
  defaultQuotaBytes: number;
  maxFilesPerAccount: number;
  maxFolderDepth: number;
  maxEngineConcurrency: number;
  maxEngineQueue: number;
  engineTimeoutMs: number;
  maxZipBytes: number;
  authSecret: string;
  adminEmails: string[];
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string;
  supabaseBucket: string;
  otpTtlSeconds: number;
  otpResendCooldownSeconds: number;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPass: string;
  emailFrom: string;
  resendApiKey: string;
}

function defaultEnginePath(): string {
  const exe = process.platform === 'win32' ? 'smartvault-engine.exe' : 'smartvault-engine';
  return path.join(repoRoot, 'engine', 'bin', exe);
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const supabaseUrl = process.env.SUPABASE_URL ?? '';
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY ?? '';
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

  const requestedMode = process.env.STORAGE_MODE as StorageMode | undefined;
  const storageMode: StorageMode =
    requestedMode ??
    (supabaseUrl && supabaseServiceRoleKey ? 'supabase' : 'local');

  const originsRaw = process.env.ALLOWED_ORIGIN ?? 'http://localhost:5173,http://127.0.0.1:5173';
  const allowedOrigins = originsRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (process.env.RENDER_EXTERNAL_URL) {
    allowedOrigins.push(process.env.RENDER_EXTERNAL_URL.trim().replace(/\/+$/, ''));
  }

  const adminEmails = (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const nodeEnv = process.env.NODE_ENV || 'development';
  const smtpPort = Number(process.env.SMTP_PORT || 587) || 587;
  const smtpUser = (process.env.SMTP_USER ?? '').trim();
  const smtpSecureEnv = (process.env.SMTP_SECURE ?? '').trim();
  const emailFrom = (
    process.env.EMAIL_FROM ||
    process.env.SMTP_FROM ||
    smtpUser ||
    'SmartVault <no-reply@smartvault.app>'
  ).trim();

  return {
    port: Number(process.env.PORT ?? 4000),
    nodeEnv,
    storageMode,
    allowedOrigins,
    enginePath: process.env.ENGINE_PATH ?? defaultEnginePath(),
    clientDistDir: process.env.CLIENT_DIST_DIR ?? path.join(repoRoot, 'client', 'dist'),
    localDataDir: process.env.LOCAL_DATA_DIR ?? path.join(repoRoot, '.smartvault-data'),
    maxFileBytes: Number(process.env.MAX_FILE_BYTES ?? 10 * 1024 * 1024),
    defaultQuotaBytes: Number(process.env.DEFAULT_QUOTA_BYTES ?? 100 * 1024 * 1024),
    maxFilesPerAccount: Number(process.env.MAX_FILES_PER_ACCOUNT ?? 1000),
    maxFolderDepth: Number(process.env.MAX_FOLDER_DEPTH ?? 32),
    maxEngineConcurrency: Number(process.env.MAX_ENGINE_CONCURRENCY ?? 2),
    maxEngineQueue: Number(process.env.MAX_ENGINE_QUEUE ?? 32),
    engineTimeoutMs: Number(process.env.ENGINE_TIMEOUT_MS ?? 60_000),
    maxZipBytes: Number(process.env.MAX_ZIP_BYTES ?? 100 * 1024 * 1024),
    authSecret: process.env.AUTH_SECRET ?? 'smartvault-dev-secret-change-in-production',
    adminEmails,
    supabaseUrl,
    supabaseAnonKey,
    supabaseServiceRoleKey,
    supabaseBucket: process.env.SUPABASE_STORAGE_BUCKET ?? 'smartvault-objects',
    otpTtlSeconds: Number(process.env.OTP_TTL_SECONDS || 600) || 600,
    otpResendCooldownSeconds:
      process.env.OTP_RESEND_COOLDOWN_SECONDS !== undefined &&
      process.env.OTP_RESEND_COOLDOWN_SECONDS.trim() !== ''
        ? Number(process.env.OTP_RESEND_COOLDOWN_SECONDS)
        : nodeEnv === 'test'
          ? 0
          : 30,
    smtpHost: (process.env.SMTP_HOST ?? '').trim(),
    smtpPort,
    smtpSecure: smtpSecureEnv ? smtpSecureEnv === 'true' : smtpPort === 465,
    smtpUser,
    smtpPass: process.env.SMTP_PASS ?? '',
    emailFrom,
    resendApiKey: (process.env.RESEND_API_KEY ?? '').trim(),
    ...overrides,
  };
}
