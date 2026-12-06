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

/** Late enough that every row a test queues is due. */
const DELIVERY_CLOCK = new FixedClock('2099-12-31T23:59:59.000Z');

/**
 * Runs one dispatcher pass against the test database with a capturing mailer and returns what it
 * sent. Mail leaves the outbox only through the dispatcher, so tests read their mail here.
 */
export async function deliverQueuedMail(clock: Clock = DELIVERY_CLOCK): Promise<MailMessage[]> {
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
