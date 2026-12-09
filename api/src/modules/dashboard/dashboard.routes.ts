import { Router, type Request } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { authOf, createRequireAuth, requireAdmin } from '../../middleware/auth';
import type { DashboardService, DashboardViewer } from './dashboard.service';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  service: DashboardService;
}

const viewerOf = (req: Request): DashboardViewer => {
  const auth = authOf(req);
  return {
    orgId: auth.orgId,
    userId: auth.userId,
    role: auth.role,
    departmentId: auth.departmentId,
  };
};

/** GET /api/v1/dashboard for everyone signed in. */
export function createDashboardRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }));
  router.get('/', async (req, res) => {
    res.json(await service.employee(viewerOf(req)));
  });
  return router;
}

/** GET /api/v1/admin/dashboard for admins. */
export function createAdminDashboardRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }), requireAdmin());
  router.get('/', async (req, res) => {
    res.json(await service.admin(viewerOf(req)));
  });
  return router;
}
