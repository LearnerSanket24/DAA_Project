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

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  status: UserStatus;
}

export interface StorageObjectRecord {
  id: string;
  userId: string;
  sha256: string;
  originalBytes: number;
  storedBytes: number;
  codec: CodecName;
  formatVersion: number;
  objectPath: string;
  state: 'staging' | 'ready' | 'cleanup';
  createdAt: string;
}

export interface CommitNewFileInput {
  userId: string;
  folderId: string | null;
  name: string;
  mimeType: string;
  sha256: string;
  originalBytes: number;
  storedBytes: number;
  codec: CodecName;
  formatVersion: number;
  objectPath: string;
  maxFilesPerAccount: number;
  defaultQuotaBytes: number;
}

export interface CommitNewVersionInput {
  userId: string;
  fileId: string;
  originalFilename: string;
  mimeType: string;
  sha256: string;
  originalBytes: number;
  storedBytes: number;
  codec: CodecName;
  formatVersion: number;
  objectPath: string;
  defaultQuotaBytes: number;
}

export interface CommitResult {
  file: DriveFileRecord;
  version: FileVersionRecord;
  object: StorageObjectRecord;
  deduplicated: boolean;
}

export class StorageDomainError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
  }
}

export interface PasswordResetRequestResult {
  message: string;
  expiresInSeconds: number;
  deliveryMode: 'email' | 'supabase' | 'dev_preview';
  devOtp?: string;
}

export interface VerifyResetOtpResult {
  verified: boolean;
  resetToken: string;
  expiresInSeconds: number;
}

export interface AuthService {
  register(email: string, password: string): Promise<{ user: AuthUser; accessToken: string }>;
  login(email: string, password: string): Promise<{ user: AuthUser; accessToken: string }>;
  logout(accessToken: string): Promise<void>;
  requestPasswordReset(
    email: string,
    options?: { redirectTo?: string }
  ): Promise<PasswordResetRequestResult>;
  verifyPasswordResetOtp(email: string, otp: string): Promise<VerifyResetOtpResult>;
  confirmPasswordReset(input: {
    email: string;
    newPassword: string;
    resetToken?: string;
    otp?: string;
  }): Promise<{ message: string }>;
  verifyAccessToken(accessToken: string): Promise<AuthUser | null>;
}

export interface VaultRepository {
  ensureUserQuota(userId: string, defaultQuotaBytes: number): Promise<{ quotaBytes: number; usedBytes: number }>;
  getReadyObjectByHash(userId: string, sha256: string): Promise<StorageObjectRecord | null>;

  commitNewFile(input: CommitNewFileInput): Promise<CommitResult>;
  commitNewVersion(input: CommitNewVersionInput): Promise<CommitResult>;
  restoreVersion(userId: string, fileId: string, versionId: string): Promise<{
    file: DriveFileRecord;
    version: FileVersionRecord;
  }>;

  listFolders(userId: string): Promise<FolderRecord[]>;
  getFolder(userId: string, folderId: string): Promise<FolderRecord | null>;
  createFolder(userId: string, parentId: string | null, name: string, maxDepth: number): Promise<FolderRecord>;
  updateFolder(
    userId: string,
    folderId: string,
    patch: { name?: string; parentId?: string | null },
    maxDepth: number
  ): Promise<FolderRecord>;
  deleteFoldersAndFiles(
    userId: string,
    folderIds: string[],
    fileIds: string[]
  ): Promise<{ removedObjectPaths: string[]; deletedFiles: number; deletedFolders: number }>;

  listFiles(userId: string): Promise<DriveFileRecord[]>;
  getFile(userId: string, fileId: string): Promise<DriveFileRecord | null>;
  updateFile(
    userId: string,
    fileId: string,
    patch: { name?: string; folderId?: string | null }
  ): Promise<DriveFileRecord>;
  deleteFile(userId: string, fileId: string): Promise<{ removedObjectPaths: string[] }>;

  listVersions(userId: string, fileId: string): Promise<FileVersionRecord[]>;
  getVersionWithObject(
    userId: string,
    fileId: string,
    versionId: string
  ): Promise<{ version: FileVersionRecord; object: StorageObjectRecord } | null>;
  getCurrentVersionWithObject(
    userId: string,
    fileId: string
  ): Promise<{ file: DriveFileRecord; version: FileVersionRecord; object: StorageObjectRecord } | null>;

  recordBenchmark(input: {
    userId: string;
    fileId?: string | null;
    versionId?: string | null;
    algorithm: string;
    inputSize: number;
    outputBytes: number;
    durationMs: number;
    status: 'SUCCESS' | 'FAILED';
    errorMessage?: string | null;
  }): Promise<BenchmarkRecord>;

  getAnalytics(userId: string, defaultQuotaBytes: number): Promise<AnalyticsSummary>;

  putBlob(objectPath: string, data: Buffer): Promise<void>;
  getBlob(objectPath: string): Promise<Buffer>;
  deleteBlob(objectPath: string): Promise<void>;

  // Admin Platform Management (metadata & aggregated usage only — never raw file contents)
  getUserAccountMeta(
    userId: string,
    email: string,
    defaultQuotaBytes: number,
    adminEmails: readonly string[]
  ): Promise<{ role: UserRole; status: UserStatus; quotaBytes: number; usedBytes: number }>;
  listAdminUsers(
    defaultQuotaBytes: number,
    adminEmails: readonly string[]
  ): Promise<AdminUserSummary[]>;
  adminCreateUser(input: {
    email: string;
    password: string;
    role: UserRole;
    quotaBytes: number;
  }): Promise<AdminUserSummary>;
  adminUpdateUser(
    targetUserId: string,
    patch: { role?: UserRole; status?: UserStatus; quotaBytes?: number },
    defaultQuotaBytes: number,
    adminEmails: readonly string[]
  ): Promise<AdminUserSummary>;
  adminReconcileUserStorage(
    targetUserId: string,
    defaultQuotaBytes: number,
    adminEmails: readonly string[]
  ): Promise<{ user: AdminUserSummary; prunedObjects: number; removedPaths: string[] }>;
  adminDeleteUser(targetUserId: string): Promise<{ removedObjectPaths: string[] }>;
  getAdminOverview(
    defaultQuotaBytes: number,
    adminEmails: readonly string[],
    runtimeInfo: AdminPlatformOverview['runtimeInfo']
  ): Promise<AdminPlatformOverview>;
  recordAdminAudit(input: {
    adminUserId: string;
    adminEmail: string;
    action: string;
    targetUserId?: string | null;
    targetEmail?: string | null;
    details?: string | null;
  }): Promise<AdminAuditLogRecord>;
  listAdminAuditLogs(limit?: number): Promise<AdminAuditLogRecord[]>;
}
