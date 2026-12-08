import { FixedClock, type Clock } from '../../src/lib/clock';
import { createLogger } from '../../src/lib/logger';
import type { MailMessage, Mailer } from '../../src/lib/mailer';
import { createEmailDispatcher } from '../../src/platform/email-dispatcher';
import { getPlatformTestDb } from './db';
import { testEnv } from './env';

/** Test mailer that keeps every message in memory. */
export class CapturingMailer implements Mailer {
  sent: MailMessage[] = [];

  send(message: MailMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }

  lastTo(email: string): MailMessage | undefined {
    return this.sent.findLast((message) => message.to === email);
  }
}

/** The instant buildTestApp's clock starts at, and the moment most tests queue their mail. */
export const TEST_NOW = '2026-12-02T09:00:00.000Z';

/**
 * Runs one dispatcher pass against the test database with a capturing mailer and returns what it
 * sent. Mail leaves the outbox only through the dispatcher, so tests read their mail here.
 *
 * The pass runs at clock, which defaults to TEST_NOW. Due-ness, backoff and the daily caps are all
 * judged at that instant, so a row deferred past it stays queued. A test whose clock has moved on
 * from TEST_NOW must pass its own clock, or mail it queued later is not yet due.
 */
export async function deliverQueuedMail(
  clock: Clock = new FixedClock(TEST_NOW),
): Promise<MailMessage[]> {
  const mailer = new CapturingMailer();
  const dispatcher = createEmailDispatcher({
    platform: getPlatformTestDb(),
    mailer,
    clock,
    logger: createLogger(testEnv),
    env: testEnv,
  });
  await dispatcher.runOnce();
  return mailer.sent;
}

/** The last message in sent addressed to email. */
export function lastTo(sent: MailMessage[], email: string): MailMessage | undefined {
  return sent.findLast((message) => message.to === email);
}
