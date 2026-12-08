import { Router, type Request, type RequestHandler } from 'express';
import type { Env } from '../../config/env';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import { pageQuery, type PageQuery } from '../../lib/pagination';
import type { FileStorage } from '../../lib/storage';
import { validate } from '../../middleware/validate';
import type { PlatformDb } from '../platform-db';
import { createConsoleService, type ConsoleActor } from './console.service';
import {
  suspendBody,
  workspaceIdParams,
  workspaceListQuery,
  type SuspendBody,
  type WorkspaceListQuery,
} from './operator.schemas';

function actorOf(req: Request): ConsoleActor {
  if (!req.operator) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue');
  return { operatorId: req.operator.id, ip: req.ip ?? null };
}

const idOf = (req: Request): string => (req.params as { id: string }).id;

/** The operator console, mounted at /api/v1/operator. Every route needs an operator token. */
export function createConsoleRouter(deps: {
  env: Env;
  platform: PlatformDb;
  storage: FileStorage;
  clock: Clock;
  requireOperator: RequestHandler;
}): Router {
  const service = createConsoleService(deps);
  const router = Router();
  router.use(deps.requireOperator);

  router.get('/overview', async (_req, res) => {
    res.json(await service.overview());
  });

  router.get('/workspaces', validate({ query: workspaceListQuery }), async (req, res) => {
    const { page, pageSize, ...filter } = req.validatedQuery as WorkspaceListQuery;
    res.json(await service.list(filter, { page, pageSize }));
  });

  router.get('/workspaces/:id', validate({ params: workspaceIdParams }), async (req, res) => {
    res.json(await service.get(idOf(req)));
  });

  router.post(
    '/workspaces/:id/suspend',
    validate({ params: workspaceIdParams, body: suspendBody }),
    async (req, res) => {
      const { reason } = req.body as SuspendBody;
      res.json(await service.suspend(actorOf(req), idOf(req), reason));
    },
  );

  router.post(
    '/workspaces/:id/reactivate',
    validate({ params: workspaceIdParams }),
    async (req, res) => {
      res.json(await service.reactivate(actorOf(req), idOf(req)));
    },
  );

  router.get('/audit-log', validate({ query: pageQuery }), async (req, res) => {
    res.json(await service.auditLog(req.validatedQuery as PageQuery));
  });

  return router;
}
