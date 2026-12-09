import { Router, type Request } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { authOf, createRequireAuth } from '../../middleware/auth';
import { createFileUpload } from '../../middleware/upload';
import { validate } from '../../middleware/validate';
import type { HelpdeskViewer } from './helpdesk.presenter';
import {
  createCommentBody,
  createTicketBody,
  idParams,
  ownTicketsQuery,
  ratingBody,
  type CreateCommentBody,
  type CreateTicketBody,
  type OwnTicketsQuery,
  type RatingBody,
} from './helpdesk.schemas';
import type { HelpdeskService } from './helpdesk.service';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  service: HelpdeskService;
}

export const helpdeskViewerOf = (req: Request): HelpdeskViewer => {
  const auth = authOf(req);
  return { orgId: auth.orgId, userId: auth.userId, role: auth.role };
};

const idOf = (params: unknown): string => (params as { id: string }).id;

/** The helpdesk for every signed-in person under /api/v1/helpdesk. */
export function createHelpdeskRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }));

  router.get('/categories', async (req, res) => {
    res.json(await service.listCategories(authOf(req).orgId));
  });

  router.get('/tickets', validate({ query: ownTicketsQuery }), async (req, res) => {
    res.json(await service.listOwn(helpdeskViewerOf(req), req.validatedQuery as OwnTicketsQuery));
  });

  router.post('/tickets', validate({ body: createTicketBody }), async (req, res) => {
    res.status(201).json(await service.create(helpdeskViewerOf(req), req.body as CreateTicketBody));
  });

  router.get('/tickets/:id', validate({ params: idParams }), async (req, res) => {
    res.json(await service.get(helpdeskViewerOf(req), idOf(req.params)));
  });

  router.get('/tickets/:id/comments', validate({ params: idParams }), async (req, res) => {
    res.json(await service.listComments(helpdeskViewerOf(req), idOf(req.params)));
  });

  router.post(
    '/tickets/:id/comments',
    validate({ params: idParams, body: createCommentBody }),
    async (req, res) => {
      res
        .status(201)
        .json(
          await service.addComment(
            helpdeskViewerOf(req),
            idOf(req.params),
            req.body as CreateCommentBody,
          ),
        );
    },
  );

  router.get('/tickets/:id/events', validate({ params: idParams }), async (req, res) => {
    res.json(await service.listEvents(helpdeskViewerOf(req), idOf(req.params)));
  });

  router.get('/tickets/:id/attachments', validate({ params: idParams }), async (req, res) => {
    res.json(await service.listAttachments(helpdeskViewerOf(req), idOf(req.params)));
  });

  router.post(
    '/tickets/:id/attachments',
    validate({ params: idParams }),
    createFileUpload('file', { textFields: 0 }),
    async (req, res) => {
      res
        .status(201)
        .json(
          await service.addAttachment(helpdeskViewerOf(req), idOf(req.params), req.file ?? null),
        );
    },
  );

  router.post('/tickets/:id/reopen', validate({ params: idParams }), async (req, res) => {
    res.json(await service.changeOwnStatus(helpdeskViewerOf(req), idOf(req.params), 'open'));
  });

  router.post('/tickets/:id/close', validate({ params: idParams }), async (req, res) => {
    res.json(await service.changeOwnStatus(helpdeskViewerOf(req), idOf(req.params), 'closed'));
  });

  router.post(
    '/tickets/:id/rating',
    validate({ params: idParams, body: ratingBody }),
    async (req, res) => {
      res.json(await service.rate(helpdeskViewerOf(req), idOf(req.params), req.body as RatingBody));
    },
  );

  return router;
}
