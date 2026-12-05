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
