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
