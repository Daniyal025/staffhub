import { Writable } from 'node:stream';
import { pino } from 'pino';
import { createConsoleMailer, redactTokens } from '../src/lib/mailer';
import { CapturingMailer } from './helpers/mailer';

describe('console mailer', () => {
  it('logs recipient and subject', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk: Buffer, _enc, cb) {
        lines.push(chunk.toString());
        cb();
      },
    });
    const mailer = createConsoleMailer(pino({ level: 'info' }, stream));
    await mailer.send({ id: 'm1', to: 'a@staffhub.test', subject: 'Welcome', text: 'Hello there' });
    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(entry).toMatchObject({
      to: 'a@staffhub.test',
      subject: 'Welcome',
      text: 'Hello there',
    });
  });
});

describe('console mailer redaction', () => {
  const token = `00000000-0000-4000-8000-000000000001.${'a1B2_-'.repeat(7)}z`;
  const text = `Set your password:\nhttp://localhost:5173/set-password?token=${token}\nThanks`;

  function capture(options?: { logFullText: boolean }): {
    send: () => Promise<void>;
    entry: () => Record<string, unknown>;
  } {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk: Buffer, _enc, cb) {
        lines.push(chunk.toString());
        cb();
      },
    });
    const mailer = createConsoleMailer(pino({ level: 'info' }, stream), options);
    return {
      send: () => mailer.send({ id: 'm1', to: 'a@staffhub.test', subject: 'Invite', text }),
      entry: () => JSON.parse(lines[0] ?? '{}') as Record<string, unknown>,
    };
  }

  it('the console mailer never logs a token unless MAIL_LOG_FULL_TEXT is on', async () => {
    const quiet = capture();
    await quiet.send();
    expect(quiet.entry().text).toBe(
      'Set your password:\nhttp://localhost:5173/set-password?token=[token]\nThanks',
    );
    expect(JSON.stringify(quiet.entry())).not.toContain(token.split('.')[1]);

    const full = capture({ logFullText: true });
    await full.send();
    expect(full.entry().text).toBe(text);
  });

  it('redactTokens masks every org-prefixed token and leaves other text alone', () => {
    const other = `ffffffff-ffff-4fff-bfff-ffffffffffff.${'Z'.repeat(43)}`;
    expect(redactTokens(`a ${token} b ${other} c`)).toBe('a [token] b [token] c');
    expect(redactTokens('no token here, just 1234.5678')).toBe('no token here, just 1234.5678');
  });
});

describe('CapturingMailer', () => {
  it('records messages and finds the last one per recipient', async () => {
    const mailer = new CapturingMailer();
    await mailer.send({ id: 'm1', to: 'a@x.test', subject: '1', text: 'one' });
    await mailer.send({ id: 'm1', to: 'a@x.test', subject: '2', text: 'two' });
    expect(mailer.sent).toHaveLength(2);
    expect(mailer.lastTo('a@x.test')?.subject).toBe('2');
    expect(mailer.lastTo('b@x.test')).toBeUndefined();
  });
});
