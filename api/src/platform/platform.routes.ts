import { Router } from 'express';
import type { Env } from '../config/env';
import type { Db } from '../db/db';
import type { BotCheck } from '../lib/bot-check';
import type { Clock } from '../lib/clock';
import type { Logger } from '../lib/logger';
import { createLoginIpRateLimiter } from '../middleware/rate-limit';
import type { PlatformDb } from './platform-db';
import { checkWorkspaceAvailability } from './signup/availability';

export interface PlatformRouterDeps {
  env: Env;
  db: Db;
  platform: PlatformDb;
  clock: Clock;
  logger: Logger;
  botCheck: BotCheck;
}

/**
 * Public routes that act across organisations (sign-up, sandboxes), mounted at /api/v1. They run on the
 * platform pool, so app.ts takes this router as a dependency instead of importing platform code.
 */
export function createPlatformRouter(deps: PlatformRouterDeps): Router {
  const { env, platform } = deps;
  const router = Router();

  // Always 200: a malformed name is an answer ("invalid"), not a bad request.
  router.get('/signup/workspace-availability', createLoginIpRateLimiter(env), async (req, res) => {
    res.json(await checkWorkspaceAvailability(platform, req.query.workspace));
  });

  return router;
}
