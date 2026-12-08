import { Router } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import { actorOf } from '../../lib/actor';
import type { Clock } from '../../lib/clock';
import { authOf, createRequireAuth, requireAdmin } from '../../middleware/auth';
import { AppError } from '../../lib/errors';
import { createImageUpload } from '../../middleware/upload';
import { validate } from '../../middleware/validate';
import type { AdminPostService } from './posts.admin.service';
import {
  adminPostsQuery,
  createPostBody,
  postIdParams,
  publishPostBody,
  updatePostBody,
  type AdminPostsQuery,
  type CreatePostBody,
  type PublishPostBody,
  type UpdatePostBody,
} from './posts.schemas';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  service: AdminPostService;
}

const idOf = (params: unknown): string => (params as { id: string }).id;

/** Admin writes and reads of posts under /api/v1/admin/posts. Every route is behind the admin guard. */
export function createPostsAdminRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }), requireAdmin());

  router.get('/', validate({ query: adminPostsQuery }), async (req, res) => {
    res.json(await service.list(authOf(req).orgId, req.validatedQuery as AdminPostsQuery));
  });

  router.post('/', validate({ body: createPostBody }), async (req, res) => {
    res.status(201).json(await service.create(actorOf(req), req.body as CreatePostBody));
  });

  router.get('/:id', validate({ params: postIdParams }), async (req, res) => {
    res.json(await service.get(authOf(req).orgId, idOf(req.params)));
  });

  router.get('/:id/acknowledgements', validate({ params: postIdParams }), async (req, res) => {
    res.json(await service.readStatistics(authOf(req).orgId, idOf(req.params)));
  });

  router.patch(
    '/:id',
    validate({ params: postIdParams, body: updatePostBody }),
    async (req, res) => {
      res.json(await service.update(actorOf(req), idOf(req.params), req.body as UpdatePostBody));
    },
  );

  router.delete('/:id', validate({ params: postIdParams }), async (req, res) => {
    await service.remove(actorOf(req), idOf(req.params));
    res.status(204).end();
  });

  router.post(
    '/:id/publish',
    validate({ params: postIdParams, body: publishPostBody }),
    async (req, res) => {
      res.json(await service.publish(actorOf(req), idOf(req.params), req.body as PublishPostBody));
    },
  );

  router.post('/:id/unpublish', validate({ params: postIdParams }), async (req, res) => {
    res.json(await service.unpublish(actorOf(req), idOf(req.params)));
  });

  router.put(
    '/:id/cover',
    validate({ params: postIdParams }),
    createImageUpload('cover'),
    async (req, res) => {
      if (!req.file) {
        // An unknown post answers 404 whatever was sent.
        await service.get(authOf(req).orgId, idOf(req.params));
        throw new AppError(400, 'VALIDATION_FAILED', 'The request is invalid', [
          { path: 'cover', message: 'Send an image file in the "cover" form field' },
        ]);
      }
      res.json(await service.setCover(actorOf(req), idOf(req.params), req.file.buffer));
    },
  );

  router.delete('/:id/cover', validate({ params: postIdParams }), async (req, res) => {
    await service.removeCover(actorOf(req), idOf(req.params));
    res.status(204).end();
  });

  router.post('/:id/archive', validate({ params: postIdParams }), async (req, res) => {
    res.json(await service.archive(actorOf(req), idOf(req.params)));
  });

  return router;
}
