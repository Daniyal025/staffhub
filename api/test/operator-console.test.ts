import request from 'supertest';
import type { Express } from 'express';
import { FixedClock } from '../src/lib/clock';
import type { OrgStatus } from '../src/lib/organization-types';
import { orgPrefix, type FileStorage } from '../src/lib/storage';
import { createLogger } from '../src/lib/logger';
import { createLifecycleJobs } from '../src/platform/lifecycle/jobs';
import { createOperator } from '../src/platform/operator/create-operator';
import { signOperatorToken } from '../src/platform/operator/operator-auth';
import { insertSandboxOrganization } from '../src/platform/organizations.repository';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import {
  createOrg,
  getOwnerTestDb,
  getPlatformTestDb,
  getTestDb,
  TEST_ORG_ID,
  truncateAll,
} from './helpers/db';
import { testEnv } from './helpers/env';
import { createUser, DEFAULT_PASSWORD } from './helpers/factories';
import { TEST_NOW } from './helpers/mailer';
import { createTestStorage } from './helpers/storage';

const BASE = '/api/v1/operator';
const HOUR_MS = 3_600_000;

const platform = getPlatformTestDb();
const ownerDb = getOwnerTestDb();

let clock: FixedClock;
let app: Express;
let storage: FileStorage;
let operatorId: string;

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(TEST_NOW);
  storage = createTestStorage();
  ({ app } = buildTestApp({ clock, storage }));
  operatorId = (await createOperator(platform, 'ops@staffhub.test', 'StaffHub')).id;
});

const auth = (): Record<string, string> => ({
  Authorization: `Bearer ${signOperatorToken(testEnv, operatorId, clock.now())}`,
});
const get = (path: string): request.Test => request(app).get(`${BASE}${path}`).set(auth());
const post = (path: string, body: object = {}): request.Test =>
  request(app).post(`${BASE}${path}`).set(auth()).send(body);

async function workspace(slug: string, status: OrgStatus = 'active'): Promise<string> {
  const org = await createOrg({ slug, name: `${slug} Ltd` });
  if (status !== 'active') {
    await ownerDb.query(
      `update organizations
          set status = $2,
              deletion_requested_at = case when $2 = 'pending_deletion' then $3::timestamptz end
        where id = $1`,
      [org.id, status, clock.now()],
    );
  }
  return org.id;
}

const sandbox = (slug: string, expiresAt: Date) =>
  insertSandboxOrganization(platform, { slug, name: slug, expiresAt, maxUsers: 60 });

async function mail(status: string, at: Date): Promise<void> {
  await ownerDb.query(
    `insert into email_outbox (org_id, kind, to_address, subject, body, status, created_at,
                               send_after, sent_at)
     values (null, 'workspace_list', 'a@b.test', 's', 'b', $1, $2, $2,
             case when $1 = 'sent' then $2::timestamptz end)`,
    [status, at],
  );
}

describe('operator console', () => {
  it("overview counts workspaces by status, live sandboxes against the cap, and today's sent and queued mail", async () => {
    // TEST_ORG is the first active workspace.
    await workspace('alpha');
    await workspace('beta', 'pending_verification');
    await workspace('gamma', 'suspended');
    await workspace('delta', 'suspended');
    await workspace('epsilon', 'pending_deletion');
    await sandbox('demo-live-1', new Date(clock.now().getTime() + HOUR_MS));
    await sandbox('demo-live-2', new Date(clock.now().getTime() + HOUR_MS));
    await sandbox('demo-gone', new Date(clock.now().getTime() - HOUR_MS));
    const now = clock.now().getTime();
    await mail('sent', new Date(now - HOUR_MS)); // today, 08:00 UTC
    await mail('sent', new Date(now - 8 * HOUR_MS)); // today, 01:00 UTC
    await mail('sent', new Date(now - 10 * HOUR_MS)); // yesterday, 23:00 UTC
    await mail('pending', new Date(now));
    await mail('failed', new Date(now));

    const res = await get('/overview');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      workspaces: { active: 2, pendingVerification: 1, suspended: 2, pendingDeletion: 1 },
      sandboxes: { live: 2, cap: testEnv.SANDBOX_MAX_LIVE },
      mail: { sentToday: 2, globalCap: testEnv.MAIL_DAILY_CAP_GLOBAL, queued: 1 },
      abuseReports: { open: 0 },
    });
  });

  it('the list filters by status and q, hides sandboxes by default, and pages', async () => {
    await workspace('alpha');
    clock.advance(1000);
    await workspace('alpine', 'suspended');
    clock.advance(1000);
    await workspace('bravo');
    await sandbox('demo-one', new Date(clock.now().getTime() + HOUR_MS));
    await ownerDb.query(`update organizations set created_at = $2 where slug = $1`, [
      'alpha',
      new Date('2026-12-01T00:00:00Z'),
    ]);
    await ownerDb.query(`update organizations set created_at = $2 where slug = $1`, [
      'alpine',
      new Date('2026-12-01T00:00:01Z'),
    ]);
    await ownerDb.query(`update organizations set created_at = $2 where slug = $1`, [
      'bravo',
      new Date('2026-12-01T00:00:02Z'),
    ]);
    await ownerDb.query(`update organizations set created_at = $1 where id = $2`, [
      new Date('2026-11-01T00:00:00Z'),
      TEST_ORG_ID,
    ]);

    const slugs = (res: request.Response): string[] =>
      (res.body.items as { slug: string }[]).map((item) => item.slug);

    const all = await get('/workspaces');
    expect(all.status).toBe(200);
    expect(slugs(all)).toEqual(['bravo', 'alpine', 'alpha', 'test-org']);
    expect(all.body).toMatchObject({ page: 1, pageSize: 20, total: 4 });

    expect(slugs(await get('/workspaces?status=suspended'))).toEqual(['alpine']);
    expect(slugs(await get('/workspaces?q=ALP'))).toEqual(['alpine', 'alpha']);
    expect(slugs(await get('/workspaces?q=bravo%20ltd'))).toEqual(['bravo']);
    expect(slugs(await get('/workspaces?includeSandboxes=true'))).toContain('demo-one');

    const second = await get('/workspaces?page=2&pageSize=2');
    expect(slugs(second)).toEqual(['alpha', 'test-org']);
    expect(second.body).toMatchObject({ page: 2, pageSize: 2, total: 4 });

    expect((await get('/workspaces?status=closed')).status).toBe(400);
  });

  it('the list and detail carry no personal data', async () => {
    const id = await workspace('alpha');
    await createUser(getTestDb(), {
      role: 'owner',
      orgId: id,
      email: 'secret.owner@alpha.test',
      fullName: 'Quentin Private',
    });
    await createUser(getTestDb(), { orgId: id, email: 'second@alpha.test' });

    const list = await get('/workspaces?q=alpha');
    const detail = await get(`/workspaces/${id}`);

    expect(list.body.items[0]).toMatchObject({ slug: 'alpha', userCount: 2, maxUsers: 50 });
    expect(detail.body).toMatchObject({ id, slug: 'alpha', userCount: 2 });
    for (const body of [list.body, detail.body]) {
      const text = JSON.stringify(body);
      expect(text).not.toContain('secret.owner@alpha.test');
      expect(text).not.toContain('Quentin Private');
      expect(text).not.toMatch(/"(email|fullName|ownerEmail)"/);
    }
  });

  it('the detail reports storage used', async () => {
    const id = await workspace('alpha');
    await storage.put(`${orgPrefix(id)}documents/a.bin`, Buffer.alloc(100), 'application/pdf');

    const res = await get(`/workspaces/${id}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ storageUsedBytes: 100, storageQuotaBytes: 524_288_000 });
    expect((await get(`/workspaces/${crypto.randomUUID()}`)).status).toBe(404);
    expect((await get(`/workspaces/${crypto.randomUUID()}`)).body.code).toBe('NOT_FOUND');
  });

  it('suspend then reactivate', async () => {
    const { user } = await createUser(getTestDb(), { email: 'eve@staffhub.test' });
    const me = () => request(app).get('/api/v1/auth/me').set(bearerFor(user, clock.now()));
    const login = () =>
      request(app)
        .post('/api/v1/auth/login')
        .send({ workspace: 'test-org', email: 'eve@staffhub.test', password: DEFAULT_PASSWORD });
    expect((await me()).status).toBe(200);

    const suspended = await post(`/workspaces/${TEST_ORG_ID}/suspend`, { reason: 'Spam reports' });
    expect(suspended.status).toBe(200);
    expect(suspended.body).toMatchObject({ id: TEST_ORG_ID, status: 'suspended' });
    for (const res of [await me(), await login()]) {
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('WORKSPACE_SUSPENDED');
    }
    const again = await post(`/workspaces/${TEST_ORG_ID}/suspend`, { reason: 'Again' });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('WORKSPACE_STATE_CONFLICT');

    clock.advance(60_000);
    const reactivated = await post(`/workspaces/${TEST_ORG_ID}/reactivate`);
    expect(reactivated.status).toBe(200);
    expect(reactivated.body).toMatchObject({ status: 'active' });
    expect((await me()).status).toBe(200);
    expect((await post(`/workspaces/${TEST_ORG_ID}/reactivate`)).status).toBe(409);

    const log = await get('/audit-log');
    expect(log.status).toBe(200);
    expect(log.body.total).toBe(2);
    expect(log.body.items).toEqual([
      expect.objectContaining({
        operatorId,
        action: 'workspace.reactivated',
        targetType: 'organization',
        targetId: TEST_ORG_ID,
        details: { slug: 'test-org' },
      }),
      expect.objectContaining({
        operatorId,
        action: 'workspace.suspended',
        targetId: TEST_ORG_ID,
        details: { slug: 'test-org', reason: 'Spam reports' },
      }),
    ]);
  });

  it('a warned workspace that is suspended and later reactivated is not purged for inactivity', async () => {
    const DAY_MS = 24 * HOUR_MS;
    const id = await workspace('quiet');
    const warnedAt = new Date(clock.now().getTime() - 60 * DAY_MS);
    await ownerDb.query(
      `update organizations set last_active_at = $2, inactivity_warned_at = $3 where id = $1`,
      [id, new Date(warnedAt.getTime() - 200 * DAY_MS), warnedAt],
    );
    await ownerDb.query(`update organizations set status = 'suspended' where id = $1`, [id]);

    await post(`/workspaces/${id}/reactivate`).expect(200);

    const { rows } = await ownerDb.query<{ warned: Date | null; active: Date | null }>(
      'select inactivity_warned_at as warned, last_active_at as active from organizations where id = $1',
      [id],
    );
    expect(rows).toEqual([{ warned: null, active: clock.now() }]);
    const jobs = createLifecycleJobs({
      platform,
      storage,
      logger: createLogger(testEnv),
      env: testEnv,
    });
    for (const job of jobs) await job.run(clock.now());
    const left = await ownerDb.query('select status from organizations where id = $1', [id]);
    expect(left.rows).toEqual([{ status: 'active' }]);
  });

  it('suspend needs a reason of 1 to 500 characters', async () => {
    expect((await post(`/workspaces/${TEST_ORG_ID}/suspend`, {})).status).toBe(400);
    expect((await post(`/workspaces/${TEST_ORG_ID}/suspend`, { reason: ' ' })).status).toBe(400);
    const long = await post(`/workspaces/${TEST_ORG_ID}/suspend`, { reason: 'x'.repeat(501) });
    expect(long.status).toBe(400);
  });

  it('suspend of a pending_deletion workspace is 409', async () => {
    const id = await workspace('leaving', 'pending_deletion');
    const res = await post(`/workspaces/${id}/suspend`, { reason: 'Abuse' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('WORKSPACE_STATE_CONFLICT');
    expect((await post(`/workspaces/${crypto.randomUUID()}/suspend`, { reason: 'x' })).status).toBe(
      404,
    );
  });

  it('every console route is 401 without an operator token', async () => {
    const { user } = await createUser(getTestDb(), { role: 'owner' });
    const id = TEST_ORG_ID;
    const routes: [method: 'get' | 'post', path: string][] = [
      ['get', '/overview'],
      ['get', '/workspaces'],
      ['get', `/workspaces/${id}`],
      ['post', `/workspaces/${id}/suspend`],
      ['post', `/workspaces/${id}/reactivate`],
      ['get', '/audit-log'],
    ];
    for (const [method, path] of routes) {
      const bare = await request(app)[method](`${BASE}${path}`).send({ reason: 'x' });
      expect([path, bare.status]).toEqual([path, 401]);
      const call = request(app)[method](`${BASE}${path}`);
      const workspaceToken = await call.set(bearerFor(user)).send({ reason: 'x' });
      expect([path, workspaceToken.status]).toEqual([path, 401]);
    }
  });
});
