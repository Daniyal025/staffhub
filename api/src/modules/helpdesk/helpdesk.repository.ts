import type { Queryable } from '../../db/db';
import type { Priority } from '../../lib/sla';
import type { UserSummarySource } from '../users/user-presenter';

export interface TicketCategoryRow {
  id: string;
  name: string;
  position: number;
  isActive: boolean;
  createdAt: Date;
}

const CATEGORY_COLUMNS = `c.id, c.name, c.position, c.is_active as "isActive", c.created_at as "createdAt"`;

export async function insertTicketCategory(
  q: Queryable,
  input: { name: string; position: number; at: Date },
): Promise<string> {
  const { rows } = await q.query<{ id: string }>(
    `insert into ticket_categories (name, position, created_at, updated_at)
     values ($1, $2, $3, $3) returning id`,
    [input.name, input.position, input.at],
  );
  const row = rows[0];
  if (!row) throw new Error('insertTicketCategory returned no row');
  return row.id;
}

/** By position, then name. */
export async function listTicketCategories(
  q: Queryable,
  { activeOnly }: { activeOnly: boolean },
): Promise<TicketCategoryRow[]> {
  const { rows } = await q.query<TicketCategoryRow>(
    `select ${CATEGORY_COLUMNS} from ticket_categories c
      where (not $1::boolean or c.is_active)
      order by c.position, lower(c.name), c.id`,
    [activeOnly],
  );
  return rows;
}

export async function findTicketCategory(
  q: Queryable,
  id: string,
): Promise<TicketCategoryRow | null> {
  const { rows } = await q.query<TicketCategoryRow>(
    `select ${CATEGORY_COLUMNS} from ticket_categories c where c.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

export async function lockTicketCategory(
  q: Queryable,
  id: string,
): Promise<TicketCategoryRow | null> {
  const { rows } = await q.query<TicketCategoryRow>(
    `select ${CATEGORY_COLUMNS} from ticket_categories c where c.id = $1 for update`,
    [id],
  );
  return rows[0] ?? null;
}

/** One more than the highest position, or 0 for the first category. */
export async function nextCategoryPosition(q: Queryable): Promise<number> {
  const { rows } = await q.query<{ next: number }>(
    `select coalesce(max(position) + 1, 0)::int as next from ticket_categories`,
  );
  return rows[0]?.next ?? 0;
}

export async function updateTicketCategory(
  q: Queryable,
  id: string,
  input: { name: string; position: number; isActive: boolean },
): Promise<void> {
  await q.query(
    `update ticket_categories set name = $2, position = $3, is_active = $4 where id = $1`,
    [id, input.name, input.position, input.isActive],
  );
}

export async function categoryHasTickets(q: Queryable, id: string): Promise<boolean> {
  const { rows } = await q.query(`select 1 from tickets where category_id = $1 limit 1`, [id]);
  return rows.length > 0;
}

export async function deleteTicketCategory(q: Queryable, id: string): Promise<void> {
  await q.query(`delete from ticket_categories where id = $1`, [id]);
}

export const TICKET_STATUSES = ['open', 'in_progress', 'resolved', 'closed'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const TICKET_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;

export type TicketEventType =
  | 'created'
  | 'status_changed'
  | 'priority_changed'
  | 'category_changed'
  | 'assigned'
  | 'attachment_added'
  | 'rated';

/** A ticket with its requester, assignee and category. */
export interface TicketRow {
  id: string;
  number: number;
  requesterId: string;
  assigneeId: string | null;
  categoryId: string;
  priority: Priority;
  status: TicketStatus;
  subject: string;
  description: string;
  dueAt: Date;
  resolvedAt: Date | null;
  satisfaction: number | null;
  ratedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  requester: UserSummarySource;
  assignee: UserSummarySource | null;
  category: { id: string; name: string };
}

interface TicketRecord extends Omit<TicketRow, 'requester' | 'assignee' | 'category'> {
  requesterFullName: string;
  requesterJobTitle: string;
  requesterAvatarKey: string | null;
  assigneeFullName: string | null;
  assigneeJobTitle: string | null;
  assigneeAvatarKey: string | null;
  categoryName: string;
}

export const TICKET_SELECT = `
  select t.id, t.number, t.requester_id as "requesterId", t.assignee_id as "assigneeId",
         t.category_id as "categoryId", t.priority, t.status, t.subject, t.description,
         t.due_at as "dueAt", t.resolved_at as "resolvedAt", t.satisfaction,
         t.rated_at as "ratedAt", t.created_at as "createdAt", t.updated_at as "updatedAt",
         req.full_name as "requesterFullName", req.job_title as "requesterJobTitle",
         req.avatar_key as "requesterAvatarKey", asg.full_name as "assigneeFullName",
         asg.job_title as "assigneeJobTitle", asg.avatar_key as "assigneeAvatarKey",
         c.name as "categoryName"
    from tickets t
    join users req on req.id = t.requester_id
    join ticket_categories c on c.id = t.category_id
    left join users asg on asg.id = t.assignee_id`;

export function mapTicket(r: TicketRecord): TicketRow {
  const {
    requesterFullName,
    requesterJobTitle,
    requesterAvatarKey,
    assigneeFullName,
    assigneeJobTitle,
    assigneeAvatarKey,
    categoryName,
    ...rest
  } = r;
  return {
    ...rest,
    requester: {
      id: r.requesterId,
      fullName: requesterFullName,
      jobTitle: requesterJobTitle,
      avatarKey: requesterAvatarKey,
    },
    assignee:
      r.assigneeId && assigneeFullName !== null
        ? {
            id: r.assigneeId,
            fullName: assigneeFullName,
            jobTitle: assigneeJobTitle ?? '',
            avatarKey: assigneeAvatarKey,
          }
        : null,
    category: { id: r.categoryId, name: categoryName },
  };
}

/** The next HD number of the workspace: 1001 first. Concurrent callers queue on the counter row. */
export async function nextTicketNumber(tx: Queryable): Promise<number> {
  const { rows } = await tx.query<{ n: number }>(
    `insert into ticket_counters (last_number) values (1001)
     on conflict (org_id) do update set last_number = ticket_counters.last_number + 1
     returning last_number as n`,
  );
  const row = rows[0];
  if (!row) throw new Error('nextTicketNumber returned no row');
  return row.n;
}

export interface NewTicket {
  number: number;
  requesterId: string;
  categoryId: string;
  priority: Priority;
  subject: string;
  description: string;
  dueAt: Date;
  at: Date;
}

export async function insertTicket(tx: Queryable, t: NewTicket): Promise<string> {
  const { rows } = await tx.query<{ id: string }>(
    `insert into tickets
       (number, requester_id, category_id, priority, subject, description, due_at,
        created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $8) returning id`,
    [t.number, t.requesterId, t.categoryId, t.priority, t.subject, t.description, t.dueAt, t.at],
  );
  const row = rows[0];
  if (!row) throw new Error('insertTicket returned no row');
  return row.id;
}

export async function findTicket(q: Queryable, id: string): Promise<TicketRow | null> {
  const { rows } = await q.query<TicketRecord>(`${TICKET_SELECT} where t.id = $1`, [id]);
  return rows[0] ? mapTicket(rows[0]) : null;
}

/** Locks the ticket row for the rest of the transaction; false when there is none. */
export async function lockTicket(tx: Queryable, id: string): Promise<boolean> {
  const { rows } = await tx.query(`select 1 from tickets where id = $1 for update`, [id]);
  return rows.length > 0;
}

export async function listOwnTickets(
  q: Queryable,
  userId: string,
  filter: { status?: TicketStatus; page: number; pageSize: number },
): Promise<{ rows: TicketRow[]; total: number }> {
  const where = `where t.requester_id = $1 and ($2::text is null or t.status = $2)`;
  const params = [userId, filter.status ?? null];
  const { rows } = await q.query<TicketRecord>(
    `${TICKET_SELECT} ${where} order by t.created_at desc, t.number desc limit $3 offset $4`,
    [...params, filter.pageSize, (filter.page - 1) * filter.pageSize],
  );
  const count = await q.query<{ n: number }>(
    `select count(*)::int as n from tickets t ${where}`,
    params,
  );
  return { rows: rows.map(mapTicket), total: count.rows[0]?.n ?? 0 };
}

export async function insertTicketEvent(
  tx: Queryable,
  e: {
    ticketId: string;
    actorId: string | null;
    type: TicketEventType;
    fromValue: string | null;
    toValue: string | null;
    at: Date;
  },
): Promise<void> {
  await tx.query(
    `insert into ticket_events (ticket_id, actor_id, type, from_value, to_value, created_at)
     values ($1, $2, $3, $4, $5, $6)`,
    [e.ticketId, e.actorId, e.type, e.fromValue, e.toValue, e.at],
  );
}

/** Active, and an admin or the owner. */
export async function isAssignable(q: Queryable, userId: string): Promise<boolean> {
  const { rows } = await q.query(
    `select 1 from users where id = $1 and is_active and role::text in ('admin', 'owner')`,
    [userId],
  );
  return rows.length > 0;
}

export interface QueueFilter {
  status?: TicketStatus;
  priority?: Priority;
  categoryId?: string;
  assigneeId?: string;
  unassigned?: boolean;
  overdue?: boolean;
  /** HD-1042 or hd1042 matches the number; anything else searches subject and description. */
  q?: string;
}

const REFERENCE = /^hd-?(\d{1,9})$/i;

/**
 * The admin queue: open and in-progress tickets first by due time, then the rest newest first.
 */
export async function listQueue(
  q: Queryable,
  filter: QueueFilter & { now: Date; tsQuery: string | null; page: number; pageSize: number },
): Promise<{ rows: TicketRow[]; total: number }> {
  const reference = filter.q ? REFERENCE.exec(filter.q.trim()) : null;
  const number = reference?.[1] ? Number(reference[1]) : null;
  const searching = filter.q !== undefined && number === null;
  const params: unknown[] = [
    filter.status ?? null,
    filter.priority ?? null,
    filter.categoryId ?? null,
    filter.assigneeId ?? null,
    filter.unassigned ?? null,
    filter.overdue ?? null,
    filter.now,
    number,
    searching,
    filter.tsQuery,
  ];
  const where = `
    where ($1::text is null or t.status = $1)
      and ($2::text is null or t.priority = $2)
      and ($3::uuid is null or t.category_id = $3)
      and ($4::uuid is null or t.assignee_id = $4)
      and ($5::boolean is null or (t.assignee_id is null) = $5)
      and ($6::boolean is null
           or (t.status in ('open', 'in_progress') and t.due_at < $7) = $6)
      and ($8::int is null or t.number = $8)
      and (not $9::boolean or ($10::text is not null
           and t.search @@ to_tsquery('simple', $10)))`;
  const { rows } = await q.query<TicketRecord>(
    `${TICKET_SELECT} ${where}
     order by (t.status in ('open', 'in_progress')) desc,
              case when t.status in ('open', 'in_progress') then t.due_at end asc,
              t.created_at desc, t.number desc
     limit $11 offset $12`,
    [...params, filter.pageSize, (filter.page - 1) * filter.pageSize],
  );
  const count = await q.query<{ n: number }>(
    `select count(*)::int as n from tickets t ${where}`,
    params,
  );
  return { rows: rows.map(mapTicket), total: count.rows[0]?.n ?? 0 };
}

export async function updateTicketFields(
  tx: Queryable,
  id: string,
  t: {
    status: TicketStatus;
    priority: Priority;
    categoryId: string;
    assigneeId: string | null;
    dueAt: Date;
    resolvedAt: Date | null;
  },
): Promise<void> {
  await tx.query(
    `update tickets set status = $2, priority = $3, category_id = $4, assignee_id = $5,
            due_at = $6, resolved_at = $7
      where id = $1`,
    [id, t.status, t.priority, t.categoryId, t.assigneeId, t.dueAt, t.resolvedAt],
  );
}
