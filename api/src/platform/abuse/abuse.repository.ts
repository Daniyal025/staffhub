import type { Queryable } from '../../db/db';
import type { AbuseCategory, AbuseStatus } from './abuse.schemas';

export interface AbuseReport {
  id: string;
  orgId: string | null;
  workspaceSlug: string | null;
  reporterEmail: string | null;
  category: AbuseCategory;
  details: string;
  status: AbuseStatus;
  resolutionNote: string | null;
  resolvedBy: string | null;
  resolvedAt: Date | null;
  createdAt: Date;
}

const COLUMNS = `id, org_id as "orgId", workspace_slug as "workspaceSlug",
  reporter_email::text as "reporterEmail", category, details, status,
  resolution_note as "resolutionNote", resolved_by as "resolvedBy", resolved_at as "resolvedAt",
  created_at as "createdAt"`;

/** Stores a report. org_id is filled when the typed name matches a workspace. */
export async function insertAbuseReport(
  q: Queryable,
  input: {
    workspaceSlug: string | null;
    reporterEmail: string | null;
    category: AbuseCategory;
    details: string;
    at: Date;
  },
): Promise<void> {
  await q.query(
    `insert into abuse_reports (org_id, workspace_slug, reporter_email, category, details, created_at)
     values ((select id from organizations where slug = $1::citext), $1, $2, $3, $4, $5)`,
    [input.workspaceSlug, input.reporterEmail, input.category, input.details, input.at],
  );
}

export async function countOpenAbuseReports(q: Queryable): Promise<number> {
  const { rows } = await q.query<{ n: number }>(
    `select count(*)::int as n from abuse_reports where status = 'open'`,
  );
  return rows[0]?.n ?? 0;
}

export async function listAbuseReports(
  q: Queryable,
  filter: { status?: AbuseStatus; limit: number; offset: number },
): Promise<{ items: AbuseReport[]; total: number }> {
  const { rows: totals } = await q.query<{ n: number }>(
    'select count(*)::int as n from abuse_reports where ($1::text is null or status = $1)',
    [filter.status ?? null],
  );
  const { rows } = await q.query<AbuseReport>(
    `select ${COLUMNS} from abuse_reports where ($1::text is null or status = $1)
      order by created_at desc, id desc limit $2 offset $3`,
    [filter.status ?? null, filter.limit, filter.offset],
  );
  return { items: rows, total: totals[0]?.n ?? 0 };
}

export async function findAbuseReportForUpdate(
  q: Queryable,
  id: string,
): Promise<AbuseReport | null> {
  const { rows } = await q.query<AbuseReport>(
    `select ${COLUMNS} from abuse_reports where id = $1 for update`,
    [id],
  );
  return rows[0] ?? null;
}

export async function closeAbuseReport(
  q: Queryable,
  id: string,
  close: { status: 'resolved' | 'dismissed'; note: string | null; operatorId: string; at: Date },
): Promise<AbuseReport> {
  const { rows } = await q.query<AbuseReport>(
    `update abuse_reports
        set status = $2, resolution_note = $3, resolved_by = $4, resolved_at = $5
      where id = $1
      returning ${COLUMNS}`,
    [id, close.status, close.note, close.operatorId, close.at],
  );
  const row = rows[0];
  if (!row) throw new Error(`abuse report ${id} vanished while locked`);
  return row;
}
