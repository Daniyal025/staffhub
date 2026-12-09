import request from 'supertest';
import type { Express } from 'express';
import { FixedClock } from '../src/lib/clock';
import { AppError } from '../src/lib/errors';
import { insertRequest } from '../src/modules/leave/leave.repository';
import { createLeaveService } from '../src/modules/leave/leave.service';
import { createTestStorage } from './helpers/storage';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const BASE = '/api/v1/leave';
const NOW = '2026-12-09T09:00:00.000Z'; // a Wednesday

const db = getTestDb();

let clock: FixedClock;
let app: Express;
let erin: UserRow;
let max: UserRow;
let cara: UserRow;
let admin: UserRow;
let annual: string;
let sick: string;
let unpaid: string;

async function insertType(
  name: string,
  defaultDays: number,
  tracksBalance = true,
): Promise<string> {
  const { rows } = await db.forOrg(TEST_ORG_ID).query<{ id: string }>(
    `insert into leave_types (name, default_days, tracks_balance, is_paid)
       values ($1, $2, $3, $3) returning id`,
    [name, defaultDays, tracksBalance],
  );
  return rows[0]!.id;
}

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(NOW);
  ({ app } = buildTestApp({ clock }));
  annual = await insertType('Annual', 10);
  sick = await insertType('Sick', 5);
  unpaid = await insertType('Unpaid', 0, false);
  await db
    .forOrg(TEST_ORG_ID)
    .query(`insert into public_holidays (date, name) values ('2026-12-25', 'Christmas Day')`);
  max = (await createUser(db, { email: 'max@staffhub.test', fullName: 'Max Manager' })).user;
  erin = (await createUser(db, { email: 'erin@staffhub.test', fullName: 'Erin Employee' })).user;
  cara = (await createUser(db, { email: 'cara@staffhub.test', fullName: 'Cara Colleague' })).user;
  admin = (
    await createUser(db, { role: 'admin', email: 'ada@staffhub.test', fullName: 'Ada Admin' })
  ).user;
  await db
    .forOrg(TEST_ORG_ID)
    .query('update users set manager_id = $1 where id = $2', [max.id, erin.id]);
});

const as = (user: UserRow) => bearerFor(user, clock.now());
const get = (url: string, user: UserRow = erin) => request(app).get(url).set(as(user));
const post = (url: string, body: object, user: UserRow = erin) =>
  request(app).post(url).set(as(user)).send(body);

interface RequestBody {
  id: string;
  status: string;
  workingDays: number;
  canCancel: boolean;
  canDecide: boolean;
  user: { id: string };
}

const submit = (body: Record<string, unknown>, user: UserRow = erin) =>
  post(`${BASE}/requests`, { leaveTypeId: annual, ...body }, user);

async function submitOk(body: Record<string, unknown>, user: UserRow = erin): Promise<RequestBody> {
  const res = await submit(body, user).expect(201);
  return res.body as RequestBody;
}

async function setStatus(id: string, status: string): Promise<void> {
  await db
    .forOrg(TEST_ORG_ID)
    .query(`update leave_requests set status = $2, decided_at = now() where id = $1`, [id, status]);
}

function errorPath(res: request.Response): string | undefined {
  return (res.body as { errors?: { path: string }[] }).errors?.[0]?.path;
}

async function notificationsFor(
  userId: string,
): Promise<{ type: string; title: string; body: string; link: string }[]> {
  const { rows } = await db
    .forOrg(TEST_ORG_ID)
    .query<{ type: string; title: string; body: string; link: string }>(
      'select type, title, body, link from notifications where user_id = $1 order by created_at',
      [userId],
    );
  return rows;
}

describe('submitting leave', () => {
  it('a request stores its working days and is pending', async () => {
    const res = await submit({
      startDate: '2026-12-21',
      endDate: '2026-12-28',
      reason: ' Trip ',
    }).expect(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      user: { id: erin.id, fullName: 'Erin Employee', jobTitle: '', avatarUrl: null },
      leaveType: { id: annual, name: 'Annual', colour: '#2563EB', isPaid: true },
      startDate: '2026-12-21',
      endDate: '2026-12-28',
      halfDay: false,
      workingDays: 5,
      reason: 'Trip',
      status: 'pending',
      decidedBy: null,
      decidedAt: null,
      decisionNote: '',
      createdAt: NOW,
      canDecide: false,
      canCancel: true,
    });
  });

  it('the working-days preview matches what a request stores', async () => {
    const preview = await get(
      `${BASE}/working-days?startDate=2026-12-21&endDate=2026-12-28`,
    ).expect(200);
    expect(preview.body).toEqual({ workingDays: 5 });
    const half = await get(
      `${BASE}/working-days?startDate=2026-12-22&endDate=2026-12-22&halfDay=true`,
    ).expect(200);
    expect(half.body).toEqual({ workingDays: 0.5 });
    const created = await submitOk({ startDate: '2026-12-21', endDate: '2026-12-28' });
    expect(created.workingDays).toBe((preview.body as { workingDays: number }).workingDays);
    const weekend = await get(
      `${BASE}/working-days?startDate=2026-12-12&endDate=2026-12-13`,
    ).expect(422);
    expect(errorPath(weekend)).toBe('endDate');
  });

  it('rejects bad ranges with 422 at the right path', async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ startDate: '2026-12-14', endDate: '2026-12-11' }, 'endDate'],
      [{ startDate: '2026-12-30', endDate: '2027-01-04' }, 'endDate'],
      [{ startDate: '2026-11-08', endDate: '2026-11-09' }, 'startDate'],
      [{ startDate: '2027-12-10', endDate: '2027-12-10' }, 'endDate'],
      [{ startDate: '2026-12-14', endDate: '2026-12-15', halfDay: true }, 'halfDay'],
      [{ startDate: '2026-12-12', endDate: '2026-12-12' }, 'endDate'],
      [{ startDate: '2026-12-25', endDate: '2026-12-25', halfDay: true }, 'endDate'],
    ];
    for (const [body, path] of cases) {
      const res = await submit(body);
      expect({ body, status: res.status, path: errorPath(res) }).toEqual({
        body,
        status: 422,
        path,
      });
    }
    // The edges themselves are allowed: 30 days back and 365 ahead.
    await submit({ startDate: '2026-11-09', endDate: '2026-11-09' }).expect(201);
    await submit({ startDate: '2027-12-09', endDate: '2027-12-09' }).expect(201);
  });

  it('an invalid calendar date answers 400', async () => {
    await submit({ startDate: '2026-02-30', endDate: '2026-03-02' }).expect(400);
    await get(`${BASE}/working-days?startDate=2026-02-30&endDate=2026-03-02`).expect(400);
  });

  it('an inactive or unknown type answers 422 at leaveTypeId', async () => {
    await db
      .forOrg(TEST_ORG_ID)
      .query('update leave_types set is_active = false where id = $1', [sick]);
    const inactive = await submit({
      leaveTypeId: sick,
      startDate: '2026-12-14',
      endDate: '2026-12-14',
    }).expect(422);
    expect(errorPath(inactive)).toBe('leaveTypeId');
    const unknown = await submit({
      leaveTypeId: '00000000-0000-4000-8000-00000000ffff',
      startDate: '2026-12-14',
      endDate: '2026-12-14',
    }).expect(422);
    expect(errorPath(unknown)).toBe('leaveTypeId');
  });

  it('an overlapping request answers 409 LEAVE_OVERLAP, and one after a cancellation succeeds', async () => {
    const first = await submitOk({ startDate: '2026-12-14', endDate: '2026-12-16' });
    const clash = await submit({
      leaveTypeId: sick,
      startDate: '2026-12-16',
      endDate: '2026-12-17',
    }).expect(409);
    expect(clash.body).toMatchObject({ code: 'LEAVE_OVERLAP' });
    await post(`${BASE}/requests/${first.id}/cancel`, {}).expect(200);
    await submit({ leaveTypeId: sick, startDate: '2026-12-16', endDate: '2026-12-17' }).expect(201);
  });

  it('two overlapping requests sent at once: one 201 and one 409, never 500', async () => {
    const [a, b] = await Promise.all([
      submit({ startDate: '2026-12-14', endDate: '2026-12-15' }),
      submit({ leaveTypeId: sick, startDate: '2026-12-15', endDate: '2026-12-16' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
  });

  it('a request beyond the balance answers 422 LEAVE_INSUFFICIENT_BALANCE, counting pending days', async () => {
    const eight = await submitOk({ startDate: '2026-12-14', endDate: '2026-12-23' });
    expect(eight.workingDays).toBe(8);
    const res = await submit({ startDate: '2026-12-28', endDate: '2026-12-30' }).expect(422);
    expect(res.body).toMatchObject({ code: 'LEAVE_INSUFFICIENT_BALANCE' });
    await submit({ startDate: '2026-12-28', endDate: '2026-12-29' }).expect(201);
  });

  it('two requests at once that together exceed the balance: one 201 and one 422', async () => {
    const [a, b] = await Promise.all([
      submit({ startDate: '2026-12-14', endDate: '2026-12-21' }),
      submit({ startDate: '2026-12-22', endDate: '2026-12-31' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 422]);
  });

  it('an untracked type is never refused for balance', async () => {
    const res = await submitOk({
      leaveTypeId: unpaid,
      startDate: '2026-12-10',
      endDate: '2026-12-31',
    });
    expect(res.workingDays).toBe(15);
  });
});

describe('balances', () => {
  it('balances show entitled, approved, pending and available for the year, with null available for an untracked type', async () => {
    const approved = await submitOk({ startDate: '2026-12-14', endDate: '2026-12-15' });
    await setStatus(approved.id, 'approved');
    await submitOk({ startDate: '2026-12-16', endDate: '2026-12-16', halfDay: true });
    await submitOk({ leaveTypeId: unpaid, startDate: '2026-12-17', endDate: '2026-12-18' });
    await db
      .forOrg(TEST_ORG_ID)
      .query(
        `insert into leave_entitlements (user_id, leave_type_id, year, days) values ($1, $2, 2026, 12)`,
        [erin.id, annual],
      );

    const res = await get(`${BASE}/balances`).expect(200);
    expect(res.body).toEqual({
      year: 2026,
      items: [
        {
          leaveType: {
            id: annual,
            name: 'Annual',
            colour: '#2563EB',
            isPaid: true,
            tracksBalance: true,
          },
          year: 2026,
          entitled: 12,
          approved: 2,
          pending: 0.5,
          available: 9.5,
        },
        {
          leaveType: {
            id: sick,
            name: 'Sick',
            colour: '#2563EB',
            isPaid: true,
            tracksBalance: true,
          },
          year: 2026,
          entitled: 5,
          approved: 0,
          pending: 0,
          available: 5,
        },
        {
          leaveType: {
            id: unpaid,
            name: 'Unpaid',
            colour: '#2563EB',
            isPaid: false,
            tracksBalance: false,
          },
          year: 2026,
          entitled: 0,
          approved: 0,
          pending: 2,
          available: null,
        },
      ],
    });
    const nextYear = await get(`${BASE}/balances?year=2027`).expect(200);
    expect(nextYear.body).toMatchObject({ year: 2027 });
    expect((nextYear.body as { items: { pending: number }[] }).items[0]).toMatchObject({
      pending: 0,
    });
  });
});

describe('reading and cancelling a request', () => {
  it('the requester, their manager and an admin can read a request; a colleague gets 404', async () => {
    const created = await submitOk({ startDate: '2026-12-14', endDate: '2026-12-14' });
    const url = `${BASE}/requests/${created.id}`;
    expect((await get(url, erin).expect(200)).body).toMatchObject({
      canCancel: true,
      canDecide: false,
    });
    expect((await get(url, max).expect(200)).body).toMatchObject({
      canCancel: false,
      canDecide: true,
    });
    expect((await get(url, admin).expect(200)).body).toMatchObject({ canDecide: true });
    const colleague = await get(url, cara).expect(404);
    expect(colleague.body).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('a request notifies the manager; with no active manager it notifies every active admin and the owner', async () => {
    const owner = (
      await createUser(db, { role: 'owner', email: 'olu@staffhub.test', fullName: 'Olu Owner' })
    ).user;
    await createUser(db, { role: 'admin', email: 'gone@staffhub.test', isActive: false });
    const created = await submitOk({ startDate: '2026-12-21', endDate: '2026-12-28' });
    expect(await notificationsFor(max.id)).toEqual([
      {
        type: 'leave.requested',
        title: 'Erin Employee requested Annual leave',
        body: '2026-12-21 to 2026-12-28 · 5 working days',
        link: `/leave/requests/${created.id}`,
      },
    ]);
    expect(await notificationsFor(admin.id)).toEqual([]);

    await db
      .forOrg(TEST_ORG_ID)
      .query('update users set is_active = false where id = $1', [max.id]);
    const second = await submitOk({ startDate: '2026-12-14', endDate: '2026-12-14' });
    const { rows } = await db
      .forOrg(TEST_ORG_ID)
      .query<{ user_id: string }>(
        `select user_id from notifications where link = $1 order by user_id`,
        [`/leave/requests/${second.id}`],
      );
    expect(rows.map((r) => r.user_id).sort()).toEqual([admin.id, owner.id].sort());

    // An admin's own request does not notify that admin.
    const adminsOwn = await submitOk({ startDate: '2026-12-14', endDate: '2026-12-14' }, admin);
    const { rows: forAdmin } = await db
      .forOrg(TEST_ORG_ID)
      .query<{ user_id: string }>(`select user_id from notifications where link = $1`, [
        `/leave/requests/${adminsOwn.id}`,
      ]);
    expect(forAdmin.map((r) => r.user_id)).toEqual([owner.id]);
  });

  it('an admin nobody else can decide for is approved at once, audited; with another admin it stays pending', async () => {
    // Ada is the only active admin and has no manager: nobody else could ever decide her leave.
    await db
      .forOrg(TEST_ORG_ID)
      .query(`update users set is_active = false where role in ('admin', 'owner') and id <> $1`, [
        admin.id,
      ]);
    const alone = await submitOk({ startDate: '2026-12-14', endDate: '2026-12-15' }, admin);
    expect(alone.status).toBe('approved');
    const { rows } = await db.forOrg(TEST_ORG_ID).query<{
      decided_by: string;
      decided_at: Date;
      decision_note: string;
    }>('select decided_by, decided_at, decision_note from leave_requests where id = $1', [alone.id]);
    expect(rows[0]).toEqual({
      decided_by: admin.id,
      decided_at: new Date(NOW),
      decision_note: 'Approved automatically: nobody else can decide this request',
    });
    const { rows: audit } = await db
      .forOrg(TEST_ORG_ID)
      .query<{ actor_id: string; action: string }>(
        'select actor_id, action from audit_log where entity_id = $1',
        [alone.id],
      );
    expect(audit).toEqual([{ actor_id: admin.id, action: 'leave_request.approved' }]);
    // Approved leave is not counted twice: 10 entitled, 2 approved, none pending.
    const balances = await get(`${BASE}/balances`, admin).expect(200);
    expect(
      (balances.body as { items: { leaveType: { id: string }; available: number }[] }).items.find(
        (b) => b.leaveType.id === annual,
      )?.available,
    ).toBe(8);

    // Once another admin exists, the request waits for them.
    await createUser(db, { role: 'admin', email: 'bea@staffhub.test' });
    const waiting = await submitOk({ startDate: '2026-12-16', endDate: '2026-12-16' }, admin);
    expect(waiting.status).toBe('pending');
  });

  it('cancel works while pending, and for approved leave that has not started; otherwise 409 LEAVE_INVALID_TRANSITION', async () => {
    const pending = await submitOk({ startDate: '2026-12-14', endDate: '2026-12-14' });
    const cancelled = await post(`${BASE}/requests/${pending.id}/cancel`, {}).expect(200);
    expect(cancelled.body).toMatchObject({ status: 'cancelled', canCancel: false });
    const again = await post(`${BASE}/requests/${pending.id}/cancel`, {}).expect(409);
    expect(again.body).toMatchObject({ code: 'LEAVE_INVALID_TRANSITION' });

    const future = await submitOk({ startDate: '2026-12-15', endDate: '2026-12-15' });
    await setStatus(future.id, 'approved');
    await post(`${BASE}/requests/${future.id}/cancel`, {}).expect(200);

    const started = await submitOk({ startDate: '2026-12-08', endDate: '2026-12-10' });
    await setStatus(started.id, 'approved');
    const late = await post(`${BASE}/requests/${started.id}/cancel`, {}).expect(409);
    expect(late.body).toMatchObject({ code: 'LEAVE_INVALID_TRANSITION' });

    const othersRequest = await submitOk({ startDate: '2026-12-21', endDate: '2026-12-21' }, cara);
    await post(`${BASE}/requests/${othersRequest.id}/cancel`, {}, erin).expect(404);
    await post(`${BASE}/requests/${othersRequest.id}/cancel`, {}, admin).expect(404);
  });

  it("the list shows only the caller's own requests, filtered by status and year", async () => {
    const a = await submitOk({ startDate: '2026-12-14', endDate: '2026-12-14' });
    const b = await submitOk({ startDate: '2026-12-21', endDate: '2026-12-21' });
    const c = await submitOk({ startDate: '2027-01-04', endDate: '2027-01-04' });
    await setStatus(b.id, 'approved');
    await submitOk({ startDate: '2026-12-14', endDate: '2026-12-14' }, cara);

    const all = await get(`${BASE}/requests`).expect(200);
    expect(all.body).toMatchObject({ total: 3, page: 1, pageSize: 20 });
    expect((all.body as { items: RequestBody[] }).items.map((r) => r.id)).toEqual([
      c.id,
      b.id,
      a.id,
    ]);
    const approved = await get(`${BASE}/requests?status=approved`).expect(200);
    expect((approved.body as { items: RequestBody[] }).items.map((r) => r.id)).toEqual([b.id]);
    const nextYear = await get(`${BASE}/requests?year=2027`).expect(200);
    expect((nextYear.body as { items: RequestBody[] }).items.map((r) => r.id)).toEqual([c.id]);
  });

  it('active leave types are listed for everyone', async () => {
    await db
      .forOrg(TEST_ORG_ID)
      .query('update leave_types set is_active = false where id = $1', [sick]);
    const res = await get(`${BASE}/types`).expect(200);
    expect(res.body).toEqual({
      items: [
        { id: annual, name: 'Annual', colour: '#2563EB', isPaid: true },
        { id: unpaid, name: 'Unpaid', colour: '#2563EB', isPaid: false },
      ],
    });
  });
});

describe('submit races', () => {
  it('a submit by someone deactivated meanwhile answers 401', async () => {
    // The token was issued and the request authenticated before the deactivation landed, so only
    // the service's own re-check can refuse it.
    const leave = createLeaveService({ db, clock, storage: createTestStorage() });
    await db
      .forOrg(TEST_ORG_ID)
      .query('update users set is_active = false where id = $1', [erin.id]);
    const attempt = leave.submit(
      { orgId: TEST_ORG_ID, userId: erin.id, role: 'employee', ip: null },
      { leaveTypeId: annual, startDate: '2026-12-14', endDate: '2026-12-14' },
    );
    await expect(attempt).rejects.toMatchObject({ status: 401, code: 'ACCOUNT_DISABLED' });
    const { rows } = await db
      .forOrg(TEST_ORG_ID)
      .query('select 1 from leave_requests where user_id = $1', [erin.id]);
    expect(rows).toHaveLength(0);
  });

  it('a leave type deleted while a request is submitted answers 422 at leaveTypeId', async () => {
    const attempt = db.forOrg(TEST_ORG_ID).withTransaction((tx) =>
      insertRequest(tx, {
        userId: erin.id,
        leaveTypeId: '00000000-0000-4000-8000-000000000099',
        startDate: '2026-12-14',
        endDate: '2026-12-14',
        halfDay: false,
        workingDays: 1,
        reason: '',
        createdAt: clock.now(),
      }),
    );
    await expect(attempt).rejects.toBeInstanceOf(AppError);
    await expect(attempt).rejects.toMatchObject({
      status: 422,
      code: 'VALIDATION_FAILED',
      errors: [expect.objectContaining({ path: 'leaveTypeId' })],
    });
  });
});
