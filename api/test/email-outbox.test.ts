import { Writable } from 'node:stream';
import { Router } from 'express';
import { pino } from 'pino';
import request from 'supertest';
import { FixedClock } from '../src/lib/clock';
import { createLogger } from '../src/lib/logger';
import type { MailMessage, Mailer } from '../src/lib/mailer';
import { enqueueEmail, type OutboxKind } from '../src/modules/mail/outbox.repository';
import { createEmailDispatcher, MAX_SEND_ATTEMPTS } from '../src/platform/email-dispatcher';
import type { PlatformDb } from '../src/platform/platform-db';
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
const HOUR_MS = 60 * MINUTE_MS;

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
  expires_at: Date | null;
  last_error: string | null;
}

async function outbox(): Promise<OutboxRow[]> {
  const { rows } = await platform.query<OutboxRow>(
    `select org_id, kind, to_address, subject, body, status, attempts, send_after, created_at, sent_at,
            expires_at, last_error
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

/** Waits until condition holds, or throws after ms, so a broken dispatcher fails instead of hanging. */
async function waitUntil(condition: () => boolean, ms = 2000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('timed out waiting for the dispatcher');
    await pause(5);
  }
}

/** promise's value, or 'still running' if it has not settled within ms. */
function within<T>(promise: Promise<T>, ms = 2000): Promise<T | 'still running'> {
  return Promise.race([promise, pause(ms).then(() => 'still running' as const)]);
}

const EMPTY_PASS = { sent: 0, deferred: 0, suppressed: 0, failed: 0, expired: 0 };
/** The UTC midnight after NOW. */
const NEXT_MIDNIGHT = '2026-12-03T00:00:00.000Z';
const ORG_TOKEN = `${TEST_ORG_ID}.${'Ab3_-'.repeat(8)}xyz`;

/** Inserts count rows already sent at sentAt, for orgId (null: workspace lists), as history. */
async function seedSent(orgId: string | null, count: number, sentAt: string): Promise<void> {
  await platform.query(
    `insert into email_outbox (org_id, kind, to_address, subject, body, status, send_after,
                               created_at, sent_at)
     select $1, case when $1::uuid is null then 'workspace_list' else 'invite' end,
            'old-' || g || '@staffhub.test', 'Old', null, 'sent', $2, $2, $2
       from generate_series(1, $3::int) g`,
    [orgId, sentAt, count],
  );
}

/** Queues one message for orgId through the app role. */
function queueFor(orgId: string, to: string, now: Date): Promise<void> {
  return db
    .forOrg(orgId)
    .withTransaction((tx) =>
      enqueueEmail(
        tx,
        { kind: 'invite', to, subject: `Subject for ${to}`, body: `Body for ${to}` },
        now,
      ),
    );
}

/** Queues a find-my-workspace list, which belongs to no organisation. */
async function queueWorkspaceList(to: string, now: Date): Promise<void> {
  await db.enqueueWorkspaceListEmail(to, 'Your StaffHub workspaces', `List for ${to}`, now);
}

async function rowFor(to: string): Promise<OutboxRow> {
  const row = (await outbox()).find((r) => r.to_address === to);
  if (!row) throw new Error(`no outbox row for ${to}`);
  return row;
}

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
      // The invite link's own lifetime: past it the mail is never sent.
      expires_at: new Date(new Date(NOW).getTime() + 72 * HOUR_MS),
    });
    expect(queued?.body).toMatch(/\/set-password\?token=/);

    const sent = await deliverQueuedMail(new FixedClock(NOW));
    expect(sent).toEqual([
      {
        id: expect.any(String) as string,
        to: 'new@staffhub.test',
        subject: "You're invited to StaffHub",
        text: queued?.body,
      },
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
        // The list carries no link that dies.
        expires_at: null,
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

  it('runOnce is safe to run twice at once: a second pass skips the rows the first has locked', async () => {
    for (let i = 0; i < 5; i++) await queue(`person-${String(i)}@staffhub.test`, new Date(NOW));
    // A gated mailer keeps the first pass's transaction, and its row locks, open.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    const sent: MailMessage[] = [];
    const gated: Mailer = {
      async send(message) {
        calls += 1;
        await gate;
        sent.push(message);
      },
    };
    const dispatcher = dispatcherWith(gated);

    const first = dispatcher.runOnce();
    try {
      await waitUntil(() => calls > 0);
      // SKIP LOCKED: the second pass finds nothing to take and returns at once, without waiting.
      expect(await within(dispatcher.runOnce())).toEqual(EMPTY_PASS);
      expect(calls).toBe(1);
    } finally {
      // Always let the first pass finish, so its transaction and row locks never outlive the test.
      release();
    }
    expect(await first).toEqual({ ...EMPTY_PASS, sent: 5 });
    expect(sent.map((m) => m.to).sort()).toEqual(
      [0, 1, 2, 3, 4].map((i) => `person-${String(i)}@staffhub.test`),
    );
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

    expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, sent: 20 });
    // The oldest rows go first: p24 was queued earliest.
    expect(mailer.sent[0]?.to).toBe('p24@staffhub.test');
    expect(mailer.sent.map((m) => m.to)).not.toContain('p00@staffhub.test');

    expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, sent: 5 });
    expect(await dispatcher.runOnce()).toEqual(EMPTY_PASS);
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

    expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, deferred: 1 });

    expect(await outbox()).toMatchObject([
      { status: 'pending', attempts: 1, body: 'Body for bounce@staffhub.test', sent_at: null },
    ]);
    const log = lines.join('');
    expect(log).toContain('Mail send failed');
    expect(log).not.toContain('bounce@staffhub.test');
  });

  it('a workspace over its daily cap keeps further mail pending until the next UTC midnight', async () => {
    const clock = new FixedClock(NOW);
    const { app } = buildTestApp({ clock });
    const { user: admin } = await createUser(db, { role: 'admin' });
    const other = await createOrg({ slug: 'other-org' });
    // 200 sent today; yesterday's mail does not count.
    await seedSent(TEST_ORG_ID, 200, '2026-12-02T00:00:00.000Z');
    await seedSent(TEST_ORG_ID, 5, '2026-12-01T23:59:59.999Z');

    // The request that queues the mail answers exactly as it would under the cap.
    const res = await request(app)
      .post('/api/v1/admin/users')
      .set(bearerFor(admin))
      .send({ email: 'over@staffhub.test', fullName: 'Over Cap' })
      .expect(201);
    expect(res.body).toMatchObject({ email: 'over@staffhub.test' });
    await queueFor(other.id, 'elsewhere@staffhub.test', new Date(NOW));

    const mailer = new CapturingMailer();
    const dispatcher = dispatcherWith(mailer, clock);
    expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, sent: 1, deferred: 1 });
    // The cap is per workspace: the other workspace's mail goes out in the same pass.
    expect(mailer.sent.map((m) => m.to)).toEqual(['elsewhere@staffhub.test']);
    expect(await rowFor('over@staffhub.test')).toMatchObject({
      status: 'pending',
      attempts: 0,
      send_after: new Date(NEXT_MIDNIGHT),
      sent_at: null,
    });
    expect((await rowFor('over@staffhub.test')).body).toMatch(/set-password\?token=/);

    // Not due again today.
    clock.advance(14 * 60 * MINUTE_MS);
    expect(await dispatcher.runOnce()).toEqual(EMPTY_PASS);

    // Just after midnight it goes out.
    clock.advance(60 * MINUTE_MS + 1);
    expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, sent: 1 });
    expect(mailer.sent.map((m) => m.to)).toEqual(['elsewhere@staffhub.test', 'over@staffhub.test']);
    expect(await rowFor('over@staffhub.test')).toMatchObject({
      status: 'sent',
      body: null,
      sent_at: new Date(new Date(NEXT_MIDNIGHT).getTime() + 1),
    });
  });

  it('one pass counts its own sends, so it never overshoots the workspace cap', async () => {
    await seedSent(TEST_ORG_ID, 199, '2026-12-02T08:00:00.000Z');
    const start = new Date(NOW).getTime();
    for (let i = 0; i < 3; i++) await queue(`p${String(i)}@staffhub.test`, new Date(start - 3 + i));
    const mailer = new CapturingMailer();

    expect(await dispatcherWith(mailer, new FixedClock(NOW)).runOnce()).toEqual({
      ...EMPTY_PASS,
      sent: 1,
      deferred: 2,
    });
    expect(mailer.sent.map((m) => m.to)).toEqual(['p0@staffhub.test']);
    const pending = (await outbox()).filter((row) => row.status === 'pending');
    expect(pending.map((row) => row.send_after)).toEqual([
      new Date(NEXT_MIDNIGHT),
      new Date(NEXT_MIDNIGHT),
    ]);
  });

  it('the global cap defers mail from every workspace, including workspace lists', async () => {
    const other = await createOrg({ slug: 'other-org' });
    const third = await createOrg({ slug: 'third-org' });
    // 299 sent today: workspace lists count toward the global cap.
    await seedSent(null, 200, '2026-12-02T01:00:00.000Z');
    await seedSent(other.id, 99, '2026-12-02T02:00:00.000Z');
    const start = new Date(NOW).getTime();
    await queue('first@staffhub.test', new Date(start - 3 * MINUTE_MS));
    await queueWorkspaceList('list@staffhub.test', new Date(start - 2 * MINUTE_MS));
    await queueFor(third.id, 'third@staffhub.test', new Date(start - MINUTE_MS));
    await queueFor(other.id, 'other@staffhub.test', new Date(start));
    const clock = new FixedClock(NOW);
    const mailer = new CapturingMailer();
    const dispatcher = dispatcherWith(mailer, clock);

    // One send reaches 300, and sign-in mail leads. Everything else waits, whatever its workspace.
    expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, sent: 1, deferred: 3 });
    expect(mailer.sent.map((m) => m.to)).toEqual(['list@staffhub.test']);
    for (const to of ['first@staffhub.test', 'third@staffhub.test', 'other@staffhub.test']) {
      expect(await rowFor(to)).toMatchObject({
        status: 'pending',
        send_after: new Date(NEXT_MIDNIGHT),
      });
    }

    clock.advance(15 * 60 * MINUTE_MS);
    expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, sent: 3 });
    expect(mailer.sent.map((m) => m.to).sort()).toEqual([
      'first@staffhub.test',
      'list@staffhub.test',
      'other@staffhub.test',
      'third@staffhub.test',
    ]);
  });

  /** What kind each message in mail was, in order. */
  async function kindsOf(mail: MailMessage[]): Promise<OutboxKind[]> {
    const { rows } = await platform.query<{ id: string; kind: OutboxKind }>(
      'select id, kind from email_outbox',
    );
    const kinds = new Map(rows.map((row) => [row.id, row.kind]));
    return mail.flatMap(({ id }) => kinds.get(id) ?? []);
  }

  it('sign-in mail goes out before older bulk mail', async () => {
    const start = new Date(NOW).getTime();
    for (let i = 0; i < 25; i++) await queue(`bulk${String(i)}@staffhub.test`, new Date(start));
    await queue('sam@staffhub.test', new Date(start + MINUTE_MS), 'reset');
    const mailer = new CapturingMailer();
    const clock = new FixedClock(new Date(start + 2 * MINUTE_MS).toISOString());

    expect(await dispatcherWith(mailer, clock).runOnce()).toEqual({ ...EMPTY_PASS, sent: 20 });
    expect((await kindsOf(mailer.sent))[0]).toBe('reset');
  });

  it('bulk mail stops at the cap minus the reserve; sign-in mail may use the rest', async () => {
    const other = await createOrg({ slug: 'other-org' });
    const env = { ...testEnv, MAIL_DAILY_CAP_GLOBAL: 5, MAIL_DAILY_RESERVE: 2 };
    const start = new Date(NOW).getTime();
    for (let i = 0; i < 3; i++) {
      await queue(`a${String(i)}@staffhub.test`, new Date(start - 6 + i));
      await queueFor(other.id, `b${String(i)}@staffhub.test`, new Date(start - 3 + i));
    }
    const mailer = new CapturingMailer();
    const dispatcher = dispatcherWith(mailer, new FixedClock(NOW), env);

    expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, sent: 3, deferred: 3 });
    for (let i = 0; i < 3; i++) {
      await queue(`reset${String(i)}@staffhub.test`, new Date(start - 3 + i), 'reset');
    }
    expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, sent: 2, deferred: 1 });

    expect(await kindsOf(mailer.sent)).toEqual(['invite', 'invite', 'invite', 'reset', 'reset']);
    // Held to the next UTC day, never dropped.
    const pending = (await outbox()).filter((row) => row.status === 'pending');
    expect(pending).toHaveLength(4);
    expect(pending.map((row) => row.send_after)).toEqual(Array(4).fill(new Date(NEXT_MIDNIGHT)));
  });

  it('a workspace that has invited many people can still reset a password', async () => {
    const env = {
      ...testEnv,
      MAIL_DAILY_CAP_PER_WORKSPACE: 5,
      MAIL_DAILY_RESERVE_PER_WORKSPACE: 2,
    };
    const start = new Date(NOW).getTime();
    for (let i = 0; i < 6; i++) await queue(`a${String(i)}@staffhub.test`, new Date(start - 6 + i));
    const mailer = new CapturingMailer();
    const dispatcher = dispatcherWith(mailer, new FixedClock(NOW), env);

    expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, sent: 3, deferred: 3 });
    for (let i = 0; i < 3; i++) {
      await queue(`reset${String(i)}@staffhub.test`, new Date(start - 3 + i), 'reset');
    }
    // The reserve, and no more: the workspace's cap still holds.
    expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, sent: 2, deferred: 1 });
    expect(await kindsOf(mailer.sent)).toEqual(['invite', 'invite', 'invite', 'reset', 'reset']);
  });

  it('an older link that a newer mail replaced is suppressed, not sent', async () => {
    const env = { ...testEnv, MAIL_DAILY_CAP_GLOBAL: 1 };
    await seedSent(null, 1, '2026-12-02T01:00:00.000Z');
    const clock = new FixedClock(NOW);
    const mailer = new CapturingMailer();
    const dispatcher = dispatcherWith(mailer, clock, env);
    await queue('sam@staffhub.test', new Date(NOW), 'reset');
    expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, deferred: 1 });

    clock.advance(MINUTE_MS);
    await queue('sam@staffhub.test', clock.now(), 'reset');
    clock.advance(15 * HOUR_MS);
    expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, sent: 1, suppressed: 1 });
    const [older, newer] = (await outbox()).filter((r) => r.to_address === 'sam@staffhub.test');
    expect({ older: older?.status, newer: newer?.status }).toEqual({
      older: 'suppressed',
      newer: 'sent',
    });
    expect(older?.body).toBeNull();
  });

  it('the same address in two workspaces keeps both mails, and so do two kinds of mail', async () => {
    const other = await createOrg({ slug: 'other-org' });
    const start = new Date(NOW).getTime();
    await queue('sam@staffhub.test', new Date(start - 3));
    await queueFor(other.id, 'sam@staffhub.test', new Date(start - 2));
    await queue('sam@staffhub.test', new Date(start - 1), 'reset');
    expect(await deliverQueuedMail(new FixedClock(NOW))).toHaveLength(3);
  });

  it('mail for a sandbox or a suspended workspace is suppressed, never sent', async () => {
    const sandbox = await createOrg({ slug: 'demo-sandbox' });
    await platform.query('update organizations set is_sandbox = true where id = $1', [sandbox.id]);
    const suspended = await createOrg({ slug: 'paused-org' });
    // Queued while active, suspended before the dispatcher runs.
    await queueFor(suspended.id, 'paused@staffhub.test', new Date(NOW));
    await platform.query(`update organizations set status = 'suspended' where id = $1`, [
      suspended.id,
    ]);
    await queueFor(sandbox.id, 'sandbox@staffhub.test', new Date(NOW));
    // A workspace list belongs to no workspace and is never suppressed on these grounds.
    await queueWorkspaceList('list@staffhub.test', new Date(NOW));
    const mailer = new CapturingMailer();

    expect(await dispatcherWith(mailer, new FixedClock(NOW)).runOnce()).toEqual({
      ...EMPTY_PASS,
      sent: 1,
      suppressed: 2,
    });
    expect(mailer.sent.map((m) => m.to)).toEqual(['list@staffhub.test']);
    for (const to of ['paused@staffhub.test', 'sandbox@staffhub.test']) {
      expect(await rowFor(to)).toMatchObject({ status: 'suppressed', body: null, sent_at: null });
    }
    expect(await deliverQueuedMail(new FixedClock(NEXT_MIDNIGHT))).toEqual([]);
  });

  it('a send failure retries with backoff and fails after 5 attempts', async () => {
    await queue('bounce@staffhub.test', new Date(NOW));
    let tries = 0;
    const failing: Mailer = {
      send: () => {
        tries += 1;
        return Promise.reject(
          new Error(`550 mailbox unavailable: bounce@staffhub.test (link token ${ORG_TOKEN})`),
        );
      },
    };
    const clock = new FixedClock(NOW);
    const dispatcher = dispatcherWith(failing, clock);

    expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, deferred: 1 });
    const first = await rowFor('bounce@staffhub.test');
    expect(first).toMatchObject({
      status: 'pending',
      attempts: 1,
      send_after: new Date(new Date(NOW).getTime() + 2 * MINUTE_MS),
      body: 'Body for bounce@staffhub.test',
    });
    expect(first.last_error).toContain('550 mailbox unavailable');
    expect(first.last_error).not.toContain('@');
    expect(first.last_error).not.toContain(ORG_TOKEN);
    expect(first.last_error).toContain('[token]');

    // Not due again until the backoff has passed.
    clock.advance(2 * MINUTE_MS - 1);
    expect(await dispatcher.runOnce()).toEqual(EMPTY_PASS);
    clock.advance(1);

    // 2, 4, 8, 16 minutes between attempts.
    for (const attempts of [2, 3, 4]) {
      expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, deferred: 1 });
      const row = await rowFor('bounce@staffhub.test');
      expect(row).toMatchObject({ status: 'pending', attempts });
      expect(row.send_after.getTime() - clock.now().getTime()).toBe(2 ** attempts * MINUTE_MS);
      clock.advance(2 ** attempts * MINUTE_MS);
    }

    expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, failed: 1 });
    const failed = await rowFor('bounce@staffhub.test');
    expect(failed).toMatchObject({ status: 'failed', attempts: MAX_SEND_ATTEMPTS, body: null });
    expect(failed.last_error).not.toMatch(/@/);
    expect(tries).toBe(MAX_SEND_ATTEMPTS);

    // Failed rows are never picked up again.
    clock.advance(24 * 60 * MINUTE_MS);
    expect(await dispatcher.runOnce()).toEqual(EMPTY_PASS);
  });

  it('a send that never finishes times out and counts as a failed attempt', async () => {
    await queue('slow@staffhub.test', new Date(NOW));
    // Never settles on its own; finish() exists only so a broken dispatcher cannot hang the suite.
    const pending: (() => void)[] = [];
    const hanging: Mailer = {
      send: () =>
        new Promise<void>((resolve) => {
          pending.push(resolve);
        }),
    };
    const dispatcher = dispatcherWith(hanging, new FixedClock(NOW), {
      ...testEnv,
      MAIL_SEND_TIMEOUT_MS: 50,
    });

    const pass = dispatcher.runOnce();
    try {
      expect(await within(pass)).toEqual({ ...EMPTY_PASS, deferred: 1 });
    } finally {
      for (const finish of pending) finish();
      await pass;
    }
    const row = await rowFor('slow@staffhub.test');
    expect(row).toMatchObject({
      status: 'pending',
      attempts: 1,
      send_after: new Date(new Date(NOW).getTime() + 2 * MINUTE_MS),
    });
    expect(row.last_error).toMatch(/timed out after 50 ms/);
  });

  it('a pass cut off after sending repeats the same id, so the provider drops the copy', async () => {
    await queue('sam@staffhub.test', new Date(NOW));
    const { rows } = await platform.query<{ id: string }>('select id from email_outbox');
    const mailer = new CapturingMailer();
    const cutOff: PlatformDb = {
      ...platform,
      withTransaction: (fn) =>
        platform.withTransaction(async (tx) => {
          await fn(tx);
          throw new Error('the process was stopped');
        }),
    };
    const first = createEmailDispatcher({
      platform: cutOff,
      mailer,
      clock: new FixedClock(NOW),
      logger: createLogger(testEnv),
      env: testEnv,
    });
    await expect(first.runOnce()).rejects.toThrow('the process was stopped');
    await dispatcherWith(mailer).runOnce();
    expect(mailer.sent.map((mail) => mail.id)).toEqual([rows[0]?.id, rows[0]?.id]);
    expect((await outbox())[0]?.status).toBe('sent');
  });

  it('rows that keep failing do not starve other mail', async () => {
    const start = new Date(NOW).getTime();
    for (let i = 0; i < 20; i++) {
      await queue(`fail-${String(i)}@staffhub.test`, new Date(start - (20 - i) * MINUTE_MS));
    }
    await queue('good@staffhub.test', new Date(start));
    const sent: string[] = [];
    const picky: Mailer = {
      send(message) {
        if (message.to.startsWith('fail-')) return Promise.reject(new Error('550 rejected'));
        sent.push(message.to);
        return Promise.resolve();
      },
    };
    const dispatcher = dispatcherWith(picky, new FixedClock(NOW));

    // The 20 failing rows fill the first batch...
    expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, deferred: 20 });
    // ...and their backoff moves them out of the way of the next one.
    expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, sent: 1 });
    expect(sent).toEqual(['good@staffhub.test']);
  });

  it('rows due at the same moment go out in the order they were queued', async () => {
    // As after a cap: every deferred row shares the next midnight as send_after.
    const start = new Date(NOW).getTime();
    for (let i = 0; i < 25; i++) {
      await queue(
        `q${String(i).padStart(2, '0')}@staffhub.test`,
        new Date(start - (25 - i) * MINUTE_MS),
      );
    }
    await platform.query('update email_outbox set send_after = $1', [new Date(NOW)]);
    const mailer = new CapturingMailer();

    expect(await dispatcherWith(mailer).runOnce()).toEqual({ ...EMPTY_PASS, sent: 20 });
    expect(mailer.sent.map((m) => m.to)).toEqual(
      Array.from({ length: 20 }, (_, i) => `q${String(i).padStart(2, '0')}@staffhub.test`),
    );
  });

  it('a reset mail held past its 1-hour link ends expired: never sent, body cleared', async () => {
    const clock = new FixedClock(NOW);
    const { app } = buildTestApp({ clock });
    const { user } = await createUser(db, { email: 'late@staffhub.test' });
    // The workspace has used its day's mail, so the reset waits for the next UTC midnight.
    await seedSent(TEST_ORG_ID, 200, '2026-12-02T00:00:00.000Z');
    await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ workspace: 'test-org', email: user.email })
      .expect(202);
    expect(await rowFor(user.email)).toMatchObject({
      kind: 'reset',
      status: 'pending',
      expires_at: new Date(new Date(NOW).getTime() + HOUR_MS),
    });

    const mailer = new CapturingMailer();
    const dispatcher = dispatcherWith(mailer, clock);
    expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, deferred: 1 });
    expect(await rowFor(user.email)).toMatchObject({
      status: 'pending',
      send_after: new Date(NEXT_MIDNIGHT),
    });

    // At midnight the link is long dead, so the mail is dropped instead of sent.
    clock.advance(15 * HOUR_MS);
    expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, expired: 1 });
    expect(mailer.sent).toEqual([]);
    expect(await rowFor(user.email)).toMatchObject({
      status: 'expired',
      body: null,
      sent_at: null,
      attempts: 0,
    });
    expect(await dispatcher.runOnce()).toEqual(EMPTY_PASS);
  });

  it('a row due exactly when its link dies is expired, not sent', async () => {
    const at = new Date(NOW);
    await db
      .forOrg(TEST_ORG_ID)
      .withTransaction((tx) =>
        enqueueEmail(
          tx,
          { kind: 'reset', to: 'edge@staffhub.test', subject: 's', body: 'b', expiresAt: at },
          at,
        ),
      );
    const mailer = new CapturingMailer();
    expect(await dispatcherWith(mailer).runOnce()).toEqual({ ...EMPTY_PASS, expired: 1 });
    expect(mailer.sent).toEqual([]);
  });

  it('expired rows never count against the daily caps', async () => {
    // One send left for the workspace today.
    await seedSent(TEST_ORG_ID, 199, '2026-12-02T08:00:00.000Z');
    const start = new Date(NOW).getTime();
    const queueDead = (to: string, at: number) =>
      db
        .forOrg(TEST_ORG_ID)
        .withTransaction((tx) =>
          enqueueEmail(
            tx,
            { kind: 'reset', to, subject: 's', body: 'b', expiresAt: new Date(start - 1) },
            new Date(at),
          ),
        );
    // Two dead rows ahead of a live one in the queue.
    await queueDead('dead-1@staffhub.test', start - 3 * HOUR_MS);
    await queueDead('dead-2@staffhub.test', start - 2 * HOUR_MS);
    await queue('live@staffhub.test', new Date(start - HOUR_MS));
    const mailer = new CapturingMailer();
    const dispatcher = dispatcherWith(mailer);

    expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, sent: 1, expired: 2 });
    expect(mailer.sent.map((m) => m.to)).toEqual(['live@staffhub.test']);

    // The cap is now reached by sends alone; the expired rows did not take a slot either way.
    await queue('next@staffhub.test', new Date(start));
    expect(await dispatcher.runOnce()).toEqual({ ...EMPTY_PASS, deferred: 1 });
    const { rows } = await platform.query<{ status: string; n: number }>(
      `select status, count(*)::int as n from email_outbox where org_id = $1 group by status
        order by status`,
      [TEST_ORG_ID],
    );
    expect(rows).toEqual([
      { status: 'expired', n: 2 },
      { status: 'pending', n: 1 },
      { status: 'sent', n: 200 },
    ]);
  });

  it('a verification mail carries its link expiry', async () => {
    const clock = new FixedClock(NOW);
    const { app } = buildTestApp({ clock });
    await request(app)
      .post('/api/v1/signup')
      .send({
        organizationName: 'Expiry Test',
        workspace: 'expiry-test',
        template: 'company',
        fullName: 'Exp Iry',
        email: 'exp@expiry.test',
        password: 'Correct-Horse-1',
        turnstileToken: 'pass',
      })
      .expect(202);
    expect(await rowFor('exp@expiry.test')).toMatchObject({
      kind: 'verify_email',
      expires_at: new Date(new Date(NOW).getTime() + 24 * HOUR_MS),
    });
  });

  it('a pending row always has a body', async () => {
    await expect(
      platform.query(
        `insert into email_outbox (org_id, kind, to_address, subject, body, send_after, created_at)
         values ($1, 'invite', 'x@staffhub.test', 's', null, $2, $2)`,
        [TEST_ORG_ID, new Date(NOW)],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  describe('between passes', () => {
    /** A platform whose outbox has no mail due yet. due is when the next mail falls due. */
    function idlePlatform(due: Date | null) {
      let passes = 0;
      const tx = { query: () => Promise.resolve({ rows: [] }) };
      const stub = {
        withTransaction: (fn: (queryable: typeof tx) => Promise<unknown>) => {
          passes += 1;
          return fn(tx);
        },
        query: () => Promise.resolve({ rows: [{ due }] }),
      } as unknown as PlatformDb;
      return { stub, passes: () => passes };
    }

    /** How many passes the running dispatcher makes in ms, all of it fake time. */
    async function passesIn(ms: number, due: Date | null): Promise<number> {
      jest.useFakeTimers({ now: new Date(NOW) });
      const { stub, passes } = idlePlatform(due);
      const dispatcher = createEmailDispatcher({
        platform: stub,
        mailer: new CapturingMailer(),
        clock: { now: () => new Date() },
        logger: createLogger(testEnv),
        env: testEnv,
      });
      try {
        dispatcher.start();
        await jest.advanceTimersByTimeAsync(ms);
        return passes();
      } finally {
        await dispatcher.stop();
        jest.useRealTimers();
      }
    }

    it('a day with no traffic makes at most 25 mail passes', async () => {
      const passes = await passesIn(24 * HOUR_MS, null);
      expect(passes).toBeGreaterThanOrEqual(24);
      expect(passes).toBeLessThanOrEqual(25);
    });

    it('mail held for tomorrow does not keep the loop awake', async () => {
      expect(await passesIn(HOUR_MS - 1, new Date(NEXT_MIDNIGHT))).toBe(1);
    });

    it('mail waiting for a retry goes out when it is due', async () => {
      const due = new Date(new Date(NOW).getTime() + 2 * MINUTE_MS);
      expect(await passesIn(2 * MINUTE_MS - 1, due)).toBe(1);
      expect(await passesIn(2 * MINUTE_MS, due)).toBe(2);
    });

    it('mail queued by a request goes out within 5 seconds of its response', async () => {
      // The default gap after a wake is the 5 seconds; a shorter one keeps the test quick.
      expect(testEnv.MAIL_DISPATCH_INTERVAL_MS).toBe(5000);
      const env = { ...testEnv, MAIL_DISPATCH_INTERVAL_MS: 50 };
      const mailer = new CapturingMailer();
      const clock = new FixedClock(NOW);
      const dispatcher = dispatcherWith(mailer, clock, env);
      const { app } = buildTestApp({
        clock,
        onWrite: () => {
          dispatcher.wake();
        },
      });
      const { user: admin } = await createUser(db, { role: 'admin' });
      dispatcher.start();
      try {
        await pause(200);
        await request(app)
          .post('/api/v1/admin/users')
          .set(bearerFor(admin))
          .send({ email: 'new@staffhub.test', fullName: 'New Person' })
          .expect(201);
        await waitUntil(() => mailer.sent.length > 0);
      } finally {
        await dispatcher.stop();
      }
      expect(mailer.sent.map((mail) => mail.to)).toEqual(['new@staffhub.test']);
    });

    it('stop waits for the pass in flight', async () => {
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const sent: string[] = [];
      let calls = 0;
      const dispatcher = dispatcherWith({
        async send(message) {
          calls += 1;
          await gate;
          sent.push(message.to);
        },
      });
      await queue('first@staffhub.test', new Date(NOW));
      dispatcher.start();
      try {
        await waitUntil(() => calls > 0);
        const stopped = dispatcher.stop();
        expect(await within(stopped, 30)).toBe('still running');
        release();
        await stopped;
      } finally {
        release();
        await dispatcher.stop();
      }
      expect(sent).toEqual(['first@staffhub.test']);
    });
  });
});
