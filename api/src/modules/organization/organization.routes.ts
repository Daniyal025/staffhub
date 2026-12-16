import { Router } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import { actorOf } from '../../lib/actor';
import type { Clock } from '../../lib/clock';
import { authOf, createRequireAuth, requireAdmin, requireRole } from '../../middleware/auth';
import { createImageUpload } from '../../middleware/upload';
import { validate } from '../../middleware/validate';
import { AppError } from '../../lib/errors';
import {
  deletionRequestBody,
  transferOwnershipBody,
  type DeletionRequestBody,
  type TransferOwnershipBody,
} from './organization.schemas';
import type { OrganizationService } from './organization.service';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  service: OrganizationService;
}

/** The caller's organisation under /api/v1/organization: any signed-in user. */
export function createOrganizationRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  // The owner of a workspace being deleted still sees it, with the date it will be deleted.
  router.use(createRequireAuth({ db, clock, env }, { allowOwnerDuringDeletion: true }));

  router.get('/', async (req, res) => {
    res.json(await service.get(authOf(req).orgId));
  });

  return router;
}

/** Owner-only organisation changes under /api/v1/admin/organization. */
export function createOrganizationAdminRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();

  // Deletion stays open to the owner during the grace period, so these come before the router-wide
  // guard, which closes a workspace being deleted to everyone.
  const ownerDuringDeletion = [
    createRequireAuth({ db, clock, env }, { allowOwnerDuringDeletion: true }),
    requireRole('owner'),
  ];
  router.post(
    '/deletion',
    ...ownerDuringDeletion,
    validate({ body: deletionRequestBody }),
    async (req, res) => {
      const { password, confirmSlug } = req.body as DeletionRequestBody;
      res.json(await service.requestDeletion(actorOf(req), password, confirmSlug));
    },
  );
  router.delete('/deletion', ...ownerDuringDeletion, async (req, res) => {
    res.json(await service.cancelDeletion(actorOf(req)));
  });

  router.use(createRequireAuth({ db, clock, env }), requireAdmin());

  router.post(
    '/transfer-ownership',
    requireRole('owner'),
    validate({ body: transferOwnershipBody }),
    async (req, res) => {
      const { userId } = req.body as TransferOwnershipBody;
      await service.transferOwnership(actorOf(req), userId);
      res.status(204).end();
    },
  );

  // Owner only; the role check comes before the upload is read.
  router.put('/logo', requireRole('owner'), createImageUpload('logo'), async (req, res) => {
    if (!req.file) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Send one image in the "logo" field', [
        { path: 'logo', message: 'Send an image file in the "logo" form field' },
      ]);
    }
    res.json(await service.setLogo(actorOf(req), req.file.buffer));
  });

  router.delete('/logo', requireRole('owner'), async (req, res) => {
    res.json(await service.removeLogo(actorOf(req)));
  });

  return router;
}
