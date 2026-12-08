import type { Queryable } from '../../db/db';
import { offsetOf, type PageQuery } from '../../lib/pagination';

export interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  readAt: Date | null;
  createdAt: Date;
}

/** One page of a user's notifications, newest first, optionally only the unread ones. */
export async function listForUser(
  q: Queryable,
  userId: string,
  unreadOnly: boolean,
  page: PageQuery,
): Promise<{ rows: NotificationRow[]; total: number }> {
  const { rows } = await q.query<NotificationRow & { total: number }>(
    `select id, type, title, body, link, read_at as "readAt", created_at as "createdAt",
            count(*) over ()::int as total
       from notifications
      where user_id = $1 and ($2::boolean = false or read_at is null)
      order by created_at desc, id desc
      limit $3 offset $4`,
    [userId, unreadOnly, page.pageSize, offsetOf(page)],
  );
  const first = rows[0];
  if (first) return { rows, total: first.total };
  // A page past the end has no rows to carry the total.
  const { rows: counted } = await q.query<{ total: number }>(
    `select count(*)::int as total from notifications
      where user_id = $1 and ($2::boolean = false or read_at is null)`,
    [userId, unreadOnly],
  );
  return { rows: [], total: counted[0]?.total ?? 0 };
}

export async function countUnread(q: Queryable, userId: string): Promise<number> {
  const { rows } = await q.query<{ n: number }>(
    'select count(*)::int as n from notifications where user_id = $1 and read_at is null',
    [userId],
  );
  return rows[0]?.n ?? 0;
}

/** Marks one of the user's notifications read. Returns false when the user has no such row. */
export async function markRead(
  q: Queryable,
  userId: string,
  id: string,
  now: Date,
): Promise<boolean> {
  const { rows } = await q.query(
    `with updated as (
       update notifications set read_at = $3
        where id = $1 and user_id = $2 and read_at is null
       returning id)
     select 1 from updated
     union all
     select 1 from notifications where id = $1 and user_id = $2`,
    [id, userId, now],
  );
  return rows.length > 0;
}

export async function markAllRead(q: Queryable, userId: string, now: Date): Promise<number> {
  const { rowCount } = await q.query(
    'update notifications set read_at = $2 where user_id = $1 and read_at is null',
    [userId, now],
  );
  return rowCount ?? 0;
}

/** Removes every notification of the user (account deletion). */
export async function deleteForUser(q: Queryable, userId: string): Promise<void> {
  await q.query('delete from notifications where user_id = $1', [userId]);
}
