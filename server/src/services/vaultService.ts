import crypto from 'node:crypto';
import type { AppConfig } from '../config.js';
import type { EngineRunner } from '../engine/engineRunner.js';
import {
  type CommitResult,
  StorageDomainError,
  type StorageObjectRecord,
  type VaultRepository,
} from '../storage/types.js';
import { sha256Buffer } from '../utils/hash.js';
import { validateEntryName } from '../utils/pathSafety.js';

export interface ProcessUploadParams {
  repo: VaultRepository;
  engine: EngineRunner;
  config: AppConfig;
  userId: string;
  buffer: Buffer;
  filename: string;
  mimeType: string;
  folderId?: string | null;
  existingFileId?: string;
}

/**
 * Shared upload pipeline for both new files and new versions:
 * SHA-256 -> dedup check -> C++ auto compression -> private blob staging -> atomic commit.
 */
export async function processUploadPipeline(params: ProcessUploadParams): Promise<CommitResult> {
  const { repo, engine, config, userId, buffer, filename, mimeType, folderId, existingFileId } = params;
  const cleanName = validateEntryName(filename, 'file');

  if (buffer.byteLength > config.maxFileBytes) {
    throw new StorageDomainError(
      'FILE_TOO_LARGE',
      `File exceeds maximum size of ${config.maxFileBytes} bytes`,
      413
    );
  }

  const sha256 = sha256Buffer(buffer);
  const existingObj = await repo.getReadyObjectByHash(userId, sha256);

  if (existingObj) {
    if (existingFileId) {
      return repo.commitNewVersion({
        userId,
        fileId: existingFileId,
        originalFilename: cleanName,
        mimeType,
        sha256,
        originalBytes: existingObj.originalBytes,
        storedBytes: existingObj.storedBytes,
        codec: existingObj.codec,
        formatVersion: existingObj.formatVersion,
        objectPath: existingObj.objectPath,
        defaultQuotaBytes: config.defaultQuotaBytes,
      });
    }
    return repo.commitNewFile({
      userId,
      folderId: folderId ?? null,
      name: cleanName,
      mimeType,
      sha256,
      originalBytes: existingObj.originalBytes,
      storedBytes: existingObj.storedBytes,
      codec: existingObj.codec,
      formatVersion: existingObj.formatVersion,
      objectPath: existingObj.objectPath,
      maxFilesPerAccount: config.maxFilesPerAccount,
      defaultQuotaBytes: config.defaultQuotaBytes,
    });
  }

  let comp;
  try {
    comp = await engine.compress(buffer, 'auto');
  } catch (err) {
    await repo
      .recordBenchmark({
        userId,
        fileId: existingFileId ?? null,
        algorithm: 'HUFFMAN',
        inputSize: buffer.byteLength,
        outputBytes: 0,
        durationMs: 0,
        status: 'FAILED',
        errorMessage: err instanceof Error ? err.message : 'Compression failed',
      })
      .catch(() => undefined);
    throw err;
  }

  const stagedPath = `${userId}/${sha256}-${crypto.randomUUID()}.bin`;
  await repo.putBlob(stagedPath, comp.outputBuffer);

  let committed: CommitResult;
  try {
    if (existingFileId) {
      committed = await repo.commitNewVersion({
        userId,
        fileId: existingFileId,
        originalFilename: cleanName,
        mimeType,
        sha256,
        originalBytes: comp.originalBytes,
        storedBytes: comp.storedBytes,
        codec: comp.selectedCodec,
        formatVersion: comp.formatVersion,
        objectPath: stagedPath,
        defaultQuotaBytes: config.defaultQuotaBytes,
      });
    } else {
      committed = await repo.commitNewFile({
        userId,
        folderId: folderId ?? null,
        name: cleanName,
        mimeType,
        sha256,
        originalBytes: comp.originalBytes,
        storedBytes: comp.storedBytes,
        codec: comp.selectedCodec,
        formatVersion: comp.formatVersion,
        objectPath: stagedPath,
        maxFilesPerAccount: config.maxFilesPerAccount,
        defaultQuotaBytes: config.defaultQuotaBytes,
      });
    }
  } catch (err) {
    await repo.deleteBlob(stagedPath).catch(() => undefined);
    throw err;
  }

  // If a concurrent duplicate upload won the commit race, prune our redundant staged blob
  if (committed.deduplicated) {
    await repo.deleteBlob(stagedPath).catch(() => undefined);
  } else {
    const huffmanCand = comp.candidates?.find((c) => c.codec === 'HUFFMAN');
    await repo
      .recordBenchmark({
        userId,
        fileId: committed.file.id,
        versionId: committed.version.id,
        algorithm: 'HUFFMAN',
        inputSize: comp.originalBytes,
        outputBytes: huffmanCand ? huffmanCand.storedBytes : comp.storedBytes,
        durationMs: huffmanCand ? huffmanCand.durationMs : comp.durationMs,
        status: 'SUCCESS',
      })
      .catch(() => undefined);
  }

  return committed;
}

/**
 * Fetches stored object bytes, restores original bytes via C++17 engine,
 * and strictly verifies original length and SHA-256 before returning (NFR-07).
 */
export async function restoreAndVerifyObject(
  repo: VaultRepository,
  engine: EngineRunner,
  maxOutputBytes: number,
  obj: StorageObjectRecord
): Promise<Buffer> {
  const storedBytes = await repo.getBlob(obj.objectPath);

  let restored: Buffer;
  if (obj.codec === 'STORE') {
    restored = storedBytes;
  } else {
    const dec = await engine.decompress(storedBytes, obj.codec, maxOutputBytes);
    restored = dec.outputBuffer;
  }

  if (restored.byteLength !== obj.originalBytes) {
    throw new StorageDomainError(
      'INTEGRITY_CHECK_FAILED',
      'Restored byte length does not match recorded original length',
      500
    );
  }
  const actualSha = sha256Buffer(restored);
  if (actualSha !== obj.sha256) {
    throw new StorageDomainError(
      'INTEGRITY_CHECK_FAILED',
      'Restored SHA-256 checksum mismatch; refusing to serve corrupted file',
      500
    );
  }

  return restored;
}
