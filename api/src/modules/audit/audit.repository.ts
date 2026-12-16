import type { Queryable } from '../../db/db';
import { offsetOf, type PageQuery } from '../../lib/pagination';

export interface AuditFilters {
  entityType?: string;
  actorId?: string;
  from?: string;
  to?: string;
}

export interface AuditLogRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  changes: Record<string, unknown>;
  ip: string | null;
  at: Date;
  actorId: string | null;
  actorName: string | null;
  actorJobTitle: string | null;
  actorAvatarKey: string | null;
}

// from and to are whole UTC days, both included.
const WHERE = `($1::text is null or a.entity_type = $1)
   and ($2::uuid is null or a.actor_id = $2)
   and ($3::date is null or a.at >= ($3::date)::timestamp at time zone 'UTC')
   and ($4::date is null or a.at < ($4::date + 1)::timestamp at time zone 'UTC')`;

/** One page of the organisation's audit rows, newest first, with each actor's summary fields. */
export async function listAudit(
  q: Queryable,
  filters: AuditFilters,
  page: PageQuery,
): Promise<{ rows: AuditLogRow[]; total: number }> {
  const params = [
    filters.entityType ?? null,
    filters.actorId ?? null,
    filters.from ?? null,
    filters.to ?? null,
  ];
  const { rows } = await q.query<AuditLogRow & { total: number }>(
    `select a.id, a.action, a.entity_type as "entityType", a.entity_id as "entityId",
            a.changes, host(a.ip) as ip, a.at,
            u.id as "actorId", u.full_name as "actorName", u.job_title as "actorJobTitle",
            u.avatar_key as "actorAvatarKey",
            count(*) over ()::int as total
       from audit_log a
       left join users u on u.id = a.actor_id
      where ${WHERE}
      order by a.at desc, a.id desc
      limit $5 offset $6`,
    [...params, page.pageSize, offsetOf(page)],
  );
  const first = rows[0];
  if (first) return { rows, total: first.total };
  // A page past the end has no rows to carry the total.
  const { rows: counted } = await q.query<{ total: number }>(
    `select count(*)::int as total from audit_log a where ${WHERE}`,
    params,
  );
  return { rows: [], total: counted[0]?.total ?? 0 };
}
