import { Router, type Request } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { authOf, createRequireAuth, requireAdmin, requireRole } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import type { Actor } from '../departments/departments.service';
import { transferOwnershipBody, type TransferOwnershipBody } from './organization.schemas';
import type { OrganizationService } from './organization.service';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  service: OrganizationService;
}

const actorOf = (req: Request): Actor => ({
  id: authOf(req).userId,
  orgId: authOf(req).orgId,
  ip: req.ip ?? null,
});

/** The caller's organisation under /api/v1/organization: any signed-in user. */
export function createOrganizationRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }));

  router.get('/', async (req, res) => {
    res.json(await service.get(authOf(req).orgId));
  });

  return router;
}

/** Owner-only organisation changes under /api/v1/admin/organization. */
export function createOrganizationAdminRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }), requireAdmin());

  router.post(
    '/transfer-ownership',
    requireRole('owner'),
    validate({ body: transferOwnershipBody }),
    async (req, res) => {
      const { userId } = req.body as TransferOwnershipBody;
      await service.transferOwnership(actorOf(req), userId);
      res.status(204).end();
    },
  );

  return router;
}
