import type { Queryable } from '../../db/db';
import { AppError } from '../../lib/errors';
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

export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

/** A request with its requester (and their current manager and department), type and decider. */
export interface LeaveRequestRow {
  id: string;
  userId: string;
  managerId: string | null;
  user: UserSummarySource;
  email: string;
  userIsActive: boolean;
  department: { id: string; name: string; slug: string } | null;
  leaveType: Pick<LeaveTypeRow, 'id' | 'name' | 'colour' | 'isPaid' | 'tracksBalance'>;
  startDate: string;
  endDate: string;
  halfDay: boolean;
  workingDays: number;
  reason: string;
  status: LeaveStatus;
  decidedBy: UserSummarySource | null;
  decidedAt: Date | null;
  decisionNote: string;
  createdAt: Date;
}

interface LeaveRequestRecord {
  id: string;
  userId: string;
  managerId: string | null;
  fullName: string;
  jobTitle: string;
  avatarKey: string | null;
  email: string;
  userIsActive: boolean;
  departmentId: string | null;
  departmentName: string | null;
  departmentSlug: string | null;
  leaveTypeId: string;
  typeName: string;
  typeColour: string;
  typeIsPaid: boolean;
  typeTracksBalance: boolean;
  startDate: string;
  endDate: string;
  halfDay: boolean;
  workingDays: number;
  reason: string;
  status: LeaveStatus;
  decidedById: string | null;
  deciderFullName: string | null;
  deciderJobTitle: string | null;
  deciderAvatarKey: string | null;
  decidedAt: Date | null;
  decisionNote: string;
  createdAt: Date;
}

export const REQUEST_SELECT = `
  select r.id, r.user_id as "userId", u.manager_id as "managerId", u.full_name as "fullName",
         u.job_title as "jobTitle", u.avatar_key as "avatarKey", u.email::text as email,
         u.is_active as "userIsActive", dep.id as "departmentId", dep.name as "departmentName",
         dep.slug as "departmentSlug", r.leave_type_id as "leaveTypeId", t.name as "typeName",
         t.colour as "typeColour", t.is_paid as "typeIsPaid", t.tracks_balance as "typeTracksBalance",
         r.start_date::text as "startDate", r.end_date::text as "endDate", r.half_day as "halfDay",
         r.working_days::float8 as "workingDays", r.reason, r.status,
         r.decided_by as "decidedById", dec.full_name as "deciderFullName",
         dec.job_title as "deciderJobTitle", dec.avatar_key as "deciderAvatarKey",
         r.decided_at as "decidedAt", r.decision_note as "decisionNote", r.created_at as "createdAt"
    from leave_requests r
    join users u on u.id = r.user_id
    join leave_types t on t.id = r.leave_type_id
    left join departments dep on dep.id = u.department_id
    left join users dec on dec.id = r.decided_by`;

export function mapRequest(r: LeaveRequestRecord): LeaveRequestRow {
  return {
    id: r.id,
    userId: r.userId,
    managerId: r.managerId,
    user: { id: r.userId, fullName: r.fullName, jobTitle: r.jobTitle, avatarKey: r.avatarKey },
    email: r.email,
    userIsActive: r.userIsActive,
    department:
      r.departmentId && r.departmentName && r.departmentSlug
        ? { id: r.departmentId, name: r.departmentName, slug: r.departmentSlug }
        : null,
    leaveType: {
      id: r.leaveTypeId,
      name: r.typeName,
      colour: r.typeColour,
      isPaid: r.typeIsPaid,
      tracksBalance: r.typeTracksBalance,
    },
    startDate: r.startDate,
    endDate: r.endDate,
    halfDay: r.halfDay,
    workingDays: r.workingDays,
    reason: r.reason,
    status: r.status,
    decidedBy:
      r.decidedById && r.deciderFullName !== null
        ? {
            id: r.decidedById,
            fullName: r.deciderFullName,
            jobTitle: r.deciderJobTitle ?? '',
            avatarKey: r.deciderAvatarKey,
          }
        : null,
    decidedAt: r.decidedAt,
    decisionNote: r.decisionNote,
    createdAt: r.createdAt,
  };
}

export async function findRequest(q: Queryable, id: string): Promise<LeaveRequestRow | null> {
  const { rows } = await q.query<LeaveRequestRecord>(`${REQUEST_SELECT} where r.id = $1`, [id]);
  return rows[0] ? mapRequest(rows[0]) : null;
}

/** Locks the request row for the rest of the transaction. Returns false when there is none. */
export async function lockRequest(q: Queryable, id: string): Promise<boolean> {
  const { rows } = await q.query(`select 1 from leave_requests where id = $1 for update`, [id]);
  return rows.length > 0;
}

export interface OwnRequestFilter {
  userId: string;
  status?: LeaveStatus | undefined;
  year?: number | undefined;
}

/** One person's requests, newest start date first. */
export async function listOwnRequests(
  q: Queryable,
  filter: OwnRequestFilter,
  page: PageQuery,
): Promise<{ rows: LeaveRequestRow[]; total: number }> {
  const where = `
    where r.user_id = $1
      and ($2::text is null or r.status = $2)
      and ($3::int is null or extract(year from r.start_date) = $3)`;
  const params = [filter.userId, filter.status ?? null, filter.year ?? null];
  const { rows } = await q.query<LeaveRequestRecord>(
    `${REQUEST_SELECT} ${where} order by r.start_date desc, r.created_at desc, r.id
      limit $4 offset $5`,
    [...params, page.pageSize, offsetOf(page)],
  );
  const { rows: counted } = await q.query<{ total: number }>(
    `select count(*)::int as total from leave_requests r ${where}`,
    params,
  );
  return { rows: rows.map(mapRequest), total: counted[0]?.total ?? 0 };
}

/** Whether the person has a pending or approved request overlapping the range. */
export async function hasOverlap(
  q: Queryable,
  userId: string,
  start: string,
  end: string,
): Promise<boolean> {
  const { rows } = await q.query(
    `select 1 from leave_requests
      where user_id = $1 and status in ('pending', 'approved')
        and period && daterange($2::date, $3::date, '[]')
      limit 1`,
    [userId, start, end],
  );
  return rows.length > 0;
}

export interface NewLeaveRequest {
  userId: string;
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  halfDay: boolean;
  workingDays: number;
  reason: string;
  createdAt: Date;
}

/** Inserts a pending request. The overlap exclusion (a race past the check) answers 409. */
export async function insertRequest(q: Queryable, input: NewLeaveRequest): Promise<string> {
  try {
    const { rows } = await q.query<{ id: string }>(
      `insert into leave_requests
         (user_id, leave_type_id, start_date, end_date, half_day, working_days, reason, created_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [
        input.userId,
        input.leaveTypeId,
        input.startDate,
        input.endDate,
        input.halfDay,
        input.workingDays,
        input.reason,
        input.createdAt,
      ],
    );
    const row = rows[0];
    if (!row) throw new Error('insertRequest returned no row');
    return row.id;
  } catch (error) {
    const pgError = error as { code?: string; constraint?: string };
    if (pgError.code === '23P01' && pgError.constraint === 'leave_requests_no_overlap') {
      throw new AppError(409, 'LEAVE_OVERLAP', 'You already have leave booked on these dates');
    }
    // The type was deleted between the service's check and this insert.
    if (pgError.code === '23503' && pgError.constraint === 'leave_requests_leave_type_id_fkey') {
      throw new AppError(422, 'VALIDATION_FAILED', 'The request is invalid', [
        { path: 'leaveTypeId', message: 'Must be an active leave type in this workspace' },
      ]);
    }
    throw error;
  }
}

export type StatusChange =
  | { status: 'approved' | 'rejected'; decidedBy: string; note: string; at: Date }
  | { status: 'cancelled'; at: Date };

export async function setRequestStatus(
  q: Queryable,
  id: string,
  change: StatusChange,
): Promise<void> {
  if (change.status === 'cancelled') {
    await q.query(
      `update leave_requests set status = 'cancelled', cancelled_at = $2 where id = $1`,
      [id, change.at],
    );
    return;
  }
  await q.query(
    `update leave_requests
        set status = $2, decided_by = $3, decided_at = $4, decision_note = $5
      where id = $1`,
    [id, change.status, change.decidedBy, change.at, change.note],
  );
}

/** Cancels every pending request of one person; returns how many. */
export async function cancelPendingForUser(
  q: Queryable,
  userId: string,
  now: Date,
): Promise<number> {
  const { rowCount } = await q.query(
    `update leave_requests set status = 'cancelled', cancelled_at = $2
      where user_id = $1 and status = 'pending'`,
    [userId, now],
  );
  return rowCount ?? 0;
}

export interface BalanceRow {
  leaveType: Pick<LeaveTypeRow, 'id' | 'name' | 'colour' | 'isPaid' | 'tracksBalance'>;
  year: number;
  entitled: number;
  approved: number;
  pending: number;
  available: number;
}

interface BalanceRecord {
  leaveTypeId: string;
  name: string;
  colour: string;
  isPaid: boolean;
  tracksBalance: boolean;
  year: number;
  entitled: number;
  approved: number;
  pending: number;
  available: number;
}

/** One person's balances for a year: active types, plus inactive ones with days that year. */
export async function balancesFor(
  q: Queryable,
  userId: string,
  year: number,
): Promise<BalanceRow[]> {
  const { rows } = await q.query<BalanceRecord>(
    `select t.id as "leaveTypeId", t.name, t.colour, t.is_paid as "isPaid",
            t.tracks_balance as "tracksBalance", b.year, b.entitled::float8 as entitled,
            b.approved::float8 as approved, b.pending::float8 as pending,
            b.available::float8 as available
       from leave_balances($2) b
       join leave_types t on t.id = b.leave_type_id
      where b.user_id = $1 and (t.is_active or b.approved > 0 or b.pending > 0)
      order by t.is_active desc, lower(t.name), t.id`,
    [userId, year],
  );
  return rows.map((r) => ({
    leaveType: {
      id: r.leaveTypeId,
      name: r.name,
      colour: r.colour,
      isPaid: r.isPaid,
      tracksBalance: r.tracksBalance,
    },
    year: r.year,
    entitled: r.entitled,
    approved: r.approved,
    pending: r.pending,
    available: r.available,
  }));
}

/** Who is told about a new request: the active manager, else active admins and the owner. */
export async function approverIdsFor(
  q: Queryable,
  requesterId: string,
  managerId: string | null,
): Promise<string[]> {
  if (managerId) {
    const { rows } = await q.query<{ id: string }>(
      `select id from users where id = $1 and is_active and id <> $2`,
      [managerId, requesterId],
    );
    if (rows.length > 0) return rows.map((r) => r.id);
  }
  const { rows } = await q.query<{ id: string }>(
    `select id from users where is_active and role in ('admin', 'owner') and id <> $1 order by id`,
    [requesterId],
  );
  return rows.map((r) => r.id);
}

/**
 * Pending requests the viewer may decide, oldest first: every one but their own for an admin,
 * their direct reports' for anyone else.
 */
export async function listApprovals(
  q: Queryable,
  viewer: { userId: string; isAdmin: boolean },
  page: PageQuery,
): Promise<{ rows: LeaveRequestRow[]; total: number }> {
  const where = `
    where r.status = 'pending' and r.user_id <> $1
      and ($2::boolean or u.manager_id = $1)`;
  const params = [viewer.userId, viewer.isAdmin];
  const { rows } = await q.query<LeaveRequestRecord>(
    `${REQUEST_SELECT} ${where} order by r.created_at, r.id limit $3 offset $4`,
    [...params, page.pageSize, offsetOf(page)],
  );
  const { rows: counted } = await q.query<{ total: number }>(
    `select count(*)::int as total from leave_requests r join users u on u.id = r.user_id ${where}`,
    params,
  );
  return { rows: rows.map(mapRequest), total: counted[0]?.total ?? 0 };
}

export interface AdminRequestFilter {
  status?: LeaveStatus | undefined;
  userId?: string | undefined;
  departmentId?: string | undefined;
  leaveTypeId?: string | undefined;
  /** Keep requests ending on or after this date. */
  from?: string | undefined;
  /** Keep requests starting on or before this date. */
  to?: string | undefined;
}

const ADMIN_REQUEST_WHERE = `
  where ($1::text is null or r.status = $1)
    and ($2::uuid is null or r.user_id = $2)
    and ($3::uuid is null or u.department_id = $3)
    and ($4::uuid is null or r.leave_type_id = $4)
    and ($5::date is null or r.end_date >= $5)
    and ($6::date is null or r.start_date <= $6)`;

function adminRequestParams(filter: AdminRequestFilter): unknown[] {
  return [
    filter.status ?? null,
    filter.userId ?? null,
    filter.departmentId ?? null,
    filter.leaveTypeId ?? null,
    filter.from ?? null,
    filter.to ?? null,
  ];
}

const ADMIN_REQUEST_ORDER = 'order by r.start_date desc, r.created_at desc, r.id';

/** Every request of the workspace, newest start date first. */
export async function listAdminRequests(
  q: Queryable,
  filter: AdminRequestFilter,
  page: PageQuery,
): Promise<{ rows: LeaveRequestRow[]; total: number }> {
  const params = adminRequestParams(filter);
  const { rows } = await q.query<LeaveRequestRecord>(
    `${REQUEST_SELECT} ${ADMIN_REQUEST_WHERE} ${ADMIN_REQUEST_ORDER} limit $7 offset $8`,
    [...params, page.pageSize, offsetOf(page)],
  );
  const { rows: counted } = await q.query<{ total: number }>(
    `select count(*)::int as total from leave_requests r join users u on u.id = r.user_id
      ${ADMIN_REQUEST_WHERE}`,
    params,
  );
  return { rows: rows.map(mapRequest), total: counted[0]?.total ?? 0 };
}

/** The same requests without paging, up to `limit`, for the CSV export. */
export async function listAdminRequestsForExport(
  q: Queryable,
  filter: AdminRequestFilter,
  limit: number,
): Promise<LeaveRequestRow[]> {
  const { rows } = await q.query<LeaveRequestRecord>(
    `${REQUEST_SELECT} ${ADMIN_REQUEST_WHERE} ${ADMIN_REQUEST_ORDER} limit $7`,
    [...adminRequestParams(filter), limit],
  );
  return rows.map(mapRequest);
}

export interface CalendarRow {
  user: UserSummarySource;
  department: { id: string; name: string; slug: string } | null;
  startDate: string;
  endDate: string;
  halfDay: boolean;
}

/**
 * Approved leave of active people overlapping the range, by start date then name. Selects no leave
 * type or reason: the calendar is for everyone, and sick leave is health information.
 */
export async function calendarEntries(
  q: Queryable,
  range: { from: string; to: string; departmentId?: string | undefined },
): Promise<CalendarRow[]> {
  const { rows } = await q.query<{
    userId: string;
    fullName: string;
    jobTitle: string;
    avatarKey: string | null;
    departmentId: string | null;
    departmentName: string | null;
    departmentSlug: string | null;
    startDate: string;
    endDate: string;
    halfDay: boolean;
  }>(
    `select u.id as "userId", u.full_name as "fullName", u.job_title as "jobTitle",
            u.avatar_key as "avatarKey", dep.id as "departmentId", dep.name as "departmentName",
            dep.slug as "departmentSlug", r.start_date::text as "startDate",
            r.end_date::text as "endDate", r.half_day as "halfDay"
       from leave_requests r
       join users u on u.id = r.user_id
       left join departments dep on dep.id = u.department_id
      where r.status = 'approved' and u.is_active
        and r.start_date <= $2::date and r.end_date >= $1::date
        and ($3::uuid is null or u.department_id = $3)
      order by r.start_date, u.full_name, r.id`,
    [range.from, range.to, range.departmentId ?? null],
  );
  return rows.map((r) => ({
    user: { id: r.userId, fullName: r.fullName, jobTitle: r.jobTitle, avatarKey: r.avatarKey },
    department:
      r.departmentId && r.departmentName && r.departmentSlug
        ? { id: r.departmentId, name: r.departmentName, slug: r.departmentSlug }
        : null,
    startDate: r.startDate,
    endDate: r.endDate,
    halfDay: r.halfDay,
  }));
}
