import { FixedClock } from '../src/lib/clock';
import { createAuthService, type AuthService } from '../src/modules/auth/auth.service';
import { getOwnerTestDb, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { testEnv } from './helpers/env';
import { createTestStorage } from './helpers/storage';
import { createUser, DEFAULT_PASSWORD } from './helpers/factories';

const db = getTestDb();
const owner = getOwnerTestDb();
const creds = { workspace: 'test-org', email: 'race@staffhub.test', password: DEFAULT_PASSWORD };
let auth: AuthService;
let userId: string;

const ITERATIONS = 8;

/** Starts fn after i ms so successive iterations land at different points of the refresh. */
const after = <T>(ms: number, fn: () => Promise<T>): Promise<T> =>
  new Promise((resolve) => setTimeout(resolve, ms)).then(fn);

async function activeTokens(): Promise<number> {
  const { rows } = await owner.query<{ n: string }>(
    `select count(*) as n from refresh_tokens where user_id = $1 and revoked_at is null`,
    [userId],
  );
  return Number(rows[0]!.n);
}

beforeEach(async () => {
  await truncateAll();
  auth = createAuthService({
    db,
    clock: new FixedClock('2026-12-02T09:00:00.000Z'),
    env: testEnv,
    storage: createTestStorage(),
  });
  ({
    user: { id: userId },
  } = await createUser(db, { email: creds.email }));
});

describe('concurrent refresh', () => {
  it('lets exactly one of several simultaneous refreshes win; the rest get REFRESH_RACE', async () => {
    for (let round = 0; round < 5; round++) {
      const session = await auth.login(creds);
      const results = await Promise.allSettled(
        Array.from({ length: 8 }, () => auth.refresh(session.tokens.refreshToken)),
      );
      const won = results.filter((r) => r.status === 'fulfilled');
      const lost = results.filter((r) => r.status === 'rejected');
      expect(won).toHaveLength(1);
      for (const r of lost) expect(r.reason).toMatchObject({ code: 'REFRESH_RACE' });
      expect(await activeTokens()).toBe(1);
      await auth.logoutAll(TEST_ORG_ID, userId);
    }
    // Each iteration hashes a password twice; a busy machine needs more than Jest's 5 s default.
  }, 20_000);
});

describe('revocation racing an in-flight refresh', () => {
  it('logout leaves no active token even when a refresh runs at the same moment', async () => {
    for (let i = 0; i < ITERATIONS; i++) {
      const session = await auth.login(creds);
      await Promise.allSettled([
        auth.refresh(session.tokens.refreshToken),
        after(i, () => auth.logout(session.tokens.refreshToken)),
      ]);
      expect(await activeTokens()).toBe(0);
    }
  });

  it('logoutAll leaves no active token even when a refresh runs at the same moment', async () => {
    for (let i = 0; i < ITERATIONS; i++) {
      const session = await auth.login(creds);
      await Promise.allSettled([
        auth.refresh(session.tokens.refreshToken),
        after(i, () => auth.logoutAll(TEST_ORG_ID, userId)),
      ]);
      expect(await activeTokens()).toBe(0);
    }
  });

  it('changePassword leaves only its own new session active', async () => {
    let password = DEFAULT_PASSWORD;
    for (let i = 0; i < ITERATIONS; i++) {
      const session = await auth.login({ workspace: 'test-org', email: creds.email, password });
      const next = `New-Password-${i}-xyz`;
      // Password hashing takes tens of ms, so stagger the refresh across that window instead.
      const [changed] = await Promise.allSettled([
        auth.changePassword(TEST_ORG_ID, userId, password, next),
        after(i * 12, () => auth.refresh(session.tokens.refreshToken)),
      ]);
      password = next;
      expect(changed.status).toBe('fulfilled');
      expect(await activeTokens()).toBe(1);
      await auth.logoutAll(TEST_ORG_ID, userId);
    }
  });
});
