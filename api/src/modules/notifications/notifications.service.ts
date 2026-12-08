import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import type { Page, PageQuery } from '../../lib/pagination';
import * as repo from './notifications.repository';

export interface NotificationView {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

/** Whose notifications a request acts on. */
export interface Recipient {
  orgId: string;
  userId: string;
}

interface Deps {
  db: Db;
  clock: Clock;
}

function toView(row: repo.NotificationRow): NotificationView {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    link: row.link,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** The caller's own in-app notifications. Nothing here can reach another person's rows. */
export function createNotificationService({ db, clock }: Deps) {
  return {
    async list(
      who: Recipient,
      unreadOnly: boolean,
      page: PageQuery,
    ): Promise<Page<NotificationView>> {
      const { rows, total } = await repo.listForUser(
        db.forOrg(who.orgId),
        who.userId,
        unreadOnly,
        page,
      );
      return { items: rows.map(toView), page: page.page, pageSize: page.pageSize, total };
    },

    async unreadCount(who: Recipient): Promise<number> {
      return repo.countUnread(db.forOrg(who.orgId), who.userId);
    },

    /** Idempotent: an already read notification stays as it was. */
    async markRead(who: Recipient, id: string): Promise<void> {
      const found = await repo.markRead(db.forOrg(who.orgId), who.userId, id, clock.now());
      if (!found) throw new AppError(404, 'NOT_FOUND', 'Notification not found');
    },

    async markAllRead(who: Recipient): Promise<number> {
      return repo.markAllRead(db.forOrg(who.orgId), who.userId, clock.now());
    },
  };
}

export type NotificationService = ReturnType<typeof createNotificationService>;
