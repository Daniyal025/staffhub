import { Router } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { authOf, createRequireAuth } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { slugParams } from './departments.schemas';
import type { DepartmentService } from './departments.service';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  service: DepartmentService;
}

/** Employee reads: any signed-in user can see departments and their pages. */
export function createDepartmentsRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }));

  router.get('/', async (req, res) => {
    res.json({ items: await service.list(authOf(req).orgId) });
  });

  router.get('/:slug', validate({ params: slugParams }), async (req, res) => {
    res.json(await service.getPage(authOf(req).orgId, (req.params as { slug: string }).slug));
  });

  return router;
}
