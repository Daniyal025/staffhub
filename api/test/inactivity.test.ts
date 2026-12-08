import request from 'supertest';
import type { Express } from 'express';
import { FixedClock } from '../src/lib/clock';
import { createLogger } from '../src/lib/logger';
import { orgPrefix } from '../src/lib/storage';
import type { UserRow } from '../src/modules/users/users.types';
import { createJobRunner } from '../src/platform/lifecycle/job-runner';
import { createLifecycleJobs } from '../src/platform/lifecycle/jobs';
import {
  insertOrganization,
  insertSandboxOrganization,
} from '../src/platform/organizations.repository';
import { buildTestApp } from './helpers/app';
import {
  getOwnerTestDb,
  getPlatformTestDb,
  getTestDb,
  TEST_ORG_ID,
  truncateAll,
} from './helpers/db';
import { testEnv } from './helpers/env';
import { createUser, DEFAULT_PASSWORD } from './helpers/factories';
import { createTestStorage } from './helpers/storage';

const NOW = '2026-12-08T12:00:00.000Z';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const db = getTestDb();
const ownerDb = getOwnerTestDb();
const platform = getPlatformTestDb();
const storage = createTestStorage();
const logger = createLogger(testEnv);

let clock: FixedClock;
let app: Express;
let owner: UserRow;

const ago = (days: number): Date => new Date(clock.now().getTime() - days * DAY);

function pass(): Promise<Record<string, number>> {
  return createJobRunner({
    clock,
    logger,
    intervalMs: HOUR,
    jobs: createLifecycleJobs({ platform, storage, logger, env: testEnv }),
  }).runOnce();
}

async function setTimes(
  orgId: string,
  times: { createdAt?: Date; lastActiveAt?: Date | null },
): Promise<void> {
  if (times.createdAt) {
    await ownerDb.query('update organizations set created_at = $2 where id = $1', [
      orgId,
      times.createdAt,
    ]);
  }
  if (times.lastActiveAt !== undefined) {
    await ownerDb.query('update organizations set last_active_at = $2 where id = $1', [
      orgId,
      times.lastActiveAt,
    ]);
  }
}

async function warnedAt(orgId: string): Promise<Date | null | undefined> {
  const { rows } = await ownerDb.query<{ inactivity_warned_at: Date | null }>(
    'select inactivity_warned_at from organizations where id = $1',
    [orgId],
  );
  return rows[0]?.inactivity_warned_at;
}

async function warnings(): Promise<
  { org_id: string; to_address: string; subject: string; body: string; expires_at: Date }[]
> {
  const { rows } = await ownerDb.query<{
    org_id: string;
    to_address: string;
    subject: string;
    body: string;
    expires_at: Date;
  }>(
    `select org_id, to_address, subject, body, expires_at from email_outbox
      where kind = 'inactivity_warning' and status = 'pending' order by created_at`,
  );
  return rows;
}

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(NOW);
  ({ app } = buildTestApp({ clock }));
  owner = (await createUser(db, { role: 'owner', email: 'olive@staffhub.test' })).user;
});

describe('inactive workspaces', () => {
  it('warns the owner once at 180 days', async () => {
    await setTimes(TEST_ORG_ID, { createdAt: ago(400), lastActiveAt: ago(180) });

    const report = await pass();

    expect(report['warn-inactive-workspaces']).toBe(1);
    const deletionDate = new Date(Date.parse(NOW) + 30 * DAY);
    const mail = await warnings();
    expect(mail).toEqual([
      {
        org_id: TEST_ORG_ID,
        to_address: owner.email,
        subject: 'Your StaffHub workspace will be deleted in 30 days',
        body: expect.stringContaining('test-org'),
        expires_at: deletionDate,
      },
    ]);
    expect(mail[0]?.body).toContain('2027-01-07');
    expect(mail[0]?.body).toContain('http://localhost:5173/w/test-org');
    expect(await warnedAt(TEST_ORG_ID)).toEqual(new Date(NOW));

    expect((await pass())['warn-inactive-workspaces']).toBe(0);
    expect(await warnings()).toHaveLength(1);
  });

  it('does not warn at 179 days, a sandbox, a suspended workspace or a pending workspace', async () => {
    await setTimes(TEST_ORG_ID, { createdAt: ago(400), lastActiveAt: ago(179) });
    const sandbox = await insertSandboxOrganization(platform, {
      slug: 'demo-idle',
      name: 'Demo',
      expiresAt: new Date(Date.parse(NOW) + DAY),
      maxUsers: 60,
    });
    const suspended = await insertOrganization(platform, {
      slug: 'paused-org',
      name: 'Paused',
      status: 'suspended',
    });
    const pending = await insertOrganization(platform, {
      slug: 'leaving-org',
      name: 'Leaving',
      status: 'pending_deletion',
    });
    for (const id of [sandbox.id, suspended.id, pending.id]) {
      await setTimes(id, { createdAt: ago(400) });
    }

    expect((await pass())['warn-inactive-workspaces']).toBe(0);
    expect(await warnings()).toEqual([]);
  });

  it('uses created_at when the workspace never had a sign-in', async () => {
    await setTimes(TEST_ORG_ID, { createdAt: ago(180), lastActiveAt: null });
    expect((await pass())['warn-inactive-workspaces']).toBe(1);

    const fresh = await insertOrganization(platform, { slug: 'fresh-org', name: 'Fresh' });
    await setTimes(fresh.id, { createdAt: ago(179), lastActiveAt: null });
    expect((await pass())['warn-inactive-workspaces']).toBe(0);
  });

  it('deletes 30 days after the warning', async () => {
    await setTimes(TEST_ORG_ID, { createdAt: ago(400), lastActiveAt: ago(180) });
    await storage.put(`${orgPrefix(TEST_ORG_ID)}logo/l.png`, Buffer.from('logo'), 'image/png');
    await pass();

    clock.advance(30 * DAY - HOUR);
    expect((await pass())['purge-inactive-workspaces']).toBe(0);
    clock.advance(HOUR);
    expect((await pass())['purge-inactive-workspaces']).toBe(1);

    expect(await warnedAt(TEST_ORG_ID)).toBeUndefined();
    expect(await storage.usage(orgPrefix(TEST_ORG_ID))).toBe(0);
    const audit = await ownerDb.query<{ details: unknown }>(
      `select details from platform_audit_log where action = 'workspace.purged'`,
    );
    expect(audit.rows).toEqual([{ details: { slug: 'test-org', reason: 'inactive' } }]);
  });

  it('a sign-in on day 29 cancels the deletion, and the workspace is warned again after another 180 days', async () => {
    await setTimes(TEST_ORG_ID, { createdAt: ago(400), lastActiveAt: ago(180) });
    await pass();

    clock.advance(29 * DAY);
    await request(app)
      .post('/api/v1/auth/login')
      .send({ workspace: 'test-org', email: owner.email, password: DEFAULT_PASSWORD })
      .expect(200);

    clock.advance(2 * DAY);
    const report = await pass();
    expect(report['purge-inactive-workspaces']).toBe(0);
    expect(await warnedAt(TEST_ORG_ID)).toBeNull();

    clock.advance(180 * DAY);
    expect((await pass())['warn-inactive-workspaces']).toBe(1);
    expect(await warnedAt(TEST_ORG_ID)).toEqual(clock.now());
  });
});
