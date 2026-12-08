import type { Queryable } from '../../db/db';

export type OutboxKind =
  'verify_email' | 'invite' | 'reset' | 'workspace_list' | 'inactivity_warning';

export interface OutboxMessage {
  kind: OutboxKind;
  to: string;
  subject: string;
  body: string;
  /**
   * When the link in the mail dies. A row still queued then is marked expired and never sent.
   * Leave out for mail whose content does not expire.
   */
  expiresAt?: Date;
}

/**
 * Queues a message for the organisation q is serving, on q's transaction, so it is sent only if
 * that transaction commits. No RETURNING: the app role may insert into the outbox but not read it.
 */
export async function enqueueEmail(q: Queryable, message: OutboxMessage, now: Date): Promise<void> {
  await q.query(
    `insert into email_outbox (kind, to_address, subject, body, send_after, created_at, expires_at)
     values ($1, $2, $3, $4, $5, $5, $6)`,
    [message.kind, message.to, message.subject, message.body, now, message.expiresAt ?? null],
  );
}
