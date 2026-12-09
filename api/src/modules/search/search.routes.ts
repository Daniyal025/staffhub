import { Router } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { authOf, createRequireAuth } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { searchQuery, type SearchQuery } from './search.schemas';
import type { SearchService } from './search.service';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  service: SearchService;
}

/** GET /api/v1/search for everyone signed in. */
export function createSearchRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }));
  router.get('/', validate({ query: searchQuery }), async (req, res) => {
    const auth = authOf(req);
    res.json(
      await service.search(
        { orgId: auth.orgId, role: auth.role, departmentId: auth.departmentId },
        req.validatedQuery as SearchQuery,
      ),
    );
  });
  return router;
}
