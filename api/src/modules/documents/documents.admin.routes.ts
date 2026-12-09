import { Router } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import { actorOf } from '../../lib/actor';
import type { Clock } from '../../lib/clock';
import { createRequireAuth, requireAdmin } from '../../middleware/auth';
import { createFileUpload } from '../../middleware/upload';
import { validate } from '../../middleware/validate';
import type { DocumentsAdminService } from './documents.admin.service';
import {
  createDocumentFields,
  createFolderBody,
  idParams,
  updateDocumentBody,
  updateFolderBody,
  type CreateDocumentFields,
  type CreateFolderBody,
  type UpdateDocumentBody,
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

  router.post(
    '/',
    createFileUpload('file', { textFields: 3 }),
    validate({ body: createDocumentFields }),
    async (req, res) => {
      res
        .status(201)
        .json(
          await service.createDocument(
            actorOf(req),
            req.body as CreateDocumentFields,
            req.file ?? null,
          ),
        );
    },
  );

  router.patch(
    '/:id',
    validate({ params: idParams, body: updateDocumentBody }),
    async (req, res) => {
      res.json(
        await service.updateDocument(
          actorOf(req),
          idOf(req.params),
          req.body as UpdateDocumentBody,
        ),
      );
    },
  );

  router.post(
    '/:id/versions',
    validate({ params: idParams }),
    createFileUpload('file', { textFields: 0 }),
    async (req, res) => {
      res
        .status(201)
        .json(await service.addVersion(actorOf(req), idOf(req.params), req.file ?? null));
    },
  );

  router.delete('/:id', validate({ params: idParams }), async (req, res) => {
    await service.removeDocument(actorOf(req), idOf(req.params));
    res.status(204).end();
  });

  return router;
}
