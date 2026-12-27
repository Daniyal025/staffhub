import type { Logger } from './logger';

export interface MailMessage {
  /** The outbox row, the same on every attempt to send it. */
  id: string;
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
  /** Drops open connections. Called once no more mail will be sent. */
  close?(): void;
}

/** An org-prefixed token (`<orgId>.<secret>`), as mailed in invite, reset and verification links. */
const ORG_TOKEN = /\b[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}\b/g;

/** text with every org-prefixed token replaced by `[token]`, so logs never hold a live link. */
export function redactTokens(text: string): string {
  return text.replace(ORG_TOKEN, '[token]');
}

/**
 * Development mailer: writes the message to the log instead of sending it. Tokens in the text are
 * masked unless logFullText is set (MAIL_LOG_FULL_TEXT, which production refuses).
 */
export function createConsoleMailer(
  logger: Logger,
  options: { logFullText?: boolean } = {},
): Mailer {
  return {
    send(message) {
      const text = options.logFullText ? message.text : redactTokens(message.text);
      logger.info({ to: message.to, subject: message.subject, text }, 'Email');
      return Promise.resolve();
    },
  };
}
