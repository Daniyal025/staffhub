import { Router } from 'express';
import request from 'supertest';
import { FixedClock } from '../src/lib/clock';
import { createRequireAuth, requireRole } from '../src/middleware/auth';
import { createAuthService } from '../src/modules/auth/auth.service';
import { setUserActive } from '../src/modules/users/users.repository';
import { buildTestApp } from './helpers/app';
import { getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { testEnv } from './helpers/env';
import { createTestStorage } from './helpers/storage';
import { createUser } from './helpers/factories';
import type { Role } from '../src/lib/tokens';

const db = getTestDb();
const clock = new FixedClock('2026-12-02T09:00:00.000Z');
const deps = { db, clock, env: testEnv };
const auth = createAuthService({ ...deps, storage: createTestStorage() });
const requireAuth = createRequireAuth(deps);

const extraRouter = Router();
extraRouter.get('/whoami', requireAuth, (req, res) => {
  res.json(req.auth);
});
extraRouter.get('/admin-only', requireAuth, requireRole('admin'), (_req, res) => {
  res.json({ ok: true });
});

const { app } = buildTestApp({ extraRouter, clock });

async function login(role: Role = 'employee'): Promise<{ accessToken: string; userId: string }> {
  const { user, password } = await createUser(db, { role });
  const result = await auth.login({ workspace: 'test-org', email: user.email, password });
  return { accessToken: result.tokens.accessToken, userId: user.id };
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

beforeEach(async () => {
  await truncateAll();
});

describe('requireAuth', () => {
  it('401 UNAUTHENTICATED without a bearer token', async () => {
    const res = await request(app).get('/api/v1/whoami').expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('401 UNAUTHENTICATED for a non-bearer scheme', async () => {
    const res = await request(app)
      .get('/api/v1/whoami')
      .set('Authorization', 'Basic abc')
      .expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('exposes the caller on req.auth', async () => {
    const { accessToken, userId } = await login();
    const res = await request(app).get('/api/v1/whoami').set(bearer(accessToken)).expect(200);
    expect(res.body).toEqual({ orgId: TEST_ORG_ID, userId, role: 'employee', departmentId: null });
  });

  it('requireAuth puts orgId on req.auth', async () => {
    const { accessToken } = await login();
    const res = await request(app).get('/api/v1/whoami').set(bearer(accessToken)).expect(200);
    expect(res.body.orgId).toBe(TEST_ORG_ID);
  });

  it('401 TOKEN_INVALID for a tampered token, never 500', async () => {
    const { accessToken } = await login();
    const tampered = accessToken.slice(0, -2) + (accessToken.endsWith('A') ? 'BB' : 'AA');
    const res = await request(app).get('/api/v1/whoami').set(bearer(tampered)).expect(401);
    expect(res.body.code).toBe('TOKEN_INVALID');
    expect(res.headers['content-type']).toMatch(/problem\+json/);
  });

  it('401 TOKEN_EXPIRED after the access token lifetime', async () => {
    const { accessToken } = await login();
    clock.advance(901_000);
    try {
      const res = await request(app).get('/api/v1/whoami').set(bearer(accessToken)).expect(401);
      expect(res.body.code).toBe('TOKEN_EXPIRED');
    } finally {
      clock.advance(-901_000);
    }
  });

  it('401 ACCOUNT_DISABLED once the user is deactivated, even with a live token', async () => {
    const { accessToken, userId } = await login();
    await setUserActive(db, userId, false);
    const res = await request(app).get('/api/v1/whoami').set(bearer(accessToken)).expect(401);
    expect(res.body.code).toBe('ACCOUNT_DISABLED');
  });
});

describe('requireRole', () => {
  it('403 FORBIDDEN for an employee on an admin route', async () => {
    const { accessToken } = await login('employee');
    const res = await request(app).get('/api/v1/admin-only').set(bearer(accessToken)).expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('200 for an admin', async () => {
    const { accessToken } = await login('admin');
    await request(app).get('/api/v1/admin-only').set(bearer(accessToken)).expect(200);
  });

  it('uses the current database role, not the role in the token', async () => {
    const { accessToken, userId } = await login('admin');
    await db.query(`update users set role = 'employee' where id = $1`, [userId]);
    await request(app).get('/api/v1/admin-only').set(bearer(accessToken)).expect(403);
  });
});
