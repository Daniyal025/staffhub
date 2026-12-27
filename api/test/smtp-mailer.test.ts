import type { AddressInfo } from 'node:net';
import { buffer } from 'node:stream/consumers';
import { SMTPServer, type SMTPServerOptions } from 'smtp-server';
import { isLocalHost } from '../src/lib/local-host';
import { createSmtpMailer } from '../src/lib/smtp-mailer';

const id = '0b6f1f0e-6a4b-4c5a-9d0e-2f7a1c3b5d7f';
const message = {
  id,
  to: 'sam@staffhub.test',
  subject: 'Reset – now',
  text: 'Open https://x.test/a',
};

interface Received {
  headers: Map<string, string>;
  html: boolean;
  body: string;
  from: string;
  to: string[];
}

const open: { close(): void }[] = [];
afterEach(() => {
  for (const each of open.splice(0)) each.close();
});

/** An SMTP server on host that keeps what it is sent. */
async function serve(options: SMTPServerOptions = {}, host = '127.0.0.1') {
  const received: Received[] = [];
  const server = new SMTPServer({
    authOptional: true,
    disabledCommands: ['STARTTLS'],
    logger: false,
    onData(stream, session, done) {
      void buffer(stream).then((raw) => {
        const [head = '', body = ''] = raw.toString().split(/\r\n\r\n([\s\S]*)/);
        const lines = head.replace(/\r\n[ \t]+/g, ' ').split('\r\n');
        const headers = new Map(
          lines.map((line) => {
            const at = line.indexOf(':');
            return [line.slice(0, at).toLowerCase(), line.slice(at + 1).trim()] as const;
          }),
        );
        received.push({
          headers,
          html: !(headers.get('content-type') ?? '').startsWith('text/plain'),
          body,
          from: session.envelope.mailFrom ? session.envelope.mailFrom.address : '',
          to: session.envelope.rcptTo.map((rcpt) => rcpt.address),
        });
        done();
      });
    },
    ...options,
  });
  server.on('error', () => undefined);
  await new Promise<void>((resolve) => server.listen(0, host, resolve));
  open.push({
    close: () => {
      server.close();
    },
  });
  return { received, host: `${host}:${String((server.server.address() as AddressInfo).port)}` };
}

function mailerFor(url: string, extra: { idempotencyHeader?: string; timeoutMs?: number } = {}) {
  const mailer = createSmtpMailer({
    url,
    from: 'Rosterly <no-reply@example.com>',
    timeoutMs: 2000,
    ...extra,
  });
  open.push({ close: () => mailer.close?.() });
  return mailer;
}

describe('SMTP mailer', () => {
  it('sends plain text from MAIL_FROM with a Message-ID made from the outbox id', async () => {
    const { received, host } = await serve();
    await mailerFor(`smtp://${host}`).send(message);
    expect(received).toHaveLength(1);
    const [mail] = received;
    expect(mail?.headers.get('message-id')).toBe(`<${id}@example.com>`);
    expect(mail?.headers.get('auto-submitted')).toBe('auto-generated');
    expect(mail?.headers.get('from')).toBe('Rosterly <no-reply@example.com>');
    expect(mail?.html).toBe(false);
    expect(mail?.body).toContain('https://x.test/a');
    expect(mail?.from).toBe('no-reply@example.com');
    expect(mail?.to).toEqual(['sam@staffhub.test']);
  });

  it('puts the outbox id in the configured idempotency header, and in none by default', async () => {
    const { received, host } = await serve();
    await mailerFor(`smtp://${host}`, { idempotencyHeader: 'Resend-Idempotency-Key' }).send(
      message,
    );
    await mailerFor(`smtp://${host}`).send(message);
    expect(received[0]?.headers.get('resend-idempotency-key')).toBe(id);
    expect(received[1]?.headers.has('resend-idempotency-key')).toBe(false);
  });

  it('logs in with the decoded name and password from the URL', async () => {
    const logins: unknown[] = [];
    const { received, host } = await serve({
      authOptional: false,
      allowInsecureAuth: true,
      onAuth(auth, _session, done) {
        logins.push([auth.username, auth.password]);
        done(null, { user: 'ok' });
      },
    });
    await mailerFor(`smtp://user%40x:p%2Fw%3A1@${host}`).send(message);
    expect(logins).toEqual([['user@x', 'p/w:1']]);
    expect(received).toHaveLength(1);
  });

  it('refuses to log in over a connection that will not upgrade to TLS', async () => {
    let loginAttempts = 0;
    // 127.0.0.2 reaches this machine, but isLocalHost does not count it as local.
    const { received, host } = await serve(
      {
        allowInsecureAuth: true,
        onAuth(_auth, _session, done) {
          loginAttempts += 1;
          done(null, { user: 'ok' });
        },
      },
      '127.0.0.2',
    );
    await expect(mailerFor(`smtp://user:smtp-password@${host}`).send(message)).rejects.toThrow();
    expect(loginAttempts).toBe(0);
    expect(received).toHaveLength(0);
  });

  it('an SMTP error never carries the password', async () => {
    const { host } = await serve({
      authOptional: false,
      allowInsecureAuth: true,
      onAuth(auth, _session, done) {
        done(new Error(`no such login: ${auth.password ?? ''}`));
      },
    });
    const error: unknown = await mailerFor(`smtp://user:smtp-password@${host}`)
      .send(message)
      .catch((err: unknown) => err);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('no such login');
    expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain('smtp-password');
  });

  it('a server that never answers fails within the timeout', async () => {
    const { host } = await serve({
      onConnect: () => undefined,
    });
    const started = Date.now();
    await expect(mailerFor(`smtp://${host}`, { timeoutMs: 200 }).send(message)).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

describe('isLocalHost', () => {
  it.each(['localhost', '127.0.0.1', '::1', '[::1]', 'postgres'])('%s is local', (host) => {
    expect(isLocalHost(host)).toBe(true);
  });
  it.each(['example.com', 'smtp.example.com', '10.0.0.4', '127.0.0.2', '', '2001:db8::1'])(
    '%p is not local',
    (host) => {
      expect(isLocalHost(host)).toBe(false);
    },
  );
});
