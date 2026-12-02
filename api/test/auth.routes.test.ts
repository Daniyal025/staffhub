import request from 'supertest';
import { buildTestApp } from './helpers/app';
import { getTestDb, truncateAll } from './helpers/db';
import { testEnv } from './helpers/env';
import { createUser, DEFAULT_PASSWORD } from './helpers/factories';

const db = getTestDb();
const creds = { email: 'employee@staffhub.test', password: DEFAULT_PASSWORD };
const { app } = buildTestApp();

beforeEach(async () => {
  await truncateAll(db);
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
    expect(cookie).toMatch(/^staffhub_rt=[A-Za-z0-9_-]{43};/);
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
      .send({ email: '  Employee@StaffHub.TEST ', password: DEFAULT_PASSWORD })
      .expect(200);
  });

  it('rejects a malformed email with VALIDATION_FAILED', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'nope', password: 'x' })
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(res.body.errors[0].path).toBe('email');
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
      .send({ email: 'someone-else@staffhub.test', password: 'Wrong-Password-9' })
      .expect(401);
  });
});

describe('rate limits', () => {
  const bad = (email: string) => ({ email, password: 'Wrong-Password-9' });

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
    const agent = request.agent(app);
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

  it('401 REFRESH_INVALID with no cookie and no body', async () => {
    const res = await request(app).post('/api/v1/auth/refresh').expect(401);
    expect(res.body.code).toBe('REFRESH_INVALID');
  });
});

describe('logout and session endpoints', () => {
  it('logout clears the cookie and a later refresh fails', async () => {
    const agent = request.agent(app);
    await agent.post('/api/v1/auth/login').send(creds).expect(200);
    const res = await agent.post('/api/v1/auth/logout').expect(204);
    expect(setCookieHeader(res)).toMatch(/Expires=Thu, 01 Jan 1970/);
    const after = await agent.post('/api/v1/auth/refresh').expect(401);
    expect(after.body.code).toBe('REFRESH_INVALID');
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
    const a = request.agent(app);
    const b = request.agent(app);
    const login = await a.post('/api/v1/auth/login').send(creds).expect(200);
    await b.post('/api/v1/auth/login').send(creds).expect(200);
    await request(app)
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
