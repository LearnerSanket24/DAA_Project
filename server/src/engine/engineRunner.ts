import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { CodecName } from '../../../shared/src/types.js';

export class EngineError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(code: string, message: string, statusCode = 500) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface EngineCompressCandidate {
  codec: CodecName;
  storedBytes: number;
  durationMs: number;
  roundTripValid: boolean;
}

export interface EngineCompressResult {
  selectedCodec: CodecName;
  originalBytes: number;
  storedBytes: number;
  formatVersion: number;
  durationMs: number;
  outputBuffer: Buffer;
  candidates?: EngineCompressCandidate[];
}

export interface EngineDecompressResult {
  codec: CodecName;
  originalBytes: number;
  storedBytes: number;
  durationMs: number;
  outputBuffer: Buffer;
}

export interface EngineAnalyzeResult {
  sizeBytes: number;
  distinctSymbols: number;
  shannonEntropy: number;
  repeatRuns: number;
  durationMs: number;
  topFrequencies: Array<{ byte: number; count: number }>;
}

export interface EngineBenchmarkEntry {
  codec: CodecName;
  originalBytes: number;
  storedBytes: number;
  savingsPercent: number;
  durationMs: number;
  roundTripValid: boolean;
}

export interface EngineBenchmarkResult {
  originalBytes: number;
  winner: CodecName;
  results: EngineBenchmarkEntry[];
}

export interface EngineRunnerOptions {
  enginePath: string;
  maxConcurrency: number;
  maxQueue: number;
  timeoutMs: number;
  maxOutputBytes?: number;
}

export class EngineRunner {
  private active = 0;
  private readonly queue: Array<() => void> = [];

  constructor(private readonly opts: EngineRunnerOptions) {}

  private async acquireSlot(): Promise<void> {
    if (this.active < this.opts.maxConcurrency) {
      this.active++;
      return;
    }
    if (this.queue.length >= this.opts.maxQueue) {
      throw new EngineError(
        'ENGINE_QUEUE_FULL',
        'Compression engine is busy; please retry shortly',
        429
      );
    }
    await new Promise<void>((resolve) => {
      this.queue.push(resolve);
    });
    this.active++;
  }

  private releaseSlot(): void {
    this.active = Math.max(0, this.active - 1);
    const next = this.queue.shift();
    if (next) next();
  }

  private async withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
    const dir = path.join(os.tmpdir(), `smartvault-${crypto.randomUUID()}`);
    await fs.mkdir(dir, { recursive: true });
    try {
      return await fn(dir);
    } finally {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private execEngine(args: string[]): Promise<string> {
    return new Promise((resolve, reject) => {
      execFile(
        this.opts.enginePath,
        args,
        {
          shell: false,
          timeout: this.opts.timeoutMs,
          maxBuffer: 4 * 1024 * 1024,
          windowsHide: true,
        },
        (error, stdout, stderr) => {
          if (error) {
            const msg = stderr?.trim() || error.message || 'Engine execution failed';
            if ((error as NodeJS.ErrnoException & { killed?: boolean }).killed) {
              reject(new EngineError('ENGINE_TIMEOUT', 'Compression engine timed out', 504));
              return;
            }
            reject(new EngineError('ENGINE_FAILED', msg, 500));
            return;
          }
          resolve(stdout);
        }
      );
    });
  }

  private parseJsonOutput<T>(raw: string): T {
    const trimmed = raw.trim();
    const lastLine = trimmed.split(/\r?\n/).pop() ?? trimmed;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(lastLine) as Record<string, unknown>;
    } catch {
      throw new EngineError('ENGINE_INVALID_OUTPUT', 'Engine returned unreadable JSON output');
    }
    if (parsed.status === 'error') {
      throw new EngineError('ENGINE_REJECTED', String(parsed.error ?? 'Engine error'), 422);
    }
    return parsed as unknown as T;
  }

  async compress(
    inputBuffer: Buffer,
    codec: 'auto' | 'huffman' | 'lzw' | 'rle' | 'store' = 'auto'
  ): Promise<EngineCompressResult> {
    await this.acquireSlot();
    try {
      return await this.withTempDir(async (dir) => {
        const inFile = path.join(dir, 'input.bin');
        const outFile = path.join(dir, 'output.svlt');
        await fs.writeFile(inFile, inputBuffer);

        const maxOut = String(this.opts.maxOutputBytes ?? 128 * 1024 * 1024);
        const stdout = await this.execEngine([
          'compress',
          '--codec',
          codec,
          '--in',
          inFile,
          '--out',
          outFile,
          '--max-out',
          maxOut,
        ]);

        const meta = this.parseJsonOutput<Omit<EngineCompressResult, 'outputBuffer'>>(stdout);
        const outputBuffer = await fs.readFile(outFile);
        return {
          ...meta,
          outputBuffer,
        };
      });
    } finally {
      this.releaseSlot();
    }
  }

  async decompress(
    storedBuffer: Buffer,
    codec: CodecName | 'auto' = 'auto',
    maxOutputBytes?: number
  ): Promise<EngineDecompressResult> {
    await this.acquireSlot();
    try {
      return await this.withTempDir(async (dir) => {
        const inFile = path.join(dir, 'stored.bin');
        const outFile = path.join(dir, 'restored.bin');
        await fs.writeFile(inFile, storedBuffer);

        const maxOut = String(maxOutputBytes ?? this.opts.maxOutputBytes ?? 128 * 1024 * 1024);
        const codecFlag = codec === 'STORE' ? 'store' : 'auto';
        const stdout = await this.execEngine([
          'decompress',
          '--codec',
          codecFlag,
          '--in',
          inFile,
          '--out',
          outFile,
          '--max-out',
          maxOut,
        ]);

        const meta = this.parseJsonOutput<Omit<EngineDecompressResult, 'outputBuffer'>>(stdout);
        const outputBuffer = await fs.readFile(outFile);
        return {
          ...meta,
          outputBuffer,
        };
      });
    } finally {
      this.releaseSlot();
    }
  }

  async analyze(inputBuffer: Buffer): Promise<EngineAnalyzeResult> {
    await this.acquireSlot();
    try {
      return await this.withTempDir(async (dir) => {
        const inFile = path.join(dir, 'input.bin');
        await fs.writeFile(inFile, inputBuffer);
        const stdout = await this.execEngine(['analyze', '--in', inFile]);
        return this.parseJsonOutput<EngineAnalyzeResult>(stdout);
      });
    } finally {
      this.releaseSlot();
    }
  }

  async benchmark(inputBuffer: Buffer): Promise<EngineBenchmarkResult> {
    await this.acquireSlot();
    try {
      return await this.withTempDir(async (dir) => {
        const inFile = path.join(dir, 'input.bin');
        await fs.writeFile(inFile, inputBuffer);
        const maxOut = String(this.opts.maxOutputBytes ?? 128 * 1024 * 1024);
        const stdout = await this.execEngine([
          'benchmark',
          '--in',
          inFile,
          '--max-out',
          maxOut,
        ]);
        return this.parseJsonOutput<EngineBenchmarkResult>(stdout);
      });
    } finally {
      this.releaseSlot();
    }
  }
}
