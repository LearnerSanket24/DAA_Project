import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  binarySearchExactFilename,
  buildFilenameIndex,
} from '../../shared/src/algorithms/binarySearch.js';
import { sortDriveFilesMeasured } from '../../shared/src/algorithms/mergeSort.js';
import type { DriveFileRecord } from '../../shared/src/types.js';
import { createApp, type AppInstance } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { sha256Buffer } from '../src/utils/hash.js';

describe('Performance, Reliability & Security Verification (AT-05, AT-08, AT-09, AT-10)', () => {
  let tempDir: string;
  let instance: AppInstance;
  let token = '';

  beforeAll(async () => {
    tempDir = path.join(os.tmpdir(), `smartvault-perf-${crypto.randomUUID()}`);
    await fs.mkdir(tempDir, { recursive: true });
    const config = loadConfig({
      nodeEnv: 'test',
      storageMode: 'local',
      localDataDir: tempDir,
      defaultQuotaBytes: 20 * 1024 * 1024,
      maxFileBytes: 5 * 1024 * 1024,
    });
    instance = createApp(config);
    const reg = await request(instance.app)
      .post('/api/auth/register')
      .send({ email: 'perf@example.com', password: 'password123' });
    token = reg.body.accessToken;
  });

  afterAll(async () => {
    instance.store.close?.();
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  });

  it('AT-05 & AT-10: sorts and searches 1,000 records well under 1 second', () => {
    const records: DriveFileRecord[] = Array.from({ length: 1000 }, (_, i) => ({
      id: `id-${i}`,
      userId: 'u1',
      folderId: i % 5 === 0 ? null : `folder-${i % 10}`,
      folderPath: i % 5 === 0 ? '/' : `/Dir${i % 10}`,
      name: `file_${String((i * 37) % 500).padStart(3, '0')}.txt`,
      currentVersionId: `v-${i}`,
      versionNumber: 1,
      originalBytes: 1024 + (i % 5000),
      storedBytes: 512 + (i % 2500),
      codec: 'HUFFMAN',
      savingsPercent: 50,
      sha256: 'deadbeef',
      mimeType: 'text/plain',
      createdAt: new Date(Date.now() - i * 1000).toISOString(),
      updatedAt: new Date(Date.now() - i * 500).toISOString(),
    }));

    const sortRes = sortDriveFilesMeasured(records, 'name', 'asc');
    expect(sortRes.result).toHaveLength(1000);
    expect(sortRes.durationMs).toBeLessThan(1000);

    const index = buildFilenameIndex(records);
    const searchRes = binarySearchExactFilename(index.sortedByName, 'file_042.txt');
    expect(searchRes.result.length).toBe(2);
    expect(searchRes.durationMs).toBeLessThan(1000);
  });

  it('AT-10: completes 1 MiB upload and download round-trip within 15 seconds', async () => {
    const oneMiB = Buffer.from('SMARTVAULT_1MIB_BENCHMARK_LINE_0123456789\n'.repeat(25000));
    expect(oneMiB.byteLength).toBeGreaterThanOrEqual(1024 * 1024);

    const tUp0 = performance.now();
    const up = await request(instance.app)
      .post('/api/files/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('files', oneMiB, 'benchmark-1mib.txt');
    const upMs = performance.now() - tUp0;
    expect(up.status).toBe(201);
    expect(upMs).toBeLessThan(15_000);

    const fileId = up.body.results[0].file.id;
    const tDl0 = performance.now();
    const dl = await request(instance.app)
      .get(`/api/files/${fileId}/download`)
      .set('Authorization', `Bearer ${token}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    const dlMs = performance.now() - tDl0;
    expect(dl.status).toBe(200);
    expect(dlMs).toBeLessThan(15_000);
    expect(sha256Buffer(dl.body as Buffer)).toBe(sha256Buffer(oneMiB));
  });

  it('AT-09: handles engine failure without leaving dangling visible files', async () => {
    const failDir = path.join(os.tmpdir(), `smartvault-fail-${crypto.randomUUID()}`);
    await fs.mkdir(failDir, { recursive: true });
    const badInstance = createApp(
      loadConfig({
        nodeEnv: 'test',
        storageMode: 'local',
        localDataDir: failDir,
        enginePath: path.join(failDir, 'nonexistent-engine.exe'),
      })
    );

    try {
      const reg = await request(badInstance.app)
        .post('/api/auth/register')
        .send({ email: 'fail@example.com', password: 'password123' });
      const badToken = reg.body.accessToken;

      const up = await request(badInstance.app)
        .post('/api/files/upload')
        .set('Authorization', `Bearer ${badToken}`)
        .attach('files', Buffer.from('test content'), 'broken.txt');
      expect(up.status).toBe(500);

      // Multi-file upload where all files hit internal engine failure must also return 500 (not 400)
      const multiUp = await request(badInstance.app)
        .post('/api/files/upload')
        .set('Authorization', `Bearer ${badToken}`)
        .attach('files', Buffer.from('test content 1'), 'broken1.txt')
        .attach('files', Buffer.from('test content 2'), 'broken2.txt');
      expect(multiUp.status).toBe(500);
      expect(multiUp.body.error.code).toBe('ENGINE_FAILED');

      const list = await request(badInstance.app)
        .get('/api/files')
        .set('Authorization', `Bearer ${badToken}`);
      expect(list.status).toBe(200);
      expect(list.body.files).toHaveLength(0);

      const analytics = await request(badInstance.app)
        .get('/api/analytics')
        .set('Authorization', `Bearer ${badToken}`);
      expect(analytics.body.analytics.recentBenchmarks[0].status).toBe('FAILED');
    } finally {
      badInstance.store.close?.();
      await fs.rm(failDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('AT-08: client production bundle contains no server secrets', async () => {
    const thisDir = path.dirname(fileURLToPath(import.meta.url));
    const distDir = path.resolve(thisDir, '..', '..', 'client', 'dist', 'assets');
    const files = await fs.readdir(distDir);
    for (const f of files) {
      const content = await fs.readFile(path.join(distDir, f), 'utf8');
      expect(content).not.toContain('smartvault-dev-secret');
      expect(content).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
    }
  });
});
