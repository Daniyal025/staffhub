import type { Queryable } from '../../db/db';
import type { OrgTemplate } from '../../lib/organization-types';

/** The organisation as its members see it. */
export interface Organization {
  id: string;
  slug: string;
  name: string;
  template: OrgTemplate;
}

/** The organisation, if it is the one the transaction is scoped to (row-level security hides others). */
export async function findOrganization(q: Queryable, id: string): Promise<Organization | null> {
  const { rows } = await q.query<Organization>(
    `select id, slug::text as slug, name, template from organizations where id = $1`,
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
