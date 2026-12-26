import type { Env } from '../config/env';
import type { Clock } from '../lib/clock';
import type { Logger } from '../lib/logger';
import { redactTokens, type MailMessage, type Mailer } from '../lib/mailer';
import type { OutboxKind } from '../modules/mail/outbox.repository';
import type { PlatformDb } from './platform-db';

/** What one pass did with the rows it picked up. */
export interface DispatchCounts {
  sent: number;
  /** Still pending: retried after a backoff, or held until the next UTC day by a daily cap. */
  deferred: number;
  suppressed: number;
  failed: number;
  /** Its link died while it waited, so it was dropped unsent. Expired rows never count toward a cap. */
  expired: number;
}

export interface EmailDispatcher {
  /**
   * Takes the due pending rows, up to BATCH_SIZE, and sends, suppresses, expires or defers each one
   * under the daily caps. Reports what happened to them.
   */
  runOnce(): Promise<DispatchCounts>;
  /** Runs a pass every MAIL_DISPATCH_INTERVAL_MS. Passes never overlap. */
  start(): void;
  /** Stops scheduling passes and waits for the one in flight, if any. */
  stop(): Promise<void>;
}

const BATCH_SIZE = 20;
/** A row that fails this many sends is marked failed and never tried again. */
export const MAX_SEND_ATTEMPTS = 5;
const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** last_error is a diagnostic, not a transcript: keep it short. */
const LAST_ERROR_MAX_LENGTH = 500;

/** Mail someone is waiting for to get in. It goes first, and MAIL_DAILY_RESERVE is kept for it. */
const SIGN_IN_KINDS: readonly OutboxKind[] = ['verify_email', 'reset', 'workspace_list'];
/** Mail whose link stops working once a newer one of the same kind is issued. */
const ONE_LINK_KINDS: readonly OutboxKind[] = ['verify_email', 'reset', 'invite'];

interface DueRow {
  id: string;
  org_id: string | null;
  kind: OutboxKind;
  to_address: string;
  subject: string;
  body: string;
  attempts: number;
  /**
   * Not sent: the row's workspace is a sandbox, suspended, or being deleted (all but reset mail), or
   * a newer mail to the same person has replaced its link.
   */
  suppress: boolean;
  /** The link in the mail has died (expires_at has passed): it would arrive useless. */
  expired: boolean;
}

/**
 * The error's name and message with anything shaped like an email address or an org-prefixed
 * token removed, so neither reaches the log or last_error.
 */
function redactedError(error: unknown): { name: string; message: string } {
  const name = error instanceof Error ? error.name : 'Error';
  const message = error instanceof Error ? error.message : String(error);
  return {
    name,
    message: redactTokens(message).replace(/[^\s<>()"',;:]+@[^\s<>()"',;:]+/g, '[email]'),
  };
}

/** The start of the UTC calendar day that contains at. */
function utcDayStart(at: Date): Date {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
}

/** Sends message, or rejects once ms have passed without the mailer finishing. */
async function sendWithin(mailer: Mailer, message: MailMessage, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Mail send timed out after ${String(ms)} ms`));
    }, ms);
  });
  try {
    await Promise.race([mailer.send(message), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function createEmailDispatcher(deps: {
  platform: PlatformDb;
  mailer: Mailer;
  clock: Clock;
  logger: Logger;
  env: Env;
}): EmailDispatcher {
  const { platform, mailer, clock, logger, env } = deps;
  let timer: NodeJS.Timeout | undefined;
  let inFlight: Promise<void> | undefined;
  let running = false;

  async function runOnce(): Promise<DispatchCounts> {
    const counts: DispatchCounts = { sent: 0, deferred: 0, suppressed: 0, failed: 0, expired: 0 };
    // SKIP LOCKED: a concurrent pass takes other rows (or none) instead of sending these twice.
    // The locks last until commit, and by then a sent row is no longer pending. If the commit
    // fails, the batch is pending again and goes out again with the same ids, so a mail provider
    // that knows them drops the copies.
    await platform.withTransaction(async (tx) => {
      const now = clock.now();
      // Sign-in mail first, then the oldest. created_at breaks ties: rows held to the same moment
      // (the next midnight, after a cap) go out in the order they were queued.
      const { rows } = await tx.query<DueRow>(
        `select o.id, o.org_id, o.kind, o.to_address, o.subject, o.body, o.attempts,
                coalesce(org.is_sandbox or org.status = 'suspended'
                         or (org.status = 'pending_deletion' and o.kind <> 'reset'), false)
                  or (o.kind = any($4) and exists (
                        select 1 from email_outbox newer
                         where newer.to_address = o.to_address and newer.kind = o.kind
                           and newer.org_id = o.org_id and newer.created_at > o.created_at))
                  as suppress,
                coalesce(o.expires_at <= $1, false) as expired
           from email_outbox o
           left join organizations org on org.id = o.org_id
          where o.status = 'pending' and o.send_after <= $1
          order by o.kind = any($3) desc, o.send_after, o.created_at, o.id
          limit $2
          for update of o skip locked`,
        [now, BATCH_SIZE, SIGN_IN_KINDS, ONE_LINK_KINDS],
      );
      if (rows.length === 0) return;

      // Passes that have rows to send take turns from here, so each one counts the sends of the
      // pass before it and two dispatchers cannot overshoot a cap together.
      await tx.query(`select pg_advisory_xact_lock(hashtextextended('email_outbox:caps', 0))`);
      const today = utcDayStart(now);
      const tomorrow = new Date(today.getTime() + DAY_MS);
      const { rows: sentToday } = await tx.query<{ org_id: string | null; sent: number }>(
        `select org_id, count(*)::int as sent
           from email_outbox
          where status = 'sent' and sent_at >= $1
          group by org_id`,
        [today],
      );
      // Workspace lists (org_id null) count toward the global cap only.
      let globalSent = sentToday.reduce((total, row) => total + row.sent, 0);
      const orgSent = new Map<string, number>();
      for (const row of sentToday) if (row.org_id !== null) orgSent.set(row.org_id, row.sent);

      for (const row of rows) {
        if (row.suppress) {
          await tx.query(
            `update email_outbox set status = 'suppressed', body = null where id = $1`,
            [row.id],
          );
          counts.suppressed += 1;
          continue;
        }

        // Before the cap check, so a dead link never spends or waits for a slot.
        if (row.expired) {
          await tx.query(`update email_outbox set status = 'expired', body = null where id = $1`, [
            row.id,
          ]);
          counts.expired += 1;
          continue;
        }

        // Checked row by row, so the sends earlier in this pass count too.
        const globalCap = SIGN_IN_KINDS.includes(row.kind)
          ? env.MAIL_DAILY_CAP_GLOBAL
          : env.MAIL_DAILY_CAP_GLOBAL - env.MAIL_DAILY_RESERVE;
        const overCap =
          globalSent >= globalCap ||
          (row.org_id !== null &&
            (orgSent.get(row.org_id) ?? 0) >= env.MAIL_DAILY_CAP_PER_WORKSPACE);
        if (overCap) {
          // Never dropped: it waits for the next UTC day, and is expired then if its link has died.
          await tx.query('update email_outbox set send_after = $2 where id = $1', [
            row.id,
            tomorrow,
          ]);
          counts.deferred += 1;
          continue;
        }

        try {
          await sendWithin(
            mailer,
            { id: row.id, to: row.to_address, subject: row.subject, text: row.body },
            env.MAIL_SEND_TIMEOUT_MS,
          );
        } catch (error) {
          const attempts = row.attempts + 1;
          const err = redactedError(error);
          logger.error({ outboxId: row.id, kind: row.kind, attempts, err }, 'Mail send failed');
          const lastError = `${err.name}: ${err.message}`.slice(0, LAST_ERROR_MAX_LENGTH);
          if (attempts >= MAX_SEND_ATTEMPTS) {
            await tx.query(
              `update email_outbox
                  set status = 'failed', attempts = $2, body = null, last_error = $3
                where id = $1`,
              [row.id, attempts, lastError],
            );
            counts.failed += 1;
          } else {
            // Backoff moves the row out of the queue's head, so it cannot starve other mail.
            const retryAt = new Date(now.getTime() + 2 ** attempts * MINUTE_MS);
            await tx.query(
              `update email_outbox
                  set attempts = $2, send_after = $3, last_error = $4
                where id = $1`,
              [row.id, attempts, retryAt, lastError],
            );
            counts.deferred += 1;
          }
          continue;
        }
        await tx.query(
          `update email_outbox
              set status = 'sent', sent_at = $2, body = null
            where id = $1`,
          [row.id, now],
        );
        counts.sent += 1;
        globalSent += 1;
        if (row.org_id !== null) orgSent.set(row.org_id, (orgSent.get(row.org_id) ?? 0) + 1);
      }
    });
    return counts;
  }

  function schedule(): void {
    timer = setTimeout(tick, env.MAIL_DISPATCH_INTERVAL_MS);
    timer.unref();
  }

  function tick(): void {
    inFlight = runOnce()
      .then(
        () => undefined,
        (error: unknown) => {
          logger.error({ err: redactedError(error) }, 'Mail dispatch pass failed');
        },
      )
      .finally(() => {
        inFlight = undefined;
        if (running) schedule();
      });
  }

  return {
    runOnce,

    start() {
      if (running) return;
      running = true;
      // A pass still finishing from before a stop() schedules the next one itself.
      if (!inFlight) schedule();
    },

    async stop() {
      running = false;
      clearTimeout(timer);
      timer = undefined;
      await inFlight;
    },
  };
}
