import { Router } from 'express';
import type { AppConfig } from '../config.js';
import { type AuthenticatedRequest, extractBearerToken, requireAuth } from '../middleware/auth.js';
import type { AuthService, VaultRepository } from '../storage/types.js';

export function createAuthRouter(
  auth: AuthService,
  repo: VaultRepository,
  config: AppConfig
): Router {
  const router = Router();

  router.post('/register', async (req, res, next) => {
    try {
      const { email, password } = req.body as { email?: string; password?: string };
      if (!email || !password) {
        res.status(400).json({
          error: { code: 'MISSING_FIELDS', message: 'Email and password are required', requestId: (req as AuthenticatedRequest).requestId },
        });
        return;
      }
      const result = await auth.register(email, password);
      await repo.ensureUserQuota(result.user.id, config.defaultQuotaBytes);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const { email, password } = req.body as { email?: string; password?: string };
      if (!email || !password) {
        res.status(400).json({
          error: { code: 'MISSING_FIELDS', message: 'Email and password are required', requestId: (req as AuthenticatedRequest).requestId },
        });
        return;
      }
      const result = await auth.login(email, password);
      await repo.ensureUserQuota(result.user.id, config.defaultQuotaBytes);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', async (req, res, next) => {
    try {
      const token = extractBearerToken(req);
      if (token) {
        await auth.logout(token);
      }
      res.json({ status: 'ok' });
    } catch (err) {
      next(err);
    }
  });

  router.post('/reset-password', async (req, res, next) => {
    try {
      const { email } = req.body as { email?: string };
      if (!email) {
        res.status(400).json({
          error: { code: 'MISSING_EMAIL', message: 'Email is required', requestId: (req as AuthenticatedRequest).requestId },
        });
        return;
      }
      const result = await auth.requestPasswordReset(email);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth(auth), async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const quota = await repo.ensureUserQuota(authReq.user!.id, config.defaultQuotaBytes);
      res.json({
        user: authReq.user,
        quotaBytes: quota.quotaBytes,
        usedBytes: quota.usedBytes,
        storageMode: config.storageMode,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
