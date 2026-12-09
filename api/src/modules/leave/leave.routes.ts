import { Router, type Request } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { authOf, createRequireAuth } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import type { Decider, LeaveService, Viewer } from './leave.service';
import {
  calendarQuery,
  holidaysQuery,
  type CalendarQuery,
  type HolidaysQuery,
  approvalsQuery,
  approveLeaveBody,
  rejectLeaveBody,
  type ApprovalsQuery,
  type ApproveLeaveBody,
  type RejectLeaveBody,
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

const deciderOf = (req: Request): Decider => ({ ...viewerOf(req), ip: req.ip ?? null });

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
    res.status(201).json(await service.submit(deciderOf(req), req.body as SubmitLeaveBody));
  });

  router.get('/requests/:id', validate({ params: idParams }), async (req, res) => {
    res.json(await service.get(viewerOf(req), idOf(req.params)));
  });

  router.get('/calendar', validate({ query: calendarQuery }), async (req, res) => {
    res.json(await service.calendar(viewerOf(req), req.validatedQuery as CalendarQuery));
  });

  router.get('/holidays', validate({ query: holidaysQuery }), async (req, res) => {
    res.json(await service.holidays(viewerOf(req), req.validatedQuery as HolidaysQuery));
  });

  router.get('/approvals', validate({ query: approvalsQuery }), async (req, res) => {
    res.json(await service.listApprovals(viewerOf(req), req.validatedQuery as ApprovalsQuery));
  });

  router.post(
    '/requests/:id/approve',
    validate({ params: idParams, body: approveLeaveBody }),
    async (req, res) => {
      const body = req.body as ApproveLeaveBody;
      res.json(await service.approve(deciderOf(req), idOf(req.params), body?.note));
    },
  );

  router.post(
    '/requests/:id/reject',
    validate({ params: idParams, body: rejectLeaveBody }),
    async (req, res) => {
      const body = req.body as RejectLeaveBody;
      res.json(await service.reject(deciderOf(req), idOf(req.params), body.note));
    },
  );

  router.post('/requests/:id/cancel', validate({ params: idParams }), async (req, res) => {
    res.json(await service.cancel(viewerOf(req), idOf(req.params)));
  });

  return router;
}
