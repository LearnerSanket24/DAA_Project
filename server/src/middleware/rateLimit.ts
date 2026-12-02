import type { NextFunction, Request, Response } from 'express';
import type { AuthenticatedRequest } from './auth.js';

interface Bucket {
  timestamps: number[];
}

export function createRateLimiter(options: { windowMs: number; maxRequests: number; disabled?: boolean }) {
  const buckets = new Map<string, Bucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    if (options.disabled) {
      next();
      return;
    }

    const authReq = req as AuthenticatedRequest;
    const key = authReq.user?.id ?? req.ip ?? 'anonymous';
    const now = Date.now();
    const cutoff = now - options.windowMs;

    const bucket = buckets.get(key) ?? { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

    if (bucket.timestamps.length >= options.maxRequests) {
      res.setHeader('Retry-After', String(Math.ceil(options.windowMs / 1000)));
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests; please try again shortly',
          requestId: authReq.requestId,
        },
      });
      return;
    }

    bucket.timestamps.push(now);
    buckets.set(key, bucket);
    next();
  };
}
