import type { Queryable } from '../db/db';
import type { OrgStatus, OrgTemplate } from '../lib/organization-types';

export interface OrganizationRow {
  id: string;
  slug: string;
  name: string;
  template: OrgTemplate;
  status: OrgStatus;
  isSandbox: boolean;
  expiresAt: Date | null;
  maxUsers: number;
  storageQuotaBytes: number;
  logoKey: string | null;
  lastActiveAt: Date | null;
  deletionRequestedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface DbOrganization {
  id: string;
  slug: string;
  name: string;
  template: OrgTemplate;
  status: OrgStatus;
  is_sandbox: boolean;
  expires_at: Date | null;
  max_users: number;
  storage_quota_bytes: string;
  logo_key: string | null;
  last_active_at: Date | null;
  deletion_requested_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const COLUMNS = `id, slug, name, template, status, is_sandbox, expires_at, max_users,
  storage_quota_bytes, logo_key, last_active_at, deletion_requested_at, created_at, updated_at`;

function toOrganization(row: DbOrganization): OrganizationRow {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    template: row.template,
    status: row.status,
    isSandbox: row.is_sandbox,
    expiresAt: row.expires_at,
    maxUsers: row.max_users,
    // bigint arrives as a string; quotas stay far below Number.MAX_SAFE_INTEGER.
    storageQuotaBytes: Number(row.storage_quota_bytes),
    logoKey: row.logo_key,
    lastActiveAt: row.last_active_at,
    deletionRequestedAt: row.deletion_requested_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface InsertOrganizationInput {
  id?: string;
  slug: string;
  name: string;
  template?: OrgTemplate;
  status?: OrgStatus;
}

export async function insertOrganization(
  q: Queryable,
  input: InsertOrganizationInput,
): Promise<OrganizationRow> {
  const { rows } = await q.query<DbOrganization>(
    `insert into organizations (id, slug, name, template, status)
     values (coalesce($1::uuid, gen_random_uuid()), $2, $3, $4, $5)
     returning ${COLUMNS}`,
    [
      input.id ?? null,
      input.slug,
      input.name,
      input.template ?? 'company',
      input.status ?? 'active',
    ],
  );
  const row = rows[0];
  if (!row) throw new Error('insert into organizations returned no row');
  return toOrganization(row);
}

export async function deleteOrganization(q: Queryable, id: string): Promise<boolean> {
  const { rowCount } = await q.query('delete from organizations where id = $1', [id]);
  return (rowCount ?? 0) > 0;
}

/** A new self-service workspace: pending_verification until its owner confirms their email. */
export function insertPendingOrganization(
  q: Queryable,
  input: { slug: string; name: string; template: OrgTemplate },
): Promise<OrganizationRow> {
  return insertOrganization(q, { ...input, status: 'pending_verification' });
}

/** Opens a pending workspace. False when it is missing or not pending (already active included). */
export async function activateOrganization(q: Queryable, id: string): Promise<boolean> {
  const { rowCount } = await q.query(
    `update organizations set status = 'active'
      where id = $1 and status = 'pending_verification'`,
    [id],
  );
  return (rowCount ?? 0) > 0;
}

/** The workspace with this slug (case-insensitive), in any status. */
export async function findOrganizationBySlug(
  q: Queryable,
  slug: string,
): Promise<OrganizationRow | null> {
  const { rows } = await q.query<DbOrganization>(
    `select ${COLUMNS} from organizations where slug = $1`,
    [slug],
  );
  return rows[0] ? toOrganization(rows[0]) : null;
}

/** Whether the address (case-insensitive) owns a workspace still waiting for verification. */
export async function hasPendingWorkspaceOwnedBy(q: Queryable, email: string): Promise<boolean> {
  const { rowCount } = await q.query(
    `select 1
       from users u
       join organizations o on o.id = u.org_id
      where u.email = $1 and u.role = 'owner' and o.status = 'pending_verification'
      limit 1`,
    [email],
  );
  return (rowCount ?? 0) > 0;
}

/**
 * Pending workspaces that collide with a new sign-up (same owner email or same name) and can no
 * longer be verified: they were sent at least one verify_email link and none is still unused and
 * unexpired. A workspace with no link at all is still being created by another sign-up and is never
 * stale. Locks them for the caller's transaction, which deletes them.
 */
export async function findStalePendingConflicts(
  q: Queryable,
  email: string,
  slug: string,
  now: Date,
): Promise<string[]> {
  const { rows } = await q.query<{ id: string }>(
    `select o.id
       from organizations o
      where o.status = 'pending_verification'
        and not o.is_sandbox
        and (o.slug = $2::citext
             or exists (select 1 from users u
                         where u.org_id = o.id and u.role = 'owner' and u.email = $1::citext))
        and exists (select 1 from password_tokens t
                     where t.org_id = o.id and t.purpose = 'verify_email')
        and not exists (select 1 from password_tokens t
                         where t.org_id = o.id and t.purpose = 'verify_email'
                           and t.used_at is null and t.expires_at > $3)
      for update of o`,
    [email, slug, now],
  );
  return rows.map((row) => row.id);
}

/** Serialises sandbox creation, so the live count and the insert that follows it cannot interleave. */
export const SANDBOX_CAPACITY_LOCK = 7_020_100;

export async function lockSandboxCapacity(q: Queryable): Promise<void> {
  await q.query('select pg_advisory_xact_lock($1)', [SANDBOX_CAPACITY_LOCK]);
}

/** Sandboxes that have not expired at now. */
export async function countLiveSandboxes(q: Queryable, now: Date): Promise<number> {
  const { rows } = await q.query<{ n: number }>(
    'select count(*)::int as n from organizations where is_sandbox and expires_at > $1',
    [now],
  );
  return rows[0]?.n ?? 0;
}

/** A demo workspace: active at once, closed at expiresAt. */
export async function insertSandboxOrganization(
  q: Queryable,
  input: { slug: string; name: string; expiresAt: Date; maxUsers: number },
): Promise<OrganizationRow> {
  const { rows } = await q.query<DbOrganization>(
    `insert into organizations (slug, name, template, status, is_sandbox, expires_at, max_users)
     values ($1, $2, 'company', 'active', true, $3, $4)
     returning ${COLUMNS}`,
    [input.slug, input.name, input.expiresAt, input.maxUsers],
  );
  const row = rows[0];
  if (!row) throw new Error('insert into organizations returned no row');
  return toOrganization(row);
}
