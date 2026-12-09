import { Router } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import { actorOf } from '../../lib/actor';
import type { Clock } from '../../lib/clock';
import { createRequireAuth, requireAdmin } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import type { DocumentsAdminService } from './documents.admin.service';
import {
  createFolderBody,
  idParams,
  updateFolderBody,
  type CreateFolderBody,
  type UpdateFolderBody,
} from './documents.schemas';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  service: DocumentsAdminService;
}

const idOf = (params: unknown): string => (params as { id: string }).id;

/** The document library for admins under /api/v1/admin/documents. */
export function createDocumentsAdminRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }), requireAdmin());

  router.post('/folders', validate({ body: createFolderBody }), async (req, res) => {
    res.status(201).json(await service.createFolder(actorOf(req), req.body as CreateFolderBody));
  });

  router.patch(
    '/folders/:id',
    validate({ params: idParams, body: updateFolderBody }),
    async (req, res) => {
      res.json(
        await service.updateFolder(actorOf(req), idOf(req.params), req.body as UpdateFolderBody),
      );
    },
  );

  router.delete('/folders/:id', validate({ params: idParams }), async (req, res) => {
    await service.removeFolder(actorOf(req), idOf(req.params));
    res.status(204).end();
  });

  return router;
}
