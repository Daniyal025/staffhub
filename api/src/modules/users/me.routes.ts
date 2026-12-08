import { Router, type Request } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import { authOf, createRequireAuth } from '../../middleware/auth';
import { createAvatarUpload } from '../../middleware/upload';
import { validate } from '../../middleware/validate';
import {
  deleteAccountBody,
  updateProfileBody,
  type DeleteAccountBody,
  type UpdateProfileBody,
} from './me.schemas';
import type { MeService, Self } from './me.service';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  service: MeService;
}

const selfOf = (req: Request): Self => ({
  id: authOf(req).userId,
  orgId: authOf(req).orgId,
  ip: req.ip ?? null,
});

/** Self-service routes for the signed-in user under /api/v1/me. */
export function createMeRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  // Auth runs before the upload middleware so unauthenticated bodies are never buffered.
  router.use(createRequireAuth({ db, clock, env }));

  router.delete('/', validate({ body: deleteAccountBody }), async (req, res) => {
    await service.deleteAccount(selfOf(req), (req.body as DeleteAccountBody).password);
    res.status(204).end();
  });

  router.patch('/profile', validate({ body: updateProfileBody }), async (req, res) => {
    res.json(await service.updateProfile(selfOf(req), req.body as UpdateProfileBody));
  });

  router.put('/avatar', createAvatarUpload(), async (req, res) => {
    if (!req.file) {
      throw new AppError(400, 'VALIDATION_FAILED', 'The request is invalid', [
        { path: 'avatar', message: 'Send an image file in the "avatar" form field' },
      ]);
    }
    res.json(await service.setAvatar(selfOf(req), req.file.buffer));
  });

  router.delete('/avatar', async (req, res) => {
    await service.removeAvatar(selfOf(req));
    res.status(204).end();
  });

  return router;
}
