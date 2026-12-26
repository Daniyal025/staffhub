import request from 'supertest';
import { FixedClock } from '../src/lib/clock';
import { otpauthUri } from '../src/lib/totp';
import { warnInactiveWorkspaces } from '../src/platform/lifecycle/inactivity';
import { createPasswordTokenService } from '../src/modules/password-tokens/password-tokens.service';
import { loadEnv } from '../src/config/env';
import { samplePdf } from '../src/platform/demo-data/documents';
import { buildTestApp } from './helpers/app';
import {
  getOwnerTestDb,
  getPlatformTestDb,
  getTestDb,
  TEST_ORG_ID,
  truncateAll,
} from './helpers/db';
import { testEnv } from './helpers/env';
import { createUser } from './helpers/factories';

const env = { ...testEnv, PRODUCT_NAME: 'Rosterly' };
const clock = new FixedClock('2026-12-02T09:00:00.000Z');

describe('the product name', () => {
  it('mail uses the configured product name and never the internal one', async () => {
    await truncateAll();
    const db = getTestDb();
    const platform = getPlatformTestDb();
    const { user } = await createUser(db, { role: 'owner', email: 'olive@example.test' });
    const tokens = createPasswordTokenService({ db, clock, env });
    await db.forOrg(TEST_ORG_ID).withTransaction(async (tx) => {
      for (const purpose of ['invite', 'verify_email', 'reset'] as const) {
        await tokens.issue(tx, TEST_ORG_ID, user, purpose);
      }
    });
    const { app } = buildTestApp({ clock, env });
    await request(app).post('/api/v1/workspaces/find').send({ email: user.email }).expect(202);
    await getOwnerTestDb().query(
      `update organizations set created_at = $2, last_active_at = $2 where id = $1`,
      [TEST_ORG_ID, new Date('2026-01-01T00:00:00Z')],
    );
    await warnInactiveWorkspaces({ platform, env }, clock.now(), 5);

    const { rows } = await platform.query<{ kind: string; subject: string; body: string }>(
      'select kind, subject, body from email_outbox order by kind',
    );
    expect(rows.map((row) => row.kind)).toEqual([
      'inactivity_warning',
      'invite',
      'reset',
      'verify_email',
      'workspace_list',
    ]);
    for (const row of rows) {
      expect(row.subject + row.body).toContain('Rosterly');
      expect(row.subject + row.body).not.toContain('StaffHub');
    }
  });

  it('the authenticator entry is issued by the product name', () => {
    const uri = new URL(otpauthUri('ABC', 'ops@example.com', 'Rota & Co'));
    expect(uri.searchParams.get('issuer')).toBe('Rota & Co');
    expect(uri.pathname).toContain('Rota%20%26%20Co:ops%40example.com');
  });

  it('demo documents do not name the product', () => {
    expect(samplePdf('Handbook').toString('latin1')).not.toContain('StaffHub');
  });

  it('defaults to StaffHub and refuses an empty name', () => {
    expect(testEnv.PRODUCT_NAME).toBe('StaffHub');
    const source = {
      DATABASE_URL: testEnv.DATABASE_URL,
      PLATFORM_DATABASE_URL: testEnv.PLATFORM_DATABASE_URL,
      JWT_ACCESS_SECRET: testEnv.JWT_ACCESS_SECRET,
      FILES_SIGNING_SECRET: testEnv.FILES_SIGNING_SECRET,
    };
    expect(() => loadEnv({ ...source, PRODUCT_NAME: ' ' })).toThrow('PRODUCT_NAME');
  });
});
