import type { Queryable } from '../db/db';

export interface AuditEntry {
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  changes?: Record<string, unknown>;
  ip?: string | null;
  at: Date;
}

/** Appends one audit_log row. Call it with the transaction that performs the change. */
export async function recordAudit(q: Queryable, entry: AuditEntry): Promise<void> {
  await q.query(
    `insert into audit_log (actor_id, action, entity_type, entity_id, changes, ip, at)
     values ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
    [
      entry.actorId,
      entry.action,
      entry.entityType,
      entry.entityId,
      JSON.stringify(entry.changes ?? {}),
      entry.ip ?? null,
      entry.at,
    ],
  );
}

function same(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null) {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  return Object.is(a, b);
}

/** The before/after values of the listed fields that differ, or null when none do. */
export function diffFields<T extends object>(
  before: T,
  after: T,
  fields: (keyof T)[],
): { before: Partial<T>; after: Partial<T> } | null {
  const changedBefore: Partial<T> = {};
  const changedAfter: Partial<T> = {};
  let changed = false;
  for (const field of fields) {
    if (same(before[field], after[field])) continue;
    changedBefore[field] = before[field];
    changedAfter[field] = after[field];
    changed = true;
  }
  return changed ? { before: changedBefore, after: changedAfter } : null;
}
