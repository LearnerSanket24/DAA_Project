import { Router } from 'express';
import multer from 'multer';
import { computeLcsDiff } from '../algorithms/lcs.js';
import type { AppConfig } from '../config.js';
import type { EngineRunner } from '../engine/engineRunner.js';
import { processUploadPipeline, restoreAndVerifyObject } from '../services/vaultService.js';
import { StorageDomainError, type VaultRepository } from '../storage/types.js';
import { buildContentDisposition } from '../utils/pathSafety.js';

export function createVersionsRouter(
  repo: VaultRepository,
  engine: EngineRunner,
  config: AppConfig
): Router {
  const router = Router({ mergeParams: true });
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxFileBytes, files: 1 },
  });

  router.get('/', async (req, res, next) => {
    try {
      const fileId = String((req.params as Record<string, string>).id);
      const versions = await repo.listVersions(req.user!.id, fileId);
      res.json({ versions });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', upload.single('file'), async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const fileId = String((req.params as Record<string, string>).id);

      const file = await repo.getFile(userId, fileId);
      if (!file) {
        throw new StorageDomainError('FILE_NOT_FOUND', 'File not found', 404);
      }

      if (!req.file) {
        res.status(400).json({
          error: { code: 'NO_FILE', message: 'A file is required to create a new version', requestId: req.requestId },
        });
        return;
      }

      const committed = await processUploadPipeline({
        repo,
        engine,
        config,
        userId,
        buffer: req.file.buffer,
        filename: req.file.originalname || file.name,
        mimeType: req.file.mimetype || 'application/octet-stream',
        existingFileId: fileId,
      });

      res.status(201).json({
        file: committed.file,
        version: committed.version,
        deduplicated: committed.deduplicated,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/compare', async (req, res, next) => {
    const userId = req.user!.id;
    const fileId = String((req.params as Record<string, string>).id);
    const fromId = typeof req.query.from === 'string' ? req.query.from.trim() : '';
    const toId = typeof req.query.to === 'string' ? req.query.to.trim() : '';

    try {
      if (!fromId || !toId) {
        res.status(400).json({
          error: {
            code: 'MISSING_VERSION_IDS',
            message: 'Both "from" and "to" version query parameters are required',
            requestId: req.requestId,
          },
        });
        return;
      }

      const [fromRes, toRes] = await Promise.all([
        repo.getVersionWithObject(userId, fileId, fromId),
        repo.getVersionWithObject(userId, fileId, toId),
      ]);

      if (!fromRes || !toRes) {
        throw new StorageDomainError('VERSION_NOT_FOUND', 'One or both versions were not found', 404);
      }

      const [fromBuf, toBuf] = await Promise.all([
        restoreAndVerifyObject(repo, engine, config.maxFileBytes * 2, fromRes.object),
        restoreAndVerifyObject(repo, engine, config.maxFileBytes * 2, toRes.object),
      ]);

      try {
        const diff = computeLcsDiff(fromId, toId, fromBuf, toBuf);
        await repo
          .recordBenchmark({
            userId,
            fileId,
            versionId: toId,
            algorithm: 'LCS',
            inputSize: fromBuf.byteLength + toBuf.byteLength,
            outputBytes: diff.commonLineCount,
            durationMs: diff.durationMs,
            status: 'SUCCESS',
          })
          .catch(() => undefined);

        res.json({ diff });
      } catch (lcsErr) {
        await repo
          .recordBenchmark({
            userId,
            fileId,
            versionId: toId,
            algorithm: 'LCS',
            inputSize: fromBuf.byteLength + toBuf.byteLength,
            outputBytes: 0,
            durationMs: 0,
            status: 'FAILED',
            errorMessage: lcsErr instanceof Error ? lcsErr.message : 'LCS comparison rejected',
          })
          .catch(() => undefined);
        throw lcsErr;
      }
    } catch (err) {
      next(err);
    }
  });

  router.get('/:vid/download', async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const params = req.params as Record<string, string>;
      const fileId = String(params.id);
      const versionId = String(params.vid);

      const resVer = await repo.getVersionWithObject(userId, fileId, versionId);
      if (!resVer) {
        throw new StorageDomainError('VERSION_NOT_FOUND', 'Version not found', 404);
      }

      const restored = await restoreAndVerifyObject(
        repo,
        engine,
        config.maxFileBytes * 2,
        resVer.object
      );

      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        buildContentDisposition(`v${resVer.version.versionNumber}-${resVer.version.originalFilename}`)
      );
      res.setHeader('Content-Length', String(restored.byteLength));
      res.send(restored);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:vid/restore', async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const params = req.params as Record<string, string>;
      const fileId = String(params.id);
      const versionId = String(params.vid);

      const restored = await repo.restoreVersion(userId, fileId, versionId);
      res.status(201).json(restored);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
