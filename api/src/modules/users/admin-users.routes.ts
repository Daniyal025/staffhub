import { Router, type Request } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import { actorOf } from '../../lib/actor';
import type { Clock } from '../../lib/clock';
import { authOf, createRequireAuth, requireAdmin } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import {
  adminUserIdParams,
  createAdminUserBody,
  exportAdminUsersQuery,
  importAdminUsersBody,
  listAdminUsersQuery,
  updateAdminUserBody,
  type CreateAdminUserBody,
  type ExportAdminUsersQuery,
  type ImportAdminUsersBody,
  type ListAdminUsersQuery,
  type UpdateAdminUserBody,
} from './admin-users.schemas';
import type { AdminUserService } from './admin-users.service';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  service: AdminUserService;
}

const idOf = (req: Request): string => (req.params as { id: string }).id;

/** Admin user management under /api/v1/admin/users. Every route is behind the admin guard. */
export function createAdminUsersRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }), requireAdmin());

  router.get('/', validate({ query: listAdminUsersQuery }), async (req, res) => {
    const { page, pageSize, ...filters } = req.validatedQuery as ListAdminUsersQuery;
    res.json(await service.list(authOf(req).orgId, filters, { page, pageSize }));
  });

  router.post('/', validate({ body: createAdminUserBody }), async (req, res) => {
    res.status(201).json(await service.create(actorOf(req), req.body as CreateAdminUserBody));
  });

  router.post('/import', validate({ body: importAdminUsersBody }), async (req, res) => {
    const { users } = req.body as ImportAdminUsersBody;
    res.status(201).json({ created: await service.importInvites(actorOf(req), users) });
  });

  // Fixed-path routes must be registered above the /:id routes.
  router.get('/export.csv', validate({ query: exportAdminUsersQuery }), async (req, res) => {
    const filters = req.validatedQuery as ExportAdminUsersQuery;
    const { csv, filename } = await service.exportCsv(actorOf(req), filters);
    res
      .status(200)
      .set('Content-Type', 'text/csv; charset=utf-8')
      .set('Content-Disposition', `attachment; filename="${filename}"`)
      .send(csv);
  });

  router.get('/:id', validate({ params: adminUserIdParams }), async (req, res) => {
    res.json(await service.get(authOf(req).orgId, idOf(req)));
  });

  router.patch(
    '/:id',
    validate({ params: adminUserIdParams, body: updateAdminUserBody }),
    async (req, res) => {
      res.json(await service.update(actorOf(req), idOf(req), req.body as UpdateAdminUserBody));
    },
  );

  router.post('/:id/deactivate', validate({ params: adminUserIdParams }), async (req, res) => {
    res.json(await service.deactivate(actorOf(req), idOf(req)));
  });

  router.post('/:id/reactivate', validate({ params: adminUserIdParams }), async (req, res) => {
    res.json(await service.reactivate(actorOf(req), idOf(req)));
  });

  router.post('/:id/reset-password', validate({ params: adminUserIdParams }), async (req, res) => {
    await service.sendPasswordReset(actorOf(req), idOf(req));
    res.status(202).json({});
  });

  return router;
}
