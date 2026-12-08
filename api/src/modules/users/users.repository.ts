import type { Queryable } from '../../db/db';
import type { OrgStatus } from '../../lib/organization-types';
import type { Role } from '../../lib/tokens';
import type { UserRow } from './users.types';

export const USER_COLUMNS = `id, org_id, email, password_hash, full_name, job_title, phone, extension, location,
  avatar_key, department_id, manager_id, role, is_active, hired_on,
  created_at, updated_at, deleted_at`;

export interface UserRecord {
  id: string;
  org_id: string;
  email: string;
  password_hash: string;
  full_name: string;
  job_title: string;
  phone: string | null;
  extension: string | null;
  location: string | null;
  avatar_key: string | null;
  department_id: string | null;
  manager_id: string | null;
  role: Role;
  is_active: boolean;
  hired_on: string | null;
  created_at: Date;
  updated_at: Date;
  deleted_at: Date | null;
}

export function mapUserRow(r: UserRecord): UserRow {
  return {
    id: r.id,
    orgId: r.org_id,
    email: r.email,
    passwordHash: r.password_hash,
    fullName: r.full_name,
    jobTitle: r.job_title,
    phone: r.phone,
    extension: r.extension,
    location: r.location,
    avatarKey: r.avatar_key,
    departmentId: r.department_id,
    managerId: r.manager_id,
    role: r.role,
    isActive: r.is_active,
    hiredOn: r.hired_on,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
  };
}

export async function findUserByEmail(q: Queryable, email: string): Promise<UserRow | null> {
  const { rows } = await q.query<UserRecord>(`select ${USER_COLUMNS} from users where email = $1`, [
    email.trim(),
  ]);
  return rows[0] ? mapUserRow(rows[0]) : null;
}

export async function findUserById(q: Queryable, id: string): Promise<UserRow | null> {
  const { rows } = await q.query<UserRecord>(`select ${USER_COLUMNS} from users where id = $1`, [
    id,
  ]);
  return rows[0] ? mapUserRow(rows[0]) : null;
}

/** A user with the state of their organisation that decides whether a session may continue. */
export type ActorRow = UserRow & {
  orgStatus: OrgStatus;
  orgIsSandbox: boolean;
  /** When a sandbox closes; null for a real workspace. */
  orgExpiresAt: Date | null;
};

/**
 * The user with their organisation's status and sandbox flags, for the per-request auth check.
 * Run it on an org-scoped handle: the organisation is the one app_current_org() names, which
 * row-level security also lets the app role read.
 */
export async function findActor(q: Queryable, userId: string): Promise<ActorRow | null> {
  const { rows } = await q.query<
    UserRecord & { org_status: OrgStatus; org_is_sandbox: boolean; org_expires_at: Date | null }
  >(
    `select u.*, o.status as org_status, o.is_sandbox as org_is_sandbox,
            o.expires_at as org_expires_at
       from (select ${USER_COLUMNS} from users where id = $1) u
       join organizations o on o.id = app_current_org()`,
    [userId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    ...mapUserRow(row),
    orgStatus: row.org_status,
    orgIsSandbox: row.org_is_sandbox,
    orgExpiresAt: row.org_is_sandbox ? row.org_expires_at : null,
  };
}

export interface NewUser {
  email: string;
  passwordHash: string;
  fullName: string;
  role?: Role;
  departmentId?: string | null;
  jobTitle?: string;
  managerId?: string | null;
  hiredOn?: string | null;
}

export async function insertUser(q: Queryable, input: NewUser): Promise<UserRow> {
  const { rows } = await q.query<UserRecord>(
    `insert into users (email, password_hash, full_name, role, department_id, job_title,
                       manager_id, hired_on)
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     returning ${USER_COLUMNS}`,
    [
      input.email.trim(),
      input.passwordHash,
      input.fullName,
      input.role ?? 'employee',
      input.departmentId ?? null,
      input.jobTitle ?? '',
      input.managerId ?? null,
      input.hiredOn ?? null,
    ],
  );
  const row = rows[0];
  if (!row) throw new Error('insertUser returned no row');
  return mapUserRow(row);
}

export async function updatePasswordHash(q: Queryable, id: string, hash: string): Promise<void> {
  await q.query(`update users set password_hash = $2 where id = $1`, [id, hash]);
}

/**
 * Locks the user row for the rest of the transaction. Session changes take this lock first:
 * refresh takes 'share' (refreshes run in parallel), revocations take 'update' (they wait for
 * any refresh in flight, then see the token it created). Always lock the user before tokens.
 * 'update' is FOR NO KEY UPDATE: it still conflicts with 'share', but it does not block the
 * FOR KEY SHARE that foreign-key checks (audit_log.actor_id, users.manager_id) take on this row.
 * Nothing changes users.id, so the weaker lock is enough.
 */
export async function lockUser(q: Queryable, id: string, mode: 'share' | 'update'): Promise<void> {
  await q.query(
    `select 1 from users where id = $1 for ${mode === 'share' ? 'share' : 'no key update'}`,
    [id],
  );
}

export async function setUserActive(q: Queryable, id: string, active: boolean): Promise<void> {
  await q.query(`update users set is_active = $2 where id = $1`, [id, active]);
}

export interface ContactFields {
  phone: string | null;
  extension: string | null;
  location: string | null;
}

export async function updateContactFields(
  q: Queryable,
  id: string,
  fields: ContactFields,
): Promise<void> {
  await q.query(`update users set phone = $2, extension = $3, location = $4 where id = $1`, [
    id,
    fields.phone,
    fields.extension,
    fields.location,
  ]);
}

export async function findAvatarKey(q: Queryable, id: string): Promise<string | null> {
  const { rows } = await q.query<{ avatar_key: string | null }>(
    `select avatar_key from users where id = $1`,
    [id],
  );
  return rows[0]?.avatar_key ?? null;
}

export async function setAvatarKey(q: Queryable, id: string, key: string | null): Promise<void> {
  await q.query(`update users set avatar_key = $2 where id = $1`, [id, key]);
}

/** What a deleted account keeps in place of each personal field (spec §6.5). */
export const DELETED_USER_NAME = 'Deleted user';

/**
 * Anonymises a member who deleted their own account. Every personal field is cleared or replaced;
 * the role, department and manager links stay, so the organisation's records keep their shape. The
 * email becomes a unique, undeliverable address, freeing the real one for a later invitation.
 * passwordHash must be a hash of a secret nobody holds. Returns the avatar key it cleared.
 */
export async function anonymiseUser(
  q: Queryable,
  userId: string,
  passwordHash: string,
  at: Date,
): Promise<{ avatarKey: string | null }> {
  const { rows } = await q.query<{ avatar_key: string | null }>(
    `update users u
        set full_name = $2,
            email = 'deleted+' || u.id || '@deleted.invalid',
            job_title = '',
            phone = null,
            extension = null,
            location = null,
            avatar_key = null,
            hired_on = null,
            password_hash = $3,
            is_active = false,
            deleted_at = $4
       from (select id, avatar_key from users where id = $1) old
      where u.id = old.id
      returning old.avatar_key`,
    [userId, DELETED_USER_NAME, passwordHash, at],
  );
  return { avatarKey: rows[0]?.avatar_key ?? null };
}

/** The audit-change keys that hold a person's own details. */
const PERSONAL_AUDIT_KEYS = [
  'email',
  'fullName',
  'jobTitle',
  'phone',
  'extension',
  'location',
  'hiredOn',
  'avatarKey',
];

/**
 * Removes a person's details from the changes of every audit entry about them, at the top level and
 * inside before/after. The entries themselves stay, so the organisation's history still shows what
 * happened, to "Deleted user".
 */
export async function scrubUserAuditChanges(q: Queryable, userId: string): Promise<void> {
  await q.query(
    `update audit_log
        set changes = (changes - $2::text[])
          || case when jsonb_typeof(changes -> 'before') = 'object'
                  then jsonb_build_object('before', (changes -> 'before') - $2::text[])
                  else '{}'::jsonb end
          || case when jsonb_typeof(changes -> 'after') = 'object'
                  then jsonb_build_object('after', (changes -> 'after') - $2::text[])
                  else '{}'::jsonb end
      where entity_type = 'user' and entity_id = $1`,
    [userId, PERSONAL_AUDIT_KEYS],
  );
}
