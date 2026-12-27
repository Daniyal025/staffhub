import type { Db } from '../db/db';
import type { Env } from '../config/env';
import type { Clock } from '../lib/clock';
import { JOB_BATCH_SIZE } from '../lib/lifecycle-policy';
import type { Logger } from '../lib/logger';
import { createWakeableLoop, type WakeableLoop } from '../lib/wakeable-loop';
import { notifyAnnouncementIfDue } from '../modules/posts/announcement-notifications';
import type { PlatformDb } from './platform-db';

interface Deps {
  platform: PlatformDb;
  db: Db;
  logger: Logger;
}

/**
 * Notifies the audience of scheduled announcements whose time has come, oldest first, up to limit.
 * The platform pool finds them across workspaces; each is claimed and notified inside its own
 * workspace, so a failure in one is logged and the pass goes on. Returns how many it notified.
 */
export async function deliverScheduledAnnouncements(
  deps: Deps,
  now: Date,
  limit: number,
): Promise<number> {
  const { rows } = await deps.platform.query<{ orgId: string; id: string }>(
    `select org_id as "orgId", id from posts
      where kind = 'announcement' and status = 'published'
        and published_at <= $1 and notified_at is null
      order by published_at
      limit $2`,
    [now, limit],
  );
  let delivered = 0;
  for (const row of rows) {
    try {
      const notified = await deps.db
        .forOrg(row.orgId)
        .withTransaction((tx) => notifyAnnouncementIfDue(tx, row.id, now));
      if (notified !== null) delivered += 1;
    } catch (err) {
      deps.logger.error(
        { err, postId: row.id, orgId: row.orgId },
        'Announcement notification failed',
      );
    }
  }
  return delivered;
}

/** How long to leave announcements that are overdue but could not be delivered. */
const RETRY_MS = 15 * 60_000;

/** Delivers scheduled announcements as they fall due, and sleeps until the next one. */
export function createAnnouncementLoop(deps: Deps & { clock: Clock; env: Env }): WakeableLoop {
  const { platform, clock, logger, env } = deps;
  return createWakeableLoop({
    clock,
    logger,
    name: 'Scheduled announcements',
    activeMs: env.SCHEDULED_POSTS_INTERVAL_MS,
    idleMs: env.BACKGROUND_IDLE_INTERVAL_MS,
    async run() {
      const now = clock.now();
      const delivered = await deliverScheduledAnnouncements(deps, now, JOB_BATCH_SIZE);
      const { rows } = await platform.query<{ earliest: Date | null; next: Date | null }>(
        `select min(published_at) as earliest,
                min(published_at) filter (where published_at > $1) as next
           from posts
          where kind = 'announcement' and status = 'published' and notified_at is null`,
        [now],
      );
      const { earliest = null, next = null } = rows[0] ?? {};
      if (earliest === null || earliest > now || delivered > 0) return earliest;
      // Everything overdue failed just now. Leave it a while, but not past the next one due.
      const retry = new Date(now.getTime() + RETRY_MS);
      return next !== null && next < retry ? next : retry;
    },
  });
}
