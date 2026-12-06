import { Router } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Logger } from '../../lib/logger';
import type { Mailer } from '../../lib/mailer';
import { createLoginIpRateLimiter, createLoginRateLimiters } from '../../middleware/rate-limit';
import { validate } from '../../middleware/validate';
import {
  findWorkspacesBody,
  workspaceParams,
  type FindWorkspacesBody,
  type WorkspaceParams,
} from './workspaces.schemas';
import { createWorkspaceService } from './workspaces.service';

interface Deps {
  env: Env;
  db: Db;
  mailer: Mailer;
  logger: Logger;
}

/** Public workspace routes under /api/v1/workspaces, used before signing in. */
export function createWorkspacesRouter({ env, db, mailer, logger }: Deps): Router {
  const service = createWorkspaceService({ db, env, mailer, logger });
  const router = Router();

  // Always 202 with an empty body, so it never reveals whether an address has an account.
  router.post(
    '/find',
    ...createLoginRateLimiters(env),
    validate({ body: findWorkspacesBody }),
    async (req, res) => {
      await service.find((req.body as FindWorkspacesBody).email);
      res.status(202).json({});
    },
  );

  // Per IP only: a GET has no body, so a per-email limit would put every caller in one bucket.
  router.get(
    '/:slug',
    createLoginIpRateLimiter(env),
    validate({ params: workspaceParams }),
    async (req, res) => {
      res.json(await service.lookup((req.params as WorkspaceParams).slug));
    },
  );

  return router;
}
