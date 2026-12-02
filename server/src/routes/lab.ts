import { Router } from 'express';
import multer from 'multer';
import type { AppConfig } from '../config.js';
import type { EngineRunner } from '../engine/engineRunner.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import type { VaultRepository } from '../storage/types.js';
import { buildContentDisposition } from '../utils/pathSafety.js';

export function createLabRouter(
  repo: VaultRepository,
  engine: EngineRunner,
  config: AppConfig
): Router {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxFileBytes, files: 1 },
  });

  router.post('/analyze', upload.single('file'), async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      if (!req.file) {
        res.status(400).json({
          error: { code: 'NO_FILE', message: 'Please provide a file to analyze', requestId: authReq.requestId },
        });
        return;
      }
      const analysis = await engine.analyze(req.file.buffer);
      res.json({ analysis, filename: req.file.originalname });
    } catch (err) {
      next(err);
    }
  });

  router.post('/benchmark', upload.single('file'), async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      if (!req.file) {
        res.status(400).json({
          error: { code: 'NO_FILE', message: 'Please provide a file to benchmark', requestId: authReq.requestId },
        });
        return;
      }
      const benchmark = await engine.benchmark(req.file.buffer);
      const huffman = benchmark.results.find((r) => r.codec === 'HUFFMAN');
      if (huffman) {
        await repo
          .recordBenchmark({
            userId: authReq.user!.id,
            algorithm: 'HUFFMAN',
            inputSize: huffman.originalBytes,
            outputBytes: huffman.storedBytes,
            durationMs: huffman.durationMs,
            status: huffman.roundTripValid ? 'SUCCESS' : 'FAILED',
          })
          .catch(() => undefined);
      }
      res.json({ benchmark, filename: req.file.originalname });
    } catch (err) {
      next(err);
    }
  });

  router.post('/compress', upload.single('file'), async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      if (!req.file) {
        res.status(400).json({
          error: { code: 'NO_FILE', message: 'Please provide a file to compress', requestId: authReq.requestId },
        });
        return;
      }
      const rawCodec = typeof req.body?.codec === 'string' ? req.body.codec.toLowerCase() : 'auto';
      const codec = (['auto', 'huffman', 'lzw', 'rle', 'store'].includes(rawCodec)
        ? rawCodec
        : 'auto') as 'auto' | 'huffman' | 'lzw' | 'rle' | 'store';

      const result = await engine.compress(req.file.buffer, codec);
      if (codec === 'huffman' || result.selectedCodec === 'HUFFMAN') {
        await repo
          .recordBenchmark({
            userId: authReq.user!.id,
            algorithm: 'HUFFMAN',
            inputSize: result.originalBytes,
            outputBytes: result.storedBytes,
            durationMs: result.durationMs,
            status: 'SUCCESS',
          })
          .catch(() => undefined);
      }

      const ext = result.selectedCodec === 'STORE' ? '' : '.svlt';
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-SmartVault-Codec', result.selectedCodec);
      res.setHeader('X-SmartVault-Original-Bytes', String(result.originalBytes));
      res.setHeader('X-SmartVault-Stored-Bytes', String(result.storedBytes));
      res.setHeader('X-SmartVault-Duration-Ms', String(result.durationMs));
      res.setHeader('Access-Control-Expose-Headers', 'X-SmartVault-Codec, X-SmartVault-Original-Bytes, X-SmartVault-Stored-Bytes, X-SmartVault-Duration-Ms, Content-Disposition');
      res.setHeader('Content-Disposition', buildContentDisposition(`${req.file.originalname}${ext}`));
      res.send(result.outputBuffer);
    } catch (err) {
      next(err);
    }
  });

  router.post('/decompress', upload.single('file'), async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      if (!req.file) {
        res.status(400).json({
          error: { code: 'NO_FILE', message: 'Please provide a .svlt file to decompress', requestId: authReq.requestId },
        });
        return;
      }
      const result = await engine.decompress(req.file.buffer, 'auto', config.maxFileBytes * 2);
      const cleanName = req.file.originalname.replace(/\.svlt$/i, '') || 'restored.bin';

      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-SmartVault-Codec', result.codec);
      res.setHeader('X-SmartVault-Original-Bytes', String(result.originalBytes));
      res.setHeader('X-SmartVault-Stored-Bytes', String(result.storedBytes));
      res.setHeader('X-SmartVault-Duration-Ms', String(result.durationMs));
      res.setHeader('Access-Control-Expose-Headers', 'X-SmartVault-Codec, X-SmartVault-Original-Bytes, X-SmartVault-Stored-Bytes, X-SmartVault-Duration-Ms, Content-Disposition');
      res.setHeader('Content-Disposition', buildContentDisposition(cleanName));
      res.send(result.outputBuffer);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
