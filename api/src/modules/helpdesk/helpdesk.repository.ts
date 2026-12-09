import type { Queryable } from '../../db/db';

export interface TicketCategoryRow {
  id: string;
  name: string;
  position: number;
  isActive: boolean;
  createdAt: Date;
}

const CATEGORY_COLUMNS = `c.id, c.name, c.position, c.is_active as "isActive", c.created_at as "createdAt"`;

export async function insertTicketCategory(
  q: Queryable,
  input: { name: string; position: number; at: Date },
): Promise<string> {
  const { rows } = await q.query<{ id: string }>(
    `insert into ticket_categories (name, position, created_at, updated_at)
     values ($1, $2, $3, $3) returning id`,
    [input.name, input.position, input.at],
  );
  const row = rows[0];
  if (!row) throw new Error('insertTicketCategory returned no row');
  return row.id;
}

/** By position, then name. */
export async function listTicketCategories(
  q: Queryable,
  { activeOnly }: { activeOnly: boolean },
): Promise<TicketCategoryRow[]> {
  const { rows } = await q.query<TicketCategoryRow>(
    `select ${CATEGORY_COLUMNS} from ticket_categories c
      where (not $1::boolean or c.is_active)
      order by c.position, lower(c.name), c.id`,
    [activeOnly],
  );
  return rows;
}

export async function findTicketCategory(
  q: Queryable,
  id: string,
): Promise<TicketCategoryRow | null> {
  const { rows } = await q.query<TicketCategoryRow>(
    `select ${CATEGORY_COLUMNS} from ticket_categories c where c.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

export async function lockTicketCategory(
  q: Queryable,
  id: string,
): Promise<TicketCategoryRow | null> {
  const { rows } = await q.query<TicketCategoryRow>(
    `select ${CATEGORY_COLUMNS} from ticket_categories c where c.id = $1 for update`,
    [id],
  );
  return rows[0] ?? null;
}

/** One more than the highest position, or 0 for the first category. */
export async function nextCategoryPosition(q: Queryable): Promise<number> {
  const { rows } = await q.query<{ next: number }>(
    `select coalesce(max(position) + 1, 0)::int as next from ticket_categories`,
  );
  return rows[0]?.next ?? 0;
}

export async function updateTicketCategory(
  q: Queryable,
  id: string,
  input: { name: string; position: number; isActive: boolean },
): Promise<void> {
  await q.query(
    `update ticket_categories set name = $2, position = $3, is_active = $4 where id = $1`,
    [id, input.name, input.position, input.isActive],
  );
}

export async function categoryHasTickets(q: Queryable, id: string): Promise<boolean> {
  const { rows } = await q.query(`select 1 from tickets where category_id = $1 limit 1`, [id]);
  return rows.length > 0;
}

export async function deleteTicketCategory(q: Queryable, id: string): Promise<void> {
  await q.query(`delete from ticket_categories where id = $1`, [id]);
}
