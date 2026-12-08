import request from 'supertest';
import { FixedClock } from '../src/lib/clock';
import { setUserActive } from '../src/modules/users/users.repository';
import { insertSandboxOrganization } from '../src/platform/organizations.repository';
import { buildTestApp } from './helpers/app';
import { createOrg, getPlatformTestDb, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser, DEFAULT_PASSWORD } from './helpers/factories';
import { deliverQueuedMail } from './helpers/mailer';

const db = getTestDb();
const { app } = buildTestApp();

const MINUTE_MS = 60_000;

beforeEach(async () => {
  await truncateAll();
});

const setOrgStatus = (orgId: string, status: string) =>
  getPlatformTestDb().query('update organizations set status = $2 where id = $1', [orgId, status]);

describe('GET /api/v1/workspaces/{slug}', () => {
  it('GET /workspaces/test-org returns its name', async () => {
    const res = await request(app).get('/api/v1/workspaces/test-org').expect(200);
    expect(res.body).toEqual({ slug: 'test-org', name: 'Test Organisation' });
  });

  it('GET /workspaces/TEST-ORG matches case-insensitively', async () => {
    const res = await request(app).get('/api/v1/workspaces/TEST-ORG').expect(200);
    expect(res.body).toEqual({ slug: 'test-org', name: 'Test Organisation' });
    // Padding spaces are trimmed, as they are at sign-in.
    await request(app).get('/api/v1/workspaces/%20test-org%20').expect(200);
  });

  it.each([
    ['ab', 'ab'],
    ['a b', 'a%20b'],
    ['33 characters', 'x'.repeat(33)],
    ['café', encodeURIComponent('café')],
    ['..%2Fadmin', '..%2Fadmin'],
    ['%E0%A4%A', '%E0%A4%A'],
    ['%', '%'],
  ])("GET /workspaces/{slug} answers 400 for '%s'", async (_label, segment) => {
    const res = await request(app).get(`/api/v1/workspaces/${segment}`).expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
  });

  it('GET /workspaces/paused-org answers 403 WORKSPACE_SUSPENDED; a pending_verification workspace answers 404', async () => {
    await createOrg({ slug: 'paused-org', status: 'suspended' });
    await createOrg({ slug: 'new-org', status: 'pending_verification' });

    const paused = await request(app).get('/api/v1/workspaces/paused-org').expect(403);
    expect(paused.body.code).toBe('WORKSPACE_SUSPENDED');
    const pending = await request(app).get('/api/v1/workspaces/new-org').expect(404);
    expect(pending.body.code).toBe('WORKSPACE_NOT_FOUND');
    const missing = await request(app).get('/api/v1/workspaces/no-such-org').expect(404);
    expect(missing.body.code).toBe('WORKSPACE_NOT_FOUND');
  });
});

describe('POST /api/v1/workspaces/find', () => {
  const email = 'sam@staffhub.test';

  it('find emails one message listing every active workspace where the address has an active account', async () => {
    const other = await createOrg({ slug: 'other-org' });
    const paused = await createOrg({ slug: 'paused-org', status: 'suspended' });
    const another = await createOrg({ slug: 'beta-org', name: 'Another Workspace' });
    await createUser(db, { email });
    await createUser(db, { email, orgId: other.id, isActive: false });
    await createUser(db, { email, orgId: paused.id });
    await createUser(db, { email, orgId: another.id });

    const res = await request(app)
      .post('/api/v1/workspaces/find')
      .send({ email: ' SAM@staffhub.test ' })
      .expect(202);
    expect(res.body).toEqual({});

    const sent = await deliverQueuedMail();
    expect(sent).toHaveLength(1);
    const [mail] = sent;
    expect(mail?.subject).toBe('Your StaffHub workspaces');
    expect(mail?.text).toContain('Test Organisation: http://localhost:5173/w/test-org');
    expect(mail?.text).toContain('Another Workspace: http://localhost:5173/w/beta-org');
    // Ordered by name.
    expect(mail?.text.indexOf('Another Workspace')).toBeLessThan(
      mail?.text.indexOf('Test Organisation') ?? -1,
    );
    expect(mail?.text).not.toContain('other-org');
    expect(mail?.text).not.toContain('paused-org');
  });

  it('find answers 202 and sends nothing for an unknown address', async () => {
    await createUser(db, { email });
    const res = await request(app)
      .post('/api/v1/workspaces/find')
      .send({ email: 'nobody@staffhub.test' })
      .expect(202);
    expect(res.body).toEqual({});
    expect(await deliverQueuedMail()).toEqual([]);
  });

  it('find answers 400 VALIDATION_FAILED for a malformed address', async () => {
    const res = await request(app)
      .post('/api/v1/workspaces/find')
      .send({ email: 'not-an-email' })
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(await deliverQueuedMail()).toEqual([]);
  });
});

describe('workspace status checks', () => {
  const creds = { workspace: 'test-org', email: 'pat@staffhub.test', password: DEFAULT_PASSWORD };

  async function signIn(target = app) {
    const res = await request(target)
      .post('/api/v1/auth/login')
      .set('X-Client-Type', 'mobile')
      .send(creds)
      .expect(200);
    return res.body as { accessToken: string; refreshToken: string };
  }

  it('a signed-in user of a workspace suspended mid-session gets 403 WORKSPACE_SUSPENDED on the next request and on refresh', async () => {
    await createUser(db, { email: creds.email });
    const session = await signIn();
    await setOrgStatus(TEST_ORG_ID, 'suspended');

    const me = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .expect(403);
    expect(me.body.code).toBe('WORKSPACE_SUSPENDED');

    const refresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Client-Type', 'mobile')
      .send({ refreshToken: session.refreshToken })
      .expect(403);
    expect(refresh.body.code).toBe('WORKSPACE_SUSPENDED');
  });

  it('suspension keeps the refresh session: once restored, the same refresh token works', async () => {
    await createUser(db, { email: creds.email });
    const session = await signIn();
    const refresh = () =>
      request(app)
        .post('/api/v1/auth/refresh')
        .set('X-Client-Type', 'mobile')
        .send({ refreshToken: session.refreshToken });

    await setOrgStatus(TEST_ORG_ID, 'suspended');
    const blocked = await refresh().expect(403);
    expect(blocked.body.code).toBe('WORKSPACE_SUSPENDED');

    await setOrgStatus(TEST_ORG_ID, 'active');
    await refresh().expect(200);
  });

  it('a deactivated user of a suspended workspace gets ACCOUNT_DISABLED: the account is checked first', async () => {
    const { user } = await createUser(db, { email: creds.email });
    const session = await signIn();
    await setUserActive(db.forOrg(TEST_ORG_ID), user.id, false);
    await setOrgStatus(TEST_ORG_ID, 'suspended');

    const me = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .expect(401);
    expect(me.body.code).toBe('ACCOUNT_DISABLED');

    const refresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Client-Type', 'mobile')
      .send({ refreshToken: session.refreshToken })
      .expect(401);
    expect(refresh.body.code).toBe('ACCOUNT_DISABLED');
  });

  it('a workspace pending deletion mid-session answers 403 WORKSPACE_PENDING_DELETION to a member', async () => {
    await createUser(db, { email: creds.email });
    const session = await signIn();
    await setOrgStatus(TEST_ORG_ID, 'pending_deletion');

    const me = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .expect(403);
    expect(me.body.code).toBe('WORKSPACE_PENDING_DELETION');

    const refresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Client-Type', 'mobile')
      .send({ refreshToken: session.refreshToken })
      .expect(403);
    expect(refresh.body.code).toBe('WORKSPACE_PENDING_DELETION');
  });

  it('login and refresh set last_active_at, at most once an hour', async () => {
    const clock = new FixedClock('2026-12-02T09:00:00.000Z');
    const { app: clocked } = buildTestApp({ clock });
    await createUser(db, { email: creds.email });

    const lastActive = async (): Promise<string | null> => {
      const { rows } = await getPlatformTestDb().query<{ last_active_at: Date | null }>(
        'select last_active_at from organizations where id = $1',
        [TEST_ORG_ID],
      );
      return rows[0]?.last_active_at?.toISOString() ?? null;
    };
    const refresh = async (refreshToken: string): Promise<string> => {
      const res = await request(clocked)
        .post('/api/v1/auth/refresh')
        .set('X-Client-Type', 'mobile')
        .send({ refreshToken })
        .expect(200);
      return (res.body as { refreshToken: string }).refreshToken;
    };

    expect(await lastActive()).toBeNull();
    const session = await signIn(clocked);
    expect(await lastActive()).toBe('2026-12-02T09:00:00.000Z');

    clock.advance(30 * MINUTE_MS);
    const second = await refresh(session.refreshToken);
    expect(await lastActive()).toBe('2026-12-02T09:00:00.000Z');

    clock.advance(31 * MINUTE_MS);
    await refresh(second);
    expect(await lastActive()).toBe('2026-12-02T10:01:00.000Z');
  });
});

describe('workspace resolution', () => {
  it('app_resolve_workspace returns the sandbox flag and expiry', async () => {
    const { rows } = await db
      .forOrg(TEST_ORG_ID)
      .query<{ is_sandbox: boolean; expires_at: Date | null }>(
        `select is_sandbox, expires_at from app_resolve_workspace('test-org')`,
      );
    expect(rows).toEqual([{ is_sandbox: false, expires_at: null }]);
  });

  it('an expired sandbox slug answers 404 to the lookup and to sign-in', async () => {
    await insertSandboxOrganization(getPlatformTestDb(), {
      slug: 'demo-expired',
      name: 'Old demo',
      expiresAt: new Date('2026-12-01T00:00:00.000Z'),
      maxUsers: 60,
    });
    const lookup = await request(app).get('/api/v1/workspaces/demo-expired');
    expect([lookup.status, lookup.body.code]).toEqual([404, 'WORKSPACE_NOT_FOUND']);
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ workspace: 'demo-expired', email: 'a@b.test', password: DEFAULT_PASSWORD });
    expect([login.status, login.body.code]).toEqual([404, 'WORKSPACE_NOT_FOUND']);
  });
});
