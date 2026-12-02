import type { AppConfig } from '../config.js';
import { LocalStore } from './localStore.js';
import { SupabaseStore } from './supabaseStore.js';
import type { AuthService, VaultRepository } from './types.js';

export type StoreBundle = {
  repo: VaultRepository;
  auth: AuthService;
  close?: () => void;
};

export function createStore(config: AppConfig): StoreBundle {
  if (config.storageMode === 'supabase') {
    const store = new SupabaseStore(
      config.supabaseUrl,
      config.supabaseAnonKey,
      config.supabaseServiceRoleKey,
      config.supabaseBucket
    );
    return { repo: store, auth: store };
  }
  const local = new LocalStore(config.localDataDir, config.authSecret, config.defaultQuotaBytes);
  return {
    repo: local,
    auth: local,
    close: () => local.close(),
  };
}
