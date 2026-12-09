import { Router } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import { actorOf } from '../../lib/actor';
import type { Clock } from '../../lib/clock';
import { authOf, createRequireAuth, requireAdmin } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import type { LeaveAdminService } from './leave.admin.service';
import {
  adminBalancesQuery,
  adminRequestsQuery,
  exportAdminRequestsQuery,
  type AdminBalancesQuery,
  type AdminRequestsQuery,
  type ExportAdminRequestsQuery,
  createHolidayBody,
  createLeaveTypeBody,
  entitlementsQuery,
  holidaysQuery,
  idParams,
  putEntitlementBody,
  updateHolidayBody,
  updateLeaveTypeBody,
  type CreateHolidayBody,
  type CreateLeaveTypeBody,
  type EntitlementsQuery,
  type HolidaysQuery,
  type PutEntitlementBody,
  type UpdateHolidayBody,
  type UpdateLeaveTypeBody,
} from './leave.schemas';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  service: LeaveAdminService;
}

const idOf = (params: unknown): string => (params as { id: string }).id;

/** Leave setup and oversight for admins under /api/v1/admin/leave. */
export function createLeaveAdminRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }), requireAdmin());

  router.get('/requests', validate({ query: adminRequestsQuery }), async (req, res) => {
    res.json(await service.listRequests(actorOf(req), req.validatedQuery as AdminRequestsQuery));
  });

  router.get(
    '/requests/export.csv',
    validate({ query: exportAdminRequestsQuery }),
    async (req, res) => {
      const filter = req.validatedQuery as ExportAdminRequestsQuery;
      const { csv, filename } = await service.exportRequestsCsv(actorOf(req), filter);
      res
        .status(200)
        .set('Content-Type', 'text/csv; charset=utf-8')
        .set('Content-Disposition', `attachment; filename="${filename}"`)
        .send(csv);
    },
  );

  router.get('/balances', validate({ query: adminBalancesQuery }), async (req, res) => {
    res.json(await service.balances(authOf(req).orgId, req.validatedQuery as AdminBalancesQuery));
  });

  router.get('/types', async (req, res) => {
    res.json(await service.listTypes(authOf(req).orgId));
  });

  router.post('/types', validate({ body: createLeaveTypeBody }), async (req, res) => {
    res.status(201).json(await service.createType(actorOf(req), req.body as CreateLeaveTypeBody));
  });

  router.patch(
    '/types/:id',
    validate({ params: idParams, body: updateLeaveTypeBody }),
    async (req, res) => {
      res.json(
        await service.updateType(actorOf(req), idOf(req.params), req.body as UpdateLeaveTypeBody),
      );
    },
  );

  router.delete('/types/:id', validate({ params: idParams }), async (req, res) => {
    await service.removeType(actorOf(req), idOf(req.params));
    res.status(204).end();
  });

  router.get('/holidays', validate({ query: holidaysQuery }), async (req, res) => {
    res.json(await service.listHolidays(authOf(req).orgId, req.validatedQuery as HolidaysQuery));
  });

  router.post('/holidays', validate({ body: createHolidayBody }), async (req, res) => {
    res.status(201).json(await service.createHoliday(actorOf(req), req.body as CreateHolidayBody));
  });

  router.patch(
    '/holidays/:id',
    validate({ params: idParams, body: updateHolidayBody }),
    async (req, res) => {
      res.json(
        await service.updateHoliday(actorOf(req), idOf(req.params), req.body as UpdateHolidayBody),
      );
    },
  );

  router.delete('/holidays/:id', validate({ params: idParams }), async (req, res) => {
    await service.removeHoliday(actorOf(req), idOf(req.params));
    res.status(204).end();
  });

  router.get('/entitlements', validate({ query: entitlementsQuery }), async (req, res) => {
    res.json(
      await service.listEntitlements(authOf(req).orgId, req.validatedQuery as EntitlementsQuery),
    );
  });

  router.put('/entitlements', validate({ body: putEntitlementBody }), async (req, res) => {
    res.json(await service.putEntitlement(actorOf(req), req.body as PutEntitlementBody));
  });

  router.delete('/entitlements/:id', validate({ params: idParams }), async (req, res) => {
    await service.removeEntitlement(actorOf(req), idOf(req.params));
    res.status(204).end();
  });

  return router;
}
