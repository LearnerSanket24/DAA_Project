export type CodecName = 'HUFFMAN' | 'LZW' | 'RLE' | 'STORE';

export type UserRole = 'user' | 'admin';
export type UserStatus = 'active' | 'suspended';

export type DaaAlgorithmName =
  | 'HUFFMAN'
  | 'MERGE_SORT'
  | 'BINARY_SEARCH'
  | 'DFS'
  | 'LCS';

export type SortField = 'name' | 'size' | 'uploadDate' | 'savings';
export type SortDirection = 'asc' | 'desc';

export interface DriveFileRecord {
  id: string;
  userId: string;
  folderId: string | null;
  folderPath: string;
  name: string;
  currentVersionId: string;
  versionNumber: number;
  originalBytes: number;
  storedBytes: number;
  codec: CodecName;
  savingsPercent: number;
  sha256: string;
  mimeType: string;
  createdAt: string;
  updatedAt: string;
}

export interface FolderRecord {
  id: string;
  userId: string;
  parentId: string | null;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface FileVersionRecord {
  id: string;
  fileId: string;
  userId: string;
  objectId: string;
  versionNumber: number;
  originalFilename: string;
  mimeType: string;
  originalBytes: number;
  storedBytes: number;
  codec: CodecName;
  sha256: string;
  createdAt: string;
}

export interface BenchmarkRecord {
  id: string;
  userId: string;
  fileId: string | null;
  versionId: string | null;
  algorithm: string;
  inputSize: number;
  outputBytes: number;
  durationMs: number;
  status: 'SUCCESS' | 'FAILED';
  errorMessage: string | null;
  createdAt: string;
}

export interface AnalyticsSummary {
  logicalBytes: number;         // L
  uniqueOriginalBytes: number;  // U
  physicalStoredBytes: number;  // P
  dedupSavingsBytes: number;    // L - U
  compressionSavingsBytes: number; // U - P
  totalSavingsBytes: number;    // L - P
  totalSavingsPercent: number;  // 100 * (L - P) / L (0 when L = 0)
  quotaBytes: number;
  currentFileCount: number;
  totalVersionCount: number;
  uniqueObjectCount: number;
  codecDistribution: Record<CodecName, { count: number; originalBytes: number; storedBytes: number }>;
  recentBenchmarks: BenchmarkRecord[];
}

export interface DiffLine {
  type: 'unchanged' | 'deleted' | 'inserted';
  line: string;
  fromLineNumber: number | null;
  toLineNumber: number | null;
}

export interface LcsDiffResult {
  fromVersionId: string;
  toVersionId: string;
  fromLineCount: number;
  toLineCount: number;
  commonLineCount: number;
  insertedCount: number;
  deletedCount: number;
  similarityPercent: number;
  dpCells: number;
  durationMs: number;
  lines: DiffLine[];
}

export interface AlgorithmMeasurement<T> {
  result: T;
  durationMs: number;
  inputSize: number;
}

export interface AdminUserSummary {
  id: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  createdAt: string;
  lastSignInAt: string | null;
  quotaBytes: number;
  usedBytes: number;
  logicalBytes: number;
  uniqueOriginalBytes: number;
  physicalStoredBytes: number;
  savingsPercent: number;
  fileCount: number;
  versionCount: number;
  folderCount: number;
  uniqueObjectCount: number;
}

export interface AdminAuditLogRecord {
  id: string;
  adminUserId: string;
  adminEmail: string;
  action: string;
  targetUserId: string | null;
  targetEmail: string | null;
  details: string | null;
  createdAt: string;
}

export interface AdminPlatformOverview {
  totalUsers: number;
  activeUsers: number;
  suspendedUsers: number;
  adminUsers: number;
  totalFiles: number;
  totalVersions: number;
  totalFolders: number;
  totalUniqueObjects: number;
  totalQuotaBytes: number;
  logicalBytes: number;
  uniqueOriginalBytes: number;
  physicalStoredBytes: number;
  totalSavingsBytes: number;
  totalSavingsPercent: number;
  failedBenchmarks24h: number;
  codecDistribution: Record<CodecName, { count: number; originalBytes: number; storedBytes: number }>;
  recentBenchmarks: BenchmarkRecord[];
  runtimeInfo: {
    storageMode: 'local' | 'supabase';
    nodeVersion: string;
    uptimeSeconds: number;
    memoryRssBytes: number;
    maxFileBytes: number;
    defaultQuotaBytes: number;
    maxFilesPerAccount: number;
    maxFolderDepth: number;
    maxEngineConcurrency: number;
    engineTimeoutMs: number;
  };
}
