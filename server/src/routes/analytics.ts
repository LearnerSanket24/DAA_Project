import { type RequestHandler, Router } from 'express';
import type { AppConfig } from '../config.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import type { VaultRepository } from '../storage/types.js';

const ALLOWED_CLIENT_ALGORITHMS = new Set(['MERGE_SORT', 'BINARY_SEARCH']);

export function createAnalyticsRouter(
  repo: VaultRepository,
  config: AppConfig,
  authGuard?: RequestHandler
): Router {
  const router = Router();
  const guard: RequestHandler[] = authGuard ? [authGuard] : [];

  router.get('/analytics', ...guard, async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const analytics = await repo.getAnalytics(authReq.user!.id, config.defaultQuotaBytes);
      res.json({ analytics });
    } catch (err) {
      next(err);
    }
  });

  router.post('/metrics', ...guard, async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const { algorithm, inputSize, outputBytes, durationMs, status, errorMessage } = req.body as {
        algorithm?: string;
        inputSize?: number;
        outputBytes?: number;
        durationMs?: number;
        status?: 'SUCCESS' | 'FAILED';
        errorMessage?: string;
      };

      if (!algorithm || !ALLOWED_CLIENT_ALGORITHMS.has(algorithm)) {
        res.status(400).json({
          error: {
            code: 'INVALID_METRIC_ALGORITHM',
            message: 'Algorithm must be MERGE_SORT or BINARY_SEARCH',
            requestId: authReq.requestId,
          },
        });
        return;
      }

      if (
        typeof inputSize !== 'number' ||
        typeof durationMs !== 'number' ||
        !Number.isFinite(inputSize) ||
        !Number.isFinite(durationMs) ||
        inputSize < 0 ||
        durationMs < 0
      ) {
        res.status(400).json({
          error: {
            code: 'INVALID_METRIC_VALUES',
            message: 'Metric values must be finite non-negative numbers',
            requestId: authReq.requestId,
          },
        });
        return;
      }

      const record = await repo.recordBenchmark({
        userId: authReq.user!.id,
        algorithm,
        inputSize: Math.floor(inputSize),
        outputBytes: typeof outputBytes === 'number' && Number.isFinite(outputBytes) ? Math.max(0, Math.floor(outputBytes)) : 0,
        durationMs,
        status: status === 'FAILED' ? 'FAILED' : 'SUCCESS',
        errorMessage: errorMessage ?? null,
      });

      res.status(201).json({ benchmark: record });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
