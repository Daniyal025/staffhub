import type { Queryable } from '../../db/db';
import type { HolidayRow } from '../leave/leave.repository';
import { postVisibleSql } from '../posts/posts.repository';

export interface OwnTicketCounts {
  open: number;
  inProgress: number;
  resolved: number;
  overdue: number;
}

/** The requester's tickets by status, and how many open or in-progress ones are past due. */
export async function ownTicketCounts(
  q: Queryable,
  userId: string,
  now: Date,
): Promise<OwnTicketCounts> {
  const { rows } = await q.query<OwnTicketCounts>(
    `select count(*) filter (where status = 'open')::int as open,
            count(*) filter (where status = 'in_progress')::int as "inProgress",
            count(*) filter (where status = 'resolved')::int as resolved,
            count(*) filter (where status in ('open', 'in_progress') and due_at < $2)::int
              as overdue
       from tickets where requester_id = $1`,
    [userId, now],
  );
  return rows[0] ?? { open: 0, inProgress: 0, resolved: 0, overdue: 0 };
}

export interface PinnedPostRow {
  id: string;
  kind: string;
  title: string;
  publishedAt: Date;
}

/** Up to `limit` pinned posts the viewer may see, newest first. */
export async function pinnedPosts(
  q: Queryable,
  viewer: { departmentId: string | null },
  now: Date,
  limit: number,
): Promise<PinnedPostRow[]> {
  const { rows } = await q.query<PinnedPostRow>(
    `select p.id, p.kind, p.title, p.published_at as "publishedAt"
       from posts p
      where p.is_pinned and ${postVisibleSql('p', '$1', '$2')}
      order by p.published_at desc, p.id desc
      limit $3`,
    [now, viewer.departmentId, limit],
  );
  return rows;
}

/** The next `limit` holidays on or after `from`. */
export async function upcomingHolidays(
  q: Queryable,
  from: string,
  limit: number,
): Promise<HolidayRow[]> {
  const { rows } = await q.query<HolidayRow>(
    `select id, date::text as date, name from public_holidays
      where date >= $1::date order by date limit $2`,
    [from, limit],
  );
  return rows;
}

/** Ids of active leave types that track a balance. */
export async function activeBalanceTypeIds(q: Queryable): Promise<Set<string>> {
  const { rows } = await q.query<{ id: string }>(
    `select id from leave_types where is_active and tracks_balance`,
  );
  return new Set(rows.map((r) => r.id));
}

export interface TicketOverview {
  ticketsByStatus: { open: number; inProgress: number; resolved: number; closed: number };
  openTicketsByPriority: { low: number; medium: number; high: number; urgent: number };
  overdueTickets: number;
  unassignedTickets: number;
}

/** Every ticket count the admin dashboard shows, in one pass over the tickets. */
export async function ticketOverview(q: Queryable, now: Date): Promise<TicketOverview> {
  const { rows } = await q.query<{
    open: number;
    inProgress: number;
    resolved: number;
    closed: number;
    low: number;
    medium: number;
    high: number;
    urgent: number;
    overdue: number;
    unassigned: number;
  }>(
    `select count(*) filter (where status = 'open')::int as open,
            count(*) filter (where status = 'in_progress')::int as "inProgress",
            count(*) filter (where status = 'resolved')::int as resolved,
            count(*) filter (where status = 'closed')::int as closed,
            count(*) filter (where active and priority = 'low')::int as low,
            count(*) filter (where active and priority = 'medium')::int as medium,
            count(*) filter (where active and priority = 'high')::int as high,
            count(*) filter (where active and priority = 'urgent')::int as urgent,
            count(*) filter (where active and due_at < $1)::int as overdue,
            count(*) filter (where active and assignee_id is null)::int as unassigned
       from (select *, status in ('open', 'in_progress') as active from tickets) t`,
    [now],
  );
  const r = rows[0];
  return {
    ticketsByStatus: {
      open: r?.open ?? 0,
      inProgress: r?.inProgress ?? 0,
      resolved: r?.resolved ?? 0,
      closed: r?.closed ?? 0,
    },
    openTicketsByPriority: {
      low: r?.low ?? 0,
      medium: r?.medium ?? 0,
      high: r?.high ?? 0,
      urgent: r?.urgent ?? 0,
    },
    overdueTickets: r?.overdue ?? 0,
    unassignedTickets: r?.unassigned ?? 0,
  };
}

export async function countPendingLeave(q: Queryable): Promise<number> {
  const { rows } = await q.query<{ n: number }>(
    `select count(*)::int as n from leave_requests where status = 'pending'`,
  );
  return rows[0]?.n ?? 0;
}

export interface HeadcountRow {
  department: { id: string; name: string } | null;
  count: number;
}

/** Active people by department name; people without a department come last. */
export async function headcountByDepartment(q: Queryable): Promise<HeadcountRow[]> {
  const { rows } = await q.query<{ id: string | null; name: string | null; count: number }>(
    `select d.id, d.name, count(*)::int as count
       from users u left join departments d on d.id = u.department_id
      where u.is_active
      group by d.id, d.name
      order by d.id is null, lower(d.name), d.id`,
  );
  return rows.map((r) => ({
    department: r.id && r.name !== null ? { id: r.id, name: r.name } : null,
    count: r.count,
  }));
}

/**
 * Approved working days by the month the leave starts, for the `months` months ending with the
 * month of `today` (YYYY-MM-DD), oldest first, with empty months as zero.
 */
export async function leaveTrend(
  q: Queryable,
  today: string,
  months: number,
): Promise<{ month: string; workingDays: number }[]> {
  const { rows } = await q.query<{ month: string; workingDays: number }>(
    `with months as (
       select generate_series(
                date_trunc('month', $1::date) - make_interval(months => $2 - 1),
                date_trunc('month', $1::date),
                interval '1 month')::date as start
     )
     select to_char(m.start, 'YYYY-MM') as month,
            coalesce(sum(r.working_days), 0)::float8 as "workingDays"
       from months m
       left join leave_requests r
         on r.status = 'approved'
        and r.start_date >= m.start and r.start_date < (m.start + interval '1 month')::date
      group by m.start
      order by m.start`,
    [today, months],
  );
  return rows;
}

/** The workspace's storage quota and active-user cap. */
export async function workspaceLimits(
  q: Queryable,
  orgId: string,
): Promise<{ quotaBytes: number; maxUsers: number }> {
  const { rows } = await q.query<{ quotaBytes: number; maxUsers: number }>(
    `select storage_quota_bytes::float8 as "quotaBytes", max_users as "maxUsers"
       from organizations where id = $1`,
    [orgId],
  );
  const row = rows[0];
  if (!row) throw new Error('organisation is not visible to this query');
  return row;
}

export async function countActiveUsers(q: Queryable): Promise<number> {
  const { rows } = await q.query<{ n: number }>(
    `select count(*)::int as n from users where is_active`,
  );
  return rows[0]?.n ?? 0;
}
