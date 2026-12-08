import type { Db } from '../db/db';
import { JOB_BATCH_SIZE } from '../lib/lifecycle-policy';
import type { Logger } from '../lib/logger';
import { notifyAnnouncementIfDue } from '../modules/posts/announcement-notifications';
import type { LifecycleJob } from './lifecycle/job-runner';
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

/** The job that delivers scheduled announcements, for its own runner. */
export function createScheduledAnnouncementJobs(deps: Deps): LifecycleJob[] {
  return [
    {
      name: 'deliver-scheduled-announcements',
      run: (now) => deliverScheduledAnnouncements(deps, now, JOB_BATCH_SIZE),
    },
  ];
}
