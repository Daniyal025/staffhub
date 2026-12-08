import type { Queryable } from '../../db/db';

export interface NotifyInput {
  userIds: string[];
  /** Dotted lowercase, for example `announcement.published`. */
  type: string;
  title: string;
  body?: string;
  /** A path in the client app, starting with `/`. */
  link?: string | null;
}

/**
 * Inserts one in-app notification per distinct user, in the caller's transaction, so the
 * notification exists exactly when the event that caused it does. Returns how many were inserted.
 */
export async function notify(q: Queryable, input: NotifyInput, now: Date): Promise<number> {
  const userIds = [...new Set(input.userIds)];
  if (userIds.length === 0) return 0;
  const { rowCount } = await q.query(
    `insert into notifications (user_id, type, title, body, link, created_at)
     select u.id, $2, $3, $4, $5, $6 from unnest($1::uuid[]) as u(id)`,
    [userIds, input.type, input.title, input.body ?? '', input.link ?? null, now],
  );
  return rowCount ?? 0;
}
