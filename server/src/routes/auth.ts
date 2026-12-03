import { Router } from 'express';
import type { AppConfig } from '../config.js';
import { type AuthenticatedRequest, extractBearerToken, requireAuth } from '../middleware/auth.js';
import { type AuthService, StorageDomainError, type VaultRepository } from '../storage/types.js';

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
          error: { code: 'MISSING_FIELDS', message: 'Email and password are required', requestId: req.requestId },
        });
        return;
      }
      const result = await auth.register(email, password);
      const meta = await repo.getUserAccountMeta(
        result.user.id,
        result.user.email,
        config.defaultQuotaBytes,
        config.adminEmails
      );
      result.user.role = meta.role;
      result.user.status = meta.status;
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
          error: { code: 'MISSING_FIELDS', message: 'Email and password are required', requestId: req.requestId },
        });
        return;
      }
      const result = await auth.login(email, password);
      const meta = await repo.getUserAccountMeta(
        result.user.id,
        result.user.email,
        config.defaultQuotaBytes,
        config.adminEmails
      );
      if (meta.status === 'suspended') {
        throw new StorageDomainError(
          'ACCOUNT_SUSPENDED',
          'This account has been suspended by a platform administrator',
          403
        );
      }
      result.user.role = meta.role;
      result.user.status = meta.status;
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

  const handleForgotPassword = async (
    req: Parameters<Parameters<typeof router.post>[1]>[0],
    res: Parameters<Parameters<typeof router.post>[1]>[1],
    next: Parameters<Parameters<typeof router.post>[1]>[2]
  ) => {
    try {
      const { email } = req.body as { email?: string };
      if (!email) {
        res.status(400).json({
          error: { code: 'MISSING_EMAIL', message: 'Email is required', requestId: req.requestId },
        });
        return;
      }
      const reqOrigin = req.get('origin')?.trim();
      const hostHeader = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
      const proto = (req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim();
      const baseOrigin = reqOrigin || (hostHeader ? `${proto}://${hostHeader}` : undefined);
      const result = await auth.requestPasswordReset(email, {
        redirectTo: baseOrigin ? `${baseOrigin.replace(/\/+$/, '')}/reset-password` : undefined,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  };

  router.post('/reset-password', handleForgotPassword);
  router.post('/forgot-password', handleForgotPassword);

  router.post('/verify-reset-otp', async (req, res, next) => {
    try {
      const { email, otp } = req.body as { email?: string; otp?: string };
      if (!email || !otp) {
        res.status(400).json({
          error: {
            code: 'MISSING_FIELDS',
            message: 'Email and 6-digit OTP code are required',
            requestId: req.requestId,
          },
        });
        return;
      }
      const result = await auth.verifyPasswordResetOtp(email, otp);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/confirm-password-reset', async (req, res, next) => {
    try {
      const { email, newPassword, resetToken, otp } = req.body as {
        email?: string;
        newPassword?: string;
        resetToken?: string;
        otp?: string;
      };
      if (!email || !newPassword) {
        res.status(400).json({
          error: {
            code: 'MISSING_FIELDS',
            message: 'Email and new password are required',
            requestId: req.requestId,
          },
        });
        return;
      }
      const result = await auth.confirmPasswordReset({
        email,
        newPassword,
        resetToken,
        otp,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth(auth, repo, config), async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const meta = await repo.getUserAccountMeta(
        authReq.user!.id,
        authReq.user!.email,
        config.defaultQuotaBytes,
        config.adminEmails
      );
      res.json({
        user: {
          ...authReq.user!,
          role: meta.role,
          status: meta.status,
        },
        quotaBytes: meta.quotaBytes,
        usedBytes: meta.usedBytes,
        storageMode: config.storageMode,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
