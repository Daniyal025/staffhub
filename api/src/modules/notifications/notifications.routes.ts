import { Router, type Request } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { authOf, createRequireAuth } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import {
  notificationIdParams,
  notificationsQuery,
  type NotificationsQuery,
} from './notifications.schemas';
import type { NotificationService, Recipient } from './notifications.service';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  service: NotificationService;
}

const recipientOf = (req: Request): Recipient => ({
  orgId: authOf(req).orgId,
  userId: authOf(req).userId,
});

/** The signed-in user's own notifications under /api/v1/notifications. */
export function createNotificationsRouter({ env, db, clock, service }: Deps): Router {
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }));

  router.get('/', validate({ query: notificationsQuery }), async (req, res) => {
    const { page, pageSize, unread } = req.validatedQuery as NotificationsQuery;
    res.json(await service.list(recipientOf(req), unread === 'true', { page, pageSize }));
  });

  router.get('/unread-count', async (req, res) => {
    res.json({ count: await service.unreadCount(recipientOf(req)) });
  });

  router.post('/read-all', async (req, res) => {
    res.json({ updated: await service.markAllRead(recipientOf(req)) });
  });

  router.post('/:id/read', validate({ params: notificationIdParams }), async (req, res) => {
    await service.markRead(recipientOf(req), (req.params as { id: string }).id);
    res.status(204).end();
  });

  return router;
}
