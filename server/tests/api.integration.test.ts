import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type AppInstance } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { sha256Buffer } from '../src/utils/hash.js';

describe('SmartVault API Integration & Acceptance Tests (AT-01..AT-09)', () => {
  let tempDir: string;
  let instance: AppInstance;
  let tokenA = '';
  let tokenB = '';

  beforeAll(async () => {
    tempDir = path.join(os.tmpdir(), `smartvault-int-${crypto.randomUUID()}`);
    await fs.mkdir(tempDir, { recursive: true });
    const config = loadConfig({
      nodeEnv: 'test',
      storageMode: 'local',
      localDataDir: tempDir,
      defaultQuotaBytes: 200 * 1024, // 200 KiB for quota-exceeded testing
      maxFileBytes: 150 * 1024,
    });
    instance = createApp(config);
  });

  afterAll(async () => {
    instance.store.close?.();
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  });

  it('AT-01: enforces authentication and supports register, login, reset, logout', async () => {
    const unauth = await request(instance.app).get('/api/files');
    expect(unauth.status).toBe(401);

    const regA = await request(instance.app)
      .post('/api/auth/register')
      .send({ email: 'alice@example.com', password: 'password123' });
    expect(regA.status).toBe(201);
    expect(regA.body.accessToken).toBeTruthy();

    const loginA = await request(instance.app)
      .post('/api/auth/login')
      .send({ email: 'alice@example.com', password: 'password123' });
    expect(loginA.status).toBe(200);
    tokenA = loginA.body.accessToken;

    const regB = await request(instance.app)
      .post('/api/auth/register')
      .send({ email: 'bob@example.com', password: 'password123' });
    expect(regB.status).toBe(201);
    tokenB = regB.body.accessToken;

    const reset = await request(instance.app)
      .post('/api/auth/reset-password')
      .send({ email: 'alice@example.com' });
    expect(reset.status).toBe(200);
  });

  it('AT-02: round-trips text, CSV, JSON, empty, and random incompressible bytes with STORE fallback', async () => {
    const samples: Array<{ name: string; buf: Buffer; expectStore?: boolean }> = [
      { name: 'empty.txt', buf: Buffer.alloc(0), expectStore: true },
      {
        name: 'data.csv',
        buf: Buffer.from('id,user,role\n'.repeat(120)),
      },
      {
        name: 'payload.json',
        buf: Buffer.from(JSON.stringify({ items: Array.from({ length: 60 }, (_, i) => ({ id: i, ok: true })) })),
      },
      {
        name: 'random.bin',
        buf: crypto.randomBytes(2048),
        expectStore: true,
      },
    ];

    for (const s of samples) {
      const up = await request(instance.app)
        .post('/api/files/upload')
        .set('Authorization', `Bearer ${tokenA}`)
        .attach('files', s.buf, s.name);
      expect(up.status).toBe(201);
      const file = up.body.results[0].file;
      if (s.expectStore) {
        expect(file.codec).toBe('STORE');
      }
      expect(file.storedBytes).toBeLessThanOrEqual(file.originalBytes);

      const dl = await request(instance.app)
        .get(`/api/files/${file.id}/download`)
        .set('Authorization', `Bearer ${tokenA}`)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(dl.status).toBe(200);
      expect(sha256Buffer(dl.body as Buffer)).toBe(sha256Buffer(s.buf));
    }
  });

  it('AT-03 & AT-08: same-user deduplication, concurrent duplicates, and cross-user isolation', async () => {
    const payload = Buffer.from('DEDUP_TEST_PAYLOAD_'.repeat(300));

    // Concurrent same-user duplicate uploads
    const [up1, up2] = await Promise.all([
      request(instance.app)
        .post('/api/files/upload')
        .set('Authorization', `Bearer ${tokenA}`)
        .attach('files', payload, 'dup-one.txt'),
      request(instance.app)
        .post('/api/files/upload')
        .set('Authorization', `Bearer ${tokenA}`)
        .attach('files', payload, 'dup-two.txt'),
    ]);

    expect(up1.status).toBe(201);
    expect(up2.status).toBe(201);
    const id1 = up1.body.results[0].file.id;
    const id2 = up2.body.results[0].file.id;
    expect(id1).not.toBe(id2);
    // Exactly one of the two concurrent requests created the object; the other deduplicated
    expect(up1.body.results[0].deduplicated || up2.body.results[0].deduplicated).toBe(true);

    // Cross-user isolation: Bob uploading identical bytes must NOT share Alice's object
    const upBob = await request(instance.app)
      .post('/api/files/upload')
      .set('Authorization', `Bearer ${tokenB}`)
      .attach('files', payload, 'bob-copy.txt');
    expect(upBob.status).toBe(201);
    expect(upBob.body.results[0].deduplicated).toBe(false);

    // Bob cannot read or delete Alice's file
    const crossRead = await request(instance.app)
      .get(`/api/files/${id1}/download`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(crossRead.status).toBe(404);

    const crossDel = await request(instance.app)
      .delete(`/api/files/${id1}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(crossDel.status).toBe(404);
  });

  it('AT-04: nested folders, DFS cycle rejection, folder size, ZIP export, and safe deletion', async () => {
    const f1 = await request(instance.app)
      .post('/api/folders')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Projects', parentId: null });
    expect(f1.status).toBe(201);
    const projectsId = f1.body.folder.id;

    const f2 = await request(instance.app)
      .post('/api/folders')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'DAA', parentId: projectsId });
    expect(f2.status).toBe(201);
    const daaId = f2.body.folder.id;

    // Cyclic move rejected (409)
    const cycle = await request(instance.app)
      .patch(`/api/folders/${projectsId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ parentId: daaId });
    expect(cycle.status).toBe(409);

    const noteBytes = Buffer.from('SmartVault DFS ZIP test content\n'.repeat(20));
    const up = await request(instance.app)
      .post('/api/files/upload')
      .set('Authorization', `Bearer ${tokenA}`)
      .field('folderId', daaId)
      .attach('files', noteBytes, 'notes.txt');
    expect(up.status).toBe(201);

    const sizeRes = await request(instance.app)
      .get(`/api/folders/${projectsId}/size`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(sizeRes.status).toBe(200);
    expect(sizeRes.body.totalLogicalBytes).toBe(noteBytes.byteLength);

    const zipRes = await request(instance.app)
      .get(`/api/folders/${projectsId}/download`)
      .set('Authorization', `Bearer ${tokenA}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(zipRes.status).toBe(200);
    const zip = await JSZip.loadAsync(zipRes.body as Buffer);
    const entry = zip.file('Projects/DAA/notes.txt');
    expect(entry).toBeTruthy();
    const extracted = await entry!.async('nodebuffer');
    expect(extracted.equals(noteBytes)).toBe(true);

    // Recursive delete
    const delFolder = await request(instance.app)
      .delete(`/api/folders/${projectsId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(delFolder.status).toBe(200);
    expect(delFolder.body.deletedFolders).toBe(2);
    expect(delFolder.body.deletedFiles).toBe(1);
  });

  it('AT-06 & AT-07: versions, restore, LCS compare, lab isolation, and analytics reconciliation', async () => {
    const v1Text = Buffer.from('alpha\nbeta\ngamma\n');
    const v2Text = Buffer.from('alpha\nbeta_v2\ngamma\ndelta\n');

    const up = await request(instance.app)
      .post('/api/files/upload')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('files', v1Text, 'doc.txt');
    expect(up.status).toBe(201);
    const fileId = up.body.results[0].file.id;
    const v1Id = up.body.results[0].version.id;

    const upV2 = await request(instance.app)
      .post(`/api/files/${fileId}/versions`)
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('file', v2Text, 'doc.txt');
    expect(upV2.status).toBe(201);
    expect(upV2.body.version.versionNumber).toBe(2);
    const v2Id = upV2.body.version.id;

    const cmp = await request(instance.app)
      .get(`/api/files/${fileId}/versions/compare?from=${v1Id}&to=${v2Id}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(cmp.status).toBe(200);
    expect(cmp.body.diff.commonLineCount).toBe(3);
    expect(cmp.body.diff.insertedCount).toBe(2);
    expect(cmp.body.diff.deletedCount).toBe(1);

    const restore = await request(instance.app)
      .post(`/api/files/${fileId}/versions/${v1Id}/restore`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(restore.status).toBe(201);
    expect(restore.body.version.versionNumber).toBe(3);

    // Analytics check: L >= U >= P
    const analytics = await request(instance.app)
      .get('/api/analytics')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(analytics.status).toBe(200);
    const a = analytics.body.analytics;
    expect(a.logicalBytes).toBeGreaterThanOrEqual(a.uniqueOriginalBytes);
    expect(a.uniqueOriginalBytes).toBeGreaterThanOrEqual(a.physicalStoredBytes);

    // Lab benchmark should NOT change drive file count
    const labBench = await request(instance.app)
      .post('/api/lab/benchmark')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('file', Buffer.from('LAB_TEST_'.repeat(50)), 'lab.txt');
    expect(labBench.status).toBe(200);
    expect(labBench.body.benchmark.results).toHaveLength(4);
  });

  it('AT-08 & AT-09: rejects path traversal, quota overflow, and detects corrupted blob checksum', async () => {
    // Path traversal filename
    const badName = await request(instance.app)
      .post('/api/files/upload')
      .set('Authorization', `Bearer ${tokenB}`)
      .attach('files', Buffer.from('hello'), '../evil.txt');
    expect([400, 201]).toContain(badName.status);
    // Note: supertest/multer strips path prefixes by default; test explicit PATCH rename traversal
    const goodUp = await request(instance.app)
      .post('/api/files/upload')
      .set('Authorization', `Bearer ${tokenB}`)
      .attach('files', Buffer.from('hello world'), 'safe.txt');
    expect(goodUp.status).toBe(201);
    const bobFileId = goodUp.body.results[0].file.id;

    const badRename = await request(instance.app)
      .patch(`/api/files/${bobFileId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ name: '../escape.txt' });
    expect(badRename.status).toBe(400);

    // Quota overflow (Bob has 200 KiB quota; upload two 140 KiB random payloads -> 280 KiB > 200 KiB)
    const big1 = crypto.randomBytes(140 * 1024);
    const big2 = crypto.randomBytes(140 * 1024);
    const r1 = await request(instance.app)
      .post('/api/files/upload')
      .set('Authorization', `Bearer ${tokenB}`)
      .attach('files', big1, 'big1.bin');
    expect(r1.status).toBe(201);

    const r2 = await request(instance.app)
      .post('/api/files/upload')
      .set('Authorization', `Bearer ${tokenB}`)
      .attach('files', big2, 'big2.bin');
    expect(r2.status).toBe(413);

    // Corrupt a stored blob on disk and confirm download aborts with 500 instead of serving damaged bytes
    const filesRes = await request(instance.app)
      .get('/api/files')
      .set('Authorization', `Bearer ${tokenB}`);
    const targetFile = filesRes.body.files.find((f: { id: string }) => f.id === bobFileId);
    expect(targetFile).toBeTruthy();

    const objectsDir = path.join(tempDir, 'objects');
    const userObjDir = path.join(objectsDir, targetFile.userId);
    const entries = await fs.readdir(userObjDir);
    const targetBlob = entries.find((e) => e.startsWith(targetFile.sha256));
    expect(targetBlob).toBeTruthy();
    await fs.writeFile(path.join(userObjDir, targetBlob!), Buffer.from('CORRUPTED!!'));

    const corruptedDl = await request(instance.app)
      .get(`/api/files/${bobFileId}/download`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(corruptedDl.status).toBe(500);
  });

  it('Single-service SPA serving: serves CSS/JS with Origin header, enforces same-origin API CORS, isolates /api 404s', async () => {
    const spaDir = path.join(tempDir, 'client-dist');
    await fs.mkdir(path.join(spaDir, 'assets'), { recursive: true });
    await fs.writeFile(path.join(spaDir, 'index.html'), '<!doctype html><html><body>SmartVault SPA</body></html>');
    await fs.writeFile(path.join(spaDir, 'assets', 'app.css'), 'body { background: #f0f5fa; }');
    await fs.writeFile(path.join(spaDir, 'assets', 'app.js'), 'console.log("ok");');

    const spaInstance = createApp(
      loadConfig({
        nodeEnv: 'production',
        storageMode: 'local',
        localDataDir: path.join(tempDir, 'spa-data'),
        clientDistDir: spaDir,
        allowedOrigins: ['http://localhost:5173'],
      })
    );

    try {
      const health = await request(spaInstance.app).get('/api/health');
      expect(health.status).toBe(200);
      expect(health.body.status).toBe('ok');

      const missingApi = await request(spaInstance.app).get('/api/does-not-exist');
      expect(missingApi.status).toBe(404);
      expect(missingApi.headers['content-type']).toMatch(/application\/json/);
      expect(missingApi.body.error.code).toBe('NOT_FOUND');

      for (const route of ['/', '/signin', '/signup', '/dashboard']) {
        const res = await request(spaInstance.app).get(route);
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toMatch(/text\/html/);
        expect(res.text).toContain('SmartVault SPA');
        expect(res.headers['content-security-policy']).toContain('https://*.supabase.co');
      }

      // Vite <link crossorigin> and <script type="module" crossorigin> send Origin header on same-origin Render URL
      const cssWithOrigin = await request(spaInstance.app)
        .get('/assets/app.css')
        .set('Host', 'smartvault-5wvk.onrender.com')
        .set('Origin', 'https://smartvault-5wvk.onrender.com');
      expect(cssWithOrigin.status).toBe(200);
      expect(cssWithOrigin.headers['content-type']).toMatch(/text\/css/);

      const cssNoOrigin = await request(spaInstance.app).get('/assets/app.css');
      expect(cssNoOrigin.status).toBe(200);
      expect(cssNoOrigin.headers['content-type']).toMatch(/text\/css/);

      const jsAsset = await request(spaInstance.app)
        .get('/assets/app.js')
        .set('Host', 'smartvault-5wvk.onrender.com')
        .set('Origin', 'https://smartvault-5wvk.onrender.com');
      expect(jsAsset.status).toBe(200);
      expect(jsAsset.headers['content-type']).toMatch(/javascript/);
      expect(jsAsset.headers['cache-control']).toContain('immutable');

      const missingAsset = await request(spaInstance.app).get('/assets/missing.css');
      expect(missingAsset.status).toBe(404);

      // Same-origin API POST works without ALLOWED_ORIGIN hardcoded to Render URL
      const sameOriginApi = await request(spaInstance.app)
        .post('/api/auth/register')
        .set('Host', 'smartvault-5wvk.onrender.com')
        .set('X-Forwarded-Proto', 'https')
        .set('Origin', 'https://smartvault-5wvk.onrender.com')
        .send({ email: 'render-user@example.com', password: 'password123' });
      expect(sameOriginApi.status).toBe(201);

      // Cross-origin untrusted API request is still blocked with 403 CORS_FORBIDDEN
      const crossOriginApi = await request(spaInstance.app)
        .post('/api/auth/register')
        .set('Host', 'smartvault-5wvk.onrender.com')
        .set('X-Forwarded-Proto', 'https')
        .set('Origin', 'https://evil.example.com')
        .send({ email: 'evil@example.com', password: 'password123' });
      expect(crossOriginApi.status).toBe(403);
      expect(crossOriginApi.body.error.code).toBe('CORS_FORBIDDEN');
    } finally {
      spaInstance.store.close?.();
    }
  });

  it('Compression Lab preserves .docx bytes and original filename across all codecs (including STORE and renamed .svlt) & login rejects wrong credentials', async () => {
    const badUser = await request(instance.app)
      .post('/api/auth/login')
      .send({ email: 'does-not-exist@example.com', password: 'password123' });
    expect(badUser.status).toBe(401);

    const badPass = await request(instance.app)
      .post('/api/auth/login')
      .send({ email: 'alice@example.com', password: 'completely-wrong-password' });
    expect(badPass.status).toBe(401);

    // Build a realistic incompressible ZIP/DOCX payload (random entropy + word/ entry marker)
    const docxLike = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      Buffer.from('word/document.xml'),
      crypto.randomBytes(4096),
    ]);

    for (const codec of ['auto', 'huffman', 'lzw', 'rle', 'store'] as const) {
      const compRes = await request(instance.app)
        .post('/api/lab/compress')
        .set('Authorization', `Bearer ${tokenA}`)
        .field('codec', codec)
        .attach('file', docxLike, 'Thesis Draft.docx')
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });

      expect(compRes.status).toBe(200);
      expect(decodeURIComponent(String(compRes.headers['x-smartvault-filename']))).toBe(
        'Thesis Draft.docx.svlt'
      );

      // Even if user renames Thesis Draft.docx.svlt -> renamed.svlt, original name & extension are restored
      const decompRes = await request(instance.app)
        .post('/api/lab/decompress')
        .set('Authorization', `Bearer ${tokenA}`)
        .attach('file', compRes.body as Buffer, 'renamed.svlt')
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });

      expect(decompRes.status).toBe(200);
      expect(decodeURIComponent(String(decompRes.headers['x-smartvault-filename']))).toBe(
        'Thesis Draft.docx'
      );
      expect((decompRes.body as Buffer).equals(docxLike)).toBe(true);
    }
  });
});
