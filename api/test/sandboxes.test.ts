import type { Express } from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { FixedClock } from '../src/lib/clock';
import { createLogger } from '../src/lib/logger';
import type { Role } from '../src/lib/tokens';
import { createAuthService } from '../src/modules/auth/auth.service';
import { DEMO_ADMIN_EMAIL, DEMO_EMPLOYEE_EMAIL } from '../src/platform/demo-data/people';
import { seedWorkspace } from '../src/platform/demo-data/seed-workspace';
import {
  createSandboxService,
  randomSandboxSlug,
  type SandboxDeps,
} from '../src/platform/sandboxes/sandboxes.service';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getPlatformTestDb, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { testEnv } from './helpers/env';
import { createUser } from './helpers/factories';
import { pngBuffer } from './helpers/files';
import { deliverQueuedMail, TEST_NOW } from './helpers/mailer';
import { createTestStorage, TEST_PUBLIC_URL } from './helpers/storage';
import { detectFileType } from '../src/lib/file-type';

const db = getTestDb();
const platform = getPlatformTestDb();
/** Most tests create several sandboxes from one address, so they get a generous per-IP allowance. */
const env = { ...testEnv, SANDBOX_IP_LIMIT_PER_HOUR: 1000 };
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

let clock: FixedClock;
let app: Express;

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(TEST_NOW);
  ({ app } = buildTestApp({ env, clock }));
});

const createSandbox = (on: Express = app, turnstileToken = 'pass'): request.Test =>
  request(on).post('/api/v1/sandboxes').send({ turnstileToken });

function code(res: request.Response): string | undefined {
  return (res.body as { code?: string }).code;
}

function refreshCookie(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown;
  const list = Array.isArray(raw) ? (raw as string[]) : [];
  const cookie = list.find((c) => c.startsWith('staffhub_rt=')) ?? '';
  return cookie.split(';')[0] ?? '';
}

interface Session {
  orgId: string;
  userId: string;
  role: Role;
  departmentId: string | null;
  slug: string;
  cookie: string;
}

/** The signed-in user a session response describes, so tests can sign fresh tokens later. */
function sessionOf(res: request.Response): Session {
  const body = res.body as {
    accessToken: string;
    user: { id: string; role: Role; departmentId: string | null };
    workspace?: { slug: string };
  };
  const claims = jwt.decode(body.accessToken) as { org: string; sub: string };
  return {
    orgId: claims.org,
    userId: body.user.id,
    role: body.user.role,
    departmentId: body.user.departmentId,
    slug: body.workspace?.slug ?? '',
    cookie: refreshCookie(res),
  };
}

/** An access token for the session's user, issued at the clock's current time. */
const authFor = (s: Session): { Authorization: string } =>
  bearerFor(
    { id: s.userId, orgId: s.orgId, role: s.role, departmentId: s.departmentId },
    clock.now(),
  );

async function countIn(table: 'users' | 'departments', orgId: string): Promise<number> {
  const { rows } = await platform.query<{ n: number }>(
    `select count(*)::int as n from ${table} where org_id = $1`,
    [orgId],
  );
  return rows[0]?.n ?? 0;
}

async function liveSandboxes(): Promise<number> {
  const { rows } = await platform.query<{ n: number }>(
    'select count(*)::int as n from organizations where is_sandbox and expires_at > $1',
    [clock.now()],
  );
  return rows[0]?.n ?? 0;
}

async function sandboxOrgs(): Promise<number> {
  const { rows } = await platform.query<{ n: number }>(
    'select count(*)::int as n from organizations where is_sandbox',
  );
  return rows[0]?.n ?? 0;
}

/** A sandbox organisation row with no content, expiring at expiresAt. */
async function insertSandboxRow(slug: string, expiresAt: Date): Promise<void> {
  await platform.query(
    `insert into organizations (slug, name, is_sandbox, expires_at, max_users)
     values ($1, 'Demo Workspace', true, $2, 100)`,
    [slug, expiresAt],
  );
}

async function generatedNames(orgId: string): Promise<string[]> {
  const { rows } = await platform.query<{ full_name: string }>(
    `select full_name from users where org_id = $1 and email <> all($2) order by email`,
    [orgId, [DEMO_ADMIN_EMAIL, DEMO_EMPLOYEE_EMAIL]],
  );
  return rows.map((row) => row.full_name);
}

describe('POST /api/v1/sandboxes', () => {
  it('a demo request creates a seeded sandbox and signs the visitor in as its owner', async () => {
    const res = await createSandbox().expect(201);
    const expiresAt = new Date(Date.parse(TEST_NOW) + DAY_MS).toISOString();
    expect(res.body).toMatchObject({
      user: { email: DEMO_ADMIN_EMAIL, role: 'owner' },
      accessToken: expect.any(String),
      accessTokenExpiresAt: expect.any(String),
      workspace: {
        slug: expect.stringMatching(/^demo-[a-z0-9]{8}$/),
        name: 'Demo Workspace',
        expiresAt,
      },
    });
    expect(res.body).not.toHaveProperty('refreshToken');
    const session = sessionOf(res);
    expect(session.cookie).toMatch(/^staffhub_rt=/);

    const { rows } = await platform.query<{
      id: string;
      template: string;
      status: string;
      is_sandbox: boolean;
      expires_at: Date;
      max_users: number;
    }>(
      'select id, template, status, is_sandbox, expires_at, max_users from organizations where slug = $1',
      [session.slug],
    );
    expect(rows[0]).toMatchObject({
      id: session.orgId,
      template: 'company',
      status: 'active',
      is_sandbox: true,
      max_users: 100,
    });
    expect(rows[0]?.expires_at.toISOString()).toBe(expiresAt);
    expect(await countIn('departments', session.orgId)).toBe(8);
    expect(await countIn('users', session.orgId)).toBeGreaterThan(50);

    const org = await request(app).get('/api/v1/organization').set(authFor(session)).expect(200);
    expect(org.body).toMatchObject({
      id: session.orgId,
      slug: session.slug,
      name: 'Demo Workspace',
      isSandbox: true,
      expiresAt,
    });

    // The refresh cookie works like one from sign-in.
    await request(app).post('/api/v1/auth/refresh').set('Cookie', session.cookie).expect(200);
  });

  it('a mobile demo request gets the refresh token in the body and no cookie', async () => {
    const res = await request(app)
      .post('/api/v1/sandboxes')
      .set('X-Client-Type', 'mobile')
      .send({ turnstileToken: 'pass' })
      .expect(201);
    const body = res.body as { refreshToken?: unknown; refreshTokenExpiresAt?: unknown };
    expect(typeof body.refreshToken).toBe('string');
    expect(body.refreshToken).not.toBe('');
    expect(Number.isNaN(Date.parse(String(body.refreshTokenExpiresAt)))).toBe(false);
    expect(res.headers['set-cookie']).toBeUndefined();

    await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Client-Type', 'mobile')
      .send({ refreshToken: body.refreshToken })
      .expect(200);
  });

  it('a new sandbox has posts and the demo employee has notifications', async () => {
    const session = sessionOf(await createSandbox().expect(201));
    const { rows: posts } = await platform.query<{ n: number }>(
      'select count(*)::int as n from posts where org_id = $1',
      [session.orgId],
    );
    expect(posts[0]?.n).toBe(22);
    const { rows: notes } = await platform.query<{ n: number }>(
      `select count(*)::int as n from notifications n join users u on u.id = n.user_id
        where n.org_id = $1 and u.email = $2`,
      [session.orgId, DEMO_EMPLOYEE_EMAIL],
    );
    expect(notes[0]?.n).toBe(4);
  });

  it('a new sandbox has leave types, holidays and leave requests', async () => {
    const session = sessionOf(await createSandbox().expect(201));
    const count = async (table: string): Promise<number> => {
      const { rows } = await platform.query<{ n: number }>(
        `select count(*)::int as n from ${table} where org_id = $1`,
        [session.orgId],
      );
      return rows[0]?.n ?? 0;
    };
    expect(await count('leave_types')).toBe(5);
    expect(await count('public_holidays')).toBe(8);
    expect(await count('leave_requests')).toBeGreaterThan(20);
  });

  it('a new sandbox has tickets and downloadable documents', async () => {
    const session = sessionOf(await createSandbox().expect(201));
    const count = async (table: string): Promise<number> => {
      const { rows } = await platform.query<{ n: number }>(
        `select count(*)::int as n from ${table} where org_id = $1`,
        [session.orgId],
      );
      return rows[0]?.n ?? 0;
    };
    expect(await count('tickets')).toBe(40);
    expect(await count('documents')).toBe(6);
    const list = await request(app)
      .get('/api/v1/documents')
      .query({ q: 'conduct' })
      .set(authFor(session))
      .expect(200);
    const doc = (list.body as { items: { id: string }[] }).items[0];
    expect(doc).toBeDefined();
    const link = await request(app)
      .get(`/api/v1/documents/${doc?.id ?? ''}/download`)
      .set(authFor(session))
      .expect(200);
    const file = await request(app)
      .get((link.body as { url: string }).url.slice(TEST_PUBLIC_URL.length))
      .responseType('blob')
      .expect(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(detectFileType(file.body as Buffer)).toBe('pdf');
  });

  it('sandbox creation finishes in under 3 seconds', async () => {
    const started = performance.now();
    await createSandbox().expect(201);
    expect(performance.now() - started).toBeLessThan(3000);
  });

  it('two sandboxes get different people', async () => {
    const first = sessionOf(await createSandbox().expect(201));
    const second = sessionOf(await createSandbox().expect(201));
    expect(second.orgId).not.toBe(first.orgId);
    expect(second.slug).not.toBe(first.slug);
    const firstNames = await generatedNames(first.orgId);
    const secondNames = await generatedNames(second.orgId);
    expect(firstNames.length).toBeGreaterThan(50);
    expect(secondNames).not.toEqual(firstNames);
  });

  it('two demo requests with one slot left create exactly one sandbox; the other answers 503 SANDBOX_CAPACITY', async () => {
    const { app: capped } = buildTestApp({ env: { ...env, SANDBOX_MAX_LIVE: 2 }, clock });
    await insertSandboxRow('demo-existing', new Date(clock.now().getTime() + HOUR_MS));

    const outcomes = await Promise.allSettled([
      createSandbox(capped).then((res) => res),
      createSandbox(capped).then((res) => res),
    ]);
    const responses = outcomes.map((outcome) => {
      if (outcome.status === 'rejected') throw outcome.reason;
      return outcome.value;
    });
    expect(responses.map((res) => res.status).sort()).toEqual([201, 503]);
    const loser = responses.find((res) => res.status === 503);
    expect(loser && code(loser)).toBe('SANDBOX_CAPACITY');
    expect(await liveSandboxes()).toBe(2);
    expect(await sandboxOrgs()).toBe(2);
  });

  it('expired sandboxes do not count against the cap', async () => {
    const { app: capped } = buildTestApp({ env: { ...env, SANDBOX_MAX_LIVE: 1 }, clock });
    // Expiring exactly now counts as expired.
    await insertSandboxRow('demo-expired1', clock.now());
    await insertSandboxRow('demo-expired2', new Date(clock.now().getTime() - HOUR_MS));

    await createSandbox(capped).expect(201);
    const full = await createSandbox(capped).expect(503);
    expect(code(full)).toBe('SANDBOX_CAPACITY');
    expect(await liveSandboxes()).toBe(1);
  });

  it('the fourth demo request from one IP within an hour answers 429 RATE_LIMITED', async () => {
    const { app: limited } = buildTestApp({ clock });
    for (let n = 0; n < 3; n += 1) await createSandbox(limited).expect(201);
    const res = await createSandbox(limited).expect(429);
    expect(code(res)).toBe('RATE_LIMITED');
    expect(await sandboxOrgs()).toBe(3);
  });

  it('a failed bot check answers 403 BOT_CHECK_FAILED and creates nothing', async () => {
    const res = await createSandbox(app, 'nope').expect(403);
    expect(code(res)).toBe('BOT_CHECK_FAILED');
    const missing = await request(app).post('/api/v1/sandboxes').send({}).expect(403);
    expect(code(missing)).toBe('BOT_CHECK_FAILED');
    expect(await sandboxOrgs()).toBe(0);
  });
});

describe('sandbox creation steps', () => {
  function serviceWith(overrides: Partial<SandboxDeps>) {
    return createSandboxService({
      env,
      db,
      platform,
      clock,
      logger: createLogger(env),
      auth: createAuthService({ db, clock, env, storage: createTestStorage() }),
      seed: seedWorkspace,
      randomSlug: randomSandboxSlug,
      storage: createTestStorage(),
      ...overrides,
    });
  }

  it('if seeding fails, the sandbox organisation is removed', async () => {
    const service = serviceWith({ seed: () => Promise.reject(new Error('seed step failed')) });
    await expect(service.create({ ip: null })).rejects.toThrow('seed step failed');
    expect(await sandboxOrgs()).toBe(0);
    const { rows } = await platform.query<{ n: number }>(
      'select count(*)::int as n from users where org_id <> $1',
      [TEST_ORG_ID],
    );
    expect(rows[0]?.n).toBe(0);
  });

  it('if signing in fails after seeding, the sandbox and its content are removed', async () => {
    const service = serviceWith({
      auth: { startSession: () => Promise.reject(new Error('session step failed')) },
    });
    await expect(service.create({ ip: null })).rejects.toThrow('session step failed');
    expect(await sandboxOrgs()).toBe(0);
    const { rows } = await platform.query<{ n: number }>(
      'select count(*)::int as n from departments',
    );
    expect(rows[0]?.n).toBe(0);
  });

  it('a slug collision is retried with a new slug', async () => {
    await insertSandboxRow('demo-taken001', new Date(clock.now().getTime() + HOUR_MS));
    const slugs = ['demo-taken001', 'demo-fresh001'];
    const service = serviceWith({ randomSlug: () => slugs.shift() ?? 'demo-unused01' });
    const created = await service.create({ ip: null });
    expect(created.workspace.slug).toBe('demo-fresh001');
    expect(slugs).toEqual([]);
  });

  it('gives up after three retries and rethrows the collision', async () => {
    await insertSandboxRow('demo-taken001', new Date(clock.now().getTime() + HOUR_MS));
    let calls = 0;
    const service = serviceWith({
      randomSlug: () => {
        calls += 1;
        return 'demo-taken001';
      },
    });
    await expect(service.create({ ip: null })).rejects.toMatchObject({ code: '23505' });
    expect(calls).toBe(4);
    expect(await sandboxOrgs()).toBe(1);
  });

  it('random slugs are demo- and 8 characters from [a-z0-9]', () => {
    const slugs = new Set(Array.from({ length: 50 }, () => randomSandboxSlug()));
    for (const slug of slugs) expect(slug).toMatch(/^demo-[a-z0-9]{8}$/);
    expect(slugs.size).toBe(50);
  });
});

describe('POST /api/v1/sandbox/persona', () => {
  const persona = (s: Session, body: unknown): request.Test =>
    request(app)
      .post('/api/v1/sandbox/persona')
      .set(authFor(s))
      .send(body as object);

  it('switching persona to employee and back works, and is refused in a real workspace with 403 NOT_A_SANDBOX', async () => {
    const owner = sessionOf(await createSandbox().expect(201));

    const asEmployee = await persona(owner, { persona: 'employee' }).expect(200);
    expect(asEmployee.body).toMatchObject({
      user: { email: DEMO_EMPLOYEE_EMAIL, role: 'employee' },
      accessToken: expect.any(String),
      accessTokenExpiresAt: expect.any(String),
    });
    const employee = sessionOf(asEmployee);
    expect(employee.orgId).toBe(owner.orgId);
    expect(employee.userId).not.toBe(owner.userId);
    expect(employee.cookie).toMatch(/^staffhub_rt=/);
    // The employee session is real: admin routes refuse it, and its cookie refreshes.
    await request(app).get('/api/v1/admin/users').set(authFor(employee)).expect(403);
    await request(app).post('/api/v1/auth/refresh').set('Cookie', employee.cookie).expect(200);

    const back = await persona(employee, { persona: 'admin' }).expect(200);
    expect(back.body).toMatchObject({ user: { email: DEMO_ADMIN_EMAIL, role: 'owner' } });
    expect(sessionOf(back).userId).toBe(owner.userId);

    const { user } = await createUser(db, { role: 'owner' });
    const real = await request(app)
      .post('/api/v1/sandbox/persona')
      .set(bearerFor(user, clock.now()))
      .send({ persona: 'employee' })
      .expect(403);
    expect(code(real)).toBe('NOT_A_SANDBOX');
  });

  it('validates the persona and requires a session', async () => {
    const owner = sessionOf(await createSandbox().expect(201));
    const bad = await persona(owner, { persona: 'operator' }).expect(400);
    expect(code(bad)).toBe('VALIDATION_FAILED');
    await request(app).post('/api/v1/sandbox/persona').send({ persona: 'employee' }).expect(401);
  });
});

describe('sandbox lifetime', () => {
  it('after expires_at, requests and refresh answer 403 WORKSPACE_EXPIRED', async () => {
    const owner = sessionOf(await createSandbox().expect(201));

    // One minute before expiry everything still works.
    clock.advance(DAY_MS - 60_000);
    await request(app).get('/api/v1/organization').set(authFor(owner)).expect(200);
    const refreshed = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', owner.cookie)
      .expect(200);
    const cookie = refreshCookie(refreshed);
    await request(app).get(`/api/v1/workspaces/${owner.slug}`).expect(200);

    // At expires_at the sandbox is closed, though nothing has removed it yet.
    clock.advance(60_000);
    for (const path of ['/api/v1/organization', '/api/v1/directory', '/api/v1/auth/me']) {
      const res = await request(app).get(path).set(authFor(owner)).expect(403);
      expect(code(res)).toBe('WORKSPACE_EXPIRED');
    }
    const switched = await request(app)
      .post('/api/v1/sandbox/persona')
      .set(authFor(owner))
      .send({ persona: 'employee' })
      .expect(403);
    expect(code(switched)).toBe('WORKSPACE_EXPIRED');
    const refresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookie)
      .expect(403);
    expect(code(refresh)).toBe('WORKSPACE_EXPIRED');

    // Signing in and looking the workspace up act as if it does not exist.
    const lookup = await request(app).get(`/api/v1/workspaces/${owner.slug}`).expect(404);
    expect(code(lookup)).toBe('WORKSPACE_NOT_FOUND');
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ workspace: owner.slug, email: DEMO_ADMIN_EMAIL, password: 'whatever-it-is' })
      .expect(404);
    expect(code(login)).toBe('WORKSPACE_NOT_FOUND');
  });

  it('a real workspace never expires, even with expires_at set', async () => {
    await platform.query('update organizations set expires_at = $2 where id = $1', [
      TEST_ORG_ID,
      new Date(clock.now().getTime() - DAY_MS),
    ]);
    const { user, password } = await createUser(db, { role: 'owner' });
    const org = await request(app)
      .get('/api/v1/organization')
      .set(bearerFor(user, clock.now()))
      .expect(200);
    expect(org.body).toMatchObject({ id: TEST_ORG_ID, isSandbox: false, expiresAt: null });
    await request(app).get('/api/v1/workspaces/test-org').expect(200);
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ workspace: 'test-org', email: user.email, password })
      .expect(200);
    await request(app).post('/api/v1/auth/refresh').set('Cookie', refreshCookie(login)).expect(200);
  });
});

describe('sandbox limits', () => {
  it('a sandbox queues no deliverable mail', async () => {
    const owner = sessionOf(await createSandbox().expect(201));
    await request(app)
      .post('/api/v1/admin/users')
      .set(authFor(owner))
      .send({ email: 'invitee@example.test', fullName: 'Invited Person' })
      .expect(201);

    expect(await deliverQueuedMail(clock)).toEqual([]);
    const { rows } = await platform.query<{ status: string }>(
      'select status from email_outbox where org_id = $1',
      [owner.orgId],
    );
    expect(rows.map((row) => row.status)).toEqual(['suppressed']);
  });

  it('find-my-workspace never lists a sandbox and queues no list for a sandbox-only address', async () => {
    const live = sessionOf(await createSandbox().expect(201));
    const expired = sessionOf(await createSandbox().expect(201));
    await platform.query('update organizations set expires_at = $2 where id = $1', [
      expired.orgId,
      clock.now(),
    ]);
    const find = (email: string): request.Test =>
      request(app).post('/api/v1/workspaces/find').send({ email });

    for (const email of [DEMO_ADMIN_EMAIL, DEMO_EMPLOYEE_EMAIL]) {
      const res = await find(email).expect(202);
      expect(res.body).toEqual({});
    }
    const { rows } = await platform.query<{ n: number }>(
      `select count(*)::int as n from email_outbox where kind = 'workspace_list'`,
    );
    expect(rows[0]?.n).toBe(0);
    expect(await deliverQueuedMail(clock)).toEqual([]);

    // The same address in a real workspace still gets a list, naming only the real workspace.
    await createUser(db, { email: DEMO_ADMIN_EMAIL });
    await find(DEMO_ADMIN_EMAIL).expect(202);
    const sent = await deliverQueuedMail(clock);
    expect(sent.map((mail) => mail.to)).toEqual([DEMO_ADMIN_EMAIL]);
    expect(sent[0]?.text).toContain('/w/test-org');
    expect(sent[0]?.text).not.toContain(live.slug);
    expect(sent[0]?.text).not.toContain(expired.slug);
  });

  it('a 1.5 MB avatar is refused in a sandbox with 413 FILE_TOO_LARGE and accepted in a real workspace', async () => {
    const big = Buffer.concat([pngBuffer, Buffer.alloc(1_572_864 - pngBuffer.length)]);
    const owner = sessionOf(await createSandbox().expect(201));
    const refused = await request(app)
      .put('/api/v1/me/avatar')
      .set(authFor(owner))
      .attach('avatar', big, 'big.png')
      .expect(413);
    expect(code(refused)).toBe('FILE_TOO_LARGE');
    // A small image is still fine in a sandbox.
    await request(app)
      .put('/api/v1/me/avatar')
      .set(authFor(owner))
      .attach('avatar', pngBuffer, 'small.png')
      .expect(200);

    const { user } = await createUser(db);
    await request(app)
      .put('/api/v1/me/avatar')
      .set(bearerFor(user, clock.now()))
      .attach('avatar', big, 'big.png')
      .expect(200);
  });
});

describe('persona switching limit', () => {
  it('switching persona more than LOGIN_RATE_LIMIT_PER_MINUTE times in a minute answers 429', async () => {
    const limit = 3;
    const { app: limited } = buildTestApp({
      env: { ...env, LOGIN_RATE_LIMIT_PER_MINUTE: limit },
      clock,
    });
    const owner = sessionOf(await createSandbox(limited).expect(201));
    const switchTo = () =>
      request(limited)
        .post('/api/v1/sandbox/persona')
        .set(authFor(owner))
        .send({ persona: 'employee' });
    for (let n = 0; n < limit; n += 1) await switchTo().expect(200);
    expect(code(await switchTo().expect(429))).toBe('RATE_LIMITED');
  });
});
