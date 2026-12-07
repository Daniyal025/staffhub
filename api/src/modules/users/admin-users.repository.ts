import type { Queryable } from '../../db/db';
import { offsetOf, type PageQuery } from '../../lib/pagination';
import { toPrefixTsQuery } from '../../lib/search';
import type { Role } from '../../lib/tokens';
import { mapUserRow, USER_COLUMNS, type UserRecord } from './users.repository';
import type { UserRow } from './users.types';

export interface AdminUserRow extends UserRow {
  departmentName: string | null;
}

interface AdminUserRecord extends UserRecord {
  department_name: string | null;
}

const COLUMNS = USER_COLUMNS.split(',')
  .map((column) => `u.${column.trim()}`)
  .join(', ');
const FROM = 'from users u left join departments d on d.id = u.department_id';

function mapAdminRow(r: AdminUserRecord): AdminUserRow {
  return { ...mapUserRow(r), departmentName: r.department_name };
}

export interface AdminUserFilters {
  search?: string | undefined;
  departmentId?: string | undefined;
  role?: Role | undefined;
  status: 'active' | 'inactive' | 'all';
}

function whereOf(filters: AdminUserFilters): { sql: string; params: unknown[] } {
  const params: unknown[] = [];
  const clauses: string[] = [];
  const tsQuery = filters.search ? toPrefixTsQuery(filters.search) : null;
  if (tsQuery) {
    params.push(tsQuery);
    clauses.push(`u.search @@ to_tsquery('simple', $${params.length})`);
  }
  if (filters.departmentId) {
    params.push(filters.departmentId);
    clauses.push(`u.department_id = $${params.length}`);
  }
  if (filters.role) {
    params.push(filters.role);
    clauses.push(`u.role = $${params.length}`);
  }
  if (filters.status !== 'all') {
    clauses.push(filters.status === 'active' ? 'u.is_active' : 'not u.is_active');
  }
  return { sql: clauses.length > 0 ? `where ${clauses.join(' and ')}` : '', params };
}

/** One page of users by name, with the total for the same filters. */
export async function listAdminUsers(
  q: Queryable,
  filters: AdminUserFilters,
  page: PageQuery,
): Promise<{ rows: AdminUserRow[]; total: number }> {
  const where = whereOf(filters);
  const count = await q.query<{ total: string }>(
    `select count(*) as total ${FROM} ${where.sql}`,
    where.params,
  );
  const limit = where.params.length + 1;
  const { rows } = await q.query<AdminUserRecord>(
    `select ${COLUMNS}, d.name as department_name ${FROM} ${where.sql}
     order by u.full_name, u.id
     limit $${limit} offset $${limit + 1}`,
    [...where.params, page.pageSize, offsetOf(page)],
  );
  return { rows: rows.map(mapAdminRow), total: Number(count.rows[0]?.total ?? 0) };
}

export const EXPORT_LIMIT = 5000;

/** Every user matching the filters by name, capped at EXPORT_LIMIT rows. */
export async function listAdminUsersForExport(
  q: Queryable,
  filters: AdminUserFilters,
): Promise<AdminUserRow[]> {
  const where = whereOf(filters);
  const { rows } = await q.query<AdminUserRecord>(
    `select ${COLUMNS}, d.name as department_name ${FROM} ${where.sql}
     order by u.full_name, u.id
     limit ${EXPORT_LIMIT}`,
    where.params,
  );
  return rows.map(mapAdminRow);
}

export async function findAdminUser(q: Queryable, id: string): Promise<AdminUserRow | null> {
  const { rows } = await q.query<AdminUserRecord>(
    `select ${COLUMNS}, d.name as department_name ${FROM} where u.id = $1`,
    [id],
  );
  return rows[0] ? mapAdminRow(rows[0]) : null;
}

/** The columns an admin may edit. */
export type EditableUser = Pick<
  UserRow,
  | 'email'
  | 'fullName'
  | 'jobTitle'
  | 'phone'
  | 'extension'
  | 'location'
  | 'departmentId'
  | 'managerId'
  | 'role'
  | 'hiredOn'
>;

export async function updateUserFields(q: Queryable, id: string, v: EditableUser): Promise<void> {
  await q.query(
    `update users set email = $2, full_name = $3, job_title = $4, phone = $5, extension = $6,
       location = $7, department_id = $8, manager_id = $9, role = $10, hired_on = $11
     where id = $1`,
    [
      id,
      v.email,
      v.fullName,
      v.jobTitle,
      v.phone,
      v.extension,
      v.location,
      v.departmentId,
      v.managerId,
      v.role,
      v.hiredOn,
    ],
  );
}

/**
 * Locks the user and every active admin or owner in one statement, in id order, so two admins
 * changing each other's role queue up instead of deadlocking. The target is locked even when it
 * is not an active admin. FOR NO KEY UPDATE, so foreign-key checks on these rows are not blocked.
 */
export async function lockUserAndActiveAdmins(q: Queryable, userId: string): Promise<void> {
  await q.query(
    `select id from users
     where id = $1 or (role in ('admin', 'owner') and is_active)
     order by id
     for no key update`,
    [userId],
  );
}

/**
 * Locks the given users in one statement, in id order, so transactions that lock overlapping
 * sets queue up instead of deadlocking.
 */
export async function lockUsersInOrder(q: Queryable, ids: string[]): Promise<void> {
  await q.query(`select 1 from users where id = any($1) order by id for no key update`, [ids]);
}

/** Active admins and owners other than `exceptId`. Call it while holding lockUserAndActiveAdmins. */
export async function countOtherActiveAdmins(q: Queryable, exceptId: string): Promise<number> {
  const { rows } = await q.query<{ n: string }>(
    `select count(*) as n from users
     where role in ('admin', 'owner') and is_active and id <> $1`,
    [exceptId],
  );
  return Number(rows[0]?.n ?? 0);
}

export async function setUserRole(q: Queryable, id: string, role: Role): Promise<void> {
  await q.query(`update users set role = $2 where id = $1`, [id, role]);
}

export async function departmentExists(q: Queryable, id: string): Promise<boolean> {
  const { rows } = await q.query(`select 1 from departments where id = $1`, [id]);
  return rows.length > 0;
}

export async function userExists(q: Queryable, id: string): Promise<boolean> {
  const { rows } = await q.query(`select 1 from users where id = $1`, [id]);
  return rows.length > 0;
}

/** Serialises manager changes so two concurrent edits cannot jointly create a loop. */
export const MANAGER_CHANGE_LOCK = 7_020_001;

export async function lockManagerChanges(q: Queryable): Promise<void> {
  await q.query('select pg_advisory_xact_lock($1, hashtext(app_current_org()::text))', [
    MANAGER_CHANGE_LOCK,
  ]);
}

/** Serialises the active-user count check with the insert or reactivation that follows it. */
export const USER_LIMIT_LOCK = 7_020_002;

export async function lockUserLimit(q: Queryable): Promise<void> {
  await q.query('select pg_advisory_xact_lock($1, hashtext(app_current_org()::text))', [
    USER_LIMIT_LOCK,
  ]);
}

/** Users with is_active set; deactivated users do not count against max_users. */
export async function countActiveUsers(q: Queryable): Promise<number> {
  const { rows } = await q.query<{ n: string }>('select count(*) as n from users where is_active');
  return Number(rows[0]?.n ?? 0);
}

/** The workspace's active-user cap (organizations.max_users). */
export async function findMaxUsers(q: Queryable): Promise<number> {
  const { rows } = await q.query<{ max_users: number }>(
    'select max_users from organizations where id = app_current_org()',
  );
  if (!rows[0]) throw new Error('organisation is not visible to this transaction');
  return rows[0].max_users;
}

/** Invitation links created at or after `since`, expired or used ones included. */
export async function countInvitesSince(q: Queryable, since: Date): Promise<number> {
  const { rows } = await q.query<{ n: string }>(
    `select count(*) as n from password_tokens where purpose = 'invite' and created_at >= $1`,
    [since],
  );
  return Number(rows[0]?.n ?? 0);
}

/** True when making `managerId` the manager of `userId` would be self-management or a loop. */
export async function wouldCreateCycle(
  q: Queryable,
  managerId: string,
  userId: string,
): Promise<boolean> {
  const { rows } = await q.query<{ cycle: boolean }>(
    `with recursive chain(id) as (
       select manager_id from users where id = $1::uuid
       union
       select u.manager_id from users u join chain c on u.id = c.id where u.manager_id is not null
     )
     select exists(select 1 from chain where id = $2::uuid) or $1::uuid = $2::uuid as cycle`,
    [managerId, userId],
  );
  return rows[0]?.cycle ?? false;
}
