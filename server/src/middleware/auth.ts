import type { NextFunction, Request, Response } from 'express';
import type { AppConfig } from '../config.js';
import type { AuthService, AuthUser, VaultRepository } from '../storage/types.js';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      user?: AuthUser;
      accessToken?: string;
    }
  }
}

export type AuthenticatedRequest = Request;

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

export function requireAuth(authService: AuthService, repo?: VaultRepository, config?: AppConfig) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Authentication required',
          requestId: req.requestId,
        },
      });
      return;
    }

    try {
      const user = await authService.verifyAccessToken(token);
      if (!user) {
        res.status(401).json({
          error: {
            code: 'INVALID_TOKEN',
            message: 'Session token is invalid or expired',
            requestId: req.requestId,
          },
        });
        return;
      }

      if (repo && config) {
        const meta = await repo.getUserAccountMeta(
          user.id,
          user.email,
          config.defaultQuotaBytes,
          config.adminEmails
        );
        user.role = meta.role;
        user.status = meta.status;
      }

      if (user.status === 'suspended') {
        res.status(403).json({
          error: {
            code: 'ACCOUNT_SUSPENDED',
            message: 'Your account has been suspended by a platform administrator',
            requestId: req.requestId,
          },
        });
        return;
      }

      req.user = user;
      req.accessToken = token;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Authentication required',
        requestId: req.requestId,
      },
    });
    return;
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({
      error: {
        code: 'ADMIN_REQUIRED',
        message: 'Administrator privileges are required for this operation',
        requestId: req.requestId,
      },
    });
    return;
  }
  next();
}
