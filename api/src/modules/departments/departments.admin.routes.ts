import { Router, type Request } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { authOf, createRequireAuth, requireRole } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import {
  createDepartmentBody,
  createLinkBody,
  departmentIdParams,
  linkParams,
  updateDepartmentBody,
  updateLinkBody,
  type CreateDepartmentBody,
  type CreateLinkBody,
  type UpdateDepartmentBody,
  type UpdateLinkBody,
} from './departments.schemas';
import type { Actor, DepartmentService } from './departments.service';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  service: DepartmentService;
}

const actorOf = (req: Request): Actor => ({
  id: authOf(req).userId,
  orgId: authOf(req).orgId,
  ip: req.ip ?? null,
});

/** Admin writes under /api/v1/admin/departments. Every route is behind the admin guard. */
export function createDepartmentsAdminRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }), requireRole('admin'));

  router.post('/', validate({ body: createDepartmentBody }), async (req, res) => {
    res.status(201).json(await service.create(actorOf(req), req.body as CreateDepartmentBody));
  });

  router.patch(
    '/:id',
    validate({ params: departmentIdParams, body: updateDepartmentBody }),
    async (req, res) => {
      const { id } = req.params as { id: string };
      res.json(await service.update(actorOf(req), id, req.body as UpdateDepartmentBody));
    },
  );

  router.delete('/:id', validate({ params: departmentIdParams }), async (req, res) => {
    await service.remove(actorOf(req), (req.params as { id: string }).id);
    res.status(204).end();
  });

  router.post(
    '/:id/links',
    validate({ params: departmentIdParams, body: createLinkBody }),
    async (req, res) => {
      const { id } = req.params as { id: string };
      res.status(201).json(await service.createLink(actorOf(req), id, req.body as CreateLinkBody));
    },
  );

  router.patch(
    '/:id/links/:linkId',
    validate({ params: linkParams, body: updateLinkBody }),
    async (req, res) => {
      const { id, linkId } = req.params as { id: string; linkId: string };
      res.json(await service.updateLink(actorOf(req), id, linkId, req.body as UpdateLinkBody));
    },
  );

  router.delete('/:id/links/:linkId', validate({ params: linkParams }), async (req, res) => {
    const { id, linkId } = req.params as { id: string; linkId: string };
    await service.removeLink(actorOf(req), id, linkId);
    res.status(204).end();
  });

  return router;
}
