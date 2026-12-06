import type { Env } from '../config/env';
import type { Clock } from '../lib/clock';
import type { Logger } from '../lib/logger';
import type { Mailer } from '../lib/mailer';
import type { OutboxKind } from '../modules/mail/outbox.repository';
import type { PlatformDb } from './platform-db';

/** What one pass did with the rows it picked up. */
export interface DispatchCounts {
  sent: number;
  /** Still pending, to be tried again on a later pass. */
  deferred: number;
  suppressed: number;
  failed: number;
}

export interface EmailDispatcher {
  /** Sends the due pending rows, up to BATCH_SIZE, and reports what happened to them. */
  runOnce(): Promise<DispatchCounts>;
  /** Runs a pass every MAIL_DISPATCH_INTERVAL_MS. Passes never overlap. */
  start(): void;
  /** Stops scheduling passes and waits for the one in flight, if any. */
  stop(): Promise<void>;
}

const BATCH_SIZE = 20;

interface DueRow {
  id: string;
  kind: OutboxKind;
  to_address: string;
  subject: string;
  body: string;
}

/** The error's name and message with anything shaped like an email address removed. */
function redactedError(error: unknown): { name: string; message: string } {
  const name = error instanceof Error ? error.name : 'Error';
  const message = error instanceof Error ? error.message : String(error);
  return { name, message: message.replace(/[^\s<>()"',;:]+@[^\s<>()"',;:]+/g, '[email]') };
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
    const counts: DispatchCounts = { sent: 0, deferred: 0, suppressed: 0, failed: 0 };
    // SKIP LOCKED: a concurrent pass takes other rows (or none) instead of sending these twice.
    // The locks last until commit, and by then a sent row is no longer pending. If the commit
    // fails, the batch is pending again and goes out again: delivery is at least once.
    await platform.withTransaction(async (tx) => {
      const now = clock.now();
      const { rows } = await tx.query<DueRow>(
        `select id, kind, to_address, subject, body
           from email_outbox
          where status = 'pending' and send_after <= $1
          order by send_after, id
          limit $2
          for update skip locked`,
        [now, BATCH_SIZE],
      );
      for (const row of rows) {
        try {
          await mailer.send({ to: row.to_address, subject: row.subject, text: row.body });
        } catch (error) {
          logger.error(
            { outboxId: row.id, kind: row.kind, err: redactedError(error) },
            'Mail send failed',
          );
          await tx.query('update email_outbox set attempts = attempts + 1 where id = $1', [row.id]);
          counts.deferred += 1;
          continue;
        }
        await tx.query(
          `update email_outbox
              set status = 'sent', sent_at = $2, body = null
            where id = $1`,
          [row.id, now],
        );
        counts.sent += 1;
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
