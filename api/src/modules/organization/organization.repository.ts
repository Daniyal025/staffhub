import type { Queryable } from '../../db/db';
import type { OrgTemplate } from '../../lib/organization-types';

/** The organisation as its members see it. */
export interface OrganizationRecord {
  id: string;
  slug: string;
  name: string;
  template: OrgTemplate;
  isSandbox: boolean;
  /** When a sandbox closes; always null for a real workspace. */
  expiresAt: Date | null;
}

/** The organisation, if it is the one the transaction is scoped to (row-level security hides others). */
export async function findOrganization(
  q: Queryable,
  id: string,
): Promise<OrganizationRecord | null> {
  const { rows } = await q.query<OrganizationRecord>(
    `select id, slug::text as slug, name, template, is_sandbox as "isSandbox",
            case when is_sandbox then expires_at end as "expiresAt"
       from organizations where id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

/**
 * Records activity on the organisation the transaction is scoped to, at most once an hour, so
 * signing in does not write the row on every request.
 */
export async function touchLastActive(q: Queryable, at: Date): Promise<void> {
  await q.query(
    `update organizations set last_active_at = $1
      where id = app_current_org()
        and (last_active_at is null or last_active_at < $1::timestamptz - interval '1 hour')`,
    [at],
  );
}
