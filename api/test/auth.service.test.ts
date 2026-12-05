import { FixedClock } from '../src/lib/clock';
import { createAuthService, type AuthService } from '../src/modules/auth/auth.service';
import { setUserActive } from '../src/modules/users/users.repository';
import { getOwnerTestDb, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { testEnv } from './helpers/env';
import { createTestStorage } from './helpers/storage';
import { createUser, DEFAULT_PASSWORD } from './helpers/factories';

const db = getTestDb();
const owner = getOwnerTestDb();
let clock: FixedClock;
let auth: AuthService;

const creds = { workspace: 'test-org', email: 'admin@staffhub.test', password: DEFAULT_PASSWORD };

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock('2026-12-02T09:00:00.000Z');
  auth = createAuthService({ db, clock, env: testEnv, storage: createTestStorage() });
});

describe('login', () => {
  it('logs in with a trimmed, differently-cased email', async () => {
    await createUser(db, { email: 'admin@staffhub.test' });
    const result = await auth.login({
      workspace: 'test-org',
      email: '  Admin@StaffHub.test ',
      password: DEFAULT_PASSWORD,
    });
    expect(result.user.email).toBe('admin@staffhub.test');
    expect(result.tokens.accessTokenExpiresAt).toBe('2026-12-02T09:15:00.000Z');
    expect(result.tokens.refreshTokenExpiresAt).toBe('2026-12-09T09:00:00.000Z');
  });

  it('gives the same error for unknown email and wrong password', async () => {
    await createUser(db, { email: 'a@staffhub.test' });
    await expect(
      auth.login({ workspace: 'test-org', email: 'zz@staffhub.test', password: 'x'.repeat(10) }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401 });
    await expect(
      auth.login({ workspace: 'test-org', email: 'a@staffhub.test', password: 'x'.repeat(10) }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401 });
  });

  it('rejects inactive users', async () => {
    await createUser(db, { email: creds.email, isActive: false });
    await expect(auth.login(creds)).rejects.toMatchObject({
      code: 'ACCOUNT_DISABLED',
      status: 403,
    });
  });

  it('stores only a hash of the refresh token', async () => {
    await createUser(db, { email: creds.email });
    const result = await auth.login(creds);
    const { rows } = await owner.query<{ token_hash: string }>(
      `select token_hash from refresh_tokens`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.token_hash).not.toBe(result.tokens.refreshToken);
    expect(rows[0]!.token_hash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('refresh', () => {
  beforeEach(async () => {
    await createUser(db, { email: creds.email });
  });

  it('rotates the refresh token on every use', async () => {
    const first = await auth.login(creds);
    const second = await auth.refresh(first.tokens.refreshToken);
    expect(second.tokens.refreshToken).not.toBe(first.tokens.refreshToken);
    await expect(auth.refresh(second.tokens.refreshToken)).resolves.toBeDefined();
  });

  it('rejects an unknown token with REFRESH_INVALID', async () => {
    await expect(auth.refresh('not-a-real-token')).rejects.toMatchObject({
      code: 'REFRESH_INVALID',
      status: 401,
    });
  });

  it('answers REFRESH_RACE within 30s of rotation and keeps the family alive', async () => {
    const first = await auth.login(creds);
    const second = await auth.refresh(first.tokens.refreshToken);
    clock.advance(10_000);
    await expect(auth.refresh(first.tokens.refreshToken)).rejects.toMatchObject({
      code: 'REFRESH_RACE',
    });
    await expect(auth.refresh(second.tokens.refreshToken)).resolves.toBeDefined();
  });

  it('revokes the whole family when a rotated token is reused after 30s', async () => {
    const first = await auth.login(creds);
    const second = await auth.refresh(first.tokens.refreshToken);
    clock.advance(31_000);
    await expect(auth.refresh(first.tokens.refreshToken)).rejects.toMatchObject({
      code: 'REFRESH_REUSED',
    });
    await expect(auth.refresh(second.tokens.refreshToken)).rejects.toMatchObject({
      code: 'REFRESH_INVALID',
    });
    const { rows } = await owner.query(`select action from audit_log`);
    expect(rows).toEqual([{ action: 'auth.refresh_reuse' }]);
  });

  it('expires refresh tokens after 7 days', async () => {
    const session = await auth.login(creds);
    clock.advance(7 * 24 * 3600 * 1000);
    await expect(auth.refresh(session.tokens.refreshToken)).rejects.toMatchObject({
      code: 'REFRESH_EXPIRED',
    });
  });

  it('refuses to refresh once the user is deactivated, and revokes the family', async () => {
    const session = await auth.login(creds);
    await setUserActive(db.forOrg(TEST_ORG_ID), session.user.id, false);
    await expect(auth.refresh(session.tokens.refreshToken)).rejects.toMatchObject({
      code: 'ACCOUNT_DISABLED',
      status: 401,
    });
    const { rows } = await owner.query(`select revoked_reason from refresh_tokens`);
    expect(rows).toEqual([{ revoked_reason: 'deactivated' }]);
  });
});

describe('logout', () => {
  beforeEach(async () => {
    await createUser(db, { email: creds.email });
  });

  it('is idempotent and ends the session', async () => {
    const session = await auth.login(creds);
    await auth.logout(session.tokens.refreshToken);
    await auth.logout(session.tokens.refreshToken);
    await auth.logout(undefined);
    await auth.logout('unknown-token');
    await expect(auth.refresh(session.tokens.refreshToken)).rejects.toMatchObject({
      code: 'REFRESH_INVALID',
    });
  });

  it('logoutAll ends every session for that user only', async () => {
    const other = await createUser(db, { email: 'other@staffhub.test' });
    const a = await auth.login(creds);
    const b = await auth.login(creds);
    const c = await auth.login({
      workspace: 'test-org',
      email: 'other@staffhub.test',
      password: other.password,
    });
    await auth.logoutAll(TEST_ORG_ID, a.user.id);
    await expect(auth.refresh(a.tokens.refreshToken)).rejects.toMatchObject({
      code: 'REFRESH_INVALID',
    });
    await expect(auth.refresh(b.tokens.refreshToken)).rejects.toMatchObject({
      code: 'REFRESH_INVALID',
    });
    await expect(auth.refresh(c.tokens.refreshToken)).resolves.toBeDefined();
  });
});

describe('changePassword', () => {
  it('revokes other sessions and returns a working one', async () => {
    const { user } = await createUser(db, { email: creds.email });
    const a = await auth.login(creds);
    const b = await auth.changePassword(
      TEST_ORG_ID,
      user.id,
      DEFAULT_PASSWORD,
      'New-Password-456!',
    );
    await expect(auth.refresh(a.tokens.refreshToken)).rejects.toMatchObject({
      code: 'REFRESH_INVALID',
    });
    await expect(auth.refresh(b.tokens.refreshToken)).resolves.toBeDefined();
    await expect(
      auth.login({ workspace: 'test-org', email: creds.email, password: 'New-Password-456!' }),
    ).resolves.toBeDefined();
    await expect(auth.login(creds)).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('rejects a wrong current password', async () => {
    const { user } = await createUser(db, { email: creds.email });
    await expect(
      auth.changePassword(TEST_ORG_ID, user.id, 'Wrong-Password-1', 'New-Password-456!'),
    ).rejects.toMatchObject({ code: 'PASSWORD_INCORRECT', status: 400 });
  });

  it('refuses to change a demo-protected account', async () => {
    const { user } = await createUser(db, { email: creds.email, isDemoProtected: true });
    await expect(
      auth.changePassword(TEST_ORG_ID, user.id, DEFAULT_PASSWORD, 'New-Password-456!'),
    ).rejects.toMatchObject({ code: 'DEMO_PROTECTED', status: 403 });
  });
});
