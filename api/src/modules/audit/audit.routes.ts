import { Router } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { authOf, createRequireAuth, requireAdmin } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { auditLogQuery, type AuditLogQuery } from './audit.schemas';
import type { AuditLogService } from './audit.service';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  service: AuditLogService;
}

/** GET /api/v1/admin/audit-log: the workspace's audit trail, for admins. */
export function createAuditLogRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }), requireAdmin());
  router.get('/', validate({ query: auditLogQuery }), async (req, res) => {
    const { page, pageSize, ...filters } = req.validatedQuery as AuditLogQuery;
    res.json(await service.list(authOf(req).orgId, filters, { page, pageSize }));
  });
  return router;
}
