import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AnalyticsSummary,
  BenchmarkRecord,
  CodecName,
  DriveFileRecord,
  FileVersionRecord,
  FolderRecord,
} from '../../../shared/src/types.js';
import { buildFolderPathMapDfs } from '../algorithms/dfs.js';
import {
  type AuthService,
  type AuthUser,
  type CommitNewFileInput,
  type CommitNewVersionInput,
  type CommitResult,
  StorageDomainError,
  type StorageObjectRecord,
  type VaultRepository,
} from './types.js';

function calcSavingsPercent(originalBytes: number, storedBytes: number): number {
  if (originalBytes <= 0) return 0;
  return Math.round(((100 * (originalBytes - storedBytes)) / originalBytes) * 100) / 100;
}

export class SupabaseStore implements VaultRepository, AuthService {
  private readonly admin: SupabaseClient;
  private readonly publicClient: SupabaseClient;

  constructor(
    supabaseUrl: string,
    supabaseAnonKey: string,
    supabaseServiceRoleKey: string,
    private readonly bucketName: string
  ) {
    this.admin = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    this.publicClient = createClient(supabaseUrl, supabaseAnonKey || supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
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
      user: { id: data.user.id, email: data.user.email ?? email },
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
      user: { id: data.user.id, email: data.user.email ?? email },
      accessToken: data.session.access_token,
    };
  }

  async logout(_accessToken: string): Promise<void> {
    // Client clears session; server remains stateless for Supabase JWTs
  }

  async requestPasswordReset(email: string): Promise<{ message: string }> {
    const { error } = await this.publicClient.auth.resetPasswordForEmail(email);
    if (error) {
      throw new StorageDomainError('RESET_FAILED', error.message, 400);
    }
    return { message: 'Password reset instructions sent if the account exists.' };
  }

  async verifyAccessToken(accessToken: string): Promise<AuthUser | null> {
    if (!accessToken) return null;
    const { data, error } = await this.admin.auth.getUser(accessToken);
    if (error || !data.user) return null;
    return { id: data.user.id, email: data.user.email ?? '' };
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
}
