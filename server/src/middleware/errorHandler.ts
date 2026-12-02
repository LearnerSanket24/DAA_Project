import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { LcsValidationError } from '../algorithms/lcs.js';
import { EngineError } from '../engine/engineRunner.js';
import { StorageDomainError } from '../storage/types.js';
import { logStructured } from '../utils/logger.js';
import { ValidationError } from '../utils/pathSafety.js';
import type { AuthenticatedRequest } from './auth.js';

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const authReq = req as AuthenticatedRequest;
  const requestId = authReq.requestId ?? 'unknown';

  if (err instanceof multer.MulterError) {
    const status = err.code === 'LIMIT_FILE_SIZE' || err.code === 'LIMIT_PART_COUNT' ? 413 : 400;
    res.status(status).json({
      error: {
        code: err.code,
        message: err.code === 'LIMIT_FILE_SIZE' ? 'File exceeds maximum upload size limit' : err.message,
        requestId,
      },
    });
    return;
  }

  if (
    err instanceof ValidationError ||
    err instanceof LcsValidationError ||
    err instanceof StorageDomainError ||
    err instanceof EngineError
  ) {
    if (err.statusCode >= 500) {
      logStructured({
        level: 'error',
        requestId,
        event: 'domain_server_error',
        method: req.method,
        path: req.originalUrl,
        code: err.code,
        message: err.message,
      });
    }
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        requestId,
      },
    });
    return;
  }

  const message = err instanceof Error ? err.message : 'Internal server error';
  logStructured({
    level: 'error',
    requestId,
    event: 'unhandled_error',
    method: req.method,
    path: req.originalUrl,
    message,
  });

  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected server error occurred',
      requestId,
    },
  });
}
