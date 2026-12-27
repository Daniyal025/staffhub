import request from 'supertest';
import type { Express } from 'express';
import { FixedClock } from '../src/lib/clock';
import { createOperator } from '../src/platform/operator/create-operator';
import { signOperatorToken } from '../src/platform/operator/operator-auth';
import { buildTestApp } from './helpers/app';
import { PASSING_TURNSTILE_TOKEN } from './helpers/bot-check';
import { createOrg, getOwnerTestDb, getPlatformTestDb, truncateAll } from './helpers/db';
import { testEnv } from './helpers/env';
import { TEST_NOW } from './helpers/mailer';

const REPORTS = '/api/v1/abuse-reports';
const OPERATOR = '/api/v1/operator';

const platform = getPlatformTestDb();
const ownerDb = getOwnerTestDb();

let clock: FixedClock;
let app: Express;
let operatorId: string;

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(TEST_NOW);
  ({ app } = buildTestApp({ clock }));
  operatorId = (await createOperator(platform, 'ops@staffhub.test', 'StaffHub')).id;
});

const report = (body: Record<string, unknown> = {}): request.Test =>
  request(app)
    .post(REPORTS)
    .send({
      workspace: 'test-org',
      reporterEmail: 'witness@example.com',
      category: 'spam',
      details: 'This workspace sends unsolicited mail.',
      turnstileToken: PASSING_TURNSTILE_TOKEN,
      ...body,
    });

const asOperator = (): Record<string, string> => ({
  Authorization: `Bearer ${signOperatorToken(testEnv, operatorId, clock.now())}`,
});

interface ReportRow {
  id: string;
  org_id: string | null;
  workspace_slug: string | null;
  reporter_email: string | null;
  category: string;
  status: string;
}

async function rows(): Promise<ReportRow[]> {
  const result = await ownerDb.query<ReportRow>(
    `select id, org_id, workspace_slug, reporter_email::text as reporter_email, category, status
       from abuse_reports order by created_at, id`,
  );
  return result.rows;
}

describe('abuse reports', () => {
  it('a report about an existing workspace is stored with its org_id', async () => {
    const org = await createOrg({ slug: 'acme' });

    const res = await report({ workspace: ' ACME ' });

    expect(res.status).toBe(202);
    expect(res.body).toEqual({ received: true });
    expect(await rows()).toEqual([
      expect.objectContaining({
        org_id: org.id,
        workspace_slug: 'ACME',
        reporter_email: 'witness@example.com',
        category: 'spam',
        status: 'open',
      }),
    ]);
  });

  it('a report naming an unknown workspace gets the same 202 body and a null org_id', async () => {
    const res = await report({ workspace: 'no-such-place' });
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ received: true });

    clock.advance(1000);
    const anonymous = await report({ workspace: undefined, reporterEmail: undefined });
    expect(anonymous.status).toBe(202);

    expect(await rows()).toEqual([
      expect.objectContaining({ org_id: null, workspace_slug: 'no-such-place' }),
      expect.objectContaining({ org_id: null, workspace_slug: null, reporter_email: null }),
    ]);
  });

  it('a failed bot check is 403 and stores nothing', async () => {
    const res = await report({ turnstileToken: 'nope' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('BOT_CHECK_FAILED');
    expect(await rows()).toEqual([]);
  });

  it('details of 2001 characters and an unknown category are 400 VALIDATION_FAILED', async () => {
    for (const body of [
      { details: 'x'.repeat(2001) },
      { details: '   ' },
      { category: 'rudeness' },
      { reporterEmail: 'not-an-email' },
      { workspace: 'w'.repeat(65) },
    ]) {
      const res = await report(body);
      expect([body, res.status, res.body.code]).toEqual([body, 400, 'VALIDATION_FAILED']);
    }
    // Every attempt counts against the IP limit, so the last one runs on a fresh app.
    ({ app } = buildTestApp({ clock }));
    expect((await report({ details: 'x'.repeat(2000) })).status).toBe(202);
  });

  it('the sixth report from one IP in an hour is 429', async () => {
    for (let n = 1; n <= 5; n += 1) expect((await report()).status).toBe(202);
    const res = await report();
    expect(res.status).toBe(429);
    expect(res.body.code).toBe('RATE_LIMITED');
    expect(await rows()).toHaveLength(5);
  });

  it('the operator lists open reports, resolves one, and a second resolve is 409', async () => {
    await report({ category: 'phishing' });
    clock.advance(1000);
    await report({ category: 'harassment' });
    const [first] = await rows();

    const list = await request(app).get(`${OPERATOR}/abuse-reports?status=open`).set(asOperator());
    expect(list.status).toBe(200);
    expect(list.body.total).toBe(2);
    expect((list.body.items as { category: string }[]).map((item) => item.category)).toEqual([
      'harassment',
      'phishing',
    ]);
    expect(list.body.items[1]).toMatchObject({
      id: first!.id,
      workspaceSlug: 'test-org',
      reporterEmail: 'witness@example.com',
      status: 'open',
    });
    const before = await request(app).get(`${OPERATOR}/overview`).set(asOperator());
    expect(before.body.abuseReports).toEqual({ open: 2 });

    const resolve = () =>
      request(app)
        .post(`${OPERATOR}/abuse-reports/${first!.id}/resolve`)
        .set(asOperator())
        .send({ status: 'dismissed', note: 'Not abuse' });
    const resolved = await resolve();
    expect(resolved.status).toBe(200);
    expect(resolved.body).toMatchObject({
      id: first!.id,
      status: 'dismissed',
      resolutionNote: 'Not abuse',
      resolvedBy: operatorId,
    });
    const again = await resolve();
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('WORKSPACE_STATE_CONFLICT');

    const after = await request(app).get(`${OPERATOR}/overview`).set(asOperator());
    expect(after.body.abuseReports).toEqual({ open: 1 });
    const openOnly = await request(app).get(`${OPERATOR}/abuse-reports`).set(asOperator());
    expect(openOnly.body.total).toBe(2);
    const audit = await ownerDb.query<{ action: string; operator_id: string; details: unknown }>(
      'select action, operator_id, details, target_id from platform_audit_log',
    );
    expect(audit.rows).toEqual([
      {
        action: 'abuse_report.resolved',
        operator_id: operatorId,
        details: { status: 'dismissed' },
        target_id: first!.id,
      },
    ]);

    expect(
      (
        await request(app)
          .post(`${OPERATOR}/abuse-reports/${crypto.randomUUID()}/resolve`)
          .set(asOperator())
          .send({ status: 'resolved' })
      ).status,
    ).toBe(404);
    expect((await request(app).get(`${OPERATOR}/abuse-reports`)).status).toBe(401);
  });

  it('a purged workspace leaves its reports with org_id null', async () => {
    const org = await createOrg({ slug: 'doomed' });
    await report({ workspace: 'doomed' });

    await platform.query('delete from organizations where id = $1', [org.id]);

    expect(await rows()).toEqual([
      expect.objectContaining({ org_id: null, workspace_slug: 'doomed' }),
    ]);
  });
});
