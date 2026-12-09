import jwt from 'jsonwebtoken';
import request from 'supertest';
import { FixedClock } from '../src/lib/clock';
import { buildTestApp } from './helpers/app';
import { createOrg, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { testEnv } from './helpers/env';
import { createUser, DEFAULT_PASSWORD } from './helpers/factories';
import { deliverQueuedMail, lastTo } from './helpers/mailer';
import { findUserById } from '../src/modules/users/users.repository';

const db = getTestDb();
const creds = {
  workspace: 'test-org',
  email: 'employee@staffhub.test',
  password: DEFAULT_PASSWORD,
};
const { app } = buildTestApp();
// supertest's cookie jar drops a cookie whose Expires is past the real date, so the tests that rely
// on it run on a clock set to now: the refresh cookie then outlives the test, whatever the date.
const { app: liveApp } = buildTestApp({ clock: new FixedClock(new Date().toISOString()) });

beforeEach(async () => {
  await truncateAll();
  await createUser(db, { email: creds.email });
});

function setCookieHeader(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown;
  const list = Array.isArray(raw) ? (raw as string[]) : [];
  return list.find((c) => c.startsWith('staffhub_rt=')) ?? '';
}

describe('POST /api/v1/auth/login', () => {
  it('web login sets an httpOnly cookie and omits refreshToken from the body', async () => {
    const res = await request(app).post('/api/v1/auth/login').send(creds).expect(200);
    expect(res.body).toMatchObject({
      user: { email: creds.email, role: 'employee' },
      accessToken: expect.any(String),
      accessTokenExpiresAt: expect.any(String),
    });
    expect(res.body.refreshToken).toBeUndefined();
    const cookie = setCookieHeader(res);
    expect(cookie).toMatch(/^staffhub_rt=[0-9a-f-]{36}\.[A-Za-z0-9_-]{43};/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
    expect(cookie).toMatch(/SameSite=Lax/);
  });

  it('mobile login returns the refresh token in the body and sets no cookie', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Client-Type', 'mobile')
      .send(creds)
      .expect(200);
    expect(res.body.refreshToken).toEqual(expect.any(String));
    expect(res.body.refreshTokenExpiresAt).toEqual(expect.any(String));
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('accepts an email with surrounding spaces and different case', async () => {
    await request(app)
      .post('/api/v1/auth/login')
      .send({
        workspace: 'test-org',
        email: '  Employee@StaffHub.TEST ',
        password: DEFAULT_PASSWORD,
      })
      .expect(200);
  });

  it('rejects a malformed email with VALIDATION_FAILED', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ workspace: 'test-org', email: 'nope', password: 'x' })
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(res.body.errors[0].path).toBe('email');
  });

  it('login with an unknown workspace answers 404 WORKSPACE_NOT_FOUND', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ ...creds, workspace: 'nowhere' })
      .expect(404);
    expect(res.body.code).toBe('WORKSPACE_NOT_FOUND');
  });

  it('login with a suspended workspace answers 403 WORKSPACE_SUSPENDED', async () => {
    await createOrg({ slug: 'paused-org', status: 'suspended' });
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ ...creds, workspace: 'paused-org' })
      .expect(403);
    expect(res.body.code).toBe('WORKSPACE_SUSPENDED');
  });

  it('login with a pending_verification workspace answers 404 WORKSPACE_NOT_FOUND', async () => {
    await createOrg({ slug: 'limbo-org', status: 'pending_verification' });
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ ...creds, workspace: 'limbo-org' })
      .expect(404);
    expect(res.body.code).toBe('WORKSPACE_NOT_FOUND');
  });

  it('login to a pending_deletion workspace without an account there answers 401 INVALID_CREDENTIALS', async () => {
    // Its owner may still sign in to cancel, so the workspace is found; a stranger learns nothing.
    await createOrg({ slug: 'limbo-org', status: 'pending_deletion' });
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ ...creds, workspace: 'limbo-org' })
      .expect(401);
    expect(res.body.code).toBe('INVALID_CREDENTIALS');
  });

  it("login with workspace 'TEST-ORG' succeeds", async () => {
    await request(app)
      .post('/api/v1/auth/login')
      .send({ ...creds, workspace: 'TEST-ORG' })
      .expect(200);
  });

  it("login with workspace 'ab' answers 400 VALIDATION_FAILED", async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ ...creds, workspace: 'ab' })
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(res.body.errors[0].path).toBe('workspace');
  });

  it('the access token carries the org claim', async () => {
    const res = await request(app).post('/api/v1/auth/login').send(creds).expect(200);
    const claims = jwt.decode(res.body.accessToken as string) as { org: string };
    expect(claims.org).toBe(TEST_ORG_ID);
  });

  it('the refresh token starts with the org id', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Client-Type', 'mobile')
      .send(creds)
      .expect(200);
    expect(res.body.refreshToken).toMatch(
      /^00000000-0000-4000-8000-000000000001\.[A-Za-z0-9_-]{43}$/,
    );
  });

  it('returns 401 INVALID_CREDENTIALS for a wrong password', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ ...creds, password: 'Wrong-Password-9' })
      .expect(401);
    expect(res.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('rate-limits repeated logins for one email', async () => {
    const limited = buildTestApp({ env: { ...testEnv, LOGIN_RATE_LIMIT_PER_MINUTE: 3 } }).app;
    const bad = { ...creds, password: 'Wrong-Password-9' };
    for (let i = 0; i < 3; i++) await request(limited).post('/api/v1/auth/login').send(bad);
    const res = await request(limited).post('/api/v1/auth/login').send(bad).expect(429);
    expect(res.body.code).toBe('RATE_LIMITED');
    await request(limited)
      .post('/api/v1/auth/login')
      .send({
        workspace: 'test-org',
        email: 'someone-else@staffhub.test',
        password: 'Wrong-Password-9',
      })
      .expect(401);
  });
});

describe('one email in two workspaces', () => {
  const email = 'alice@x.test';
  const P1 = 'Test-Org-Pass-1!';
  const P2 = 'Other-Org-Pass-2!';
  const resetLink = /\/reset-password\?token=(([0-9a-f-]{36})\.[A-Za-z0-9_-]{43})/;

  it('the same email in two workspaces signs in to each separately', async () => {
    const other = await createOrg({ slug: 'other-org' });
    await createUser(db, { email, password: P1 });
    const { user: otherAlice } = await createUser(db, { email, password: P2, orgId: other.id });

    const wrong = await request(app)
      .post('/api/v1/auth/login')
      .send({ workspace: 'other-org', email, password: P1 })
      .expect(401);
    expect(wrong.body.code).toBe('INVALID_CREDENTIALS');

    const right = await request(app)
      .post('/api/v1/auth/login')
      .send({ workspace: 'other-org', email, password: P2 })
      .expect(200);
    const claims = jwt.decode(right.body.accessToken as string) as { org: string; sub: string };
    expect(claims).toMatchObject({ org: other.id, sub: otherAlice.id });

    await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ workspace: 'test-org', email })
      .expect(202);
    const match = resetLink.exec(lastTo(await deliverQueuedMail(), email)?.text ?? '');
    expect(match?.[2]).toBe(TEST_ORG_ID);
    const token = match?.[1];
    await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token, newPassword: 'Reset-Pass-3!' })
      .expect(204);

    const otherAfter = await findUserById(db.forOrg(other.id), otherAlice.id);
    expect(otherAfter?.passwordHash).toBe(otherAlice.passwordHash);
    await request(app)
      .post('/api/v1/auth/login')
      .send({ workspace: 'other-org', email, password: P2 })
      .expect(200);
    await request(app)
      .post('/api/v1/auth/login')
      .send({ workspace: 'test-org', email, password: 'Reset-Pass-3!' })
      .expect(200);
  });
});

describe('rate limits', () => {
  const bad = (email: string) => ({
    workspace: 'test-org',
    email,
    password: 'Wrong-Password-9',
  });

  it('limits one IP trying many different emails (password spraying)', async () => {
    const limited = buildTestApp({ env: { ...testEnv, LOGIN_IP_RATE_LIMIT_PER_MINUTE: 3 } }).app;
    for (let i = 0; i < 3; i++) {
      await request(limited)
        .post('/api/v1/auth/login')
        .send(bad(`spray-${i}@staffhub.test`));
    }
    const res = await request(limited)
      .post('/api/v1/auth/login')
      .send(bad('spray-x@staffhub.test'))
      .expect(429);
    expect(res.body.code).toBe('RATE_LIMITED');
  });

  it('shares one per-email bucket across spellings of a workspace, but not across workspaces', async () => {
    const limited = buildTestApp({ env: { ...testEnv, LOGIN_RATE_LIMIT_PER_MINUTE: 2 } }).app;
    const attempt = (workspace: string) =>
      request(limited)
        .post('/api/v1/auth/login')
        .send({ ...bad(creds.email), workspace });
    await attempt('TEST-ORG').expect(401);
    await attempt(' test-org ').expect(401);
    await attempt('test-org').expect(429);
    await attempt('other-org').expect(404);
  });

  it("exhausting one workspace's bucket for an email leaves the same email in another workspace its full allowance", async () => {
    const email = 'alice@x.test';
    const other = await createOrg({ slug: 'other-org' });
    await createUser(db, { email });
    await createUser(db, { email, orgId: other.id });
    const limited = buildTestApp({ env: { ...testEnv, LOGIN_RATE_LIMIT_PER_MINUTE: 2 } }).app;
    const attempt = (workspace: string, password = 'Wrong-Password-9') =>
      request(limited).post('/api/v1/auth/login').send({ workspace, email, password });

    await attempt('test-org').expect(401);
    await attempt('test-org').expect(401);
    await attempt('test-org').expect(429);

    // other-org keeps both of its attempts: a right password signs in, a wrong one is judged on its merits.
    const signedIn = await attempt('other-org', DEFAULT_PASSWORD).expect(200);
    expect(jwt.decode(signedIn.body.accessToken as string)).toMatchObject({ org: other.id });
    await attempt('other-org').expect(401);
    await attempt('test-org').expect(429);
  });

  it('limits one email attacked from many IPs behind a trusted proxy', async () => {
    const limited = buildTestApp({
      env: { ...testEnv, LOGIN_RATE_LIMIT_PER_MINUTE: 3, TRUST_PROXY_HOPS: 1 },
    }).app;
    for (let i = 0; i < 3; i++) {
      await request(limited)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', `203.0.113.${i + 1}`)
        .send(bad(creds.email));
    }
    const res = await request(limited)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.99')
      .send(bad(creds.email))
      .expect(429);
    expect(res.body.code).toBe('RATE_LIMITED');
  });

  it('limits change-password guesses per user', async () => {
    const limited = buildTestApp({ env: { ...testEnv, LOGIN_RATE_LIMIT_PER_MINUTE: 3 } }).app;
    const login = await request(limited).post('/api/v1/auth/login').send(creds).expect(200);
    const auth = { Authorization: `Bearer ${login.body.accessToken}` };
    const guess = { currentPassword: 'Guess-Password-1', newPassword: 'New-Password-456!' };
    for (let i = 0; i < 3; i++) {
      await request(limited).post('/api/v1/auth/change-password').set(auth).send(guess).expect(400);
    }
    const res = await request(limited)
      .post('/api/v1/auth/change-password')
      .set(auth)
      .send(guess)
      .expect(429);
    expect(res.body.code).toBe('RATE_LIMITED');
  });
});

describe('POST /api/v1/auth/refresh', () => {
  it('web refresh uses the cookie and rotates it', async () => {
    const agent = request.agent(liveApp);
    const login = await agent.post('/api/v1/auth/login').send(creds).expect(200);
    const res = await agent.post('/api/v1/auth/refresh').expect(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.refreshToken).toBeUndefined();
    expect(setCookieHeader(res)).not.toBe('');
    expect(setCookieHeader(res)).not.toBe(setCookieHeader(login));
  });

  it('mobile refresh uses the body token', async () => {
    const login = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Client-Type', 'mobile')
      .send(creds)
      .expect(200);
    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Client-Type', 'mobile')
      .send({ refreshToken: login.body.refreshToken })
      .expect(200);
    expect(res.body.refreshToken).not.toBe(login.body.refreshToken);
  });

  async function mobileLogin(): Promise<string> {
    const login = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Client-Type', 'mobile')
      .send(creds)
      .expect(200);
    return login.body.refreshToken as string;
  }

  const refreshWith = (refreshToken: string): request.Test =>
    request(app).post('/api/v1/auth/refresh').set('X-Client-Type', 'mobile').send({ refreshToken });

  it('a refresh token whose org prefix is changed is REFRESH_INVALID and does not revoke the real family', async () => {
    const real = await mobileLogin();
    const other = await createOrg({ slug: 'other-org' });
    const forged = `${other.id}.${real.split('.')[1]}`;
    const bad = await refreshWith(forged).expect(401);
    expect(bad.body.code).toBe('REFRESH_INVALID');
    await refreshWith(real).expect(200);
  });

  it('a token with a non-RFC uuid prefix is REFRESH_INVALID, not a 500', async () => {
    const secretPart = (await mobileLogin()).split('.')[1];
    for (const prefix of [
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      '00000000-0000-0000-0000-000000000002',
    ]) {
      const res = await refreshWith(`${prefix}.${secretPart}`).expect(401);
      expect(res.body.code).toBe('REFRESH_INVALID');
    }
  });

  it('a legacy token without an org prefix is REFRESH_INVALID', async () => {
    const real = await mobileLogin();
    const res = await refreshWith(real.split('.')[1]!).expect(401);
    expect(res.body.code).toBe('REFRESH_INVALID');
  });

  it('401 REFRESH_INVALID with no cookie and no body', async () => {
    const res = await request(app).post('/api/v1/auth/refresh').expect(401);
    expect(res.body.code).toBe('REFRESH_INVALID');
  });
});

describe('logout and session endpoints', () => {
  it('logout clears the cookie and a later refresh fails', async () => {
    const agent = request.agent(liveApp);
    await agent.post('/api/v1/auth/login').send(creds).expect(200);
    const res = await agent.post('/api/v1/auth/logout').expect(204);
    expect(setCookieHeader(res)).toMatch(/Expires=Thu, 01 Jan 1970/);
    const after = await agent.post('/api/v1/auth/refresh').expect(401);
    expect(after.body.code).toBe('REFRESH_INVALID');
  });

  it('logout with a non-RFC uuid prefix answers 204 and clears the cookie', async () => {
    const res = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', `staffhub_rt=aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.${'a'.repeat(43)}`)
      .expect(204);
    expect(setCookieHeader(res)).toMatch(/Expires=Thu, 01 Jan 1970/);
  });

  it('logout clears the cookie even when the body is malformed', async () => {
    const res = await request(app)
      .post('/api/v1/auth/logout')
      .send({ refreshToken: '' })
      .expect(204);
    expect(setCookieHeader(res)).toMatch(/Expires=Thu, 01 Jan 1970/);
  });

  it('GET /me returns the current user', async () => {
    const login = await request(app).post('/api/v1/auth/login').send(creds).expect(200);
    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${login.body.accessToken}`)
      .expect(200);
    expect(res.body.user).toMatchObject({ email: creds.email });
    expect(res.body.user.passwordHash).toBeUndefined();
  });

  it('GET /me requires authentication', async () => {
    const res = await request(app).get('/api/v1/auth/me').expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('logout-all ends every web session for the user', async () => {
    const a = request.agent(liveApp);
    const b = request.agent(liveApp);
    const login = await a.post('/api/v1/auth/login').send(creds).expect(200);
    await b.post('/api/v1/auth/login').send(creds).expect(200);
    await request(liveApp)
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${login.body.accessToken}`)
      .expect(204);
    await b.post('/api/v1/auth/refresh').expect(401);
  });

  it('change-password returns a new session and rejects short passwords', async () => {
    const login = await request(app).post('/api/v1/auth/login').send(creds).expect(200);
    const auth = { Authorization: `Bearer ${login.body.accessToken}` };
    const short = await request(app)
      .post('/api/v1/auth/change-password')
      .set(auth)
      .send({ currentPassword: DEFAULT_PASSWORD, newPassword: 'short' })
      .expect(400);
    expect(short.body.errors[0].path).toBe('newPassword');
    const res = await request(app)
      .post('/api/v1/auth/change-password')
      .set(auth)
      .send({ currentPassword: DEFAULT_PASSWORD, newPassword: 'New-Password-456!' })
      .expect(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(setCookieHeader(res)).not.toBe('');
  });
});
