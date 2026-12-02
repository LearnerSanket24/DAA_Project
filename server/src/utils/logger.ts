import crypto from 'node:crypto';

export interface LogEntry {
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  requestId?: string;
  event: string;
  durationMs?: number;
  [key: string]: unknown;
}

const REDACTED_KEYS = new Set([
  'authorization',
  'password',
  'token',
  'access_token',
  'refresh_token',
  'secret',
  'service_role_key',
  'apikey',
]);

function redactValue(key: string, val: unknown): unknown {
  if (REDACTED_KEYS.has(key.toLowerCase())) {
    return '[REDACTED]';
  }
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = redactValue(k, v);
    }
    return out;
  }
  return val;
}

export function createRequestId(): string {
  return crypto.randomUUID();
}

export function logStructured(entry: Omit<LogEntry, 'timestamp'>): void {
  const safe: Record<string, unknown> = {
    timestamp: new Date().toISOString(),
  };
  for (const [k, v] of Object.entries(entry)) {
    safe[k] = redactValue(k, v);
  }
  if (process.env.NODE_ENV !== 'test') {
    process.stdout.write(`${JSON.stringify(safe)}\n`);
  }
}
