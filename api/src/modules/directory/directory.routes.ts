import { Router } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { authOf, createRequireAuth } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { directoryIdParams, directoryQuery, type DirectoryQuery } from './directory.schemas';
import type { DirectoryService } from './directory.service';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  service: DirectoryService;
}

/** The staff directory: any signed-in user can search and view active people. */
export function createDirectoryRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }));

  router.get('/', validate({ query: directoryQuery }), async (req, res) => {
    const { page, pageSize, q, departmentId } = req.validatedQuery as DirectoryQuery;
    res.json(await service.search(authOf(req).orgId, { q, departmentId }, { page, pageSize }));
  });

  router.get('/:id', validate({ params: directoryIdParams }), async (req, res) => {
    res.json(await service.getProfile(authOf(req).orgId, (req.params as { id: string }).id));
  });

  return router;
}
