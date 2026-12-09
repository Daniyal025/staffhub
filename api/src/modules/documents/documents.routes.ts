import { Router, type Request } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { authOf, createRequireAuth } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import type { DocumentViewer } from './documents.presenter';
import {
  documentsQuery,
  downloadQuery,
  idParams,
  type DocumentsQuery,
  type DownloadQuery,
} from './documents.schemas';
import type { DocumentsService } from './documents.service';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  service: DocumentsService;
}

export const documentViewerOf = (req: Request): DocumentViewer => {
  const auth = authOf(req);
  return {
    orgId: auth.orgId,
    userId: auth.userId,
    role: auth.role,
    departmentId: auth.departmentId,
  };
};

const idOf = (params: unknown): string => (params as { id: string }).id;

/** The document library for every signed-in person under /api/v1/documents. */
export function createDocumentsRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }));

  router.get('/folders', async (req, res) => {
    res.json(await service.listFolders(documentViewerOf(req)));
  });

  router.get('/', validate({ query: documentsQuery }), async (req, res) => {
    res.json(await service.list(documentViewerOf(req), req.validatedQuery as DocumentsQuery));
  });

  router.get('/:id', validate({ params: idParams }), async (req, res) => {
    res.json(await service.get(documentViewerOf(req), idOf(req.params)));
  });

  router.get(
    '/:id/download',
    validate({ params: idParams, query: downloadQuery }),
    async (req, res) => {
      res.json(
        await service.download(
          documentViewerOf(req),
          idOf(req.params),
          req.validatedQuery as DownloadQuery,
        ),
      );
    },
  );

  return router;
}
