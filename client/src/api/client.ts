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
  LcsDiffResult,
  UserRole,
  UserStatus,
} from '../../../shared/src/types.js';

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '').replace(/\/+$/, '');

export class ApiClientError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number
  ) {
    super(message);
  }
}

export interface AuthSession {
  user: { id: string; email: string };
  accessToken: string;
}

export interface UploadResultItem {
  file: DriveFileRecord;
  version: FileVersionRecord;
  deduplicated: boolean;
}

export interface LabAnalysisResult {
  sizeBytes: number;
  distinctSymbols: number;
  shannonEntropy: number;
  repeatRuns: number;
  durationMs: number;
  topFrequencies: Array<{ byte: number; count: number }>;
}

export interface LabBenchmarkResult {
  originalBytes: number;
  winner: CodecName;
  results: Array<{
    codec: CodecName;
    originalBytes: number;
    storedBytes: number;
    savingsPercent: number;
    durationMs: number;
    roundTripValid: boolean;
  }>;
}

async function parseErrorResponse(res: Response): Promise<ApiClientError> {
  try {
    const body = (await res.json()) as { error?: { code?: string; message?: string } };
    return new ApiClientError(
      body.error?.code ?? 'API_ERROR',
      body.error?.message ?? `Request failed (${res.status})`,
      res.status
    );
  } catch {
    return new ApiClientError('API_ERROR', `Request failed (${res.status})`, res.status);
  }
}

export function createApiClient(getToken: () => string | null, onUnauthorized: () => void) {
  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    const token = getToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
    if (res.status === 401) {
      onUnauthorized();
    }
    if (!res.ok) {
      throw await parseErrorResponse(res);
    }
    return (await res.json()) as T;
  }

  async function downloadBinary(path: string, init: RequestInit = {}): Promise<{
    blob: Blob;
    filename: string;
    headers: Headers;
  }> {
    const headers = new Headers(init.headers);
    const token = getToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
    if (res.status === 401) {
      onUnauthorized();
    }
    if (!res.ok) {
      throw await parseErrorResponse(res);
    }
    const customFilename = res.headers.get('X-SmartVault-Filename');
    const disp = res.headers.get('Content-Disposition') ?? '';
    const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(disp);
    const asciiMatch = /filename="([^"]+)"/i.exec(disp);
    const filename = customFilename
      ? decodeURIComponent(customFilename)
      : utf8Match
        ? decodeURIComponent(utf8Match[1])
        : asciiMatch
          ? asciiMatch[1]
          : 'download.bin';
    const blob = await res.blob();
    return { blob, filename, headers: res.headers };
  }

  return {
    health: () => request<{ status: string; storageMode: string }>('/api/health'),

    register: (email: string, password: string) =>
      request<AuthSession>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      }),

    login: (email: string, password: string) =>
      request<AuthSession>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      }),

    logout: () => request<{ status: string }>('/api/auth/logout', { method: 'POST' }),

    resetPassword: (email: string) =>
      request<{
        message: string;
        expiresInSeconds: number;
        deliveryMode: 'email' | 'supabase' | 'dev_preview';
        devOtp?: string;
      }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),

    forgotPassword: (email: string) =>
      request<{
        message: string;
        expiresInSeconds: number;
        deliveryMode: 'email' | 'supabase' | 'dev_preview';
        devOtp?: string;
      }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),

    verifyResetOtp: (email: string, otp: string) =>
      request<{ verified: boolean; resetToken: string; expiresInSeconds: number }>(
        '/api/auth/verify-reset-otp',
        {
          method: 'POST',
          body: JSON.stringify({ email, otp }),
        }
      ),

    confirmPasswordReset: (input: {
      email: string;
      newPassword: string;
      resetToken?: string;
      otp?: string;
    }) =>
      request<{ message: string }>('/api/auth/confirm-password-reset', {
        method: 'POST',
        body: JSON.stringify(input),
      }),

    me: () =>
      request<{
        user: { id: string; email: string; role: UserRole; status: UserStatus };
        quotaBytes: number;
        usedBytes: number;
        storageMode: string;
      }>('/api/auth/me'),

    verifyToken: async (accessToken: string) => {
      const res = await fetch(`${API_BASE}/api/auth/me`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) {
        throw await parseErrorResponse(res);
      }
      return (await res.json()) as {
        user: { id: string; email: string; role: UserRole; status: UserStatus };
      };
    },

    listFiles: () => request<{ files: DriveFileRecord[] }>('/api/files'),

    uploadFilesWithProgress: (
      files: File[],
      folderId: string | null,
      onProgress: (percent: number) => void
    ): Promise<{
      results: UploadResultItem[];
      errors: Array<{ filename: string; code: string; message: string }>;
    }> =>
      new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `${API_BASE}/api/files/upload`);
        const token = getToken();
        if (token) {
          xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        }
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) {
            onProgress(Math.round((e.loaded / e.total) * 100));
          }
        };
        xhr.onload = () => {
          if (xhr.status === 401) {
            onUnauthorized();
          }
          try {
            const parsed = JSON.parse(xhr.responseText);
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve(parsed);
            } else {
              reject(
                new ApiClientError(
                  parsed?.error?.code ?? parsed?.errors?.[0]?.code ?? 'UPLOAD_FAILED',
                  parsed?.error?.message ??
                    parsed?.errors?.[0]?.message ??
                    `Upload failed (${xhr.status})`,
                  xhr.status
                )
              );
            }
          } catch {
            reject(new ApiClientError('UPLOAD_FAILED', `Upload failed (${xhr.status})`, xhr.status));
          }
        };
        xhr.onerror = () => {
          reject(new ApiClientError('NETWORK_ERROR', 'Network error while uploading', 0));
        };

        const form = new FormData();
        if (folderId) {
          form.append('folderId', folderId);
        }
        for (const f of files) {
          form.append('files', f);
        }
        xhr.send(form);
      }),

    updateFile: (id: string, patch: { name?: string; folderId?: string | null }) =>
      request<{ file: DriveFileRecord }>(`/api/files/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),

    deleteFile: (id: string) =>
      request<{ status: string }>(`/api/files/${id}`, { method: 'DELETE' }),

    downloadFile: (id: string) => downloadBinary(`/api/files/${id}/download`),

    listFolders: () => request<{ folders: FolderRecord[] }>('/api/folders'),

    createFolder: (name: string, parentId: string | null) =>
      request<{ folder: FolderRecord }>('/api/folders', {
        method: 'POST',
        body: JSON.stringify({ name, parentId }),
      }),

    updateFolder: (id: string, patch: { name?: string; parentId?: string | null }) =>
      request<{ folder: FolderRecord }>(`/api/folders/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),

    getFolderSize: (id: string) =>
      request<{
        folderId: string;
        folderCount: number;
        fileCount: number;
        totalLogicalBytes: number;
        durationMs: number;
      }>(`/api/folders/${id}/size`),

    downloadFolderZip: (id: string) => downloadBinary(`/api/folders/${id}/download`),

    deleteFolder: (id: string) =>
      request<{ status: string; deletedFolders: number; deletedFiles: number }>(
        `/api/folders/${id}`,
        { method: 'DELETE' }
      ),

    listVersions: (fileId: string) =>
      request<{ versions: FileVersionRecord[] }>(`/api/files/${fileId}/versions`),

    uploadNewVersion: (fileId: string, file: File) => {
      const form = new FormData();
      form.append('file', file);
      return request<{ file: DriveFileRecord; version: FileVersionRecord; deduplicated: boolean }>(
        `/api/files/${fileId}/versions`,
        { method: 'POST', body: form }
      );
    },

    downloadVersion: (fileId: string, versionId: string) =>
      downloadBinary(`/api/files/${fileId}/versions/${versionId}/download`),

    restoreVersion: (fileId: string, versionId: string) =>
      request<{ file: DriveFileRecord; version: FileVersionRecord }>(
        `/api/files/${fileId}/versions/${versionId}/restore`,
        { method: 'POST' }
      ),

    compareVersions: (fileId: string, fromId: string, toId: string) =>
      request<{ diff: LcsDiffResult }>(
        `/api/files/${fileId}/versions/compare?from=${encodeURIComponent(fromId)}&to=${encodeURIComponent(toId)}`
      ),

    getAnalytics: () => request<{ analytics: AnalyticsSummary }>('/api/analytics'),

    recordMetric: (metric: {
      algorithm: 'MERGE_SORT' | 'BINARY_SEARCH';
      inputSize: number;
      outputBytes: number;
      durationMs: number;
    }) =>
      request<{ benchmark: BenchmarkRecord }>('/api/metrics', {
        method: 'POST',
        body: JSON.stringify({ ...metric, status: 'SUCCESS' }),
      }),

    labAnalyze: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return request<{ analysis: LabAnalysisResult; filename: string }>('/api/lab/analyze', {
        method: 'POST',
        body: form,
      });
    },

    labBenchmark: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return request<{ benchmark: LabBenchmarkResult; filename: string }>('/api/lab/benchmark', {
        method: 'POST',
        body: form,
      });
    },

    labCompress: (file: File, codec: 'auto' | 'huffman' | 'lzw' | 'rle' | 'store') => {
      const form = new FormData();
      form.append('file', file);
      form.append('codec', codec);
      return downloadBinary('/api/lab/compress', { method: 'POST', body: form });
    },

    labDecompress: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return downloadBinary('/api/lab/decompress', { method: 'POST', body: form });
    },

    adminOverview: () => request<{ overview: AdminPlatformOverview }>('/api/admin/overview'),

    adminListUsers: () => request<{ users: AdminUserSummary[] }>('/api/admin/users'),

    adminCreateUser: (payload: {
      email: string;
      password: string;
      role: UserRole;
      quotaBytes: number;
    }) =>
      request<{ user: AdminUserSummary }>('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),

    adminUpdateUser: (
      userId: string,
      patch: { role?: UserRole; status?: UserStatus; quotaBytes?: number }
    ) =>
      request<{ user: AdminUserSummary }>(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),

    adminReconcileUser: (userId: string) =>
      request<{ user: AdminUserSummary; prunedObjects: number }>(
        `/api/admin/users/${userId}/reconcile`,
        { method: 'POST' }
      ),

    adminDeleteUser: (userId: string) =>
      request<{ status: string; purgedObjects: number }>(`/api/admin/users/${userId}`, {
        method: 'DELETE',
      }),

    adminAuditLogs: () => request<{ logs: AdminAuditLogRecord[] }>('/api/admin/audit-logs'),
  };
}

export type SmartVaultApi = ReturnType<typeof createApiClient>;
