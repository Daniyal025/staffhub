import type { Queryable } from '../db/db';

export interface PlatformAuditEntry {
  /** The operator who acted, or null for the clean-up jobs. */
  operatorId: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  details?: Record<string, unknown>;
  ip?: string | null;
  at: Date;
}

/**
 * Appends one platform_audit_log row: what an operator or a clean-up job did. Call it with the
 * transaction that performs the change. Never put a person's name, email or content in details.
 */
export async function recordPlatformAudit(q: Queryable, entry: PlatformAuditEntry): Promise<void> {
  await q.query(
    `insert into platform_audit_log (operator_id, action, target_type, target_id, details, ip,
                                     created_at)
     values ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
    [
      entry.operatorId,
      entry.action,
      entry.targetType ?? null,
      entry.targetId ?? null,
      JSON.stringify(entry.details ?? {}),
      entry.ip ?? null,
      entry.at,
    ],
  );
}
