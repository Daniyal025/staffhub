import type { Express } from 'express';
import { createApp, type AppDeps } from '../../src/app';
import { FixedClock } from '../../src/lib/clock';
import { createLogger } from '../../src/lib/logger';
import { createPlatformRouter } from '../../src/platform/platform.routes';
import { fakeBotCheck } from './bot-check';
import { getPlatformTestDb, getTestDb } from './db';
import { TEST_NOW } from './mailer';
import { testEnv } from './env';
import { createTestStorage, TEST_STORAGE_DIR } from './storage';

/** Builds the app on the test database. Mail it queues is read with deliverQueuedMail(). */
export function buildTestApp(overrides: Partial<AppDeps> = {}): { app: Express; deps: AppDeps } {
  const env = overrides.env ?? testEnv;
  const db = overrides.db ?? getTestDb();
  const clock = overrides.clock ?? new FixedClock(TEST_NOW);
  const logger = overrides.logger ?? createLogger(env);
  const storage = overrides.storage ?? createTestStorage();
  const deps: AppDeps = {
    env,
    db,
    clock,
    logger,
    platformRouter: createPlatformRouter({
      env,
      db,
      platform: getPlatformTestDb(),
      clock,
      logger,
      botCheck: fakeBotCheck,
      storage,
    }),
    storage,
    files: { dir: TEST_STORAGE_DIR, secret: env.FILES_SIGNING_SECRET },
    ...overrides,
  };
  return { app: createApp(deps), deps };
}
