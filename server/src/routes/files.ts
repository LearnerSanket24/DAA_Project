import { Router } from 'express';
import multer from 'multer';
import {
  binarySearchExactFilename,
  buildFilenameIndex,
} from '../../../shared/src/algorithms/binarySearch.js';
import { sortDriveFilesMeasured } from '../../../shared/src/algorithms/mergeSort.js';
import type { SortDirection, SortField } from '../../../shared/src/types.js';
import type { AppConfig } from '../config.js';
import { EngineError, type EngineRunner } from '../engine/engineRunner.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { processUploadPipeline, restoreAndVerifyObject } from '../services/vaultService.js';
import { StorageDomainError, type VaultRepository } from '../storage/types.js';
import { logStructured } from '../utils/logger.js';
import { buildContentDisposition, ValidationError, validateEntryName } from '../utils/pathSafety.js';

export function createFilesRouter(
  repo: VaultRepository,
  engine: EngineRunner,
  config: AppConfig
): Router {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.maxFileBytes,
      files: 20,
    },
  });

  router.post('/upload', upload.any(), async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const uploadedFiles = (req.files as Express.Multer.File[] | undefined) ?? [];

      if (uploadedFiles.length === 0) {
        res.status(400).json({
          error: { code: 'NO_FILES', message: 'At least one file must be uploaded', requestId: req.requestId },
        });
        return;
      }

      const rawFolderId = typeof req.body?.folderId === 'string' && req.body.folderId.trim()
        ? req.body.folderId.trim()
        : null;

      if (uploadedFiles.length === 1) {
        const f = uploadedFiles[0];
        const committed = await processUploadPipeline({
          repo,
          engine,
          config,
          userId,
          buffer: f.buffer,
          filename: f.originalname,
          mimeType: f.mimetype || 'application/octet-stream',
          folderId: rawFolderId,
        });
        res.status(201).json({
          results: [
            {
              file: committed.file,
              version: committed.version,
              deduplicated: committed.deduplicated,
            },
          ],
          errors: [],
        });
        return;
      }

      // Process multiple files independently (FR-02)
      const results: Array<{ file: unknown; version: unknown; deduplicated: boolean }> = [];
      const errors: Array<{ filename: string; code: string; message: string; statusCode: number }> = [];

      for (const f of uploadedFiles) {
        try {
          const committed = await processUploadPipeline({
            repo,
            engine,
            config,
            userId,
            buffer: f.buffer,
            filename: f.originalname,
            mimeType: f.mimetype || 'application/octet-stream',
            folderId: rawFolderId,
          });
          results.push({
            file: committed.file,
            version: committed.version,
            deduplicated: committed.deduplicated,
          });
        } catch (err) {
          const isKnown =
            err instanceof StorageDomainError ||
            err instanceof EngineError ||
            err instanceof ValidationError;
          const statusCode = isKnown ? err.statusCode : 500;
          const code = isKnown ? err.code : 'INTERNAL_ERROR';
          const message =
            statusCode >= 500
              ? 'Server error while processing file upload'
              : err instanceof Error
                ? err.message
                : 'Upload failed';

          if (statusCode >= 500) {
            logStructured({
              level: 'error',
              requestId: req.requestId,
              event: 'multi_upload_item_failed',
              code,
              message: err instanceof Error ? err.message : 'Unknown error',
            });
          }
          errors.push({ filename: f.originalname, code, message, statusCode });
        }
      }

      if (results.length > 0) {
        res.status(201).json({
          results,
          errors: errors.map(({ filename, code, message }) => ({ filename, code, message })),
        });
        return;
      }

      const hasServerFailure = errors.some((e) => e.statusCode >= 500);
      const failureStatus = hasServerFailure
        ? errors.find((e) => e.statusCode >= 500)!.statusCode
        : (errors[0]?.statusCode ?? 400);

      res.status(failureStatus).json({
        results,
        errors: errors.map(({ filename, code, message }) => ({ filename, code, message })),
        error: {
          code: errors[0]?.code ?? 'UPLOAD_FAILED',
          message: errors[0]?.message ?? 'Upload failed',
          requestId: req.requestId,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/', async (req, res, next) => {
    try {
      const userId = req.user!.id;
      let files = await repo.listFiles(userId);

      const exactName = typeof req.query.exactName === 'string' ? req.query.exactName.trim() : '';
      let searchMetric: { durationMs: number; inputSize: number } | null = null;
      let sortMetric: { durationMs: number; inputSize: number } | null = null;

      if (exactName) {
        const index = buildFilenameIndex(files);
        const searchRes = binarySearchExactFilename(index.sortedByName, exactName);
        files = searchRes.result;
        searchMetric = { durationMs: searchRes.durationMs, inputSize: searchRes.inputSize };
      }

      const sortBy = req.query.sortBy as SortField | undefined;
      const order = (req.query.order as SortDirection | undefined) ?? 'asc';
      if (sortBy && ['name', 'size', 'uploadDate', 'savings'].includes(sortBy)) {
        const sorted = sortDriveFilesMeasured(files, sortBy, order === 'desc' ? 'desc' : 'asc');
        files = sorted.result;
        sortMetric = { durationMs: sorted.durationMs, inputSize: sorted.inputSize };
      }

      res.json({
        files,
        metrics: {
          search: searchMetric,
          sort: sortMetric,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const fileId = String(req.params.id);
      const body = req.body as { name?: string; folderId?: string | null };

      const patch: { name?: string; folderId?: string | null } = {};
      if (body.name !== undefined) {
        patch.name = validateEntryName(body.name, 'file');
      }
      if (body.folderId !== undefined) {
        patch.folderId = body.folderId === null || body.folderId === '' ? null : String(body.folderId);
      }

      const updated = await repo.updateFile(userId, fileId, patch);
      res.json({ file: updated });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const fileId = String(req.params.id);
      const { removedObjectPaths } = await repo.deleteFile(userId, fileId);
      await Promise.all(removedObjectPaths.map((p) => repo.deleteBlob(p).catch(() => undefined)));
      res.json({ status: 'deleted', removedObjectCount: removedObjectPaths.length });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/download', async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const fileId = String(req.params.id);
      const current = await repo.getCurrentVersionWithObject(userId, fileId);
      if (!current) {
        throw new StorageDomainError('FILE_NOT_FOUND', 'File not found', 404);
      }

      const restored = await restoreAndVerifyObject(
        repo,
        engine,
        config.maxFileBytes * 2,
        current.object
      );

      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', buildContentDisposition(current.file.name));
      res.setHeader('Content-Length', String(restored.byteLength));
      res.send(restored);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
