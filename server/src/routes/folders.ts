import { Router } from 'express';
import JSZip from 'jszip';
import {
  collectFolderSubtreeDfs,
  hasFolderCycleDfs,
} from '../algorithms/dfs.js';
import type { AppConfig } from '../config.js';
import type { EngineRunner } from '../engine/engineRunner.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { restoreAndVerifyObject } from '../services/vaultService.js';
import { StorageDomainError, type VaultRepository } from '../storage/types.js';
import {
  assertSafeZipRelativePath,
  buildContentDisposition,
  validateEntryName,
} from '../utils/pathSafety.js';

export function createFoldersRouter(
  repo: VaultRepository,
  engine: EngineRunner,
  config: AppConfig
): Router {
  const router = Router();

  router.get('/', async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const folders = await repo.listFolders(authReq.user!.id);
      res.json({ folders });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const { name, parentId } = req.body as { name?: string; parentId?: string | null };
      const cleanName = validateEntryName(name ?? '', 'folder');
      const normalizedParent = parentId === undefined || parentId === '' ? null : parentId;
      const folder = await repo.createFolder(
        authReq.user!.id,
        normalizedParent,
        cleanName,
        config.maxFolderDepth
      );
      res.status(201).json({ folder });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const folderId = String(req.params.id);
      const body = req.body as { name?: string; parentId?: string | null };

      const patch: { name?: string; parentId?: string | null } = {};
      if (body.name !== undefined) {
        patch.name = validateEntryName(body.name, 'folder');
      }

      if (body.parentId !== undefined) {
        const targetParentId =
          body.parentId === null || body.parentId === '' ? null : String(body.parentId);
        const allFolders = await repo.listFolders(userId);
        if (!allFolders.some((f) => f.id === folderId)) {
          throw new StorageDomainError('FOLDER_NOT_FOUND', 'Folder not found', 404);
        }
        const cycleCheck = hasFolderCycleDfs(allFolders, folderId, targetParentId);

        await repo
          .recordBenchmark({
            userId,
            algorithm: 'DFS',
            inputSize: allFolders.length,
            outputBytes: cycleCheck.visitedCount,
            durationMs: cycleCheck.durationMs,
            status: cycleCheck.hasCycle ? 'FAILED' : 'SUCCESS',
            errorMessage: cycleCheck.hasCycle ? 'Rejected cyclic folder move' : null,
          })
          .catch(() => undefined);

        if (cycleCheck.hasCycle) {
          throw new StorageDomainError(
            'CYCLIC_FOLDER_MOVE',
            'Cannot move a folder into itself or one of its descendants',
            409
          );
        }
        patch.parentId = targetParentId;
      }

      const folder = await repo.updateFolder(userId, folderId, patch, config.maxFolderDepth);
      res.json({ folder });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/size', async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const folderId = String(req.params.id);

      const [folders, files] = await Promise.all([
        repo.listFolders(userId),
        repo.listFiles(userId),
      ]);
      if (!folders.some((f) => f.id === folderId)) {
        throw new StorageDomainError('FOLDER_NOT_FOUND', 'Folder not found', 404);
      }

      const subtree = collectFolderSubtreeDfs(folders, files, folderId);
      await repo
        .recordBenchmark({
          userId,
          algorithm: 'DFS',
          inputSize: subtree.visitedCount,
          outputBytes: subtree.totalLogicalBytes,
          durationMs: subtree.durationMs,
          status: 'SUCCESS',
        })
        .catch(() => undefined);

      res.json({
        folderId,
        folderCount: subtree.folderIds.length,
        fileCount: subtree.files.length,
        totalLogicalBytes: subtree.totalLogicalBytes,
        durationMs: subtree.durationMs,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/download', async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const folderId = String(req.params.id);

      const [folders, files] = await Promise.all([
        repo.listFolders(userId),
        repo.listFiles(userId),
      ]);
      const targetFolder = folders.find((f) => f.id === folderId);
      if (!targetFolder) {
        throw new StorageDomainError('FOLDER_NOT_FOUND', 'Folder not found', 404);
      }

      const subtree = collectFolderSubtreeDfs(folders, files, folderId);
      if (subtree.totalLogicalBytes > config.maxZipBytes) {
        throw new StorageDomainError(
          'ZIP_SIZE_LIMIT_EXCEEDED',
          `Folder total size (${subtree.totalLogicalBytes} bytes) exceeds maximum ZIP limit (${config.maxZipBytes} bytes)`,
          413
        );
      }

      const zip = new JSZip();
      const usedPaths = new Set<string>();

      for (const entry of subtree.files) {
        let safePath = assertSafeZipRelativePath(entry.relativePath);
        if (usedPaths.has(safePath)) {
          const extIdx = safePath.lastIndexOf('.');
          const suffix = `_${entry.file.id.slice(0, 6)}`;
          safePath =
            extIdx > safePath.lastIndexOf('/')
              ? `${safePath.slice(0, extIdx)}${suffix}${safePath.slice(extIdx)}`
              : `${safePath}${suffix}`;
        }
        usedPaths.add(safePath);

        const ver = await repo.getVersionWithObject(
          userId,
          entry.file.id,
          entry.file.currentVersionId
        );
        if (!ver) {
          throw new StorageDomainError('VERSION_NOT_FOUND', 'Missing file version during ZIP export', 500);
        }
        const restored = await restoreAndVerifyObject(
          repo,
          engine,
          config.maxFileBytes * 2,
          ver.object
        );
        zip.file(safePath, restored);
      }

      const zipBuffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      await repo
        .recordBenchmark({
          userId,
          algorithm: 'DFS',
          inputSize: subtree.visitedCount,
          outputBytes: zipBuffer.byteLength,
          durationMs: subtree.durationMs,
          status: 'SUCCESS',
        })
        .catch(() => undefined);

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', buildContentDisposition(`${targetFolder.name}.zip`));
      res.setHeader('Content-Length', String(zipBuffer.byteLength));
      res.send(zipBuffer);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const folderId = String(req.params.id);

      const [folders, files] = await Promise.all([
        repo.listFolders(userId),
        repo.listFiles(userId),
      ]);
      if (!folders.some((f) => f.id === folderId)) {
        throw new StorageDomainError('FOLDER_NOT_FOUND', 'Folder not found', 404);
      }

      const subtree = collectFolderSubtreeDfs(folders, files, folderId);
      const fileIds = subtree.files.map((item) => item.file.id);

      const result = await repo.deleteFoldersAndFiles(userId, subtree.folderIds, fileIds);
      await Promise.all(
        result.removedObjectPaths.map((p) => repo.deleteBlob(p).catch(() => undefined))
      );

      await repo
        .recordBenchmark({
          userId,
          algorithm: 'DFS',
          inputSize: subtree.visitedCount,
          outputBytes: result.deletedFiles + result.deletedFolders,
          durationMs: subtree.durationMs,
          status: 'SUCCESS',
        })
        .catch(() => undefined);

      res.json({
        status: 'deleted',
        deletedFolders: result.deletedFolders,
        deletedFiles: result.deletedFiles,
        removedObjectCount: result.removedObjectPaths.length,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
