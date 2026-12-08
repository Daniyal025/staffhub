import { Router, type Request } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { authOf, createRequireAuth } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import type { PostFeedService, Reader } from './posts.feed.service';
import { feedQuery, postIdParams, type FeedQuery } from './posts.schemas';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  service: PostFeedService;
}

const readerOf = (req: Request): Reader => {
  const auth = authOf(req);
  return { orgId: auth.orgId, userId: auth.userId, departmentId: auth.departmentId };
};

const idOf = (params: unknown): string => (params as { id: string }).id;

/** The post feed under /api/v1/posts, for every signed-in person. */
export function createPostsRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }));

  router.get('/', validate({ query: feedQuery }), async (req, res) => {
    res.json(await service.list(readerOf(req), req.validatedQuery as FeedQuery));
  });

  router.get('/:id', validate({ params: postIdParams }), async (req, res) => {
    res.json(await service.get(readerOf(req), idOf(req.params)));
  });

  router.post('/:id/acknowledge', validate({ params: postIdParams }), async (req, res) => {
    res.json(await service.acknowledge(readerOf(req), idOf(req.params)));
  });

  return router;
}
