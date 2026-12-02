import { Writable } from 'node:stream';
import { pino } from 'pino';
import { createConsoleMailer } from '../src/lib/mailer';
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
    await mailer.send({ to: 'a@staffhub.test', subject: 'Welcome', text: 'Hello there' });
    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(entry).toMatchObject({ to: 'a@staffhub.test', subject: 'Welcome', text: 'Hello there' });
  });
});

describe('CapturingMailer', () => {
  it('records messages and finds the last one per recipient', async () => {
    const mailer = new CapturingMailer();
    await mailer.send({ to: 'a@x.test', subject: '1', text: 'one' });
    await mailer.send({ to: 'a@x.test', subject: '2', text: 'two' });
    expect(mailer.sent).toHaveLength(2);
    expect(mailer.lastTo('a@x.test')?.subject).toBe('2');
    expect(mailer.lastTo('b@x.test')).toBeUndefined();
  });
});
