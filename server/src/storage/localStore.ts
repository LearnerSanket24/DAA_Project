import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AdminAuditLogRecord,
  AdminPlatformOverview,
  AdminUserSummary,
  AnalyticsSummary,
  BenchmarkRecord,
  CodecName,
  DriveFileRecord,
  FileVersionRecord,
  FolderRecord,
  UserRole,
  UserStatus,
} from '../../../shared/src/types.js';
import { buildFolderPathMapDfs } from '../algorithms/dfs.js';
import type { OtpMailer } from '../utils/mailer.js';
import {
  evaluateOtpCheck,
  generateSixDigitOtp,
  hashOtp,
  signResetToken,
  verifyResetToken,
} from '../utils/otp.js';
import {
  type AuthService,
  type AuthUser,
  type CommitNewFileInput,
  type CommitNewVersionInput,
  type CommitResult,
  type PasswordResetRequestResult,
  StorageDomainError,
  type StorageObjectRecord,
  type VaultRepository,
  type VerifyResetOtpResult,
} from './types.js';

const require = createRequire(import.meta.url);

function loadSqliteDatabaseSync(): typeof DatabaseSync {
  const sqlite = require('node:sqlite') as { DatabaseSync: typeof DatabaseSync };
  return sqlite.DatabaseSync;
}

function nowIso(): string {
  return new Date().toISOString();
}

function calcSavingsPercent(originalBytes: number, storedBytes: number): number {
  if (originalBytes <= 0) return 0;
  return Math.round(((100 * (originalBytes - storedBytes)) / originalBytes) * 100) / 100;
}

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

function hashPassword(password: string, salt?: string): string {
  const useSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, useSalt, 64).toString('hex');
  return `${useSalt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const target = Buffer.from(hash, 'hex');
  if (candidate.length !== target.length) return false;
  return crypto.timingSafeEqual(candidate, target);
}

export class LocalStore implements VaultRepository, AuthService {
  private readonly db: DatabaseSync;
  private readonly blobsDir: string;
  private readonly revokedTokens = new Set<string>();
  private readonly consumedResetJtis = new Set<string>();
  private readonly mailer?: OtpMailer;
  private readonly nodeEnv: string;
  private readonly otpTtlSeconds: number;
  private readonly otpResendCooldownSeconds: number;

  constructor(
    dataDir: string,
    private readonly authSecret: string,
    private readonly defaultQuotaBytes: number,
    otpOptions?: {
      mailer?: OtpMailer;
      nodeEnv?: string;
      otpTtlSeconds?: number;
      otpResendCooldownSeconds?: number;
    }
  ) {
    this.mailer = otpOptions?.mailer;
    this.nodeEnv = otpOptions?.nodeEnv ?? 'development';
    this.otpTtlSeconds = otpOptions?.otpTtlSeconds ?? 600;
    this.otpResendCooldownSeconds = otpOptions?.otpResendCooldownSeconds ?? 0;
    const DatabaseSyncCtor = loadSqliteDatabaseSync();
    const resolvedDir = path.resolve(dataDir);
    this.blobsDir = path.join(resolvedDir, 'objects');
    const dbPath = path.join(resolvedDir, 'smartvault.sqlite');

    // Ensure directories synchronously during initialization
    const fsSync = require('node:fs') as typeof import('node:fs');
    fsSync.mkdirSync(this.blobsDir, { recursive: true });

    this.db = new DatabaseSyncCtor(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS local_users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_quotas (
        user_id TEXT PRIMARY KEY,
        quota_bytes INTEGER NOT NULL,
        used_bytes INTEGER NOT NULL DEFAULT 0,
        role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user','admin')),
        status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')),
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS admin_audit_logs (
        id TEXT PRIMARY KEY,
        admin_user_id TEXT NOT NULL,
        admin_email TEXT NOT NULL,
        action TEXT NOT NULL,
        target_user_id TEXT,
        target_email TEXT,
        details TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS folders (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        parent_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS storage_objects (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        sha256 TEXT NOT NULL,
        original_bytes INTEGER NOT NULL,
        stored_bytes INTEGER NOT NULL,
        codec TEXT NOT NULL,
        format_version INTEGER NOT NULL,
        object_path TEXT NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('staging','ready','cleanup')),
        created_at TEXT NOT NULL,
        UNIQUE(user_id, sha256)
      );

      CREATE TABLE IF NOT EXISTS files (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        folder_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        current_version_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS file_versions (
        id TEXT PRIMARY KEY,
        file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL,
        object_id TEXT NOT NULL REFERENCES storage_objects(id),
        version_number INTEGER NOT NULL,
        original_filename TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(file_id, version_number)
      );

      CREATE TABLE IF NOT EXISTS benchmarks (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        file_id TEXT,
        version_id TEXT,
        algorithm TEXT NOT NULL,
        input_size INTEGER NOT NULL,
        output_bytes INTEGER NOT NULL,
        duration_ms REAL NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('SUCCESS','FAILED')),
        error_message TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS password_reset_otps (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        email TEXT NOT NULL COLLATE NOCASE,
        otp_hash TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        used_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_folders_user_parent ON folders(user_id, parent_id);
      CREATE INDEX IF NOT EXISTS idx_files_user_folder ON files(user_id, folder_id);
      CREATE INDEX IF NOT EXISTS idx_versions_file ON file_versions(file_id, version_number);
      CREATE INDEX IF NOT EXISTS idx_versions_object ON file_versions(object_id);
      CREATE INDEX IF NOT EXISTS idx_benchmarks_user_time ON benchmarks(user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_logs(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_password_reset_otps_email ON password_reset_otps(email, created_at DESC);
    `);

    // Backfill role/status columns on existing local SQLite databases
    const quotaCols = this.db.prepare('PRAGMA table_info(user_quotas)').all() as Array<{ name: string }>;
    if (!quotaCols.some((c) => c.name === 'role')) {
      this.db.exec("ALTER TABLE user_quotas ADD COLUMN role TEXT NOT NULL DEFAULT 'user'");
    }
    if (!quotaCols.some((c) => c.name === 'status')) {
      this.db.exec("ALTER TABLE user_quotas ADD COLUMN status TEXT NOT NULL DEFAULT 'active'");
    }
  }

  close(): void {
    this.db.close();
  }

  private signToken(user: AuthUser): string {
    const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload = base64UrlEncode(
      JSON.stringify({
        sub: user.id,
        email: user.email,
        exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7,
        jti: crypto.randomUUID(),
      })
    );
    const sig = crypto
      .createHmac('sha256', this.authSecret)
      .update(`${header}.${payload}`)
      .digest();
    return `${header}.${payload}.${base64UrlEncode(sig)}`;
  }

  async register(email: string, password: string): Promise<{ user: AuthUser; accessToken: string }> {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new StorageDomainError('INVALID_EMAIL', 'Please provide a valid email address', 400);
    }
    if (password.length < 6) {
      throw new StorageDomainError('WEAK_PASSWORD', 'Password must be at least 6 characters', 400);
    }

    const existing = this.db
      .prepare('SELECT id FROM local_users WHERE email = ?')
      .get(cleanEmail) as { id: string } | undefined;
    if (existing) {
      throw new StorageDomainError('EMAIL_EXISTS', 'An account with this email already exists', 409);
    }

    const id = crypto.randomUUID();
    const ts = nowIso();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare('INSERT INTO local_users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)')
        .run(id, cleanEmail, hashPassword(password), ts);
      this.db
        .prepare('INSERT INTO user_quotas (user_id, quota_bytes, used_bytes, updated_at) VALUES (?, ?, 0, ?)')
        .run(id, this.defaultQuotaBytes, ts);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    const user: AuthUser = { id, email: cleanEmail, role: 'user', status: 'active' };
    return { user, accessToken: this.signToken(user) };
  }

  async login(email: string, password: string): Promise<{ user: AuthUser; accessToken: string }> {
    const cleanEmail = email.trim().toLowerCase();
    const row = this.db
      .prepare('SELECT id, email, password_hash FROM local_users WHERE email = ?')
      .get(cleanEmail) as { id: string; email: string; password_hash: string } | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      throw new StorageDomainError('INVALID_CREDENTIALS', 'Invalid email or password', 401);
    }

    const meta = this.ensureQuotaSync(row.id, this.defaultQuotaBytes);
    if (meta.status === 'suspended') {
      throw new StorageDomainError(
        'ACCOUNT_SUSPENDED',
        'This account has been suspended by an administrator',
        403
      );
    }

    const user: AuthUser = { id: row.id, email: row.email, role: meta.role, status: meta.status };
    return { user, accessToken: this.signToken(user) };
  }

  async logout(accessToken: string): Promise<void> {
    if (accessToken) {
      this.revokedTokens.add(accessToken);
    }
  }

  async requestPasswordReset(
    email: string,
    _options?: { redirectTo?: string }
  ): Promise<PasswordResetRequestResult> {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new StorageDomainError('INVALID_EMAIL', 'Please provide a valid email address', 400);
    }

    if (this.otpResendCooldownSeconds > 0) {
      const latest = this.db
        .prepare(
          'SELECT created_at FROM password_reset_otps WHERE email = ? ORDER BY created_at DESC LIMIT 1'
        )
        .get(cleanEmail) as { created_at: string } | undefined;
      if (latest) {
        const elapsedSec = (Date.now() - new Date(latest.created_at).getTime()) / 1000;
        if (elapsedSec < this.otpResendCooldownSeconds) {
          const waitSec = Math.ceil(this.otpResendCooldownSeconds - elapsedSec);
          throw new StorageDomainError(
            'OTP_COOLDOWN',
            `Please wait ${waitSec}s before requesting another OTP code`,
            429
          );
        }
      }
    }

    const userRow = this.db
      .prepare('SELECT id, email FROM local_users WHERE email = ?')
      .get(cleanEmail) as { id: string; email: string } | undefined;

    const mailConfigured = Boolean(this.mailer?.isConfigured());
    const genericMessage =
      'If an account exists for this email, a 6-digit verification code has been sent.';

    if (!userRow) {
      return {
        message: genericMessage,
        expiresInSeconds: this.otpTtlSeconds,
        deliveryMode: mailConfigured ? 'email' : 'dev_preview',
      };
    }

    const otp = generateSixDigitOtp();
    const otpHash = hashOtp(cleanEmail, otp, this.authSecret);
    const ts = nowIso();
    const expiresAt = new Date(Date.now() + this.otpTtlSeconds * 1000).toISOString();
    const otpId = crypto.randomUUID();

    this.db
      .prepare('UPDATE password_reset_otps SET used_at = ? WHERE email = ? AND used_at IS NULL')
      .run(ts, cleanEmail);
    this.db
      .prepare(
        `INSERT INTO password_reset_otps (id, user_id, email, otp_hash, expires_at, attempts, used_at, created_at)
         VALUES (?, ?, ?, ?, ?, 0, NULL, ?)`
      )
      .run(otpId, userRow.id, cleanEmail, otpHash, expiresAt, ts);

    if (mailConfigured && this.mailer) {
      try {
        await this.mailer.sendPasswordResetOtp({
          to: cleanEmail,
          otp,
          expiresMinutes: Math.max(1, Math.round(this.otpTtlSeconds / 60)),
        });
      } catch (err) {
        this.db.prepare('DELETE FROM password_reset_otps WHERE id = ?').run(otpId);
        throw err;
      }
      return {
        message: genericMessage,
        expiresInSeconds: this.otpTtlSeconds,
        deliveryMode: 'email',
      };
    }

    if (this.nodeEnv === 'development') {
      console.info(`[SmartVault Dev OTP] Password reset code for ${cleanEmail}: ${otp}`);
    }

    return {
      message: genericMessage,
      expiresInSeconds: this.otpTtlSeconds,
      deliveryMode: 'dev_preview',
      ...(this.nodeEnv !== 'production' ? { devOtp: otp } : {}),
    };
  }

  private consumeOtpRecord(cleanEmail: string, rawOtp: string): string {
    const cleanOtp = rawOtp.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      throw new StorageDomainError('INVALID_OTP_FORMAT', 'Please enter a valid 6-digit OTP code', 400);
    }

    const row = this.db
      .prepare(
        `SELECT id, user_id, otp_hash, expires_at, attempts
         FROM password_reset_otps
         WHERE email = ? AND used_at IS NULL
         ORDER BY created_at DESC
         LIMIT 1`
      )
      .get(cleanEmail) as
      | { id: string; user_id: string; otp_hash: string; expires_at: string; attempts: number }
      | undefined;

    if (!row) {
      throw new StorageDomainError(
        'INVALID_OR_EXPIRED_OTP',
        'No active OTP found. Please request a new verification code.',
        400
      );
    }

    const ts = nowIso();
    const check = evaluateOtpCheck({
      email: cleanEmail,
      otp: cleanOtp,
      otpHash: row.otp_hash,
      expiresAtMs: new Date(row.expires_at).getTime(),
      attempts: row.attempts,
      secret: this.authSecret,
    });
    if (!check.ok) {
      this.db
        .prepare('UPDATE password_reset_otps SET attempts = ?, used_at = COALESCE(?, used_at) WHERE id = ?')
        .run(check.nextAttempts, check.invalidate ? ts : null, row.id);
      throw new StorageDomainError(check.code, check.message, check.statusCode);
    }

    this.db.prepare('UPDATE password_reset_otps SET used_at = ? WHERE id = ?').run(ts, row.id);
    return row.user_id;
  }

  async verifyPasswordResetOtp(email: string, otp: string): Promise<VerifyResetOtpResult> {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new StorageDomainError('INVALID_EMAIL', 'Please provide a valid email address', 400);
    }
    const userId = this.consumeOtpRecord(cleanEmail, otp);
    const resetToken = signResetToken({
      userId,
      email: cleanEmail,
      secret: this.authSecret,
      ttlSeconds: this.otpTtlSeconds,
    });
    return {
      verified: true,
      resetToken,
      expiresInSeconds: this.otpTtlSeconds,
    };
  }

  async confirmPasswordReset(input: {
    email: string;
    newPassword: string;
    resetToken?: string;
    otp?: string;
  }): Promise<{ message: string }> {
    const cleanEmail = input.email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new StorageDomainError('INVALID_EMAIL', 'Please provide a valid email address', 400);
    }
    if (input.newPassword.length < 6) {
      throw new StorageDomainError('WEAK_PASSWORD', 'Password must be at least 6 characters', 400);
    }

    let userId: string;
    if (input.resetToken) {
      const verified = verifyResetToken(
        input.resetToken,
        cleanEmail,
        this.authSecret,
        this.consumedResetJtis
      );
      if (!verified) {
        throw new StorageDomainError(
          'INVALID_OR_EXPIRED_RESET_TOKEN',
          'Password reset session expired or already used. Please request a new OTP.',
          400
        );
      }
      this.consumedResetJtis.add(verified.jti);
      userId = verified.userId;
    } else if (input.otp) {
      userId = this.consumeOtpRecord(cleanEmail, input.otp);
    } else {
      throw new StorageDomainError(
        'MISSING_VERIFICATION',
        'Either a verified resetToken or 6-digit OTP code is required',
        400
      );
    }

    const updated = this.db
      .prepare('UPDATE local_users SET password_hash = ? WHERE id = ?')
      .run(hashPassword(input.newPassword), userId);
    if (Number(updated.changes) === 0) {
      throw new StorageDomainError('USER_NOT_FOUND', 'User account not found', 404);
    }
    this.db
      .prepare('UPDATE password_reset_otps SET used_at = ? WHERE email = ? AND used_at IS NULL')
      .run(nowIso(), cleanEmail);

    return {
      message: 'Password updated successfully. You can now sign in with your new password.',
    };
  }

  async verifyAccessToken(accessToken: string): Promise<AuthUser | null> {
    if (!accessToken || this.revokedTokens.has(accessToken)) {
      return null;
    }
    const parts = accessToken.split('.');
    if (parts.length !== 3) return null;
    const [header, payload, signature] = parts;
    const expectedSig = base64UrlEncode(
      crypto.createHmac('sha256', this.authSecret).update(`${header}.${payload}`).digest()
    );

    const a = Buffer.from(signature);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }

    try {
      const claims = JSON.parse(base64UrlDecode(payload).toString('utf8')) as {
        sub?: string;
        email?: string;
        exp?: number;
      };
      if (!claims.sub || !claims.exp || claims.exp < Math.floor(Date.now() / 1000)) {
        return null;
      }
      const userRow = this.db
        .prepare('SELECT id, email FROM local_users WHERE id = ?')
        .get(claims.sub) as { id: string; email: string } | undefined;
      if (!userRow) return null;
      const quotaRow = this.db
        .prepare('SELECT role, status FROM user_quotas WHERE user_id = ?')
        .get(userRow.id) as { role?: UserRole; status?: UserStatus } | undefined;
      return {
        id: userRow.id,
        email: userRow.email,
        role: quotaRow?.role ?? 'user',
        status: quotaRow?.status ?? 'active',
      };
    } catch {
      return null;
    }
  }

  private ensureQuotaSync(
    userId: string,
    defaultQuotaBytes: number
  ): { quotaBytes: number; usedBytes: number; role: UserRole; status: UserStatus } {
    const existing = this.db
      .prepare('SELECT quota_bytes, used_bytes, role, status FROM user_quotas WHERE user_id = ?')
      .get(userId) as
      | { quota_bytes: number; used_bytes: number; role: UserRole; status: UserStatus }
      | undefined;
    if (existing) {
      return {
        quotaBytes: existing.quota_bytes,
        usedBytes: existing.used_bytes,
        role: existing.role ?? 'user',
        status: existing.status ?? 'active',
      };
    }
    const ts = nowIso();
    this.db
      .prepare(
        "INSERT OR IGNORE INTO user_quotas (user_id, quota_bytes, used_bytes, role, status, updated_at) VALUES (?, ?, 0, 'user', 'active', ?)"
      )
      .run(userId, defaultQuotaBytes, ts);
    const row = this.db
      .prepare('SELECT quota_bytes, used_bytes, role, status FROM user_quotas WHERE user_id = ?')
      .get(userId) as { quota_bytes: number; used_bytes: number; role: UserRole; status: UserStatus };
    return {
      quotaBytes: row.quota_bytes,
      usedBytes: row.used_bytes,
      role: row.role ?? 'user',
      status: row.status ?? 'active',
    };
  }

  async ensureUserQuota(userId: string, defaultQuotaBytes: number): Promise<{ quotaBytes: number; usedBytes: number }> {
    return this.ensureQuotaSync(userId, defaultQuotaBytes);
  }

  private mapStorageObject(row: Record<string, unknown>): StorageObjectRecord {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      sha256: String(row.sha256),
      originalBytes: Number(row.original_bytes),
      storedBytes: Number(row.stored_bytes),
      codec: String(row.codec) as CodecName,
      formatVersion: Number(row.format_version),
      objectPath: String(row.object_path),
      state: String(row.state) as 'staging' | 'ready' | 'cleanup',
      createdAt: String(row.created_at),
    };
  }

  async getReadyObjectByHash(userId: string, sha256: string): Promise<StorageObjectRecord | null> {
    const row = this.db
      .prepare("SELECT * FROM storage_objects WHERE user_id = ? AND sha256 = ? AND state = 'ready'")
      .get(userId, sha256) as Record<string, unknown> | undefined;
    return row ? this.mapStorageObject(row) : null;
  }

  private buildFolderPathSync(userId: string, folderId: string | null): string {
    if (!folderId) return '/';
    const folders = this.listFoldersSync(userId);
    const map = buildFolderPathMapDfs(folders);
    return map.get(folderId) ?? '/';
  }

  private getFileSync(userId: string, fileId: string): DriveFileRecord | null {
    const row = this.db
      .prepare(
        `SELECT f.*, fv.version_number, fv.mime_type, so.original_bytes, so.stored_bytes, so.codec, so.sha256
         FROM files f
         JOIN file_versions fv ON fv.id = f.current_version_id
         JOIN storage_objects so ON so.id = fv.object_id
         WHERE f.id = ? AND f.user_id = ?`
      )
      .get(fileId, userId) as Record<string, unknown> | undefined;
    if (!row) return null;
    const orig = Number(row.original_bytes);
    const stored = Number(row.stored_bytes);
    return {
      id: String(row.id),
      userId: String(row.user_id),
      folderId: row.folder_id ? String(row.folder_id) : null,
      folderPath: this.buildFolderPathSync(userId, row.folder_id ? String(row.folder_id) : null),
      name: String(row.name),
      currentVersionId: String(row.current_version_id),
      versionNumber: Number(row.version_number),
      originalBytes: orig,
      storedBytes: stored,
      codec: String(row.codec) as CodecName,
      savingsPercent: calcSavingsPercent(orig, stored),
      sha256: String(row.sha256),
      mimeType: String(row.mime_type),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async commitNewFile(input: CommitNewFileInput): Promise<CommitResult> {
    const ts = nowIso();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const quota = this.ensureQuotaSync(input.userId, input.defaultQuotaBytes);

      if (input.folderId !== null) {
        const folder = this.db
          .prepare('SELECT id FROM folders WHERE id = ? AND user_id = ?')
          .get(input.folderId, input.userId) as { id: string } | undefined;
        if (!folder) {
          throw new StorageDomainError('FOLDER_NOT_FOUND', 'Target folder does not exist', 404);
        }
      }

      const fileCountRow = this.db
        .prepare('SELECT COUNT(*) AS cnt FROM files WHERE user_id = ?')
        .get(input.userId) as { cnt: number };
      if (fileCountRow.cnt >= input.maxFilesPerAccount) {
        throw new StorageDomainError(
          'FILE_LIMIT_EXCEEDED',
          `Account file limit (${input.maxFilesPerAccount}) reached`,
          422
        );
      }

      const existingObjRow = this.db
        .prepare("SELECT * FROM storage_objects WHERE user_id = ? AND sha256 = ? AND state = 'ready'")
        .get(input.userId, input.sha256) as Record<string, unknown> | undefined;

      let objectRecord: StorageObjectRecord;
      let deduplicated = false;

      if (existingObjRow) {
        objectRecord = this.mapStorageObject(existingObjRow);
        deduplicated = true;
      } else {
        if (quota.usedBytes + input.storedBytes > quota.quotaBytes) {
          throw new StorageDomainError(
            'QUOTA_EXCEEDED',
            `Storage quota exceeded (${quota.usedBytes + input.storedBytes} > ${quota.quotaBytes} bytes)`,
            413
          );
        }
        const objId = crypto.randomUUID();
        this.db
          .prepare(
            `INSERT INTO storage_objects
             (id, user_id, sha256, original_bytes, stored_bytes, codec, format_version, object_path, state, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?)`
          )
          .run(
            objId,
            input.userId,
            input.sha256,
            input.originalBytes,
            input.storedBytes,
            input.codec,
            input.formatVersion,
            input.objectPath,
            ts
          );
        this.db
          .prepare('UPDATE user_quotas SET used_bytes = used_bytes + ?, updated_at = ? WHERE user_id = ?')
          .run(input.storedBytes, ts, input.userId);

        objectRecord = {
          id: objId,
          userId: input.userId,
          sha256: input.sha256,
          originalBytes: input.originalBytes,
          storedBytes: input.storedBytes,
          codec: input.codec,
          formatVersion: input.formatVersion,
          objectPath: input.objectPath,
          state: 'ready',
          createdAt: ts,
        };
      }

      const fileId = crypto.randomUUID();
      const versionId = crypto.randomUUID();

      this.db
        .prepare(
          `INSERT INTO files (id, user_id, folder_id, name, current_version_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, NULL, ?, ?)`
        )
        .run(fileId, input.userId, input.folderId, input.name, ts, ts);

      this.db
        .prepare(
          `INSERT INTO file_versions (id, file_id, user_id, object_id, version_number, original_filename, mime_type, created_at)
           VALUES (?, ?, ?, ?, 1, ?, ?, ?)`
        )
        .run(versionId, fileId, input.userId, objectRecord.id, input.name, input.mimeType, ts);

      this.db
        .prepare('UPDATE files SET current_version_id = ? WHERE id = ?')
        .run(versionId, fileId);

      this.db.exec('COMMIT');

      const file = this.getFileSync(input.userId, fileId)!;
      const version: FileVersionRecord = {
        id: versionId,
        fileId,
        userId: input.userId,
        objectId: objectRecord.id,
        versionNumber: 1,
        originalFilename: input.name,
        mimeType: input.mimeType,
        originalBytes: objectRecord.originalBytes,
        storedBytes: objectRecord.storedBytes,
        codec: objectRecord.codec,
        sha256: objectRecord.sha256,
        createdAt: ts,
      };
      return { file, version, object: objectRecord, deduplicated };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  async commitNewVersion(input: CommitNewVersionInput): Promise<CommitResult> {
    const ts = nowIso();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const quota = this.ensureQuotaSync(input.userId, input.defaultQuotaBytes);

      const fileRow = this.db
        .prepare('SELECT id FROM files WHERE id = ? AND user_id = ?')
        .get(input.fileId, input.userId) as { id: string } | undefined;
      if (!fileRow) {
        throw new StorageDomainError('FILE_NOT_FOUND', 'File not found', 404);
      }

      const existingObjRow = this.db
        .prepare("SELECT * FROM storage_objects WHERE user_id = ? AND sha256 = ? AND state = 'ready'")
        .get(input.userId, input.sha256) as Record<string, unknown> | undefined;

      let objectRecord: StorageObjectRecord;
      let deduplicated = false;

      if (existingObjRow) {
        objectRecord = this.mapStorageObject(existingObjRow);
        deduplicated = true;
      } else {
        if (quota.usedBytes + input.storedBytes > quota.quotaBytes) {
          throw new StorageDomainError(
            'QUOTA_EXCEEDED',
            `Storage quota exceeded (${quota.usedBytes + input.storedBytes} > ${quota.quotaBytes} bytes)`,
            413
          );
        }
        const objId = crypto.randomUUID();
        this.db
          .prepare(
            `INSERT INTO storage_objects
             (id, user_id, sha256, original_bytes, stored_bytes, codec, format_version, object_path, state, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?)`
          )
          .run(
            objId,
            input.userId,
            input.sha256,
            input.originalBytes,
            input.storedBytes,
            input.codec,
            input.formatVersion,
            input.objectPath,
            ts
          );
        this.db
          .prepare('UPDATE user_quotas SET used_bytes = used_bytes + ?, updated_at = ? WHERE user_id = ?')
          .run(input.storedBytes, ts, input.userId);

        objectRecord = {
          id: objId,
          userId: input.userId,
          sha256: input.sha256,
          originalBytes: input.originalBytes,
          storedBytes: input.storedBytes,
          codec: input.codec,
          formatVersion: input.formatVersion,
          objectPath: input.objectPath,
          state: 'ready',
          createdAt: ts,
        };
      }

      const maxRow = this.db
        .prepare('SELECT COALESCE(MAX(version_number), 0) AS max_ver FROM file_versions WHERE file_id = ?')
        .get(input.fileId) as { max_ver: number };
      const nextVersion = maxRow.max_ver + 1;
      const versionId = crypto.randomUUID();

      this.db
        .prepare(
          `INSERT INTO file_versions (id, file_id, user_id, object_id, version_number, original_filename, mime_type, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          versionId,
          input.fileId,
          input.userId,
          objectRecord.id,
          nextVersion,
          input.originalFilename,
          input.mimeType,
          ts
        );

      this.db
        .prepare('UPDATE files SET current_version_id = ?, updated_at = ? WHERE id = ?')
        .run(versionId, ts, input.fileId);

      this.db.exec('COMMIT');

      const file = this.getFileSync(input.userId, input.fileId)!;
      const version: FileVersionRecord = {
        id: versionId,
        fileId: input.fileId,
        userId: input.userId,
        objectId: objectRecord.id,
        versionNumber: nextVersion,
        originalFilename: input.originalFilename,
        mimeType: input.mimeType,
        originalBytes: objectRecord.originalBytes,
        storedBytes: objectRecord.storedBytes,
        codec: objectRecord.codec,
        sha256: objectRecord.sha256,
        createdAt: ts,
      };
      return { file, version, object: objectRecord, deduplicated };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  async restoreVersion(
    userId: string,
    fileId: string,
    versionId: string
  ): Promise<{ file: DriveFileRecord; version: FileVersionRecord }> {
    const ts = nowIso();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const target = this.db
        .prepare(
          `SELECT fv.*, so.original_bytes, so.stored_bytes, so.codec, so.sha256
           FROM file_versions fv
           JOIN storage_objects so ON so.id = fv.object_id
           WHERE fv.id = ? AND fv.file_id = ? AND fv.user_id = ?`
        )
        .get(versionId, fileId, userId) as Record<string, unknown> | undefined;
      if (!target) {
        throw new StorageDomainError('VERSION_NOT_FOUND', 'Version not found', 404);
      }

      const maxRow = this.db
        .prepare('SELECT COALESCE(MAX(version_number), 0) AS max_ver FROM file_versions WHERE file_id = ?')
        .get(fileId) as { max_ver: number };
      const nextVersion = maxRow.max_ver + 1;
      const newVersionId = crypto.randomUUID();

      this.db
        .prepare(
          `INSERT INTO file_versions (id, file_id, user_id, object_id, version_number, original_filename, mime_type, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          newVersionId,
          fileId,
          userId,
          String(target.object_id),
          nextVersion,
          String(target.original_filename),
          String(target.mime_type),
          ts
        );

      this.db
        .prepare('UPDATE files SET current_version_id = ?, updated_at = ? WHERE id = ?')
        .run(newVersionId, ts, fileId);

      this.db.exec('COMMIT');

      const file = this.getFileSync(userId, fileId)!;
      const version: FileVersionRecord = {
        id: newVersionId,
        fileId,
        userId,
        objectId: String(target.object_id),
        versionNumber: nextVersion,
        originalFilename: String(target.original_filename),
        mimeType: String(target.mime_type),
        originalBytes: Number(target.original_bytes),
        storedBytes: Number(target.stored_bytes),
        codec: String(target.codec) as CodecName,
        sha256: String(target.sha256),
        createdAt: ts,
      };
      return { file, version };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  private listFoldersSync(userId: string): FolderRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM folders WHERE user_id = ? ORDER BY created_at ASC')
      .all(userId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      parentId: r.parent_id ? String(r.parent_id) : null,
      name: String(r.name),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  private getFolderDepthSync(userId: string, parentId: string | null): number {
    let depth = 1;
    let cur = parentId;
    const seen = new Set<string>();
    while (cur !== null) {
      if (seen.has(cur)) break;
      seen.add(cur);
      const row = this.db
        .prepare('SELECT parent_id FROM folders WHERE id = ? AND user_id = ?')
        .get(cur, userId) as { parent_id: string | null } | undefined;
      if (!row) {
        throw new StorageDomainError('FOLDER_NOT_FOUND', 'Parent folder not found', 404);
      }
      depth++;
      cur = row.parent_id;
    }
    return depth;
  }

  async listFolders(userId: string): Promise<FolderRecord[]> {
    return this.listFoldersSync(userId);
  }

  async getFolder(userId: string, folderId: string): Promise<FolderRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM folders WHERE id = ? AND user_id = ?')
      .get(folderId, userId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      userId: String(row.user_id),
      parentId: row.parent_id ? String(row.parent_id) : null,
      name: String(row.name),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async createFolder(
    userId: string,
    parentId: string | null,
    name: string,
    maxDepth: number
  ): Promise<FolderRecord> {
    const depth = this.getFolderDepthSync(userId, parentId);
    if (depth > maxDepth) {
      throw new StorageDomainError(
        'FOLDER_DEPTH_EXCEEDED',
        `Maximum folder depth (${maxDepth}) exceeded`,
        422
      );
    }

    const id = crypto.randomUUID();
    const ts = nowIso();
    this.db
      .prepare('INSERT INTO folders (id, user_id, parent_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, userId, parentId, name, ts, ts);

    return { id, userId, parentId, name, createdAt: ts, updatedAt: ts };
  }

  async updateFolder(
    userId: string,
    folderId: string,
    patch: { name?: string; parentId?: string | null },
    maxDepth: number
  ): Promise<FolderRecord> {
    const existing = await this.getFolder(userId, folderId);
    if (!existing) {
      throw new StorageDomainError('FOLDER_NOT_FOUND', 'Folder not found', 404);
    }

    const nextName = patch.name ?? existing.name;
    const nextParentId = patch.parentId !== undefined ? patch.parentId : existing.parentId;
    if (nextParentId !== null) {
      const depth = this.getFolderDepthSync(userId, nextParentId);
      if (depth + 1 > maxDepth) {
        throw new StorageDomainError(
          'FOLDER_DEPTH_EXCEEDED',
          `Maximum folder depth (${maxDepth}) exceeded`,
          422
        );
      }
    }

    const ts = nowIso();
    this.db
      .prepare('UPDATE folders SET name = ?, parent_id = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .run(nextName, nextParentId, ts, folderId, userId);

    return {
      ...existing,
      name: nextName,
      parentId: nextParentId,
      updatedAt: ts,
    };
  }

  private pruneUnreferencedObjectsSync(userId: string, candidateObjectIds: string[]): string[] {
    if (candidateObjectIds.length === 0) return [];
    const uniqueIds = Array.from(new Set(candidateObjectIds));
    const removedPaths: string[] = [];
    let reclaimedBytes = 0;

    for (const objId of uniqueIds) {
      const refCount = this.db
        .prepare('SELECT COUNT(*) AS cnt FROM file_versions WHERE object_id = ?')
        .get(objId) as { cnt: number };
      if (refCount.cnt === 0) {
        const objRow = this.db
          .prepare('SELECT object_path, stored_bytes FROM storage_objects WHERE id = ? AND user_id = ?')
          .get(objId, userId) as { object_path: string; stored_bytes: number } | undefined;
        if (objRow) {
          this.db
            .prepare('DELETE FROM storage_objects WHERE id = ? AND user_id = ?')
            .run(objId, userId);
          removedPaths.push(objRow.object_path);
          reclaimedBytes += Number(objRow.stored_bytes);
        }
      }
    }

    if (reclaimedBytes > 0) {
      this.db
        .prepare(
          'UPDATE user_quotas SET used_bytes = MAX(0, used_bytes - ?), updated_at = ? WHERE user_id = ?'
        )
        .run(reclaimedBytes, nowIso(), userId);
    }

    return removedPaths;
  }

  async deleteFoldersAndFiles(
    userId: string,
    folderIds: string[],
    fileIds: string[]
  ): Promise<{ removedObjectPaths: string[]; deletedFiles: number; deletedFolders: number }> {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const candidateObjectIds: string[] = [];
      for (const fid of fileIds) {
        const rows = this.db
          .prepare('SELECT object_id FROM file_versions WHERE file_id = ? AND user_id = ?')
          .all(fid, userId) as Array<{ object_id: string }>;
        for (const r of rows) candidateObjectIds.push(r.object_id);
      }

      for (const fid of fileIds) {
        this.db.prepare('DELETE FROM files WHERE id = ? AND user_id = ?').run(fid, userId);
      }
      // Delete folders (children first or with FK cascade)
      for (let i = folderIds.length - 1; i >= 0; i--) {
        this.db.prepare('DELETE FROM folders WHERE id = ? AND user_id = ?').run(folderIds[i], userId);
      }

      const removedObjectPaths = this.pruneUnreferencedObjectsSync(userId, candidateObjectIds);
      this.db.exec('COMMIT');
      return {
        removedObjectPaths,
        deletedFiles: fileIds.length,
        deletedFolders: folderIds.length,
      };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  async listFiles(userId: string): Promise<DriveFileRecord[]> {
    const folderPathMap = buildFolderPathMapDfs(this.listFoldersSync(userId));
    const rows = this.db
      .prepare(
        `SELECT f.*, fv.version_number, fv.mime_type, so.original_bytes, so.stored_bytes, so.codec, so.sha256
         FROM files f
         JOIN file_versions fv ON fv.id = f.current_version_id
         JOIN storage_objects so ON so.id = fv.object_id
         WHERE f.user_id = ?`
      )
      .all(userId) as Array<Record<string, unknown>>;

    return rows.map((row) => {
      const orig = Number(row.original_bytes);
      const stored = Number(row.stored_bytes);
      const folderId = row.folder_id ? String(row.folder_id) : null;
      return {
        id: String(row.id),
        userId: String(row.user_id),
        folderId,
        folderPath: folderId ? (folderPathMap.get(folderId) ?? '/') : '/',
        name: String(row.name),
        currentVersionId: String(row.current_version_id),
        versionNumber: Number(row.version_number),
        originalBytes: orig,
        storedBytes: stored,
        codec: String(row.codec) as CodecName,
        savingsPercent: calcSavingsPercent(orig, stored),
        sha256: String(row.sha256),
        mimeType: String(row.mime_type),
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
      };
    });
  }

  async getFile(userId: string, fileId: string): Promise<DriveFileRecord | null> {
    return this.getFileSync(userId, fileId);
  }

  async updateFile(
    userId: string,
    fileId: string,
    patch: { name?: string; folderId?: string | null }
  ): Promise<DriveFileRecord> {
    const existing = this.getFileSync(userId, fileId);
    if (!existing) {
      throw new StorageDomainError('FILE_NOT_FOUND', 'File not found', 404);
    }

    const nextName = patch.name ?? existing.name;
    const nextFolderId = patch.folderId !== undefined ? patch.folderId : existing.folderId;

    if (nextFolderId !== null) {
      const folder = await this.getFolder(userId, nextFolderId);
      if (!folder) {
        throw new StorageDomainError('FOLDER_NOT_FOUND', 'Target folder not found', 404);
      }
    }

    this.db
      .prepare('UPDATE files SET name = ?, folder_id = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .run(nextName, nextFolderId, nowIso(), fileId, userId);

    return this.getFileSync(userId, fileId)!;
  }

  async deleteFile(userId: string, fileId: string): Promise<{ removedObjectPaths: string[] }> {
    const existing = this.getFileSync(userId, fileId);
    if (!existing) {
      throw new StorageDomainError('FILE_NOT_FOUND', 'File not found', 404);
    }

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const rows = this.db
        .prepare('SELECT object_id FROM file_versions WHERE file_id = ? AND user_id = ?')
        .all(fileId, userId) as Array<{ object_id: string }>;
      const candidateIds = rows.map((r) => r.object_id);

      this.db.prepare('DELETE FROM files WHERE id = ? AND user_id = ?').run(fileId, userId);
      const removedObjectPaths = this.pruneUnreferencedObjectsSync(userId, candidateIds);
      this.db.exec('COMMIT');
      return { removedObjectPaths };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  async listVersions(userId: string, fileId: string): Promise<FileVersionRecord[]> {
    const file = this.getFileSync(userId, fileId);
    if (!file) {
      throw new StorageDomainError('FILE_NOT_FOUND', 'File not found', 404);
    }

    const rows = this.db
      .prepare(
        `SELECT fv.*, so.original_bytes, so.stored_bytes, so.codec, so.sha256
         FROM file_versions fv
         JOIN storage_objects so ON so.id = fv.object_id
         WHERE fv.file_id = ? AND fv.user_id = ?
         ORDER BY fv.version_number DESC`
      )
      .all(fileId, userId) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      fileId: String(r.file_id),
      userId: String(r.user_id),
      objectId: String(r.object_id),
      versionNumber: Number(r.version_number),
      originalFilename: String(r.original_filename),
      mimeType: String(r.mime_type),
      originalBytes: Number(r.original_bytes),
      storedBytes: Number(r.stored_bytes),
      codec: String(r.codec) as CodecName,
      sha256: String(r.sha256),
      createdAt: String(r.created_at),
    }));
  }

  async getVersionWithObject(
    userId: string,
    fileId: string,
    versionId: string
  ): Promise<{ version: FileVersionRecord; object: StorageObjectRecord } | null> {
    const row = this.db
      .prepare(
        `SELECT fv.*, so.id AS obj_id, so.user_id AS obj_user_id, so.sha256, so.original_bytes,
                so.stored_bytes, so.codec, so.format_version, so.object_path, so.state, so.created_at AS obj_created_at
         FROM file_versions fv
         JOIN storage_objects so ON so.id = fv.object_id
         WHERE fv.id = ? AND fv.file_id = ? AND fv.user_id = ?`
      )
      .get(versionId, fileId, userId) as Record<string, unknown> | undefined;
    if (!row) return null;

    const object: StorageObjectRecord = {
      id: String(row.obj_id),
      userId: String(row.obj_user_id),
      sha256: String(row.sha256),
      originalBytes: Number(row.original_bytes),
      storedBytes: Number(row.stored_bytes),
      codec: String(row.codec) as CodecName,
      formatVersion: Number(row.format_version),
      objectPath: String(row.object_path),
      state: String(row.state) as 'staging' | 'ready' | 'cleanup',
      createdAt: String(row.obj_created_at),
    };
    const version: FileVersionRecord = {
      id: String(row.id),
      fileId: String(row.file_id),
      userId: String(row.user_id),
      objectId: object.id,
      versionNumber: Number(row.version_number),
      originalFilename: String(row.original_filename),
      mimeType: String(row.mime_type),
      originalBytes: object.originalBytes,
      storedBytes: object.storedBytes,
      codec: object.codec,
      sha256: object.sha256,
      createdAt: String(row.created_at),
    };
    return { version, object };
  }

  async getCurrentVersionWithObject(
    userId: string,
    fileId: string
  ): Promise<{ file: DriveFileRecord; version: FileVersionRecord; object: StorageObjectRecord } | null> {
    const file = this.getFileSync(userId, fileId);
    if (!file) return null;
    const res = await this.getVersionWithObject(userId, fileId, file.currentVersionId);
    if (!res) return null;
    return { file, ...res };
  }

  async recordBenchmark(input: {
    userId: string;
    fileId?: string | null;
    versionId?: string | null;
    algorithm: string;
    inputSize: number;
    outputBytes: number;
    durationMs: number;
    status: 'SUCCESS' | 'FAILED';
    errorMessage?: string | null;
  }): Promise<BenchmarkRecord> {
    const id = crypto.randomUUID();
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO benchmarks (id, user_id, file_id, version_id, algorithm, input_size, output_bytes, duration_ms, status, error_message, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.userId,
        input.fileId ?? null,
        input.versionId ?? null,
        input.algorithm,
        input.inputSize,
        input.outputBytes,
        input.durationMs,
        input.status,
        input.errorMessage ?? null,
        ts
      );

    return {
      id,
      userId: input.userId,
      fileId: input.fileId ?? null,
      versionId: input.versionId ?? null,
      algorithm: input.algorithm,
      inputSize: input.inputSize,
      outputBytes: input.outputBytes,
      durationMs: input.durationMs,
      status: input.status,
      errorMessage: input.errorMessage ?? null,
      createdAt: ts,
    };
  }

  async getAnalytics(userId: string, defaultQuotaBytes: number): Promise<AnalyticsSummary> {
    const quota = this.ensureQuotaSync(userId, defaultQuotaBytes);

    // Scope across all retained versions: L = sum of logical bytes across all versions
    const logicalRow = this.db
      .prepare(
        `SELECT COUNT(*) AS version_count, COALESCE(SUM(so.original_bytes), 0) AS logical_bytes
         FROM file_versions fv
         JOIN storage_objects so ON so.id = fv.object_id
         WHERE fv.user_id = ?`
      )
      .get(userId) as { version_count: number; logical_bytes: number };

    const fileCountRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM files WHERE user_id = ?')
      .get(userId) as { cnt: number };

    const objectRows = this.db
      .prepare("SELECT codec, original_bytes, stored_bytes FROM storage_objects WHERE user_id = ? AND state = 'ready'")
      .all(userId) as Array<{ codec: CodecName; original_bytes: number; stored_bytes: number }>;

    const codecDistribution: AnalyticsSummary['codecDistribution'] = {
      HUFFMAN: { count: 0, originalBytes: 0, storedBytes: 0 },
      LZW: { count: 0, originalBytes: 0, storedBytes: 0 },
      RLE: { count: 0, originalBytes: 0, storedBytes: 0 },
      STORE: { count: 0, originalBytes: 0, storedBytes: 0 },
    };

    let uniqueOriginalBytes = 0;
    let physicalStoredBytes = 0;

    for (const obj of objectRows) {
      const orig = Number(obj.original_bytes);
      const stored = Number(obj.stored_bytes);
      uniqueOriginalBytes += orig;
      physicalStoredBytes += stored;
      const bucket = codecDistribution[obj.codec];
      if (bucket) {
        bucket.count++;
        bucket.originalBytes += orig;
        bucket.storedBytes += stored;
      }
    }

    const logicalBytes = Number(logicalRow.logical_bytes);
    const dedupSavingsBytes = Math.max(0, logicalBytes - uniqueOriginalBytes);
    const compressionSavingsBytes = Math.max(0, uniqueOriginalBytes - physicalStoredBytes);
    const totalSavingsBytes = Math.max(0, logicalBytes - physicalStoredBytes);
    const totalSavingsPercent =
      logicalBytes === 0 ? 0 : Math.round(((100 * totalSavingsBytes) / logicalBytes) * 100) / 100;

    const benchRows = this.db
      .prepare('SELECT * FROM benchmarks WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
      .all(userId) as Array<Record<string, unknown>>;

    const recentBenchmarks: BenchmarkRecord[] = benchRows.map((b) => ({
      id: String(b.id),
      userId: String(b.user_id),
      fileId: b.file_id ? String(b.file_id) : null,
      versionId: b.version_id ? String(b.version_id) : null,
      algorithm: String(b.algorithm),
      inputSize: Number(b.input_size),
      outputBytes: Number(b.output_bytes),
      durationMs: Number(b.duration_ms),
      status: String(b.status) as 'SUCCESS' | 'FAILED',
      errorMessage: b.error_message ? String(b.error_message) : null,
      createdAt: String(b.created_at),
    }));

    return {
      logicalBytes,
      uniqueOriginalBytes,
      physicalStoredBytes,
      dedupSavingsBytes,
      compressionSavingsBytes,
      totalSavingsBytes,
      totalSavingsPercent,
      quotaBytes: quota.quotaBytes,
      currentFileCount: Number(fileCountRow.cnt),
      totalVersionCount: Number(logicalRow.version_count),
      uniqueObjectCount: objectRows.length,
      codecDistribution,
      recentBenchmarks,
    };
  }

  private resolveSafeBlobPath(objectPath: string): string {
    const clean = objectPath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (clean.includes('..') || path.isAbsolute(clean)) {
      throw new StorageDomainError('INVALID_OBJECT_PATH', 'Unsafe object path rejected', 400);
    }
    const target = path.resolve(this.blobsDir, clean);
    if (!target.startsWith(this.blobsDir + path.sep) && target !== this.blobsDir) {
      throw new StorageDomainError('INVALID_OBJECT_PATH', 'Object path escapes storage root', 400);
    }
    return target;
  }

  async putBlob(objectPath: string, data: Buffer): Promise<void> {
    const target = this.resolveSafeBlobPath(objectPath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, data);
  }

  async getBlob(objectPath: string): Promise<Buffer> {
    const target = this.resolveSafeBlobPath(objectPath);
    return fs.readFile(target);
  }

  async deleteBlob(objectPath: string): Promise<void> {
    const target = this.resolveSafeBlobPath(objectPath);
    await fs.rm(target, { force: true }).catch(() => undefined);
  }

  async getUserAccountMeta(
    userId: string,
    email: string,
    defaultQuotaBytes: number,
    adminEmails: readonly string[]
  ): Promise<{ role: UserRole; status: UserStatus; quotaBytes: number; usedBytes: number }> {
    const quota = this.ensureQuotaSync(userId, defaultQuotaBytes);
    const isBootstrapAdmin = adminEmails.includes(email.trim().toLowerCase());
    return {
      role: isBootstrapAdmin ? 'admin' : quota.role,
      status: quota.status,
      quotaBytes: quota.quotaBytes,
      usedBytes: quota.usedBytes,
    };
  }

  private buildAdminUserSummarySync(
    userRow: { id: string; email: string; created_at: string },
    defaultQuotaBytes: number,
    adminEmails: readonly string[]
  ): AdminUserSummary {
    const quota = this.ensureQuotaSync(userRow.id, defaultQuotaBytes);
    const isBootstrapAdmin = adminEmails.includes(userRow.email.trim().toLowerCase());
    const role: UserRole = isBootstrapAdmin ? 'admin' : quota.role;

    const fileCnt = (
      this.db.prepare('SELECT COUNT(*) AS cnt FROM files WHERE user_id = ?').get(userRow.id) as { cnt: number }
    ).cnt;
    const folderCnt = (
      this.db.prepare('SELECT COUNT(*) AS cnt FROM folders WHERE user_id = ?').get(userRow.id) as { cnt: number }
    ).cnt;
    const verAgg = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt, COALESCE(SUM(so.original_bytes), 0) AS logical_bytes
         FROM file_versions fv
         JOIN storage_objects so ON so.id = fv.object_id
         WHERE fv.user_id = ?`
      )
      .get(userRow.id) as { cnt: number; logical_bytes: number };
    const objAgg = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt,
                COALESCE(SUM(original_bytes), 0) AS unique_orig,
                COALESCE(SUM(stored_bytes), 0) AS physical_bytes
         FROM storage_objects
         WHERE user_id = ? AND state = 'ready'`
      )
      .get(userRow.id) as { cnt: number; unique_orig: number; physical_bytes: number };

    const logicalBytes = Number(verAgg.logical_bytes);
    const physicalStoredBytes = Number(objAgg.physical_bytes);
    return {
      id: userRow.id,
      email: userRow.email,
      role,
      status: quota.status,
      createdAt: userRow.created_at,
      lastSignInAt: null,
      quotaBytes: quota.quotaBytes,
      usedBytes: quota.usedBytes,
      logicalBytes,
      uniqueOriginalBytes: Number(objAgg.unique_orig),
      physicalStoredBytes,
      savingsPercent: calcSavingsPercent(logicalBytes, physicalStoredBytes),
      fileCount: Number(fileCnt),
      versionCount: Number(verAgg.cnt),
      folderCount: Number(folderCnt),
      uniqueObjectCount: Number(objAgg.cnt),
    };
  }

  async listAdminUsers(
    defaultQuotaBytes: number,
    adminEmails: readonly string[]
  ): Promise<AdminUserSummary[]> {
    const rows = this.db
      .prepare('SELECT id, email, created_at FROM local_users ORDER BY created_at DESC')
      .all() as Array<{ id: string; email: string; created_at: string }>;
    return rows.map((r) => this.buildAdminUserSummarySync(r, defaultQuotaBytes, adminEmails));
  }

  async adminCreateUser(input: {
    email: string;
    password: string;
    role: UserRole;
    quotaBytes: number;
  }): Promise<AdminUserSummary> {
    const cleanEmail = input.email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new StorageDomainError('INVALID_EMAIL', 'Please provide a valid email address', 400);
    }
    if (input.password.length < 6) {
      throw new StorageDomainError('WEAK_PASSWORD', 'Password must be at least 6 characters', 400);
    }
    const existing = this.db
      .prepare('SELECT id FROM local_users WHERE email = ?')
      .get(cleanEmail) as { id: string } | undefined;
    if (existing) {
      throw new StorageDomainError('EMAIL_EXISTS', 'An account with this email already exists', 409);
    }

    const id = crypto.randomUUID();
    const ts = nowIso();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare('INSERT INTO local_users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)')
        .run(id, cleanEmail, hashPassword(input.password), ts);
      this.db
        .prepare(
          "INSERT INTO user_quotas (user_id, quota_bytes, used_bytes, role, status, updated_at) VALUES (?, ?, 0, ?, 'active', ?)"
        )
        .run(id, input.quotaBytes, input.role, ts);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.buildAdminUserSummarySync({ id, email: cleanEmail, created_at: ts }, input.quotaBytes, []);
  }

  async adminUpdateUser(
    targetUserId: string,
    patch: { role?: UserRole; status?: UserStatus; quotaBytes?: number },
    defaultQuotaBytes: number,
    adminEmails: readonly string[]
  ): Promise<AdminUserSummary> {
    const userRow = this.db
      .prepare('SELECT id, email, created_at FROM local_users WHERE id = ?')
      .get(targetUserId) as { id: string; email: string; created_at: string } | undefined;
    if (!userRow) {
      throw new StorageDomainError('USER_NOT_FOUND', 'User not found', 404);
    }
    const cur = this.ensureQuotaSync(targetUserId, defaultQuotaBytes);
    const nextRole = patch.role ?? cur.role;
    const nextStatus = patch.status ?? cur.status;
    const nextQuota = patch.quotaBytes !== undefined ? patch.quotaBytes : cur.quotaBytes;
    if (nextQuota < 0 || !Number.isFinite(nextQuota)) {
      throw new StorageDomainError('INVALID_QUOTA', 'Quota must be a non-negative number', 400);
    }

    this.db
      .prepare('UPDATE user_quotas SET role = ?, status = ?, quota_bytes = ?, updated_at = ? WHERE user_id = ?')
      .run(nextRole, nextStatus, Math.floor(nextQuota), nowIso(), targetUserId);

    return this.buildAdminUserSummarySync(userRow, defaultQuotaBytes, adminEmails);
  }

  async adminReconcileUserStorage(
    targetUserId: string,
    defaultQuotaBytes: number,
    adminEmails: readonly string[]
  ): Promise<{ user: AdminUserSummary; prunedObjects: number; removedPaths: string[] }> {
    const userRow = this.db
      .prepare('SELECT id, email, created_at FROM local_users WHERE id = ?')
      .get(targetUserId) as { id: string; email: string; created_at: string } | undefined;
    if (!userRow) {
      throw new StorageDomainError('USER_NOT_FOUND', 'User not found', 404);
    }

    this.db.exec('BEGIN IMMEDIATE');
    const removedPaths: string[] = [];
    try {
      const orphans = this.db
        .prepare(
          `SELECT id, object_path FROM storage_objects
           WHERE user_id = ? AND (state != 'ready' OR NOT EXISTS (
             SELECT 1 FROM file_versions fv WHERE fv.object_id = storage_objects.id
           ))`
        )
        .all(targetUserId) as Array<{ id: string; object_path: string }>;

      for (const o of orphans) {
        this.db.prepare('DELETE FROM storage_objects WHERE id = ?').run(o.id);
        removedPaths.push(o.object_path);
      }

      const actual = this.db
        .prepare("SELECT COALESCE(SUM(stored_bytes), 0) AS total FROM storage_objects WHERE user_id = ? AND state = 'ready'")
        .get(targetUserId) as { total: number };
      this.db
        .prepare('UPDATE user_quotas SET used_bytes = ?, updated_at = ? WHERE user_id = ?')
        .run(Number(actual.total), nowIso(), targetUserId);

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    const user = this.buildAdminUserSummarySync(userRow, defaultQuotaBytes, adminEmails);
    return { user, prunedObjects: removedPaths.length, removedPaths };
  }

  async adminDeleteUser(targetUserId: string): Promise<{ removedObjectPaths: string[] }> {
    const userRow = this.db
      .prepare('SELECT id FROM local_users WHERE id = ?')
      .get(targetUserId) as { id: string } | undefined;
    if (!userRow) {
      throw new StorageDomainError('USER_NOT_FOUND', 'User not found', 404);
    }

    const objRows = this.db
      .prepare('SELECT object_path FROM storage_objects WHERE user_id = ?')
      .all(targetUserId) as Array<{ object_path: string }>;
    const removedObjectPaths = objRows.map((o) => o.object_path);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('DELETE FROM files WHERE user_id = ?').run(targetUserId);
      this.db.prepare('DELETE FROM folders WHERE user_id = ?').run(targetUserId);
      this.db.prepare('DELETE FROM storage_objects WHERE user_id = ?').run(targetUserId);
      this.db.prepare('DELETE FROM benchmarks WHERE user_id = ?').run(targetUserId);
      this.db.prepare('DELETE FROM user_quotas WHERE user_id = ?').run(targetUserId);
      this.db.prepare('DELETE FROM local_users WHERE id = ?').run(targetUserId);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return { removedObjectPaths };
  }

  async getAdminOverview(
    defaultQuotaBytes: number,
    adminEmails: readonly string[],
    runtimeInfo: AdminPlatformOverview['runtimeInfo']
  ): Promise<AdminPlatformOverview> {
    const users = await this.listAdminUsers(defaultQuotaBytes, adminEmails);
    const objectRows = this.db
      .prepare("SELECT codec, original_bytes, stored_bytes FROM storage_objects WHERE state = 'ready'")
      .all() as Array<{ codec: CodecName; original_bytes: number; stored_bytes: number }>;

    const codecDistribution: AdminPlatformOverview['codecDistribution'] = {
      HUFFMAN: { count: 0, originalBytes: 0, storedBytes: 0 },
      LZW: { count: 0, originalBytes: 0, storedBytes: 0 },
      RLE: { count: 0, originalBytes: 0, storedBytes: 0 },
      STORE: { count: 0, originalBytes: 0, storedBytes: 0 },
    };

    for (const o of objectRows) {
      const bucket = codecDistribution[o.codec];
      if (bucket) {
        bucket.count++;
        bucket.originalBytes += Number(o.original_bytes);
        bucket.storedBytes += Number(o.stored_bytes);
      }
    }

    const benchRows = this.db
      .prepare('SELECT * FROM benchmarks ORDER BY created_at DESC LIMIT 60')
      .all() as Array<Record<string, unknown>>;

    const cutoff24h = Date.now() - 24 * 60 * 60 * 1000;
    const recentBenchmarks: BenchmarkRecord[] = benchRows.map((b) => ({
      id: String(b.id),
      userId: String(b.user_id),
      fileId: b.file_id ? String(b.file_id) : null,
      versionId: b.version_id ? String(b.version_id) : null,
      algorithm: String(b.algorithm),
      inputSize: Number(b.input_size),
      outputBytes: Number(b.output_bytes),
      durationMs: Number(b.duration_ms),
      status: String(b.status) as 'SUCCESS' | 'FAILED',
      errorMessage: b.error_message ? String(b.error_message) : null,
      createdAt: String(b.created_at),
    }));

    const failedBenchmarks24h = recentBenchmarks.filter(
      (b) => b.status === 'FAILED' && Date.parse(b.createdAt) >= cutoff24h
    ).length;

    const totalQuotaBytes = users.reduce((s, u) => s + u.quotaBytes, 0);
    const logicalBytes = users.reduce((s, u) => s + u.logicalBytes, 0);
    const uniqueOriginalBytes = users.reduce((s, u) => s + u.uniqueOriginalBytes, 0);
    const physicalStoredBytes = users.reduce((s, u) => s + u.physicalStoredBytes, 0);
    const totalSavingsBytes = Math.max(0, logicalBytes - physicalStoredBytes);

    return {
      totalUsers: users.length,
      activeUsers: users.filter((u) => u.status === 'active').length,
      suspendedUsers: users.filter((u) => u.status === 'suspended').length,
      adminUsers: users.filter((u) => u.role === 'admin').length,
      totalFiles: users.reduce((s, u) => s + u.fileCount, 0),
      totalVersions: users.reduce((s, u) => s + u.versionCount, 0),
      totalFolders: users.reduce((s, u) => s + u.folderCount, 0),
      totalUniqueObjects: users.reduce((s, u) => s + u.uniqueObjectCount, 0),
      totalQuotaBytes,
      logicalBytes,
      uniqueOriginalBytes,
      physicalStoredBytes,
      totalSavingsBytes,
      totalSavingsPercent: calcSavingsPercent(logicalBytes, physicalStoredBytes),
      failedBenchmarks24h,
      codecDistribution,
      recentBenchmarks,
      runtimeInfo,
    };
  }

  async recordAdminAudit(input: {
    adminUserId: string;
    adminEmail: string;
    action: string;
    targetUserId?: string | null;
    targetEmail?: string | null;
    details?: string | null;
  }): Promise<AdminAuditLogRecord> {
    const id = crypto.randomUUID();
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO admin_audit_logs (id, admin_user_id, admin_email, action, target_user_id, target_email, details, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.adminUserId,
        input.adminEmail,
        input.action,
        input.targetUserId ?? null,
        input.targetEmail ?? null,
        input.details ?? null,
        ts
      );
    return {
      id,
      adminUserId: input.adminUserId,
      adminEmail: input.adminEmail,
      action: input.action,
      targetUserId: input.targetUserId ?? null,
      targetEmail: input.targetEmail ?? null,
      details: input.details ?? null,
      createdAt: ts,
    };
  }

  async listAdminAuditLogs(limit = 50): Promise<AdminAuditLogRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM admin_audit_logs ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      adminUserId: String(r.admin_user_id),
      adminEmail: String(r.admin_email),
      action: String(r.action),
      targetUserId: r.target_user_id ? String(r.target_user_id) : null,
      targetEmail: r.target_email ? String(r.target_email) : null,
      details: r.details ? String(r.details) : null,
      createdAt: String(r.created_at),
    }));
  }
}
