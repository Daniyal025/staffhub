import request from 'supertest';
import type { Express } from 'express';
import { FixedClock } from '../src/lib/clock';
import { createLogger } from '../src/lib/logger';
import { orgPrefix, type FileStorage } from '../src/lib/storage';
import { createPasswordTokenService } from '../src/modules/password-tokens/password-tokens.service';
import type { UserRow } from '../src/modules/users/users.types';
import { createJobRunner } from '../src/platform/lifecycle/job-runner';
import { createLifecycleJobs } from '../src/platform/lifecycle/jobs';
import { insertSandboxOrganization } from '../src/platform/organizations.repository';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import {
  getOwnerTestDb,
  getPlatformTestDb,
  getTestDb,
  TEST_ORG_ID,
  truncateAll,
} from './helpers/db';
import { testEnv } from './helpers/env';
import { createUser, DEFAULT_PASSWORD } from './helpers/factories';
import { deliverQueuedMail, lastTo, TEST_NOW } from './helpers/mailer';
import { createTestStorage } from './helpers/storage';

const DELETION = '/api/v1/admin/organization/deletion';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const TOKEN_RE = /\/(?:reset-password|set-password)\?token=([0-9a-f-]{36}\.[A-Za-z0-9_-]{43})/;

const db = getTestDb();
const ownerDb = getOwnerTestDb();
const storage = createTestStorage();
const logger = createLogger(testEnv);

let clock: FixedClock;
let app: Express;
let owner: UserRow;
let admin: UserRow;
let employee: UserRow;

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(TEST_NOW);
  ({ app } = buildTestApp({ clock }));
  owner = (await createUser(db, { role: 'owner', email: 'olive@staffhub.test' })).user;
  admin = (await createUser(db, { role: 'admin', email: 'ada@staffhub.test' })).user;
  employee = (await createUser(db, { email: 'eve@staffhub.test' })).user;
});

const auth = (user: UserRow) => bearerFor(user, clock.now());

const schedule = (
  user: UserRow,
  body: Record<string, unknown> = { password: DEFAULT_PASSWORD, confirmSlug: 'test-org' },
): request.Test => request(app).post(DELETION).set(auth(user)).send(body);

const cancel = (user: UserRow): request.Test => request(app).delete(DELETION).set(auth(user));

const login = (email: string, password = DEFAULT_PASSWORD): request.Test =>
  request(app)
    .post('/api/v1/auth/login')
    .set('X-Client-Type', 'mobile')
    .send({ workspace: 'test-org', email, password });

async function orgRow(): Promise<{ status: string; deletion_requested_at: Date | null } | null> {
  const { rows } = await ownerDb.query<{ status: string; deletion_requested_at: Date | null }>(
    'select status, deletion_requested_at from organizations where id = $1',
    [TEST_ORG_ID],
  );
  return rows[0] ?? null;
}

async function auditActions(): Promise<string[]> {
  const { rows } = await ownerDb.query<{ action: string }>(
    `select action from audit_log where action like 'organization.deletion%' order by at, action`,
  );
  return rows.map((row) => row.action);
}

function runner(files: FileStorage = storage) {
  return createJobRunner({
    clock,
    logger,
    intervalMs: HOUR,
    jobs: createLifecycleJobs({
      platform: getPlatformTestDb(),
      storage: files,
      logger,
      env: testEnv,
    }),
  });
}

async function tokenFrom(email: string): Promise<string> {
  const mail = lastTo(await deliverQueuedMail(clock), email);
  const match = mail ? TOKEN_RE.exec(mail.text) : null;
  if (!match?.[1]) throw new Error(`no token mailed to ${email}`);
  return match[1];
}

async function issueInvite(user: UserRow): Promise<void> {
  const tokens = createPasswordTokenService({ db, clock, env: testEnv });
  await db
    .forOrg(TEST_ORG_ID)
    .withTransaction((tx) => tokens.issue(tx, TEST_ORG_ID, user, 'invite'));
}

describe('scheduling workspace deletion', () => {
  it('owner schedules deletion', async () => {
    const res = await schedule(owner, {
      password: DEFAULT_PASSWORD,
      confirmSlug: 'Test-Org',
    }).expect(200);
    expect(res.body).toEqual({
      status: 'pending_deletion',
      deletionRequestedAt: TEST_NOW,
      deletionScheduledFor: new Date(Date.parse(TEST_NOW) + 7 * DAY).toISOString(),
    });
    expect(await orgRow()).toEqual({
      status: 'pending_deletion',
      deletion_requested_at: new Date(TEST_NOW),
    });
    expect(await auditActions()).toEqual(['organization.deletion_requested']);
  });

  it('a repeat request keeps the first schedule', async () => {
    await schedule(owner).expect(200);
    clock.advance(DAY);
    const res = await schedule(owner).expect(200);
    expect(res.body.deletionRequestedAt).toBe(TEST_NOW);
    expect((await orgRow())?.deletion_requested_at).toEqual(new Date(TEST_NOW));
  });

  it('wrong password is 400 PASSWORD_INCORRECT and wrong slug is 422 CONFIRMATION_MISMATCH', async () => {
    const wrongPassword = await schedule(owner, { password: 'Not-It-1!', confirmSlug: 'test-org' });
    expect(wrongPassword.status).toBe(400);
    expect(wrongPassword.body.code).toBe('PASSWORD_INCORRECT');
    const wrongSlug = await schedule(owner, { password: DEFAULT_PASSWORD, confirmSlug: 'other' });
    expect(wrongSlug.status).toBe(422);
    expect(wrongSlug.body.code).toBe('CONFIRMATION_MISMATCH');
    expect((await orgRow())?.status).toBe('active');
    expect(await auditActions()).toEqual([]);
  });

  it('admin and employee get 403 FORBIDDEN', async () => {
    for (const user of [admin, employee]) {
      const res = await schedule(user);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');
    }
    expect((await orgRow())?.status).toBe('active');
  });

  it('sandbox owner gets 403 SANDBOX_NOT_DELETABLE', async () => {
    const sandbox = await insertSandboxOrganization(getPlatformTestDb(), {
      slug: 'demo-abc',
      name: 'Demo',
      expiresAt: new Date(Date.parse(TEST_NOW) + DAY),
      maxUsers: 60,
    });
    const sandboxOwner = (await createUser(db, { orgId: sandbox.id, role: 'owner' })).user;
    const res = await schedule(sandboxOwner, {
      password: DEFAULT_PASSWORD,
      confirmSlug: 'demo-abc',
    });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('SANDBOX_NOT_DELETABLE');
  });
});

describe('the grace period', () => {
  beforeEach(async () => {
    await schedule(owner).expect(200);
  });

  it('the owner signs in, refreshes, reads /auth/me and the organisation; others get 403 WORKSPACE_PENDING_DELETION', async () => {
    const signedIn = await login(owner.email).expect(200);
    await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Client-Type', 'mobile')
      .send({ refreshToken: signedIn.body.refreshToken })
      .expect(200);
    await request(app).get('/api/v1/auth/me').set(auth(owner)).expect(200);
    const org = await request(app).get('/api/v1/organization').set(auth(owner)).expect(200);
    expect(org.body).toMatchObject({
      status: 'pending_deletion',
      deletionRequestedAt: TEST_NOW,
      deletionScheduledFor: new Date(Date.parse(TEST_NOW) + 7 * DAY).toISOString(),
    });

    const adminLogin = await login(admin.email);
    expect(adminLogin.status).toBe(403);
    expect(adminLogin.body.code).toBe('WORKSPACE_PENDING_DELETION');
    // Without the password the state is not revealed.
    const guess = await login(admin.email, 'Wrong-Pass-1!');
    expect(guess.status).toBe(401);
    expect(guess.body.code).toBe('INVALID_CREDENTIALS');

    const session = await request(app).get('/api/v1/auth/me').set(auth(employee));
    expect(session.status).toBe(403);
    expect(session.body.code).toBe('WORKSPACE_PENDING_DELETION');
  });

  it("the owner's other routes are refused during the grace period", async () => {
    const res = await request(app).get('/api/v1/admin/users').set(auth(owner));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('WORKSPACE_PENDING_DELETION');
  });

  it('owner cancels', async () => {
    const res = await cancel(owner).expect(200);
    expect(res.body).toEqual({ status: 'active' });
    expect(await orgRow()).toEqual({ status: 'active', deletion_requested_at: null });
    await request(app).get('/api/v1/auth/me').set(auth(employee)).expect(200);
    const again = await cancel(owner);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('WORKSPACE_NOT_PENDING_DELETION');
    // Both rows carry the same clock time, so they are compared by name.
    expect((await auditActions()).sort()).toEqual([
      'organization.deletion_cancelled',
      'organization.deletion_requested',
    ]);
  });

  it('only the owner may cancel', async () => {
    const res = await cancel(admin);
    expect(res.status).toBe(403);
    expect((await orgRow())?.status).toBe('pending_deletion');
  });
});

describe('links and mail during the grace period', () => {
  it("an invite token is refused and the owner's reset token still works", async () => {
    const invited = (await createUser(db, { email: 'ivy@staffhub.test' })).user;
    await issueInvite(invited);
    const invite = await tokenFrom(invited.email);
    await schedule(owner).expect(200);

    const refused = await request(app).get(`/api/v1/auth/password-tokens/${invite}`);
    expect(refused.status).toBe(400);
    expect(refused.body.code).toBe('PASSWORD_TOKEN_INVALID');
    const completed = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: invite, newPassword: 'Brand-New-Pass-1!' });
    expect(completed.status).toBe(400);

    await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ workspace: 'test-org', email: owner.email })
      .expect(202);
    const reset = await tokenFrom(owner.email);
    await request(app).get(`/api/v1/auth/password-tokens/${reset}`).expect(200);
    await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: reset, newPassword: 'Brand-New-Pass-1!' })
      .expect(204);
  });

  it("an employee's reset request is answered as usual but queues nothing", async () => {
    await schedule(owner).expect(200);
    await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ workspace: 'test-org', email: employee.email })
      .expect(202);
    const { rows } = await ownerDb.query('select 1 from email_outbox where to_address = $1', [
      employee.email,
    ]);
    expect(rows).toHaveLength(0);
  });

  it('queued invite mail is suppressed and reset mail is sent', async () => {
    await schedule(owner).expect(200);
    const invited = (await createUser(db, { email: 'ivy@staffhub.test' })).user;
    await issueInvite(invited);
    await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ workspace: 'test-org', email: owner.email })
      .expect(202);

    const sent = await deliverQueuedMail(clock);

    expect(sent.map((mail) => mail.to)).toEqual([owner.email]);
    const { rows } = await ownerDb.query<{ status: string }>(
      'select status from email_outbox where to_address = $1',
      [invited.email],
    );
    expect(rows).toEqual([{ status: 'suppressed' }]);
  });
});

describe('purging a workspace scheduled for deletion', () => {
  it('the job purges after 7 days and not at 6 days 23 hours', async () => {
    await schedule(owner).expect(200);
    await storage.put(`${orgPrefix(TEST_ORG_ID)}logo/l.png`, Buffer.from('logo'), 'image/png');

    clock.advance(7 * DAY - HOUR);
    expect((await runner().runOnce())['purge-pending-deletions']).toBe(0);
    expect(await orgRow()).not.toBeNull();

    clock.advance(HOUR);
    expect((await runner().runOnce())['purge-pending-deletions']).toBe(1);
    expect(await orgRow()).toBeNull();
    expect(await storage.usage(orgPrefix(TEST_ORG_ID))).toBe(0);
    const audit = await ownerDb.query<{ details: unknown }>(
      `select details from platform_audit_log where action = 'workspace.purged'`,
    );
    expect(audit.rows).toEqual([{ details: { slug: 'test-org', reason: 'deletion_requested' } }]);
  });

  it('cancel racing the purge never leaves an active workspace without files', async () => {
    await schedule(owner).expect(200);
    await storage.put(`${orgPrefix(TEST_ORG_ID)}logo/l.png`, Buffer.from('logo'), 'image/png');
    clock.advance(7 * DAY);

    let entered!: () => void;
    const inside = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const gated: FileStorage = {
      ...storage,
      async deletePrefix(prefix) {
        entered();
        await gate;
        await storage.deletePrefix(prefix);
      },
    };

    const pass = runner(gated).runOnce();
    let cancelled: Promise<request.Response> | undefined;
    try {
      await inside;
      cancelled = cancel(owner).then((res) => res);
      // Give the cancel time to reach the row lock the purge holds.
      await new Promise((resolve) => setTimeout(resolve, 300));
    } finally {
      release();
    }
    const [report, res] = await Promise.all([pass, cancelled]);

    expect(report['purge-pending-deletions']).toBe(1);
    expect([401, 409]).toContain(res.status);
    expect(await orgRow()).toBeNull();
    expect(await storage.usage(orgPrefix(TEST_ORG_ID))).toBe(0);
  });

  it('a cancel that commits first keeps the workspace and its files', async () => {
    await schedule(owner).expect(200);
    await storage.put(`${orgPrefix(TEST_ORG_ID)}logo/l.png`, Buffer.from('logo'), 'image/png');
    clock.advance(7 * DAY);
    await cancel(owner).expect(200);

    expect((await runner().runOnce())['purge-pending-deletions']).toBe(0);
    expect((await orgRow())?.status).toBe('active');
    expect(await storage.usage(orgPrefix(TEST_ORG_ID))).toBeGreaterThan(0);
    await storage.deletePrefix(orgPrefix(TEST_ORG_ID));
  });

  it('the app role still cannot update organizations.status directly', async () => {
    await expect(
      db.forOrg(TEST_ORG_ID).query(`update organizations set status = 'pending_deletion'`),
    ).rejects.toMatchObject({ code: '42501' });
  });
});
