import { Router, type Request } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import { actorOf } from '../../lib/actor';
import type { Clock } from '../../lib/clock';
import { authOf, createRequireAuth, requireAdmin } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import type { HelpdeskAdmin, HelpdeskAdminService } from './helpdesk.admin.service';
import { helpdeskViewerOf } from './helpdesk.routes';
import {
  createCategoryBody,
  idParams,
  queueQuery,
  updateCategoryBody,
  updateTicketBody,
  type CreateCategoryBody,
  type QueueQuery,
  type UpdateCategoryBody,
  type UpdateTicketBody,
} from './helpdesk.schemas';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  service: HelpdeskAdminService;
}

const idOf = (params: unknown): string => (params as { id: string }).id;

const adminOf = (req: Request): HelpdeskAdmin => ({ ...helpdeskViewerOf(req), ip: req.ip ?? null });

/** Helpdesk setup and the ticket queue for admins under /api/v1/admin/helpdesk. */
export function createHelpdeskAdminRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }), requireAdmin());

  router.get('/categories', async (req, res) => {
    res.json(await service.listCategories(authOf(req).orgId));
  });

  router.post('/categories', validate({ body: createCategoryBody }), async (req, res) => {
    res
      .status(201)
      .json(await service.createCategory(actorOf(req), req.body as CreateCategoryBody));
  });

  router.patch(
    '/categories/:id',
    validate({ params: idParams, body: updateCategoryBody }),
    async (req, res) => {
      res.json(
        await service.updateCategory(
          actorOf(req),
          idOf(req.params),
          req.body as UpdateCategoryBody,
        ),
      );
    },
  );

  router.delete('/categories/:id', validate({ params: idParams }), async (req, res) => {
    await service.removeCategory(actorOf(req), idOf(req.params));
    res.status(204).end();
  });

  router.get('/tickets', validate({ query: queueQuery }), async (req, res) => {
    res.json(await service.listQueue(helpdeskViewerOf(req), req.validatedQuery as QueueQuery));
  });

  router.patch(
    '/tickets/:id',
    validate({ params: idParams, body: updateTicketBody }),
    async (req, res) => {
      res.json(
        await service.updateTicket(adminOf(req), idOf(req.params), req.body as UpdateTicketBody),
      );
    },
  );

  return router;
}
