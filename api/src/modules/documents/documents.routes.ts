import { Router, type Request } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { authOf, createRequireAuth } from '../../middleware/auth';
import type { DocumentViewer } from './documents.presenter';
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

/** The document library for every signed-in person under /api/v1/documents. */
export function createDocumentsRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }));

  router.get('/folders', async (req, res) => {
    res.json(await service.listFolders(documentViewerOf(req)));
  });

  return router;
}
