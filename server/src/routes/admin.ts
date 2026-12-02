import { Router } from 'express';
import type { UserRole, UserStatus } from '../../../shared/src/types.js';
import type { AppConfig } from '../config.js';
import { StorageDomainError, type VaultRepository } from '../storage/types.js';

export function createAdminRouter(repo: VaultRepository, config: AppConfig): Router {
  const router = Router();

  router.get('/overview', async (_req, res, next) => {
    try {
      const overview = await repo.getAdminOverview(config.defaultQuotaBytes, config.adminEmails, {
        storageMode: config.storageMode,
        nodeVersion: process.version,
        uptimeSeconds: Math.round(process.uptime()),
        memoryRssBytes: process.memoryUsage().rss,
        maxFileBytes: config.maxFileBytes,
        defaultQuotaBytes: config.defaultQuotaBytes,
        maxFilesPerAccount: config.maxFilesPerAccount,
        maxFolderDepth: config.maxFolderDepth,
        maxEngineConcurrency: config.maxEngineConcurrency,
        engineTimeoutMs: config.engineTimeoutMs,
      });
      res.json({ overview });
    } catch (err) {
      next(err);
    }
  });

  router.get('/users', async (_req, res, next) => {
    try {
      const users = await repo.listAdminUsers(config.defaultQuotaBytes, config.adminEmails);
      res.json({ users });
    } catch (err) {
      next(err);
    }
  });

  router.post('/users', async (req, res, next) => {
    try {
      const { email, password, role, quotaBytes } = req.body as {
        email?: string;
        password?: string;
        role?: UserRole;
        quotaBytes?: number;
      };
      if (!email || !password) {
        throw new StorageDomainError('MISSING_FIELDS', 'Email and password are required', 400);
      }
      const nextRole: UserRole = role === 'admin' ? 'admin' : 'user';
      const nextQuota =
        typeof quotaBytes === 'number' && Number.isFinite(quotaBytes) && quotaBytes >= 0
          ? Math.floor(quotaBytes)
          : config.defaultQuotaBytes;

      const created = await repo.adminCreateUser({
        email,
        password,
        role: nextRole,
        quotaBytes: nextQuota,
      });

      await repo.recordAdminAudit({
        adminUserId: req.user!.id,
        adminEmail: req.user!.email,
        action: 'CREATE_USER',
        targetUserId: created.id,
        targetEmail: created.email,
        details: `role=${created.role}, quotaBytes=${created.quotaBytes}`,
      });

      res.status(201).json({ user: created });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/users/:userId', async (req, res, next) => {
    try {
      const targetUserId = String(req.params.userId);
      const { role, status, quotaBytes } = req.body as {
        role?: UserRole;
        status?: UserStatus;
        quotaBytes?: number;
      };

      if (targetUserId === req.user!.id) {
        if (status === 'suspended') {
          throw new StorageDomainError('SELF_ACTION_BLOCKED', 'You cannot suspend your own admin account', 400);
        }
        if (role === 'user') {
          throw new StorageDomainError('SELF_ACTION_BLOCKED', 'You cannot demote your own admin role', 400);
        }
      }

      if (role !== undefined && role !== 'user' && role !== 'admin') {
        throw new StorageDomainError('INVALID_ROLE', 'Role must be "user" or "admin"', 400);
      }
      if (status !== undefined && status !== 'active' && status !== 'suspended') {
        throw new StorageDomainError('INVALID_STATUS', 'Status must be "active" or "suspended"', 400);
      }

      const updated = await repo.adminUpdateUser(
        targetUserId,
        { role, status, quotaBytes },
        config.defaultQuotaBytes,
        config.adminEmails
      );

      const changes: string[] = [];
      if (role !== undefined) changes.push(`role=${role}`);
      if (status !== undefined) changes.push(`status=${status}`);
      if (quotaBytes !== undefined) changes.push(`quotaBytes=${Math.floor(quotaBytes)}`);

      await repo.recordAdminAudit({
        adminUserId: req.user!.id,
        adminEmail: req.user!.email,
        action: 'UPDATE_USER',
        targetUserId: updated.id,
        targetEmail: updated.email,
        details: changes.join(', ') || 'no-op',
      });

      res.json({ user: updated });
    } catch (err) {
      next(err);
    }
  });

  router.post('/users/:userId/reconcile', async (req, res, next) => {
    try {
      const targetUserId = String(req.params.userId);
      const result = await repo.adminReconcileUserStorage(
        targetUserId,
        config.defaultQuotaBytes,
        config.adminEmails
      );
      await Promise.all(
        result.removedPaths.map((p) => repo.deleteBlob(p).catch(() => undefined))
      );

      await repo.recordAdminAudit({
        adminUserId: req.user!.id,
        adminEmail: req.user!.email,
        action: 'RECONCILE_STORAGE',
        targetUserId: result.user.id,
        targetEmail: result.user.email,
        details: `prunedObjects=${result.prunedObjects}, usedBytes=${result.user.usedBytes}`,
      });

      res.json({ user: result.user, prunedObjects: result.prunedObjects });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/users/:userId', async (req, res, next) => {
    try {
      const targetUserId = String(req.params.userId);
      if (targetUserId === req.user!.id) {
        throw new StorageDomainError('SELF_ACTION_BLOCKED', 'You cannot delete your own admin account', 400);
      }

      const users = await repo.listAdminUsers(config.defaultQuotaBytes, config.adminEmails);
      const target = users.find((u) => u.id === targetUserId);
      if (!target) {
        throw new StorageDomainError('USER_NOT_FOUND', 'User not found', 404);
      }

      const { removedObjectPaths } = await repo.adminDeleteUser(targetUserId);
      await Promise.all(
        removedObjectPaths.map((p) => repo.deleteBlob(p).catch(() => undefined))
      );

      await repo.recordAdminAudit({
        adminUserId: req.user!.id,
        adminEmail: req.user!.email,
        action: 'DELETE_USER',
        targetUserId,
        targetEmail: target.email,
        details: `purgedObjects=${removedObjectPaths.length}`,
      });

      res.json({ status: 'deleted', purgedObjects: removedObjectPaths.length });
    } catch (err) {
      next(err);
    }
  });

  router.get('/audit-logs', async (_req, res, next) => {
    try {
      const logs = await repo.listAdminAuditLogs(60);
      res.json({ logs });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
