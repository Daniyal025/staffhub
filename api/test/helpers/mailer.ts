import type { MailMessage, Mailer } from '../../src/lib/mailer';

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
