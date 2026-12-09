import { Router, type Request } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { authOf, createRequireAuth } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import type { LeaveService, Viewer } from './leave.service';
import {
  balancesQuery,
  idParams,
  ownRequestsQuery,
  submitLeaveBody,
  workingDaysQuery,
  type BalancesQuery,
  type OwnRequestsQuery,
  type SubmitLeaveBody,
  type WorkingDaysQuery,
} from './leave.schemas';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  service: LeaveService;
}

const viewerOf = (req: Request): Viewer => {
  const auth = authOf(req);
  return { orgId: auth.orgId, userId: auth.userId, role: auth.role };
};

const idOf = (params: unknown): string => (params as { id: string }).id;

/** Leave for every signed-in person under /api/v1/leave. */
export function createLeaveRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }));

  router.get('/types', async (req, res) => {
    res.json(await service.listTypes(authOf(req).orgId));
  });

  router.get('/working-days', validate({ query: workingDaysQuery }), async (req, res) => {
    res.json(await service.workingDays(authOf(req).orgId, req.validatedQuery as WorkingDaysQuery));
  });

  router.get('/balances', validate({ query: balancesQuery }), async (req, res) => {
    res.json(await service.balances(viewerOf(req), req.validatedQuery as BalancesQuery));
  });

  router.get('/requests', validate({ query: ownRequestsQuery }), async (req, res) => {
    res.json(await service.listOwn(viewerOf(req), req.validatedQuery as OwnRequestsQuery));
  });

  router.post('/requests', validate({ body: submitLeaveBody }), async (req, res) => {
    res.status(201).json(await service.submit(viewerOf(req), req.body as SubmitLeaveBody));
  });

  router.get('/requests/:id', validate({ params: idParams }), async (req, res) => {
    res.json(await service.get(viewerOf(req), idOf(req.params)));
  });

  router.post('/requests/:id/cancel', validate({ params: idParams }), async (req, res) => {
    res.json(await service.cancel(viewerOf(req), idOf(req.params)));
  });

  return router;
}
