import type { AppConfig } from '../config.js';
import { createOtpMailer, type OtpMailer } from '../utils/mailer.js';
import { LocalStore } from './localStore.js';
import { SupabaseStore } from './supabaseStore.js';
import type { AuthService, VaultRepository } from './types.js';

export type StoreBundle = {
  repo: VaultRepository;
  auth: AuthService;
  close?: () => void;
};

export function createStore(config: AppConfig, mailerOverride?: OtpMailer): StoreBundle {
  const mailer = mailerOverride ?? createOtpMailer(config);
  const otpOptions = {
    authSecret: config.authSecret,
    mailer,
    nodeEnv: config.nodeEnv,
    otpTtlSeconds: config.otpTtlSeconds,
    otpResendCooldownSeconds: config.otpResendCooldownSeconds,
  };

  if (config.storageMode === 'supabase') {
    const store = new SupabaseStore(
      config.supabaseUrl,
      config.supabaseAnonKey,
      config.supabaseServiceRoleKey,
      config.supabaseBucket,
      otpOptions
    );
    return { repo: store, auth: store };
  }
  const local = new LocalStore(
    config.localDataDir,
    config.authSecret,
    config.defaultQuotaBytes,
    otpOptions
  );
  return {
    repo: local,
    auth: local,
    close: () => local.close(),
  };
}
