import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type AppInstance } from '../src/app.js';
import { loadConfig } from '../src/config.js';

describe('Cloud Platform Admin Console & RBAC', () => {
  let tempDir: string;
  let instance: AppInstance;
  let adminToken = '';
  let adminId = '';
  let userToken = '';
  let userId = '';

  beforeAll(async () => {
    tempDir = path.join(os.tmpdir(), `smartvault-admin-${crypto.randomUUID()}`);
    await fs.mkdir(tempDir, { recursive: true });
    const config = loadConfig({
      nodeEnv: 'test',
      storageMode: 'local',
      localDataDir: tempDir,
      adminEmails: ['admin@example.com'],
      defaultQuotaBytes: 10 * 1024 * 1024,
    });
    instance = createApp(config);

    const regAdmin = await request(instance.app)
      .post('/api/auth/register')
      .send({ email: 'admin@example.com', password: 'password123' });
    adminToken = regAdmin.body.accessToken;
    adminId = regAdmin.body.user.id;
    expect(regAdmin.body.user.role).toBe('admin');

    const regUser = await request(instance.app)
      .post('/api/auth/register')
      .send({ email: 'member@example.com', password: 'password123' });
    userToken = regUser.body.accessToken;
    userId = regUser.body.user.id;
    expect(regUser.body.user.role).toBe('user');
  });

  afterAll(async () => {
    instance.store.close?.();
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  });

  it('blocks non-admin access to all /api/admin endpoints with 403', async () => {
    const ov = await request(instance.app)
      .get('/api/admin/overview')
      .set('Authorization', `Bearer ${userToken}`);
    expect(ov.status).toBe(403);
    expect(ov.body.error.code).toBe('ADMIN_REQUIRED');

    const list = await request(instance.app)
      .get('/api/admin/users')
      .set('Authorization', `Bearer ${userToken}`);
    expect(list.status).toBe(403);
  });

  it('supports platform overview, user creation, quota adjustment, suspension, reconcile, audit & deletion', async () => {
    // Member uploads a file so usage & savings metrics are populated
    const up = await request(instance.app)
      .post('/api/files/upload')
      .set('Authorization', `Bearer ${userToken}`)
      .attach('files', Buffer.from('ADMIN_METRICS_ROW\n'.repeat(100)), 'secret-name.txt');
    expect(up.status).toBe(201);

    const ov = await request(instance.app)
      .get('/api/admin/overview')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(ov.status).toBe(200);
    expect(ov.body.overview.totalUsers).toBe(2);
    expect(ov.body.overview.totalFiles).toBe(1);
    expect(ov.body.overview.physicalStoredBytes).toBeGreaterThan(0);

    // Privacy check: user summary never exposes filenames
    const usersRes = await request(instance.app)
      .get('/api/admin/users')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(usersRes.status).toBe(200);
    expect(JSON.stringify(usersRes.body.users)).not.toContain('secret-name.txt');

    // Adjust quota
    const quotaPatch = await request(instance.app)
      .patch(`/api/admin/users/${userId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ quotaBytes: 50 * 1024 * 1024 });
    expect(quotaPatch.status).toBe(200);
    expect(quotaPatch.body.user.quotaBytes).toBe(50 * 1024 * 1024);

    // Suspend user -> immediately blocks API & login
    const susp = await request(instance.app)
      .patch(`/api/admin/users/${userId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'suspended' });
    expect(susp.status).toBe(200);
    expect(susp.body.user.status).toBe('suspended');

    const blockedReq = await request(instance.app)
      .get('/api/files')
      .set('Authorization', `Bearer ${userToken}`);
    expect(blockedReq.status).toBe(403);
    expect(blockedReq.body.error.code).toBe('ACCOUNT_SUSPENDED');

    // Reactivate & reconcile
    const react = await request(instance.app)
      .patch(`/api/admin/users/${userId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'active' });
    expect(react.status).toBe(200);

    const rec = await request(instance.app)
      .post(`/api/admin/users/${userId}/reconcile`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(rec.status).toBe(200);
    expect(rec.body.user.usedBytes).toBe(rec.body.user.physicalStoredBytes);

    // Self-protection guards
    const selfSuspend = await request(instance.app)
      .patch(`/api/admin/users/${adminId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'suspended' });
    expect(selfSuspend.status).toBe(400);

    const selfDelete = await request(instance.app)
      .delete(`/api/admin/users/${adminId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(selfDelete.status).toBe(400);

    // Admin provisions new user & deletes member
    const provisioned = await request(instance.app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'provisioned@example.com',
        password: 'password123',
        role: 'user',
        quotaBytes: 25 * 1024 * 1024,
      });
    expect(provisioned.status).toBe(201);

    const del = await request(instance.app)
      .delete(`/api/admin/users/${userId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(del.status).toBe(200);
    expect(del.body.purgedObjects).toBe(1);

    const audit = await request(instance.app)
      .get('/api/admin/audit-logs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(audit.status).toBe(200);
    expect(audit.body.logs.length).toBeGreaterThanOrEqual(5);
  });
});
