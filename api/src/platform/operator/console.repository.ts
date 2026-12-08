import type { Queryable } from '../../db/db';
import type { OrgStatus, OrgTemplate } from '../../lib/organization-types';

/**
 * Operator reads. Operators see workspace metadata only: no query here reads a tenant table except
 * count(*) on users, and every column is named.
 */

export interface WorkspaceSummary {
  id: string;
  slug: string;
  name: string;
  template: OrgTemplate;
  status: OrgStatus;
  isSandbox: boolean;
  userCount: number;
  maxUsers: number;
  createdAt: Date;
  lastActiveAt: Date | null;
  deletionRequestedAt: Date | null;
  inactivityWarnedAt: Date | null;
}

export interface WorkspaceRecord extends WorkspaceSummary {
  storageQuotaBytes: number;
}

const SUMMARY_COLUMNS = `o.id, o.slug::text as slug, o.name, o.template, o.status,
  o.is_sandbox as "isSandbox",
  (select count(*)::int from users u where u.org_id = o.id and u.is_active) as "userCount",
  o.max_users as "maxUsers", o.created_at as "createdAt", o.last_active_at as "lastActiveAt",
  o.deletion_requested_at as "deletionRequestedAt", o.inactivity_warned_at as "inactivityWarnedAt"`;

export async function countWorkspacesByStatus(q: Queryable): Promise<Map<OrgStatus, number>> {
  const { rows } = await q.query<{ status: OrgStatus; n: number }>(
    `select status, count(*)::int as n from organizations where not is_sandbox group by status`,
  );
  return new Map(rows.map((row) => [row.status, row.n]));
}

export async function countMail(
  q: Queryable,
  since: Date,
): Promise<{ sentToday: number; queued: number }> {
  const { rows } = await q.query<{ sentToday: number; queued: number }>(
    `select count(*) filter (where status = 'sent' and sent_at >= $1)::int as "sentToday",
            count(*) filter (where status = 'pending')::int as queued
       from email_outbox`,
    [since],
  );
  return rows[0] ?? { sentToday: 0, queued: 0 };
}

export interface WorkspaceFilter {
  status?: OrgStatus;
  q?: string;
  includeSandboxes: boolean;
  limit: number;
  offset: number;
}

const escapeLike = (text: string): string => text.replace(/[\\%_]/g, (c) => `\\${c}`);

export async function listWorkspaces(
  q: Queryable,
  filter: WorkspaceFilter,
): Promise<{ items: WorkspaceSummary[]; total: number }> {
  const where = ['($1::text is null or o.status = $1)', '($2::boolean or not o.is_sandbox)'];
  const params: unknown[] = [filter.status ?? null, filter.includeSandboxes];
  if (filter.q) {
    params.push(`%${escapeLike(filter.q)}%`);
    where.push(`(o.slug::text ilike $3 or o.name ilike $3)`);
  }
  const clause = where.join(' and ');
  const { rows: totals } = await q.query<{ n: number }>(
    `select count(*)::int as n from organizations o where ${clause}`,
    params,
  );
  const { rows } = await q.query<WorkspaceSummary>(
    `select ${SUMMARY_COLUMNS} from organizations o where ${clause}
      order by o.created_at desc, o.id
      limit $${params.length + 1} offset $${params.length + 2}`,
    [...params, filter.limit, filter.offset],
  );
  return { items: rows, total: totals[0]?.n ?? 0 };
}

export async function findWorkspace(
  q: Queryable,
  id: string,
  options: { lock?: boolean } = {},
): Promise<WorkspaceRecord | null> {
  const { rows } = await q.query<
    Omit<WorkspaceRecord, 'storageQuotaBytes'> & { storageQuotaBytes: string }
  >(
    `select ${SUMMARY_COLUMNS}, o.storage_quota_bytes as "storageQuotaBytes"
       from organizations o where o.id = $1 ${options.lock ? 'for update of o' : ''}`,
    [id],
  );
  const row = rows[0];
  // bigint arrives as a string; quotas stay far below Number.MAX_SAFE_INTEGER.
  return row ? { ...row, storageQuotaBytes: Number(row.storageQuotaBytes) } : null;
}

export async function setWorkspaceStatus(
  q: Queryable,
  id: string,
  status: OrgStatus,
): Promise<void> {
  await q.query('update organizations set status = $2 where id = $1', [id, status]);
}

/**
 * Reactivation restarts the idle clock: time spent suspended is not inactivity, and an old warning
 * (whose mail was held back while suspended) must not lead to a purge within the hour.
 */
export async function resetInactivity(q: Queryable, id: string, now: Date): Promise<void> {
  await q.query(
    'update organizations set inactivity_warned_at = null, last_active_at = $2 where id = $1',
    [id, now],
  );
}

export interface AuditEntry {
  id: string;
  operatorId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  details: Record<string, unknown>;
  createdAt: Date;
}

export async function listAuditLog(
  q: Queryable,
  page: { limit: number; offset: number },
): Promise<{ items: AuditEntry[]; total: number }> {
  const { rows: totals } = await q.query<{ n: number }>(
    'select count(*)::int as n from platform_audit_log',
  );
  const { rows } = await q.query<AuditEntry>(
    `select id, operator_id as "operatorId", action, target_type as "targetType",
            target_id as "targetId", details, created_at as "createdAt"
       from platform_audit_log
      order by created_at desc, id desc
      limit $1 offset $2`,
    [page.limit, page.offset],
  );
  return { items: rows, total: totals[0]?.n ?? 0 };
}
