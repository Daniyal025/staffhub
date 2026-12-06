import { Writable } from 'node:stream';
import { Router } from 'express';
import { pino } from 'pino';
import request from 'supertest';
import { FixedClock } from '../src/lib/clock';
import { createLogger } from '../src/lib/logger';
import type { MailMessage, Mailer } from '../src/lib/mailer';
import { enqueueEmail, type OutboxKind } from '../src/modules/mail/outbox.repository';
import { createEmailDispatcher } from '../src/platform/email-dispatcher';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import {
  createOrg,
  getOwnerTestDb,
  getPlatformTestDb,
  getTestDb,
  TEST_ORG_ID,
  truncateAll,
} from './helpers/db';
import { testEnv } from './helpers/env';
import { createUser } from './helpers/factories';
import { CapturingMailer, deliverQueuedMail } from './helpers/mailer';

const db = getTestDb();
const platform = getPlatformTestDb();
const NOW = '2026-12-02T09:00:00.000Z';
const MINUTE_MS = 60_000;

interface OutboxRow {
  org_id: string | null;
  kind: OutboxKind;
  to_address: string;
  subject: string;
  body: string | null;
  status: string;
  attempts: number;
  send_after: Date;
  created_at: Date;
  sent_at: Date | null;
}

async function outbox(): Promise<OutboxRow[]> {
  const { rows } = await platform.query<OutboxRow>(
    `select org_id, kind, to_address, subject, body, status, attempts, send_after, created_at, sent_at
       from email_outbox order by created_at, to_address`,
  );
  return rows;
}

/** Queues one message for TEST_ORG through the app role, the way request code does. */
function queue(to: string, now: Date, kind: OutboxKind = 'invite'): Promise<void> {
  return db
    .forOrg(TEST_ORG_ID)
    .withTransaction((tx) =>
      enqueueEmail(tx, { kind, to, subject: `Subject for ${to}`, body: `Body for ${to}` }, now),
    );
}

function dispatcherWith(mailer: Mailer, clock = new FixedClock(NOW), env = testEnv) {
  return createEmailDispatcher({ platform, mailer, clock, logger: createLogger(env), env });
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

beforeEach(async () => {
  await truncateAll();
});

describe('email outbox', () => {
  it('an invite is queued inside the creating transaction and is not sent until the dispatcher runs', async () => {
    const { app } = buildTestApp({ clock: new FixedClock(NOW) });
    const { user: admin } = await createUser(db, { role: 'admin' });

    await request(app)
      .post('/api/v1/admin/users')
      .set(bearerFor(admin))
      .send({ email: 'new@staffhub.test', fullName: 'New Person' })
      .expect(201);

    // Queued, not sent: the request path has no mailer at all.
    const [queued] = await outbox();
    expect(queued).toMatchObject({
      org_id: TEST_ORG_ID,
      kind: 'invite',
      to_address: 'new@staffhub.test',
      subject: "You're invited to StaffHub",
      status: 'pending',
      attempts: 0,
      send_after: new Date(NOW),
      created_at: new Date(NOW),
      sent_at: null,
    });
    expect(queued?.body).toMatch(/\/set-password\?token=/);

    const sent = await deliverQueuedMail(new FixedClock(NOW));
    expect(sent).toEqual([
      { to: 'new@staffhub.test', subject: "You're invited to StaffHub", text: queued?.body },
    ]);
    expect(await outbox()).toEqual([
      { ...queued, status: 'sent', body: null, sent_at: new Date(NOW) },
    ]);
    expect(await deliverQueuedMail()).toEqual([]);
  });

  it('a failed request leaves nothing queued', async () => {
    const clock = new FixedClock(NOW);
    const extraRouter = Router();
    extraRouter.post('/test/enqueue', async (req, res) => {
      await db.forOrg(TEST_ORG_ID).withTransaction(async (tx) => {
        await enqueueEmail(
          tx,
          { kind: 'invite', to: 'lost@staffhub.test', subject: 'Lost', body: 'Never sent' },
          clock.now(),
        );
        if (req.query.fail === '1') throw new Error('the request fails after queueing mail');
      });
      res.status(204).end();
    });
    const { app } = buildTestApp({ clock, extraRouter });

    await request(app).post('/api/v1/test/enqueue?fail=1').expect(500);
    expect(await outbox()).toEqual([]);
    expect(await deliverQueuedMail()).toEqual([]);

    // The same route without the failure does queue, so the empty outbox above is the rollback.
    await request(app).post('/api/v1/test/enqueue').expect(204);
    expect(await outbox()).toHaveLength(1);
  });

  it('find-my-workspace queues one list per address per 5 minutes', async () => {
    const clock = new FixedClock(NOW);
    const { app } = buildTestApp({ clock });
    await createUser(db, { email: 'sam@staffhub.test' });
    const find = (email: string) =>
      request(app).post('/api/v1/workspaces/find').send({ email }).expect(202, {});

    await find('sam@staffhub.test');
    expect(await outbox()).toMatchObject([
      {
        org_id: null,
        kind: 'workspace_list',
        to_address: 'sam@staffhub.test',
        subject: 'Your StaffHub workspaces',
        status: 'pending',
        created_at: new Date(NOW),
        send_after: new Date(NOW),
      },
    ]);

    clock.advance(2 * MINUTE_MS);
    await find('SAM@staffhub.test');
    expect(await outbox()).toHaveLength(1);

    clock.advance(4 * MINUTE_MS);
    await find('sam@staffhub.test');
    const rows = await outbox();
    expect(rows.map((row) => row.created_at)).toEqual([
      new Date(NOW),
      new Date(new Date(NOW).getTime() + 6 * MINUTE_MS),
    ]);
  });

  it('app_enqueue_workspace_list is a locked-down security definer owned by the platform role', async () => {
    const { rows } = await getOwnerTestDb().query<{
      owner: string;
      definer: boolean;
      config: string[];
      public_exec: boolean;
      app_exec: boolean;
    }>(
      `select pg_get_userbyid(proowner) as owner, prosecdef as definer, proconfig as config,
              has_function_privilege('public', oid, 'execute') as public_exec,
              has_function_privilege('staffhub_app', oid, 'execute') as app_exec
         from pg_proc where proname = 'app_enqueue_workspace_list'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ owner: 'staffhub_platform', definer: true, app_exec: true });
    expect(rows[0]!.config).toContain('search_path=public, pg_temp');
    expect(rows[0]!.public_exec).toBe(false);
  });

  it('the app role can insert into the outbox but cannot read it', async () => {
    await queue('a@staffhub.test', new Date(NOW));
    expect(await outbox()).toMatchObject([{ org_id: TEST_ORG_ID, to_address: 'a@staffhub.test' }]);

    const scoped = db.forOrg(TEST_ORG_ID);
    await expect(scoped.query('select * from email_outbox')).rejects.toMatchObject({
      code: '42501',
    });
    await expect(scoped.query(`update email_outbox set status = 'sent'`)).rejects.toMatchObject({
      code: '42501',
    });
    await expect(scoped.query('delete from email_outbox')).rejects.toMatchObject({
      code: '42501',
    });

    // tenant_enqueue: a row may only be queued for the organisation being served.
    const other = await createOrg({ slug: 'other-org' });
    await expect(
      scoped.query(
        `insert into email_outbox (org_id, kind, to_address, subject, body, send_after, created_at)
         values ($1, 'invite', 'x@staffhub.test', 's', 'b', $2, $2)`,
        [other.id, new Date(NOW)],
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('runOnce is safe to run twice at once', async () => {
    for (let i = 0; i < 5; i++) await queue(`person-${String(i)}@staffhub.test`, new Date(NOW));
    // A slow mailer keeps the first pass's transaction open while the second one starts.
    const sent: MailMessage[] = [];
    const slow: Mailer = {
      async send(message) {
        await pause(20);
        sent.push(message);
      },
    };
    const dispatcher = dispatcherWith(slow);

    const [first, second] = await Promise.all([dispatcher.runOnce(), dispatcher.runOnce()]);

    expect(sent.map((m) => m.to).sort()).toEqual(
      [0, 1, 2, 3, 4].map((i) => `person-${String(i)}@staffhub.test`),
    );
    expect(first.sent + second.sent).toBe(5);
    expect((await outbox()).map((row) => row.status)).toEqual(Array(5).fill('sent'));
  });

  it('runOnce sends at most 20 due rows, oldest first, and leaves rows that are not yet due', async () => {
    const start = new Date(NOW).getTime();
    for (let i = 0; i < 25; i++) {
      await queue(`p${String(i).padStart(2, '0')}@staffhub.test`, new Date(start - i * MINUTE_MS));
    }
    await queue('later@staffhub.test', new Date(start + MINUTE_MS));
    const mailer = new CapturingMailer();
    const dispatcher = dispatcherWith(mailer);

    expect(await dispatcher.runOnce()).toEqual({ sent: 20, deferred: 0, suppressed: 0, failed: 0 });
    // The oldest rows go first: p24 was queued earliest.
    expect(mailer.sent[0]?.to).toBe('p24@staffhub.test');
    expect(mailer.sent.map((m) => m.to)).not.toContain('p00@staffhub.test');

    expect(await dispatcher.runOnce()).toEqual({ sent: 5, deferred: 0, suppressed: 0, failed: 0 });
    expect(await dispatcher.runOnce()).toEqual({ sent: 0, deferred: 0, suppressed: 0, failed: 0 });
    expect(mailer.sent.map((m) => m.to)).not.toContain('later@staffhub.test');
    expect((await outbox()).filter((row) => row.status === 'pending')).toMatchObject([
      { to_address: 'later@staffhub.test' },
    ]);
  });

  it('a failed send stays pending with attempts incremented and logs no address', async () => {
    await queue('bounce@staffhub.test', new Date(NOW));
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk: Buffer, _encoding, done) {
        lines.push(chunk.toString());
        done();
      },
    });
    const failing: Mailer = {
      send: () => Promise.reject(new Error('550 mailbox unavailable: bounce@staffhub.test')),
    };
    const dispatcher = createEmailDispatcher({
      platform,
      mailer: failing,
      clock: new FixedClock(NOW),
      logger: pino({ level: 'warn' }, sink),
      env: testEnv,
    });

    expect(await dispatcher.runOnce()).toEqual({ sent: 0, deferred: 1, suppressed: 0, failed: 0 });

    expect(await outbox()).toMatchObject([
      { status: 'pending', attempts: 1, body: 'Body for bounce@staffhub.test', sent_at: null },
    ]);
    const log = lines.join('');
    expect(log).toContain('Mail send failed');
    expect(log).not.toContain('bounce@staffhub.test');
  });

  it('start runs passes on the interval and stop waits for the pass in flight', async () => {
    await queue('first@staffhub.test', new Date(NOW));
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sent: string[] = [];
    let calls = 0;
    const gated: Mailer = {
      async send(message) {
        calls += 1;
        await gate;
        sent.push(message.to);
      },
    };
    const dispatcher = dispatcherWith(gated, new FixedClock(NOW), {
      ...testEnv,
      MAIL_DISPATCH_INTERVAL_MS: 10,
    });

    dispatcher.start();
    while (calls === 0) await pause(5);
    const stopped = dispatcher.stop();
    let done = false;
    void stopped.then(() => {
      done = true;
    });
    await pause(30);
    expect(done).toBe(false);
    release();
    await stopped;
    expect(sent).toEqual(['first@staffhub.test']);

    // Stopped: nothing else is picked up.
    await queue('second@staffhub.test', new Date(NOW));
    await pause(50);
    expect(calls).toBe(1);
    expect((await outbox()).map((row) => row.status)).toEqual(['sent', 'pending']);
  });
});
