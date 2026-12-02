import type { Express } from 'express';
import { createApp, type AppDeps } from '../../src/app';
import { FixedClock } from '../../src/lib/clock';
import { createLogger } from '../../src/lib/logger';
import { CapturingMailer } from './mailer';
import { getTestDb } from './db';
import { testEnv } from './env';
import { createTestStorage, TEST_STORAGE_DIR } from './storage';

export function buildTestApp(overrides: Partial<AppDeps> = {}): {
  app: Express;
  deps: AppDeps;
  mailer: CapturingMailer;
} {
  const env = overrides.env ?? testEnv;
  const deps: AppDeps = {
    env,
    db: getTestDb(),
    clock: new FixedClock('2026-12-02T09:00:00.000Z'),
    logger: createLogger(env),
    mailer: new CapturingMailer(),
    storage: createTestStorage(),
    files: { dir: TEST_STORAGE_DIR, secret: env.FILES_SIGNING_SECRET },
    ...overrides,
  };
  const mailer = deps.mailer instanceof CapturingMailer ? deps.mailer : new CapturingMailer();
  return { app: createApp(deps), deps, mailer };
}
