import type { Queryable } from '../../db/db';
import { notify } from '../notifications/notify';

export const ANNOUNCEMENT_NOTIFICATION_TYPE = 'announcement.published';

/**
 * Notifies an announcement's audience once it is live, in the caller's transaction. The claim
 * (`notified_at` from null to now) makes it happen at most once, even across instances. The
 * audience is the active users who can see it, minus the author. Returns how many were notified,
 * or null when there was nothing to claim (not a live announcement, or already notified).
 */
export async function notifyAnnouncementIfDue(
  tx: Queryable,
  postId: string,
  now: Date,
): Promise<number | null> {
  const { rows } = await tx.query<{
    departmentId: string | null;
    authorId: string | null;
    title: string;
    summary: string;
  }>(
    `update posts set notified_at = $2
      where id = $1 and kind = 'announcement' and status = 'published'
        and published_at <= $2 and notified_at is null
      returning department_id as "departmentId", author_id as "authorId", title, summary`,
    [postId, now],
  );
  const post = rows[0];
  if (!post) return null;
  const { rows: audience } = await tx.query<{ id: string }>(
    `select id from users
      where is_active and ($1::uuid is null or department_id = $1)
        and id is distinct from $2::uuid`,
    [post.departmentId, post.authorId],
  );
  return notify(
    tx,
    {
      userIds: audience.map((u) => u.id),
      type: ANNOUNCEMENT_NOTIFICATION_TYPE,
      title: post.title,
      body: post.summary,
      link: `/posts/${postId}`,
    },
    now,
  );
}
