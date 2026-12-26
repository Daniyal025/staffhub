import jwt from 'jsonwebtoken';
import request from 'supertest';
import type { Express } from 'express';
import { FixedClock } from '../src/lib/clock';
import { totpAt, TOTP_STEP_SECONDS } from '../src/lib/totp';
import { createOperator } from '../src/platform/operator/create-operator';
import { signOperatorToken } from '../src/platform/operator/operator-auth';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getOwnerTestDb, getPlatformTestDb, getTestDb, truncateAll } from './helpers/db';
import { testEnv } from './helpers/env';
import { createUser } from './helpers/factories';
import { TEST_NOW } from './helpers/mailer';

const LOGIN = '/api/v1/operator/auth/login';
const ME = '/api/v1/operator/auth/me';
const EMAIL = 'ops@staffhub.test';

const platform = getPlatformTestDb();
const ownerDb = getOwnerTestDb();

let clock: FixedClock;
let app: Express;
let operator: Awaited<ReturnType<typeof createOperator>>;

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(TEST_NOW);
  ({ app } = buildTestApp({ clock }));
  operator = await createOperator(platform, EMAIL, 'StaffHub');
});

const currentCode = (): string =>
  totpAt(operator.secret, Math.floor(clock.now().getTime() / 1000 / TOTP_STEP_SECONDS));

const login = (
  body: Partial<{ email: string; password: string; totp: string }> = {},
): request.Test =>
  request(app)
    .post(LOGIN)
    .send({ email: EMAIL, password: operator.password, totp: currentCode(), ...body });

async function auditActions(): Promise<{ action: string; operator_id: string | null }[]> {
  const { rows } = await ownerDb.query<{ action: string; operator_id: string | null }>(
    'select action, operator_id from platform_audit_log order by action',
  );
  return rows;
}

const withoutRequestId = (body: Record<string, unknown>): Record<string, unknown> => {
  const { requestId: _requestId, ...rest } = body;
  return rest;
};

describe('operator sign-in', () => {
  it('createOperator then sign in with a current code', async () => {
    expect(operator.password).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(operator.uri).toContain(`secret=${operator.secret}`);

    const res = await login();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ accessToken: expect.any(String), expiresIn: 1800 });
    const claims = jwt.verify(res.body.accessToken, testEnv.OPERATOR_JWT_SECRET!, {
      algorithms: ['HS256'],
      audience: 'staffhub-operator',
      clockTimestamp: Math.floor(clock.now().getTime() / 1000),
    }) as jwt.JwtPayload;
    expect(claims).toMatchObject({ sub: operator.id, typ: 'operator' });
    expect(claims.exp! - claims.iat!).toBe(1800);

    expect(await auditActions()).toEqual([{ action: 'operator.login', operator_id: operator.id }]);
    const me = await request(app).get(ME).set('Authorization', `Bearer ${res.body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body).toEqual({ id: operator.id, email: EMAIL });
  });

  it('wrong password, wrong code, unknown email and inactive operator are all 401 INVALID_CREDENTIALS', async () => {
    const wrongCode = currentCode() === '000000' ? '111111' : '000000';
    const failures = [
      await login({ password: 'not-the-password' }),
      await login({ totp: wrongCode }),
      await login({ email: 'nobody@staffhub.test' }),
    ];
    await platform.query('update platform_operators set is_active = false where id = $1', [
      operator.id,
    ]);
    failures.push(await login());

    for (const res of failures) expect(res.status).toBe(401);
    const bodies = failures.map((res) => withoutRequestId(res.body as Record<string, unknown>));
    expect(bodies[0]).toMatchObject({ code: 'INVALID_CREDENTIALS' });
    for (const body of bodies) expect(body).toEqual(bodies[0]);

    // The unknown email leaves no trace; the operator's own failures are recorded.
    expect(await auditActions()).toEqual([
      { action: 'operator.login_failed', operator_id: operator.id },
      { action: 'operator.login_failed', operator_id: operator.id },
      { action: 'operator.login_failed', operator_id: operator.id },
    ]);
  });

  it('a code used once cannot be used again', async () => {
    const code = currentCode();
    expect((await login({ totp: code })).status).toBe(200);
    expect((await login({ totp: code })).status).toBe(401);

    // In the next step the old code is still inside the window, but already used.
    clock.advance(TOTP_STEP_SECONDS * 1000);
    expect((await login({ totp: code })).status).toBe(401);
    expect((await login()).status).toBe(200);
  });

  it('two sign-ins racing with one code: exactly one succeeds', async () => {
    const code = currentCode();
    const results = await Promise.all([login({ totp: code }), login({ totp: code })]);
    expect(results.map((res) => res.status).sort()).toEqual([200, 401]);
  });

  it('a workspace access token is 401 on an operator route, and an operator token is 401 on GET /api/v1/auth/me', async () => {
    const { user } = await createUser(getTestDb(), { role: 'owner' });
    const workspace = await request(app).get(ME).set(bearerFor(user));
    expect(workspace.status).toBe(401);
    expect(workspace.body.code).toBe('UNAUTHENTICATED');

    const token = signOperatorToken(testEnv, operator.id, clock.now());
    const res = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);

    expect((await request(app).get(ME)).status).toBe(401);
  });

  it('an operator token stops working once the operator is deactivated or it expires', async () => {
    const token = signOperatorToken(testEnv, operator.id, clock.now());
    const me = () => request(app).get(ME).set('Authorization', `Bearer ${token}`);
    expect((await me()).status).toBe(200);

    clock.advance(1801 * 1000);
    expect((await me()).status).toBe(401);

    clock.advance(-1801 * 1000);
    await platform.query('update platform_operators set is_active = false where id = $1', [
      operator.id,
    ]);
    const res = await me();
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('the sixth sign-in from one IP in 15 minutes is 429 RATE_LIMITED', async () => {
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const res = await login({ email: `guess-${attempt}@staffhub.test` });
      expect(res.status).toBe(401);
    }
    const res = await login();
    expect(res.status).toBe(429);
    expect(res.body.code).toBe('RATE_LIMITED');
  });

  it('createOperator refuses a duplicate email', async () => {
    await expect(createOperator(platform, 'OPS@staffhub.test', 'StaffHub')).rejects.toThrow(
      'An operator with this email already exists',
    );
  });
});
