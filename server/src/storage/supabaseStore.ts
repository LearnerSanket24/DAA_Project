import { createClient, type SupabaseClient } from '@supabase/supabase-js';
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
import crypto from 'node:crypto';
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

function calcSavingsPercent(originalBytes: number, storedBytes: number): number {
  if (originalBytes <= 0) return 0;
  return Math.round(((100 * (originalBytes - storedBytes)) / originalBytes) * 100) / 100;
}

export class SupabaseStore implements VaultRepository, AuthService {
  private readonly admin: SupabaseClient;
  private readonly publicClient: SupabaseClient;
  private readonly authSecret: string;
  private readonly mailer?: OtpMailer;
  private readonly otpTtlSeconds: number;
  private readonly otpResendCooldownSeconds: number;
  private readonly consumedResetJtis = new Set<string>();
  private readonly cooldownByEmail = new Map<string, number>();
  private readonly fallbackOtps = new Map<
    string,
    { id: string; userId: string; otpHash: string; expiresAt: number; attempts: number; used: boolean }
  >();

  constructor(
    supabaseUrl: string,
    supabaseAnonKey: string,
    supabaseServiceRoleKey: string,
    private readonly bucketName: string,
    otpOptions?: {
      authSecret?: string;
      mailer?: OtpMailer;
      nodeEnv?: string;
      otpTtlSeconds?: number;
      otpResendCooldownSeconds?: number;
    }
  ) {
    this.admin = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    this.publicClient = createClient(supabaseUrl, supabaseAnonKey || supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    this.authSecret = otpOptions?.authSecret || supabaseServiceRoleKey;
    this.mailer = otpOptions?.mailer;
    this.otpTtlSeconds = otpOptions?.otpTtlSeconds ?? 600;
    this.otpResendCooldownSeconds = otpOptions?.otpResendCooldownSeconds ?? 30;
  }

  async register(email: string, password: string): Promise<{ user: AuthUser; accessToken: string }> {
    const { data, error } = await this.publicClient.auth.signUp({ email, password });
    if (error || !data.user) {
      throw new StorageDomainError(
        'AUTH_REGISTER_FAILED',
        error?.message ?? 'Registration failed',
        400
      );
    }
    if (!data.session?.access_token) {
      throw new StorageDomainError(
        'EMAIL_CONFIRMATION_REQUIRED',
        'Account created. Please verify your email before signing in.',
        202
      );
    }
    return {
      user: { id: data.user.id, email: data.user.email ?? email, role: 'user', status: 'active' },
      accessToken: data.session.access_token,
    };
  }

  async login(email: string, password: string): Promise<{ user: AuthUser; accessToken: string }> {
    const { data, error } = await this.publicClient.auth.signInWithPassword({ email, password });
    if (error || !data.user || !data.session) {
      throw new StorageDomainError(
        'INVALID_CREDENTIALS',
        error?.message ?? 'Invalid email or password',
        401
      );
    }
    return {
      user: { id: data.user.id, email: data.user.email ?? email, role: 'user', status: 'active' },
      accessToken: data.session.access_token,
    };
  }

  async logout(_accessToken: string): Promise<void> {
    // Client clears session; server remains stateless for Supabase JWTs
  }

  private async findSupabaseUserByEmail(cleanEmail: string): Promise<{ id: string; email: string } | null> {
    let page = 1;
    const perPage = 200;
    while (page <= 10) {
      const { data, error } = await this.admin.auth.admin.listUsers({ page, perPage });
      if (error) return null;
      const users = data?.users ?? [];
      const match = users.find((u) => (u.email ?? '').toLowerCase() === cleanEmail);
      if (match) return { id: match.id, email: match.email ?? cleanEmail };
      if (users.length < perPage) break;
      page += 1;
    }
    return null;
  }

  private async storeSupabaseOtpRecord(
    userId: string,
    cleanEmail: string,
    otpHash: string,
    expiresAtIso: string
  ): Promise<{ id: string; inMemory: boolean }> {
    const now = new Date().toISOString();
    const { error: clearErr } = await this.admin
      .from('password_reset_otps')
      .update({ used_at: now })
      .eq('email', cleanEmail)
      .is('used_at', null);

    if (!clearErr) {
      const { data, error: insErr } = await this.admin
        .from('password_reset_otps')
        .insert({
          user_id: userId,
          email: cleanEmail,
          otp_hash: otpHash,
          expires_at: expiresAtIso,
          attempts: 0,
        })
        .select('id')
        .single();
      if (!insErr && data?.id) {
        return { id: String(data.id), inMemory: false };
      }
    }

    const memId = crypto.randomUUID();
    this.fallbackOtps.set(cleanEmail, {
      id: memId,
      userId,
      otpHash,
      expiresAt: new Date(expiresAtIso).getTime(),
      attempts: 0,
      used: false,
    });
    return { id: memId, inMemory: true };
  }

  private async verifyBackendOtpForSupabase(cleanEmail: string, cleanOtp: string): Promise<string | null> {
    const { data: rows, error } = await this.admin
      .from('password_reset_otps')
      .select('id, user_id, otp_hash, expires_at, attempts')
      .eq('email', cleanEmail)
      .is('used_at', null)
      .order('created_at', { ascending: false })
      .limit(1);

    if (!error && rows && rows.length > 0) {
      const row = rows[0] as {
        id: string;
        user_id: string;
        otp_hash: string;
        expires_at: string;
        attempts: number;
      };
      const ts = new Date().toISOString();
      const check = evaluateOtpCheck({
        email: cleanEmail,
        otp: cleanOtp,
        otpHash: row.otp_hash,
        expiresAtMs: new Date(row.expires_at).getTime(),
        attempts: Number(row.attempts),
        secret: this.authSecret,
      });
      if (!check.ok) {
        await this.admin
          .from('password_reset_otps')
          .update({
            attempts: check.nextAttempts,
            ...(check.invalidate ? { used_at: ts } : {}),
          })
          .eq('id', row.id);
        throw new StorageDomainError(check.code, check.message, check.statusCode);
      }
      await this.admin.from('password_reset_otps').update({ used_at: ts }).eq('id', row.id);
      return String(row.user_id);
    }

    const mem = this.fallbackOtps.get(cleanEmail);
    if (mem && !mem.used) {
      const check = evaluateOtpCheck({
        email: cleanEmail,
        otp: cleanOtp,
        otpHash: mem.otpHash,
        expiresAtMs: mem.expiresAt,
        attempts: mem.attempts,
        secret: this.authSecret,
      });
      if (!check.ok) {
        mem.attempts = check.nextAttempts;
        if (check.invalidate) mem.used = true;
        throw new StorageDomainError(check.code, check.message, check.statusCode);
      }
      mem.used = true;
      return mem.userId;
    }

    return null;
  }

  async requestPasswordReset(
    email: string,
    options?: { redirectTo?: string }
  ): Promise<PasswordResetRequestResult> {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new StorageDomainError('INVALID_EMAIL', 'Please provide a valid email address', 400);
    }

    if (this.otpResendCooldownSeconds > 0) {
      const lastSentAt = this.cooldownByEmail.get(cleanEmail);
      if (lastSentAt) {
        const elapsedSec = (Date.now() - lastSentAt) / 1000;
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

    const genericMessage =
      'If an account exists for this email, a 6-digit verification code has been sent.';

    if (this.mailer?.isConfigured()) {
      const user = await this.findSupabaseUserByEmail(cleanEmail);
      this.cooldownByEmail.set(cleanEmail, Date.now());
      if (!user) {
        return {
          message: genericMessage,
          expiresInSeconds: this.otpTtlSeconds,
          deliveryMode: 'email',
        };
      }
      const otp = generateSixDigitOtp();
      const otpHash = hashOtp(cleanEmail, otp, this.authSecret);
      const expiresAtIso = new Date(Date.now() + this.otpTtlSeconds * 1000).toISOString();
      const stored = await this.storeSupabaseOtpRecord(user.id, cleanEmail, otpHash, expiresAtIso);
      try {
        await this.mailer.sendPasswordResetOtp({
          to: cleanEmail,
          otp,
          expiresMinutes: Math.max(1, Math.round(this.otpTtlSeconds / 60)),
        });
      } catch (err) {
        if (stored.inMemory) {
          this.fallbackOtps.delete(cleanEmail);
        } else {
          await this.admin.from('password_reset_otps').delete().eq('id', stored.id);
        }
        throw err;
      }
      return {
        message: genericMessage,
        expiresInSeconds: this.otpTtlSeconds,
        deliveryMode: 'email',
      };
    }

    const { error } = await this.publicClient.auth.resetPasswordForEmail(
      cleanEmail,
      options?.redirectTo ? { redirectTo: options.redirectTo } : undefined
    );
    if (error) {
      const isRateLimit =
        error.status === 429 || error.message.toLowerCase().includes('rate limit');
      throw new StorageDomainError(
        isRateLimit ? 'OTP_RATE_LIMITED' : 'RESET_FAILED',
        isRateLimit
          ? 'Email rate limit reached on Supabase Auth. Please wait a few minutes or configure SMTP_HOST / RESEND_API_KEY.'
          : error.message,
        isRateLimit ? 429 : 400
      );
    }
    this.cooldownByEmail.set(cleanEmail, Date.now());
    return {
      message: 'If an account exists for this email, a verification code has been sent via Supabase Auth.',
      expiresInSeconds: this.otpTtlSeconds,
      deliveryMode: 'supabase',
    };
  }

  async verifyPasswordResetOtp(email: string, otp: string): Promise<VerifyResetOtpResult> {
    const cleanEmail = email.trim().toLowerCase();
    const cleanOtp = otp.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new StorageDomainError('INVALID_EMAIL', 'Please provide a valid email address', 400);
    }
    if (!/^\d{6}$/.test(cleanOtp)) {
      throw new StorageDomainError('INVALID_OTP_FORMAT', 'Please enter a valid 6-digit OTP code', 400);
    }

    let userId = await this.verifyBackendOtpForSupabase(cleanEmail, cleanOtp);
    if (!userId && !this.mailer?.isConfigured()) {
      const { data, error } = await this.publicClient.auth.verifyOtp({
        email: cleanEmail,
        token: cleanOtp,
        type: 'recovery',
      });
      if (error || !data.user) {
        throw new StorageDomainError(
          'INVALID_OR_EXPIRED_OTP',
          error?.message ?? 'Invalid or expired 6-digit verification code.',
          400
        );
      }
      userId = data.user.id;
    }

    if (!userId) {
      throw new StorageDomainError(
        'INVALID_OR_EXPIRED_OTP',
        'No active OTP found. Please request a new verification code.',
        400
      );
    }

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

    let userId: string | null = null;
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
      const verified = await this.verifyPasswordResetOtp(cleanEmail, input.otp);
      const claims = verifyResetToken(
        verified.resetToken,
        cleanEmail,
        this.authSecret,
        this.consumedResetJtis
      );
      if (!claims) {
        throw new StorageDomainError('INVALID_OR_EXPIRED_OTP', 'OTP verification failed', 400);
      }
      this.consumedResetJtis.add(claims.jti);
      userId = claims.userId;
    } else {
      throw new StorageDomainError(
        'MISSING_VERIFICATION',
        'Either a verified resetToken or 6-digit OTP code is required',
        400
      );
    }

    const { error } = await this.admin.auth.admin.updateUserById(userId, {
      password: input.newPassword,
    });
    if (error) {
      throw new StorageDomainError('PASSWORD_UPDATE_FAILED', error.message, 400);
    }
    return {
      message: 'Password updated successfully. You can now sign in with your new password.',
    };
  }

  async verifyAccessToken(accessToken: string): Promise<AuthUser | null> {
    if (!accessToken) return null;
    const { data, error } = await this.admin.auth.getUser(accessToken);
    if (error || !data.user) return null;
    return { id: data.user.id, email: data.user.email ?? '', role: 'user', status: 'active' };
  }

  async ensureUserQuota(userId: string, defaultQuotaBytes: number): Promise<{ quotaBytes: number; usedBytes: number }> {
    const { data, error } = await this.admin
      .from('user_quotas')
      .select('quota_bytes, used_bytes')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new StorageDomainError('DB_ERROR', error.message, 500);
    if (data) {
      return { quotaBytes: Number(data.quota_bytes), usedBytes: Number(data.used_bytes) };
    }
    const { data: inserted, error: insErr } = await this.admin
      .from('user_quotas')
      .upsert({ user_id: userId, quota_bytes: defaultQuotaBytes, used_bytes: 0 }, { onConflict: 'user_id' })
      .select('quota_bytes, used_bytes')
      .single();
    if (insErr || !inserted) throw new StorageDomainError('DB_ERROR', insErr?.message ?? 'Quota init failed', 500);
    return { quotaBytes: Number(inserted.quota_bytes), usedBytes: Number(inserted.used_bytes) };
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
    const { data, error } = await this.admin
      .from('storage_objects')
      .select('*')
      .eq('user_id', userId)
      .eq('sha256', sha256)
      .eq('state', 'ready')
      .maybeSingle();
    if (error) throw new StorageDomainError('DB_ERROR', error.message, 500);
    return data ? this.mapStorageObject(data) : null;
  }

  private mapRpcError(message: string): never {
    if (message.includes('QUOTA_EXCEEDED')) {
      throw new StorageDomainError('QUOTA_EXCEEDED', 'Storage quota exceeded', 413);
    }
    if (message.includes('FILE_LIMIT_EXCEEDED')) {
      throw new StorageDomainError('FILE_LIMIT_EXCEEDED', 'Account file limit reached', 422);
    }
    if (message.includes('FOLDER_NOT_FOUND')) {
      throw new StorageDomainError('FOLDER_NOT_FOUND', 'Target folder not found', 404);
    }
    if (message.includes('FILE_NOT_FOUND')) {
      throw new StorageDomainError('FILE_NOT_FOUND', 'File not found', 404);
    }
    if (message.includes('VERSION_NOT_FOUND')) {
      throw new StorageDomainError('VERSION_NOT_FOUND', 'Version not found', 404);
    }
    throw new StorageDomainError('DB_ERROR', message, 500);
  }

  async commitNewFile(input: CommitNewFileInput): Promise<CommitResult> {
    const { data, error } = await this.admin.rpc('commit_file_upload', {
      p_user_id: input.userId,
      p_folder_id: input.folderId,
      p_name: input.name,
      p_mime_type: input.mimeType,
      p_sha256: input.sha256,
      p_original_bytes: input.originalBytes,
      p_stored_bytes: input.storedBytes,
      p_codec: input.codec,
      p_format_version: input.formatVersion,
      p_object_path: input.objectPath,
      p_max_files: input.maxFilesPerAccount,
      p_default_quota: input.defaultQuotaBytes,
    });
    if (error) this.mapRpcError(error.message);

    const payload = data as {
      file_id: string;
      version_id: string;
      object_id: string;
      deduplicated: boolean;
    };
    const file = (await this.getFile(input.userId, payload.file_id))!;
    const vRes = (await this.getVersionWithObject(input.userId, payload.file_id, payload.version_id))!;
    return {
      file,
      version: vRes.version,
      object: vRes.object,
      deduplicated: Boolean(payload.deduplicated),
    };
  }

  async commitNewVersion(input: CommitNewVersionInput): Promise<CommitResult> {
    const { data, error } = await this.admin.rpc('commit_file_version', {
      p_user_id: input.userId,
      p_file_id: input.fileId,
      p_original_filename: input.originalFilename,
      p_mime_type: input.mimeType,
      p_sha256: input.sha256,
      p_original_bytes: input.originalBytes,
      p_stored_bytes: input.storedBytes,
      p_codec: input.codec,
      p_format_version: input.formatVersion,
      p_object_path: input.objectPath,
      p_default_quota: input.defaultQuotaBytes,
    });
    if (error) this.mapRpcError(error.message);

    const payload = data as {
      version_id: string;
      deduplicated: boolean;
    };
    const file = (await this.getFile(input.userId, input.fileId))!;
    const vRes = (await this.getVersionWithObject(input.userId, input.fileId, payload.version_id))!;
    return {
      file,
      version: vRes.version,
      object: vRes.object,
      deduplicated: Boolean(payload.deduplicated),
    };
  }

  async restoreVersion(
    userId: string,
    fileId: string,
    versionId: string
  ): Promise<{ file: DriveFileRecord; version: FileVersionRecord }> {
    const { data, error } = await this.admin.rpc('restore_file_version', {
      p_user_id: userId,
      p_file_id: fileId,
      p_version_id: versionId,
    });
    if (error) this.mapRpcError(error.message);

    const newVersionId = String(data);
    const file = (await this.getFile(userId, fileId))!;
    const vRes = (await this.getVersionWithObject(userId, fileId, newVersionId))!;
    return { file, version: vRes.version };
  }

  async listFolders(userId: string): Promise<FolderRecord[]> {
    const { data, error } = await this.admin
      .from('folders')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true });
    if (error) throw new StorageDomainError('DB_ERROR', error.message, 500);
    return (data ?? []).map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      parentId: r.parent_id ? String(r.parent_id) : null,
      name: String(r.name),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  async getFolder(userId: string, folderId: string): Promise<FolderRecord | null> {
    const { data, error } = await this.admin
      .from('folders')
      .select('*')
      .eq('id', folderId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new StorageDomainError('DB_ERROR', error.message, 500);
    if (!data) return null;
    return {
      id: String(data.id),
      userId: String(data.user_id),
      parentId: data.parent_id ? String(data.parent_id) : null,
      name: String(data.name),
      createdAt: String(data.created_at),
      updatedAt: String(data.updated_at),
    };
  }

  private async getFolderDepth(userId: string, parentId: string | null): Promise<number> {
    const folders = await this.listFolders(userId);
    const byId = new Map(folders.map((f) => [f.id, f]));
    let depth = 1;
    let cur = parentId;
    const seen = new Set<string>();
    while (cur !== null) {
      if (seen.has(cur)) break;
      seen.add(cur);
      const folder = byId.get(cur);
      if (!folder) throw new StorageDomainError('FOLDER_NOT_FOUND', 'Parent folder not found', 404);
      depth++;
      cur = folder.parentId;
    }
    return depth;
  }

  async createFolder(
    userId: string,
    parentId: string | null,
    name: string,
    maxDepth: number
  ): Promise<FolderRecord> {
    const depth = await this.getFolderDepth(userId, parentId);
    if (depth > maxDepth) {
      throw new StorageDomainError('FOLDER_DEPTH_EXCEEDED', `Maximum folder depth (${maxDepth}) exceeded`, 422);
    }
    const { data, error } = await this.admin
      .from('folders')
      .insert({ user_id: userId, parent_id: parentId, name })
      .select('*')
      .single();
    if (error || !data) throw new StorageDomainError('DB_ERROR', error?.message ?? 'Create folder failed', 500);
    return {
      id: String(data.id),
      userId: String(data.user_id),
      parentId: data.parent_id ? String(data.parent_id) : null,
      name: String(data.name),
      createdAt: String(data.created_at),
      updatedAt: String(data.updated_at),
    };
  }

  async updateFolder(
    userId: string,
    folderId: string,
    patch: { name?: string; parentId?: string | null },
    maxDepth: number
  ): Promise<FolderRecord> {
    const existing = await this.getFolder(userId, folderId);
    if (!existing) throw new StorageDomainError('FOLDER_NOT_FOUND', 'Folder not found', 404);

    const nextParent = patch.parentId !== undefined ? patch.parentId : existing.parentId;
    if (nextParent !== null) {
      const depth = await this.getFolderDepth(userId, nextParent);
      if (depth + 1 > maxDepth) {
        throw new StorageDomainError('FOLDER_DEPTH_EXCEEDED', `Maximum folder depth (${maxDepth}) exceeded`, 422);
      }
    }

    const { data, error } = await this.admin
      .from('folders')
      .update({
        name: patch.name ?? existing.name,
        parent_id: nextParent,
        updated_at: new Date().toISOString(),
      })
      .eq('id', folderId)
      .eq('user_id', userId)
      .select('*')
      .single();
    if (error || !data) throw new StorageDomainError('DB_ERROR', error?.message ?? 'Update folder failed', 500);
    return {
      id: String(data.id),
      userId: String(data.user_id),
      parentId: data.parent_id ? String(data.parent_id) : null,
      name: String(data.name),
      createdAt: String(data.created_at),
      updatedAt: String(data.updated_at),
    };
  }

  async deleteFoldersAndFiles(
    userId: string,
    folderIds: string[],
    fileIds: string[]
  ): Promise<{ removedObjectPaths: string[]; deletedFiles: number; deletedFolders: number }> {
    const { data, error } = await this.admin.rpc('delete_subtree_and_prune', {
      p_user_id: userId,
      p_folder_ids: folderIds,
      p_file_ids: fileIds,
    });
    if (error) this.mapRpcError(error.message);
    const removedObjectPaths = Array.isArray(data) ? data.map(String) : [];
    return {
      removedObjectPaths,
      deletedFiles: fileIds.length,
      deletedFolders: folderIds.length,
    };
  }

  async listFiles(userId: string): Promise<DriveFileRecord[]> {
    const [folders, filesRes] = await Promise.all([
      this.listFolders(userId),
      this.admin
        .from('files')
        .select(
          `id, user_id, folder_id, name, current_version_id, created_at, updated_at,
           current_version:file_versions!files_current_version_fk(
             version_number, mime_type,
             storage_object:storage_objects(original_bytes, stored_bytes, codec, sha256)
           )`
        )
        .eq('user_id', userId),
    ]);
    if (filesRes.error) throw new StorageDomainError('DB_ERROR', filesRes.error.message, 500);
    const folderPathMap = buildFolderPathMapDfs(folders);

    return (filesRes.data ?? []).map((row: Record<string, unknown>) => {
      const cv = row.current_version as Record<string, unknown>;
      const so = cv.storage_object as Record<string, unknown>;
      const orig = Number(so.original_bytes);
      const stored = Number(so.stored_bytes);
      const folderId = row.folder_id ? String(row.folder_id) : null;
      return {
        id: String(row.id),
        userId: String(row.user_id),
        folderId,
        folderPath: folderId ? (folderPathMap.get(folderId) ?? '/') : '/',
        name: String(row.name),
        currentVersionId: String(row.current_version_id),
        versionNumber: Number(cv.version_number),
        originalBytes: orig,
        storedBytes: stored,
        codec: String(so.codec) as CodecName,
        savingsPercent: calcSavingsPercent(orig, stored),
        sha256: String(so.sha256),
        mimeType: String(cv.mime_type),
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
      };
    });
  }

  async getFile(userId: string, fileId: string): Promise<DriveFileRecord | null> {
    const files = await this.listFiles(userId);
    return files.find((f) => f.id === fileId) ?? null;
  }

  async updateFile(
    userId: string,
    fileId: string,
    patch: { name?: string; folderId?: string | null }
  ): Promise<DriveFileRecord> {
    const existing = await this.getFile(userId, fileId);
    if (!existing) throw new StorageDomainError('FILE_NOT_FOUND', 'File not found', 404);
    const nextFolderId = patch.folderId !== undefined ? patch.folderId : existing.folderId;
    if (nextFolderId !== null) {
      const folder = await this.getFolder(userId, nextFolderId);
      if (!folder) throw new StorageDomainError('FOLDER_NOT_FOUND', 'Target folder not found', 404);
    }

    const { error } = await this.admin
      .from('files')
      .update({
        name: patch.name ?? existing.name,
        folder_id: nextFolderId,
        updated_at: new Date().toISOString(),
      })
      .eq('id', fileId)
      .eq('user_id', userId);
    if (error) throw new StorageDomainError('DB_ERROR', error.message, 500);
    return (await this.getFile(userId, fileId))!;
  }

  async deleteFile(userId: string, fileId: string): Promise<{ removedObjectPaths: string[] }> {
    const existing = await this.getFile(userId, fileId);
    if (!existing) throw new StorageDomainError('FILE_NOT_FOUND', 'File not found', 404);
    const res = await this.deleteFoldersAndFiles(userId, [], [fileId]);
    return { removedObjectPaths: res.removedObjectPaths };
  }

  async listVersions(userId: string, fileId: string): Promise<FileVersionRecord[]> {
    const file = await this.getFile(userId, fileId);
    if (!file) throw new StorageDomainError('FILE_NOT_FOUND', 'File not found', 404);

    const { data, error } = await this.admin
      .from('file_versions')
      .select('*, storage_object:storage_objects(original_bytes, stored_bytes, codec, sha256)')
      .eq('file_id', fileId)
      .eq('user_id', userId)
      .order('version_number', { ascending: false });
    if (error) throw new StorageDomainError('DB_ERROR', error.message, 500);

    return (data ?? []).map((r: Record<string, unknown>) => {
      const so = r.storage_object as Record<string, unknown>;
      return {
        id: String(r.id),
        fileId: String(r.file_id),
        userId: String(r.user_id),
        objectId: String(r.object_id),
        versionNumber: Number(r.version_number),
        originalFilename: String(r.original_filename),
        mimeType: String(r.mime_type),
        originalBytes: Number(so.original_bytes),
        storedBytes: Number(so.stored_bytes),
        codec: String(so.codec) as CodecName,
        sha256: String(so.sha256),
        createdAt: String(r.created_at),
      };
    });
  }

  async getVersionWithObject(
    userId: string,
    fileId: string,
    versionId: string
  ): Promise<{ version: FileVersionRecord; object: StorageObjectRecord } | null> {
    const { data, error } = await this.admin
      .from('file_versions')
      .select('*, storage_object:storage_objects(*)')
      .eq('id', versionId)
      .eq('file_id', fileId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new StorageDomainError('DB_ERROR', error.message, 500);
    if (!data) return null;
    const so = data.storage_object as Record<string, unknown>;
    const object = this.mapStorageObject(so);
    const version: FileVersionRecord = {
      id: String(data.id),
      fileId: String(data.file_id),
      userId: String(data.user_id),
      objectId: object.id,
      versionNumber: Number(data.version_number),
      originalFilename: String(data.original_filename),
      mimeType: String(data.mime_type),
      originalBytes: object.originalBytes,
      storedBytes: object.storedBytes,
      codec: object.codec,
      sha256: object.sha256,
      createdAt: String(data.created_at),
    };
    return { version, object };
  }

  async getCurrentVersionWithObject(
    userId: string,
    fileId: string
  ): Promise<{ file: DriveFileRecord; version: FileVersionRecord; object: StorageObjectRecord } | null> {
    const file = await this.getFile(userId, fileId);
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
    const { data, error } = await this.admin
      .from('benchmarks')
      .insert({
        user_id: input.userId,
        file_id: input.fileId ?? null,
        version_id: input.versionId ?? null,
        algorithm: input.algorithm,
        input_size: input.inputSize,
        output_bytes: input.outputBytes,
        duration_ms: input.durationMs,
        status: input.status,
        error_message: input.errorMessage ?? null,
      })
      .select('*')
      .single();
    if (error || !data) throw new StorageDomainError('DB_ERROR', error?.message ?? 'Record benchmark failed', 500);
    return {
      id: String(data.id),
      userId: String(data.user_id),
      fileId: data.file_id ? String(data.file_id) : null,
      versionId: data.version_id ? String(data.version_id) : null,
      algorithm: String(data.algorithm),
      inputSize: Number(data.input_size),
      outputBytes: Number(data.output_bytes),
      durationMs: Number(data.duration_ms),
      status: String(data.status) as 'SUCCESS' | 'FAILED',
      errorMessage: data.error_message ? String(data.error_message) : null,
      createdAt: String(data.created_at),
    };
  }

  async getAnalytics(userId: string, defaultQuotaBytes: number): Promise<AnalyticsSummary> {
    const [quota, filesRes, versionsRes, objectsRes, benchRes] = await Promise.all([
      this.ensureUserQuota(userId, defaultQuotaBytes),
      this.admin.from('files').select('id', { count: 'exact', head: true }).eq('user_id', userId),
      this.admin
        .from('file_versions')
        .select('id, storage_object:storage_objects(original_bytes)')
        .eq('user_id', userId),
      this.admin
        .from('storage_objects')
        .select('codec, original_bytes, stored_bytes')
        .eq('user_id', userId)
        .eq('state', 'ready'),
      this.admin
        .from('benchmarks')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(50),
    ]);

    let logicalBytes = 0;
    for (const v of versionsRes.data ?? []) {
      const so = (v as Record<string, unknown>).storage_object as { original_bytes: number } | null;
      logicalBytes += Number(so?.original_bytes ?? 0);
    }

    const codecDistribution: AnalyticsSummary['codecDistribution'] = {
      HUFFMAN: { count: 0, originalBytes: 0, storedBytes: 0 },
      LZW: { count: 0, originalBytes: 0, storedBytes: 0 },
      RLE: { count: 0, originalBytes: 0, storedBytes: 0 },
      STORE: { count: 0, originalBytes: 0, storedBytes: 0 },
    };

    let uniqueOriginalBytes = 0;
    let physicalStoredBytes = 0;
    for (const o of objectsRes.data ?? []) {
      const orig = Number(o.original_bytes);
      const stored = Number(o.stored_bytes);
      const codec = String(o.codec) as CodecName;
      uniqueOriginalBytes += orig;
      physicalStoredBytes += stored;
      if (codecDistribution[codec]) {
        codecDistribution[codec].count++;
        codecDistribution[codec].originalBytes += orig;
        codecDistribution[codec].storedBytes += stored;
      }
    }

    const dedupSavingsBytes = Math.max(0, logicalBytes - uniqueOriginalBytes);
    const compressionSavingsBytes = Math.max(0, uniqueOriginalBytes - physicalStoredBytes);
    const totalSavingsBytes = Math.max(0, logicalBytes - physicalStoredBytes);
    const totalSavingsPercent =
      logicalBytes === 0 ? 0 : Math.round(((100 * totalSavingsBytes) / logicalBytes) * 100) / 100;

    return {
      logicalBytes,
      uniqueOriginalBytes,
      physicalStoredBytes,
      dedupSavingsBytes,
      compressionSavingsBytes,
      totalSavingsBytes,
      totalSavingsPercent,
      quotaBytes: quota.quotaBytes,
      currentFileCount: filesRes.count ?? 0,
      totalVersionCount: (versionsRes.data ?? []).length,
      uniqueObjectCount: (objectsRes.data ?? []).length,
      codecDistribution,
      recentBenchmarks: (benchRes.data ?? []).map((b: Record<string, unknown>) => ({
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
      })),
    };
  }

  async putBlob(objectPath: string, data: Buffer): Promise<void> {
    const { error } = await this.admin.storage.from(this.bucketName).upload(objectPath, data, {
      contentType: 'application/octet-stream',
      upsert: false,
    });
    if (error) {
      throw new StorageDomainError('STORAGE_UPLOAD_FAILED', error.message, 500);
    }
  }

  async getBlob(objectPath: string): Promise<Buffer> {
    const { data, error } = await this.admin.storage.from(this.bucketName).download(objectPath);
    if (error || !data) {
      throw new StorageDomainError('STORAGE_DOWNLOAD_FAILED', error?.message ?? 'Blob missing', 500);
    }
    const ab = await data.arrayBuffer();
    return Buffer.from(ab);
  }

  async deleteBlob(objectPath: string): Promise<void> {
    await this.admin.storage.from(this.bucketName).remove([objectPath]);
  }

  async getUserAccountMeta(
    userId: string,
    email: string,
    defaultQuotaBytes: number,
    adminEmails: readonly string[]
  ): Promise<{ role: UserRole; status: UserStatus; quotaBytes: number; usedBytes: number }> {
    const quota = await this.ensureUserQuota(userId, defaultQuotaBytes);
    const isBootstrapAdmin = adminEmails.includes(email.trim().toLowerCase());

    const { data, error } = await this.admin
      .from('user_quotas')
      .select('role, status')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      // Graceful fallback if migration 002 has not yet added role/status columns
      return {
        role: isBootstrapAdmin ? 'admin' : 'user',
        status: 'active',
        quotaBytes: quota.quotaBytes,
        usedBytes: quota.usedBytes,
      };
    }

    const dbRole = (data?.role as UserRole | undefined) ?? 'user';
    const dbStatus = (data?.status as UserStatus | undefined) ?? 'active';
    return {
      role: isBootstrapAdmin ? 'admin' : dbRole,
      status: dbStatus,
      quotaBytes: quota.quotaBytes,
      usedBytes: quota.usedBytes,
    };
  }

  private async listAllAuthUsers() {
    const users: Array<{
      id: string;
      email: string;
      createdAt: string;
      lastSignInAt: string | null;
    }> = [];
    let page = 1;
    const perPage = 200;
    while (page <= 10) {
      const { data, error } = await this.admin.auth.admin.listUsers({ page, perPage });
      if (error) throw new StorageDomainError('AUTH_LIST_FAILED', error.message, 500);
      for (const u of data.users) {
        users.push({
          id: u.id,
          email: u.email ?? '',
          createdAt: u.created_at,
          lastSignInAt: u.last_sign_in_at ?? null,
        });
      }
      if (data.users.length < perPage) break;
      page++;
    }
    return users;
  }

  async listAdminUsers(
    defaultQuotaBytes: number,
    adminEmails: readonly string[]
  ): Promise<AdminUserSummary[]> {
    const [authUsers, quotasRes, filesRes, foldersRes, versionsRes, objectsRes] = await Promise.all([
      this.listAllAuthUsers(),
      this.admin.from('user_quotas').select('*'),
      this.admin.from('files').select('user_id'),
      this.admin.from('folders').select('user_id'),
      this.admin
        .from('file_versions')
        .select('user_id, storage_object:storage_objects(original_bytes)'),
      this.admin
        .from('storage_objects')
        .select('user_id, original_bytes, stored_bytes')
        .eq('state', 'ready'),
    ]);

    const quotaMap = new Map<string, Record<string, unknown>>();
    for (const q of quotasRes.data ?? []) {
      quotaMap.set(String(q.user_id), q as Record<string, unknown>);
    }

    const fileCountMap = new Map<string, number>();
    for (const f of filesRes.data ?? []) {
      const uid = String(f.user_id);
      fileCountMap.set(uid, (fileCountMap.get(uid) ?? 0) + 1);
    }

    const folderCountMap = new Map<string, number>();
    for (const fl of foldersRes.data ?? []) {
      const uid = String(fl.user_id);
      folderCountMap.set(uid, (folderCountMap.get(uid) ?? 0) + 1);
    }

    const versionAggMap = new Map<string, { count: number; logicalBytes: number }>();
    for (const v of versionsRes.data ?? []) {
      const uid = String(v.user_id);
      const so = (v as Record<string, unknown>).storage_object as { original_bytes: number } | null;
      const cur = versionAggMap.get(uid) ?? { count: 0, logicalBytes: 0 };
      cur.count++;
      cur.logicalBytes += Number(so?.original_bytes ?? 0);
      versionAggMap.set(uid, cur);
    }

    const objAggMap = new Map<string, { count: number; uniqueOrig: number; physicalBytes: number }>();
    for (const o of objectsRes.data ?? []) {
      const uid = String(o.user_id);
      const cur = objAggMap.get(uid) ?? { count: 0, uniqueOrig: 0, physicalBytes: 0 };
      cur.count++;
      cur.uniqueOrig += Number(o.original_bytes ?? 0);
      cur.physicalBytes += Number(o.stored_bytes ?? 0);
      objAggMap.set(uid, cur);
    }

    return authUsers.map((u) => {
      const q = quotaMap.get(u.id);
      const isBootstrapAdmin = adminEmails.includes(u.email.trim().toLowerCase());
      const role: UserRole = isBootstrapAdmin
        ? 'admin'
        : ((q?.role as UserRole | undefined) ?? 'user');
      const status: UserStatus = (q?.status as UserStatus | undefined) ?? 'active';
      const quotaBytes = q ? Number(q.quota_bytes) : defaultQuotaBytes;
      const usedBytes = q ? Number(q.used_bytes) : 0;
      const vAgg = versionAggMap.get(u.id) ?? { count: 0, logicalBytes: 0 };
      const oAgg = objAggMap.get(u.id) ?? { count: 0, uniqueOrig: 0, physicalBytes: 0 };

      return {
        id: u.id,
        email: u.email,
        role,
        status,
        createdAt: u.createdAt,
        lastSignInAt: u.lastSignInAt,
        quotaBytes,
        usedBytes,
        logicalBytes: vAgg.logicalBytes,
        uniqueOriginalBytes: oAgg.uniqueOrig,
        physicalStoredBytes: oAgg.physicalBytes,
        savingsPercent: calcSavingsPercent(vAgg.logicalBytes, oAgg.physicalBytes),
        fileCount: fileCountMap.get(u.id) ?? 0,
        versionCount: vAgg.count,
        folderCount: folderCountMap.get(u.id) ?? 0,
        uniqueObjectCount: oAgg.count,
      };
    });
  }

  async adminCreateUser(input: {
    email: string;
    password: string;
    role: UserRole;
    quotaBytes: number;
  }): Promise<AdminUserSummary> {
    const cleanEmail = input.email.trim().toLowerCase();
    const { data, error } = await this.admin.auth.admin.createUser({
      email: cleanEmail,
      password: input.password,
      email_confirm: true,
    });
    if (error || !data.user) {
      throw new StorageDomainError('USER_CREATE_FAILED', error?.message ?? 'User creation failed', 400);
    }

    await this.admin.from('user_quotas').upsert(
      {
        user_id: data.user.id,
        quota_bytes: input.quotaBytes,
        used_bytes: 0,
        role: input.role,
        status: 'active',
      },
      { onConflict: 'user_id' }
    );

    return {
      id: data.user.id,
      email: data.user.email ?? cleanEmail,
      role: input.role,
      status: 'active',
      createdAt: data.user.created_at,
      lastSignInAt: null,
      quotaBytes: input.quotaBytes,
      usedBytes: 0,
      logicalBytes: 0,
      uniqueOriginalBytes: 0,
      physicalStoredBytes: 0,
      savingsPercent: 0,
      fileCount: 0,
      versionCount: 0,
      folderCount: 0,
      uniqueObjectCount: 0,
    };
  }

  async adminUpdateUser(
    targetUserId: string,
    patch: { role?: UserRole; status?: UserStatus; quotaBytes?: number },
    defaultQuotaBytes: number,
    adminEmails: readonly string[]
  ): Promise<AdminUserSummary> {
    await this.ensureUserQuota(targetUserId, defaultQuotaBytes);
    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.role !== undefined) updates.role = patch.role;
    if (patch.status !== undefined) updates.status = patch.status;
    if (patch.quotaBytes !== undefined) {
      if (patch.quotaBytes < 0 || !Number.isFinite(patch.quotaBytes)) {
        throw new StorageDomainError('INVALID_QUOTA', 'Quota must be non-negative', 400);
      }
      updates.quota_bytes = Math.floor(patch.quotaBytes);
    }

    const { error } = await this.admin
      .from('user_quotas')
      .update(updates)
      .eq('user_id', targetUserId);
    if (error) {
      throw new StorageDomainError('DB_ERROR', error.message, 500);
    }

    const users = await this.listAdminUsers(defaultQuotaBytes, adminEmails);
    const updated = users.find((u) => u.id === targetUserId);
    if (!updated) {
      throw new StorageDomainError('USER_NOT_FOUND', 'User not found', 404);
    }
    return updated;
  }

  async adminReconcileUserStorage(
    targetUserId: string,
    defaultQuotaBytes: number,
    adminEmails: readonly string[]
  ): Promise<{ user: AdminUserSummary; prunedObjects: number; removedPaths: string[] }> {
    const [objsRes, versRes] = await Promise.all([
      this.admin
        .from('storage_objects')
        .select('id, object_path, stored_bytes, state')
        .eq('user_id', targetUserId),
      this.admin.from('file_versions').select('object_id').eq('user_id', targetUserId),
    ]);
    if (objsRes.error) throw new StorageDomainError('DB_ERROR', objsRes.error.message, 500);
    if (versRes.error) throw new StorageDomainError('DB_ERROR', versRes.error.message, 500);

    const referencedIds = new Set((versRes.data ?? []).map((v) => String(v.object_id)));
    const orphanIds: string[] = [];
    const removedPaths: string[] = [];
    let actualUsed = 0;

    for (const o of objsRes.data ?? []) {
      const id = String(o.id);
      if (o.state !== 'ready' || !referencedIds.has(id)) {
        orphanIds.push(id);
        removedPaths.push(String(o.object_path));
      } else {
        actualUsed += Number(o.stored_bytes ?? 0);
      }
    }

    if (orphanIds.length > 0) {
      await this.admin.from('storage_objects').delete().in('id', orphanIds);
    }
    await this.admin
      .from('user_quotas')
      .update({ used_bytes: actualUsed, updated_at: new Date().toISOString() })
      .eq('user_id', targetUserId);

    const users = await this.listAdminUsers(defaultQuotaBytes, adminEmails);
    const user = users.find((u) => u.id === targetUserId);
    if (!user) throw new StorageDomainError('USER_NOT_FOUND', 'User not found', 404);
    return { user, prunedObjects: orphanIds.length, removedPaths };
  }

  async adminDeleteUser(targetUserId: string): Promise<{ removedObjectPaths: string[] }> {
    const { data: objs } = await this.admin
      .from('storage_objects')
      .select('object_path')
      .eq('user_id', targetUserId);
    const removedObjectPaths = (objs ?? []).map((o) => String(o.object_path));

    await this.admin.from('files').delete().eq('user_id', targetUserId);
    await this.admin.from('folders').delete().eq('user_id', targetUserId);
    await this.admin.from('storage_objects').delete().eq('user_id', targetUserId);
    await this.admin.from('benchmarks').delete().eq('user_id', targetUserId);
    await this.admin.from('user_quotas').delete().eq('user_id', targetUserId);

    const { error } = await this.admin.auth.admin.deleteUser(targetUserId);
    if (error) {
      throw new StorageDomainError('USER_DELETE_FAILED', error.message, 500);
    }
    return { removedObjectPaths };
  }

  async getAdminOverview(
    defaultQuotaBytes: number,
    adminEmails: readonly string[],
    runtimeInfo: AdminPlatformOverview['runtimeInfo']
  ): Promise<AdminPlatformOverview> {
    const [users, objectsRes, benchRes] = await Promise.all([
      this.listAdminUsers(defaultQuotaBytes, adminEmails),
      this.admin.from('storage_objects').select('codec, original_bytes, stored_bytes').eq('state', 'ready'),
      this.admin.from('benchmarks').select('*').order('created_at', { ascending: false }).limit(60),
    ]);

    const codecDistribution: AdminPlatformOverview['codecDistribution'] = {
      HUFFMAN: { count: 0, originalBytes: 0, storedBytes: 0 },
      LZW: { count: 0, originalBytes: 0, storedBytes: 0 },
      RLE: { count: 0, originalBytes: 0, storedBytes: 0 },
      STORE: { count: 0, originalBytes: 0, storedBytes: 0 },
    };

    for (const o of objectsRes.data ?? []) {
      const codec = String(o.codec) as CodecName;
      if (codecDistribution[codec]) {
        codecDistribution[codec].count++;
        codecDistribution[codec].originalBytes += Number(o.original_bytes ?? 0);
        codecDistribution[codec].storedBytes += Number(o.stored_bytes ?? 0);
      }
    }

    const recentBenchmarks: BenchmarkRecord[] = (benchRes.data ?? []).map((b: Record<string, unknown>) => ({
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

    const cutoff24h = Date.now() - 24 * 60 * 60 * 1000;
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
    const { data, error } = await this.admin
      .from('admin_audit_logs')
      .insert({
        admin_user_id: input.adminUserId,
        admin_email: input.adminEmail,
        action: input.action,
        target_user_id: input.targetUserId ?? null,
        target_email: input.targetEmail ?? null,
        details: input.details ?? null,
      })
      .select('*')
      .single();

    if (error || !data) {
      return {
        id: 'audit-unavailable',
        adminUserId: input.adminUserId,
        adminEmail: input.adminEmail,
        action: input.action,
        targetUserId: input.targetUserId ?? null,
        targetEmail: input.targetEmail ?? null,
        details: input.details ?? null,
        createdAt: new Date().toISOString(),
      };
    }

    return {
      id: String(data.id),
      adminUserId: String(data.admin_user_id),
      adminEmail: String(data.admin_email),
      action: String(data.action),
      targetUserId: data.target_user_id ? String(data.target_user_id) : null,
      targetEmail: data.target_email ? String(data.target_email) : null,
      details: data.details ? String(data.details) : null,
      createdAt: String(data.created_at),
    };
  }

  async listAdminAuditLogs(limit = 50): Promise<AdminAuditLogRecord[]> {
    const { data, error } = await this.admin
      .from('admin_audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) return [];
    return (data ?? []).map((r: Record<string, unknown>) => ({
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
