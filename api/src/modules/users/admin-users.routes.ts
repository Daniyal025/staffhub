import { Router, type Request } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { authOf, createRequireAuth, requireRole } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import {
  adminUserIdParams,
  createAdminUserBody,
  listAdminUsersQuery,
  updateAdminUserBody,
  type CreateAdminUserBody,
  type ListAdminUsersQuery,
  type UpdateAdminUserBody,
} from './admin-users.schemas';
import type { Actor, AdminUserService } from './admin-users.service';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  service: AdminUserService;
}

const actorOf = (req: Request): Actor => ({ id: authOf(req).userId, ip: req.ip ?? null });
const idOf = (req: Request): string => (req.params as { id: string }).id;

/** Admin user management under /api/v1/admin/users. Every route is behind the admin guard. */
export function createAdminUsersRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }), requireRole('admin'));

  router.get('/', validate({ query: listAdminUsersQuery }), async (req, res) => {
    const { page, pageSize, ...filters } = req.validatedQuery as ListAdminUsersQuery;
    res.json(await service.list(filters, { page, pageSize }));
  });

  router.post('/', validate({ body: createAdminUserBody }), async (req, res) => {
    res.status(201).json(await service.create(actorOf(req), req.body as CreateAdminUserBody));
  });

  // Fixed-path routes such as /export.csv must be registered above the /:id routes.

  router.get('/:id', validate({ params: adminUserIdParams }), async (req, res) => {
    res.json(await service.get(idOf(req)));
  });

  router.patch(
    '/:id',
    validate({ params: adminUserIdParams, body: updateAdminUserBody }),
    async (req, res) => {
      res.json(await service.update(actorOf(req), idOf(req), req.body as UpdateAdminUserBody));
    },
  );

  return router;
}
