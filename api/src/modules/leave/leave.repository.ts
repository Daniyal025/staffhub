import type { Queryable } from '../../db/db';
import { offsetOf, type PageQuery } from '../../lib/pagination';
import type { UserSummarySource } from '../users/user-presenter';

/** Day counts are numeric(4,1) halves, read as float8 so rows carry exact JSON numbers. */

export interface LeaveTypeRow {
  id: string;
  name: string;
  defaultDays: number;
  tracksBalance: boolean;
  isPaid: boolean;
  colour: string;
  isActive: boolean;
}

export interface LeaveTypeInput {
  name: string;
  defaultDays: number;
  tracksBalance: boolean;
  isPaid: boolean;
  colour: string;
}

const TYPE_COLUMNS = `
  t.id, t.name, t.default_days::float8 as "defaultDays", t.tracks_balance as "tracksBalance",
  t.is_paid as "isPaid", t.colour, t.is_active as "isActive"`;

export async function insertLeaveType(q: Queryable, input: LeaveTypeInput): Promise<LeaveTypeRow> {
  const { rows } = await q.query<LeaveTypeRow>(
    `insert into leave_types as t (name, default_days, tracks_balance, is_paid, colour)
     values ($1, $2, $3, $4, $5) returning ${TYPE_COLUMNS}`,
    [input.name, input.defaultDays, input.tracksBalance, input.isPaid, input.colour],
  );
  const row = rows[0];
  if (!row) throw new Error('insertLeaveType returned no row');
  return row;
}

/** Active types first, then by name. */
export async function listLeaveTypes(
  q: Queryable,
  { activeOnly }: { activeOnly: boolean },
): Promise<LeaveTypeRow[]> {
  const { rows } = await q.query<LeaveTypeRow>(
    `select ${TYPE_COLUMNS} from leave_types t
      where (not $1::boolean or t.is_active)
      order by t.is_active desc, lower(t.name), t.id`,
    [activeOnly],
  );
  return rows;
}

export async function findLeaveType(q: Queryable, id: string): Promise<LeaveTypeRow | null> {
  const { rows } = await q.query<LeaveTypeRow>(
    `select ${TYPE_COLUMNS} from leave_types t where t.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

export async function lockLeaveType(q: Queryable, id: string): Promise<LeaveTypeRow | null> {
  const { rows } = await q.query<LeaveTypeRow>(
    `select ${TYPE_COLUMNS} from leave_types t where t.id = $1 for update`,
    [id],
  );
  return rows[0] ?? null;
}

export async function updateLeaveType(
  q: Queryable,
  id: string,
  input: LeaveTypeInput & { isActive: boolean },
): Promise<void> {
  await q.query(
    `update leave_types
        set name = $2, default_days = $3, tracks_balance = $4, is_paid = $5, colour = $6,
            is_active = $7
      where id = $1`,
    [
      id,
      input.name,
      input.defaultDays,
      input.tracksBalance,
      input.isPaid,
      input.colour,
      input.isActive,
    ],
  );
}

export async function leaveTypeHasRequests(q: Queryable, id: string): Promise<boolean> {
  const { rows } = await q.query(`select 1 from leave_requests where leave_type_id = $1 limit 1`, [
    id,
  ]);
  return rows.length > 0;
}

export async function deleteLeaveType(q: Queryable, id: string): Promise<void> {
  await q.query(`delete from leave_types where id = $1`, [id]);
}

export interface HolidayRow {
  id: string;
  date: string;
  name: string;
}

/** Holidays from `from` to `to` inclusive, by date. */
export async function listHolidays(q: Queryable, from: string, to: string): Promise<HolidayRow[]> {
  const { rows } = await q.query<HolidayRow>(
    `select id, date::text as date, name from public_holidays
      where date between $1::date and $2::date order by date`,
    [from, to],
  );
  return rows;
}

export async function holidayDates(q: Queryable, from: string, to: string): Promise<Set<string>> {
  return new Set((await listHolidays(q, from, to)).map((h) => h.date));
}

export async function findHoliday(q: Queryable, id: string): Promise<HolidayRow | null> {
  const { rows } = await q.query<HolidayRow>(
    `select id, date::text as date, name from public_holidays where id = $1 for update`,
    [id],
  );
  return rows[0] ?? null;
}

export async function insertHoliday(
  q: Queryable,
  input: { date: string; name: string },
): Promise<HolidayRow> {
  const { rows } = await q.query<HolidayRow>(
    `insert into public_holidays (date, name) values ($1, $2)
     returning id, date::text as date, name`,
    [input.date, input.name],
  );
  const row = rows[0];
  if (!row) throw new Error('insertHoliday returned no row');
  return row;
}

export async function updateHoliday(
  q: Queryable,
  id: string,
  input: { date: string; name: string },
): Promise<void> {
  await q.query(`update public_holidays set date = $2, name = $3 where id = $1`, [
    id,
    input.date,
    input.name,
  ]);
}

export async function deleteHoliday(q: Queryable, id: string): Promise<void> {
  await q.query(`delete from public_holidays where id = $1`, [id]);
}

export interface EntitlementRow {
  id: string;
  userId: string;
  leaveTypeId: string;
  year: number;
  days: number;
  user: UserSummarySource;
  leaveType: Pick<LeaveTypeRow, 'id' | 'name' | 'colour' | 'isPaid'>;
}

interface EntitlementRecord {
  id: string;
  userId: string;
  leaveTypeId: string;
  year: number;
  days: number;
  fullName: string;
  jobTitle: string;
  avatarKey: string | null;
  typeName: string;
  typeColour: string;
  typeIsPaid: boolean;
}

const ENTITLEMENT_SELECT = `
  select e.id, e.user_id as "userId", e.leave_type_id as "leaveTypeId", e.year::int as year,
         e.days::float8 as days, u.full_name as "fullName", u.job_title as "jobTitle",
         u.avatar_key as "avatarKey", t.name as "typeName", t.colour as "typeColour",
         t.is_paid as "typeIsPaid"
    from leave_entitlements e
    join users u on u.id = e.user_id
    join leave_types t on t.id = e.leave_type_id`;

function mapEntitlement(r: EntitlementRecord): EntitlementRow {
  return {
    id: r.id,
    userId: r.userId,
    leaveTypeId: r.leaveTypeId,
    year: r.year,
    days: r.days,
    user: { id: r.userId, fullName: r.fullName, jobTitle: r.jobTitle, avatarKey: r.avatarKey },
    leaveType: { id: r.leaveTypeId, name: r.typeName, colour: r.typeColour, isPaid: r.typeIsPaid },
  };
}

export interface EntitlementFilter {
  year?: number | undefined;
  userId?: string | undefined;
  leaveTypeId?: string | undefined;
}

/** By person's name, then type name. */
export async function listEntitlements(
  q: Queryable,
  filter: EntitlementFilter,
  page: PageQuery,
): Promise<{ rows: EntitlementRow[]; total: number }> {
  const where = `
    where ($1::int is null or e.year = $1)
      and ($2::uuid is null or e.user_id = $2)
      and ($3::uuid is null or e.leave_type_id = $3)`;
  const params = [filter.year ?? null, filter.userId ?? null, filter.leaveTypeId ?? null];
  const { rows } = await q.query<EntitlementRecord>(
    `${ENTITLEMENT_SELECT} ${where}
      order by u.full_name, u.id, lower(t.name), e.year
      limit $4 offset $5`,
    [...params, page.pageSize, offsetOf(page)],
  );
  const { rows: counted } = await q.query<{ total: number }>(
    `select count(*)::int as total from leave_entitlements e ${where}`,
    params,
  );
  return { rows: rows.map(mapEntitlement), total: counted[0]?.total ?? 0 };
}

export async function findEntitlement(q: Queryable, id: string): Promise<EntitlementRow | null> {
  const { rows } = await q.query<EntitlementRecord>(`${ENTITLEMENT_SELECT} where e.id = $1`, [id]);
  return rows[0] ? mapEntitlement(rows[0]) : null;
}

export async function findEntitlementFor(
  q: Queryable,
  key: { userId: string; leaveTypeId: string; year: number },
): Promise<EntitlementRow | null> {
  const { rows } = await q.query<EntitlementRecord>(
    `${ENTITLEMENT_SELECT} where e.user_id = $1 and e.leave_type_id = $2 and e.year = $3`,
    [key.userId, key.leaveTypeId, key.year],
  );
  return rows[0] ? mapEntitlement(rows[0]) : null;
}

/** Creates or replaces the one row for this person, type and year; returns its id. */
export async function upsertEntitlement(
  q: Queryable,
  input: { userId: string; leaveTypeId: string; year: number; days: number },
): Promise<string> {
  const { rows } = await q.query<{ id: string }>(
    `insert into leave_entitlements (user_id, leave_type_id, year, days) values ($1, $2, $3, $4)
     on conflict on constraint leave_entitlements_once do update set days = excluded.days
     returning id`,
    [input.userId, input.leaveTypeId, input.year, input.days],
  );
  const row = rows[0];
  if (!row) throw new Error('upsertEntitlement returned no row');
  return row.id;
}

export async function deleteEntitlement(q: Queryable, id: string): Promise<void> {
  await q.query(`delete from leave_entitlements where id = $1`, [id]);
}

export async function userExists(q: Queryable, id: string): Promise<boolean> {
  const { rows } = await q.query(`select 1 from users where id = $1`, [id]);
  return rows.length > 0;
}
