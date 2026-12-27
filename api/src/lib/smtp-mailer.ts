import { createTransport } from 'nodemailer';
import { isLocalHost } from './local-host';
import type { Mailer } from './mailer';

/** The domain of `Name <user@domain>` or `user@domain`. */
function domainOf(from: string): string {
  return /@([^\s<>@]+)>?\s*$/.exec(from)?.[1] ?? 'localhost';
}

/**
 * Sends mail through an SMTP server. A login is only ever sent over TLS, unless the server is on
 * this machine or a private container network.
 *
 * Every message carries its outbox id, as its Message-ID and in idempotencyHeader when that is set.
 * A message sent again after a crash repeats the id, so a provider that reads it drops the copy.
 */
export function createSmtpMailer(opts: {
  /** smtp:// or smtps://, with the login in it. */
  url: string;
  from: string;
  timeoutMs: number;
  idempotencyHeader?: string;
}): Mailer {
  const url = new URL(opts.url);
  const secure = url.protocol === 'smtps:';
  const password = decodeURIComponent(url.password);
  const domain = domainOf(opts.from);
  const transport = createTransport({
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: Number(url.port) || (secure ? 465 : 587),
    secure,
    requireTLS: !secure && !isLocalHost(url.hostname),
    auth: url.username ? { user: decodeURIComponent(url.username), pass: password } : undefined,
    pool: true,
    maxConnections: 1,
    connectionTimeout: opts.timeoutMs,
    greetingTimeout: opts.timeoutMs,
    socketTimeout: opts.timeoutMs,
    // Message content is ours, but it must never be able to pull in a file or a URL.
    disableFileAccess: true,
    disableUrlAccess: true,
  });

  return {
    async send(message) {
      try {
        await transport.sendMail({
          from: opts.from,
          to: message.to,
          subject: message.subject,
          text: message.text,
          messageId: `<${message.id}@${domain}>`,
          xMailer: false,
          headers: {
            'Auto-Submitted': 'auto-generated',
            ...(opts.idempotencyHeader ? { [opts.idempotencyHeader]: message.id } : {}),
          },
        });
      } catch (error) {
        // Only the message goes on, without the login: the original also holds the whole exchange.
        const text = error instanceof Error ? error.message : String(error);
        throw new Error(password ? text.replaceAll(password, '[password]') : text);
      }
    },
    close() {
      transport.close();
    },
  };
}
