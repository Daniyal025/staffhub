import type { Logger } from './logger';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

/** Development mailer: writes the message to the log instead of sending it. */
export function createConsoleMailer(logger: Logger): Mailer {
  return {
    send(message) {
      logger.info({ to: message.to, subject: message.subject, text: message.text }, 'Email');
      return Promise.resolve();
    },
  };
}
