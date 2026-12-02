import type { Express } from 'express';
import { createApp, type AppDeps } from '../../src/app';
import { FixedClock } from '../../src/lib/clock';
import { createLogger } from '../../src/lib/logger';
import { getTestDb } from './db';
import { testEnv } from './env';

export function buildTestApp(overrides: Partial<AppDeps> = {}): { app: Express; deps: AppDeps } {
  const env = overrides.env ?? testEnv;
  const deps: AppDeps = {
    env,
    db: getTestDb(),
    clock: new FixedClock('2026-12-02T09:00:00.000Z'),
    logger: createLogger(env),
    ...overrides,
  };
  return { app: createApp(deps), deps };
}
