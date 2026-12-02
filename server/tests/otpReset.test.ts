import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, type AppInstance } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { OtpMailer } from '../src/utils/mailer.js';

describe('Forgot Password & OTP Reset Flow', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  async function createTestInstance(opts?: {
    nodeEnv?: string;
    otpTtlSeconds?: number;
    mailer?: OtpMailer;
  }): Promise<AppInstance> {
    const tempDir = path.join(os.tmpdir(), `smartvault-otp-${crypto.randomUUID()}`);
    await fs.mkdir(tempDir, { recursive: true });
    const config = loadConfig({
      nodeEnv: opts?.nodeEnv ?? 'test',
      storageMode: 'local',
      localDataDir: tempDir,
      authSecret: 'test-otp-secret-12345',
      otpTtlSeconds: opts?.otpTtlSeconds ?? 600,
      otpResendCooldownSeconds: 0,
    });
    const instance = createApp(config, opts?.mailer ? { mailer: opts.mailer } : undefined);
    cleanups.push(async () => {
      instance.store.close?.();
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    });
    return instance;
  }

  it('completes 3-step OTP reset via mailer, invalidates old password, and blocks replay', async () => {
    const sentEmails: Array<{ to: string; otp: string; expiresMinutes: number }> = [];
    const mockMailer: OtpMailer = {
      isConfigured: () => true,
      async sendPasswordResetOtp(input) {
        sentEmails.push(input);
        return { delivered: true, provider: 'smtp' };
      },
    };
    const instance = await createTestInstance({ mailer: mockMailer });

    await request(instance.app)
      .post('/api/auth/register')
      .send({ email: 'otpuser@example.com', password: 'oldpassword1' })
      .expect(201);

    // Non-existent account returns generic 200 without sending email or leaking OTP
    const unknownRes = await request(instance.app)
      .post('/api/auth/forgot-password')
      .send({ email: 'nobody@example.com' });
    expect(unknownRes.status).toBe(200);
    expect(unknownRes.body.devOtp).toBeUndefined();
    expect(sentEmails).toHaveLength(0);

    // Request OTP for registered user
    const reqRes = await request(instance.app)
      .post('/api/auth/forgot-password')
      .send({ email: 'otpuser@example.com' });
    expect(reqRes.status).toBe(200);
    expect(reqRes.body.deliveryMode).toBe('email');
    expect(reqRes.body.devOtp).toBeUndefined();
    expect(sentEmails).toHaveLength(1);
    const otp = sentEmails[0].otp;
    expect(otp).toMatch(/^\d{6}$/);

    // Verify OTP -> receives single-use resetToken
    const verifyRes = await request(instance.app)
      .post('/api/auth/verify-reset-otp')
      .send({ email: 'otpuser@example.com', otp });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.verified).toBe(true);
    expect(verifyRes.body.resetToken).toBeTruthy();

    // OTP itself cannot be reused once verified
    const replayOtpRes = await request(instance.app)
      .post('/api/auth/verify-reset-otp')
      .send({ email: 'otpuser@example.com', otp });
    expect(replayOtpRes.status).toBe(400);

    // Confirm password reset with resetToken
    const confirmRes = await request(instance.app)
      .post('/api/auth/confirm-password-reset')
      .send({
        email: 'otpuser@example.com',
        newPassword: 'newpassword2',
        resetToken: verifyRes.body.resetToken,
      });
    expect(confirmRes.status).toBe(200);

    // ResetToken cannot be replayed
    const replayTokenRes = await request(instance.app)
      .post('/api/auth/confirm-password-reset')
      .send({
        email: 'otpuser@example.com',
        newPassword: 'anotherpassword3',
        resetToken: verifyRes.body.resetToken,
      });
    expect(replayTokenRes.status).toBe(400);

    // Old password rejected; new password accepted
    await request(instance.app)
      .post('/api/auth/login')
      .send({ email: 'otpuser@example.com', password: 'oldpassword1' })
      .expect(401);

    const loginNew = await request(instance.app)
      .post('/api/auth/login')
      .send({ email: 'otpuser@example.com', password: 'newpassword2' });
    expect(loginNew.status).toBe(200);
    expect(loginNew.body.accessToken).toBeTruthy();
  });

  it('enforces max OTP attempts, expiration, direct OTP confirm, and never exposes devOtp in production', async () => {
    const devInstance = await createTestInstance({ nodeEnv: 'test' });
    await request(devInstance.app)
      .post('/api/auth/register')
      .send({ email: 'locked@example.com', password: 'password123' })
      .expect(201);

    // Test 5 wrong attempts lock out the OTP
    const reqRes = await request(devInstance.app)
      .post('/api/auth/reset-password')
      .send({ email: 'locked@example.com' });
    expect(reqRes.status).toBe(200);
    expect(reqRes.body.devOtp).toMatch(/^\d{6}$/);

    const wrongOtp = reqRes.body.devOtp === '000000' ? '999999' : '000000';
    for (let i = 1; i <= 4; i++) {
      const bad = await request(devInstance.app)
        .post('/api/auth/verify-reset-otp')
        .send({ email: 'locked@example.com', otp: wrongOtp });
      expect(bad.status).toBe(400);
    }
    const fifthBad = await request(devInstance.app)
      .post('/api/auth/verify-reset-otp')
      .send({ email: 'locked@example.com', otp: wrongOtp });
    expect(fifthBad.status).toBe(429);

    // Request a fresh OTP and complete direct 1-step confirm-password-reset
    const freshReq = await request(devInstance.app)
      .post('/api/auth/forgot-password')
      .send({ email: 'locked@example.com' });
    expect(freshReq.status).toBe(200);
    await request(devInstance.app)
      .post('/api/auth/confirm-password-reset')
      .send({
        email: 'locked@example.com',
        otp: freshReq.body.devOtp,
        newPassword: 'updatedPassword99',
      })
      .expect(200);

    await request(devInstance.app)
      .post('/api/auth/login')
      .send({ email: 'locked@example.com', password: 'updatedPassword99' })
      .expect(200);

    // Expired OTP check
    const expiredInstance = await createTestInstance({ otpTtlSeconds: 0 });
    await request(expiredInstance.app)
      .post('/api/auth/register')
      .send({ email: 'exp@example.com', password: 'password123' })
      .expect(201);
    const expReq = await request(expiredInstance.app)
      .post('/api/auth/forgot-password')
      .send({ email: 'exp@example.com' });
    const expVerify = await request(expiredInstance.app)
      .post('/api/auth/verify-reset-otp')
      .send({ email: 'exp@example.com', otp: expReq.body.devOtp });
    expect(expVerify.status).toBe(400);
    expect(expVerify.body.error.code).toBe('OTP_EXPIRED');

    // Production mode never returns devOtp even without mailer
    const prodInstance = await createTestInstance({ nodeEnv: 'production' });
    await request(prodInstance.app)
      .post('/api/auth/register')
      .send({ email: 'prod@example.com', password: 'password123' })
      .expect(201);
    const prodReq = await request(prodInstance.app)
      .post('/api/auth/forgot-password')
      .send({ email: 'prod@example.com' });
    expect(prodReq.status).toBe(200);
    expect(prodReq.body.devOtp).toBeUndefined();
  });
});
