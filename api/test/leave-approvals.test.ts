import request from 'supertest';
import type { Express } from 'express';
import { FixedClock } from '../src/lib/clock';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const BASE = '/api/v1/leave';
const NOW = '2026-12-09T09:00:00.000Z';

const db = getTestDb();

let clock: FixedClock;
let app: Express;
let erin: UserRow;
let max: UserRow;
let cara: UserRow;
let vic: UserRow;
let a1: UserRow;
let a2: UserRow;
let annual: string;

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(NOW);
  ({ app } = buildTestApp({ clock }));
  const { rows } = await db
    .forOrg(TEST_ORG_ID)
    .query<{ id: string }>(
      `insert into leave_types (name, default_days) values ('Annual', 10) returning id`,
    );
  annual = rows[0]!.id;
  max = (await createUser(db, { email: 'max@staffhub.test', fullName: 'Max Manager' })).user;
  erin = (await createUser(db, { email: 'erin@staffhub.test', fullName: 'Erin Employee' })).user;
  cara = (await createUser(db, { email: 'cara@staffhub.test', fullName: 'Cara Colleague' })).user;
  vic = (await createUser(db, { email: 'vic@staffhub.test', fullName: 'Vic Report' })).user;
  a1 = (await createUser(db, { role: 'admin', email: 'a1@staffhub.test', fullName: 'Alex One' }))
    .user;
  a2 = (await createUser(db, { role: 'admin', email: 'a2@staffhub.test', fullName: 'Bea Two' }))
    .user;
  await db.forOrg(TEST_ORG_ID).query(
    `update users set manager_id = case id when $1 then $2::uuid when $3 then $4::uuid end
      where id in ($1, $3)`,
    [erin.id, max.id, vic.id, cara.id],
  );
});

const as = (user: UserRow) => bearerFor(user, clock.now());
const get = (url: string, user: UserRow) => request(app).get(url).set(as(user));
const post = (url: string, body: object, user: UserRow) =>
  request(app).post(url).set(as(user)).send(body);

interface RequestBody {
  id: string;
  status: string;
  decidedBy: { id: string } | null;
  decisionNote: string;
  canDecide: boolean;
  user: { id: string };
}

async function submit(user: UserRow, startDate: string, endDate = startDate): Promise<string> {
  const res = await post(
    `${BASE}/requests`,
    { leaveTypeId: annual, startDate, endDate },
    user,
  ).expect(201);
  return (res.body as RequestBody).id;
}

const approve = (id: string, user: UserRow, body: object = {}) =>
  post(`${BASE}/requests/${id}/approve`, body, user);
const reject = (id: string, user: UserRow, body: object) =>
  post(`${BASE}/requests/${id}/reject`, body, user);

async function notificationsFor(userId: string): Promise<{ type: string; body: string }[]> {
  const { rows } = await db.forOrg(TEST_ORG_ID).query<{ type: string; body: string }>(
    `select type, body from notifications where user_id = $1 and type like 'leave.%'
        and type <> 'leave.requested' order by created_at`,
    [userId],
  );
  return rows;
}

describe('approvals', () => {
  it("the manager sees their report's pending request in approvals and approves it", async () => {
    const id = await submit(erin, '2026-12-14');
    const queue = await get(`${BASE}/approvals`, max).expect(200);
    expect(queue.body).toMatchObject({ total: 1, page: 1, pageSize: 20 });
    expect((queue.body as { items: RequestBody[] }).items[0]).toMatchObject({
      id,
      canDecide: true,
    });

    const res = await approve(id, max, { note: 'Enjoy' }).expect(200);
    expect(res.body).toMatchObject({
      status: 'approved',
      decidedBy: { id: max.id, fullName: 'Max Manager' },
      decidedAt: NOW,
      decisionNote: 'Enjoy',
      canDecide: false,
    });
    const { rows } = await db
      .forOrg(TEST_ORG_ID)
      .query<{ actor_id: string; entity_id: string }>(
        `select actor_id, entity_id from audit_log where action = 'leave_request.approved'`,
      );
    expect(rows).toEqual([{ actor_id: max.id, entity_id: id }]);
    expect(await notificationsFor(erin.id)).toEqual([
      { type: 'leave.approved', body: '2026-12-14 to 2026-12-14\nEnjoy' },
    ]);
    const { rows: titles } = await db
      .forOrg(TEST_ORG_ID)
      .query<{ title: string; link: string }>(
        `select title, link from notifications where type = 'leave.approved'`,
      );
    expect(titles).toEqual([
      { title: 'Your Annual leave was approved', link: `/leave/requests/${id}` },
    ]);
  });

  it('reject needs a note; the note reaches the notification body', async () => {
    const id = await submit(erin, '2026-12-14');
    await reject(id, max, {}).expect(400);
    await reject(id, max, { note: '   ' }).expect(400);
    const res = await reject(id, max, { note: 'Busy week' }).expect(200);
    expect(res.body).toMatchObject({ status: 'rejected', decisionNote: 'Busy week' });
    expect(await notificationsFor(erin.id)).toEqual([
      { type: 'leave.rejected', body: '2026-12-14 to 2026-12-14\nBusy week' },
    ]);
    const { rows } = await db
      .forOrg(TEST_ORG_ID)
      .query<{ n: number }>(
        `select count(*)::int as n from audit_log where action = 'leave_request.rejected'`,
      );
    expect(rows[0]!.n).toBe(1);
  });

  it('a manager gets 404 on a request from someone who is not their report', async () => {
    const id = await submit(vic, '2026-12-14');
    const res = await approve(id, max).expect(404);
    expect(res.body).toMatchObject({ code: 'NOT_FOUND' });
    await reject(id, max, { note: 'No' }).expect(404);
    await approve(id, cara).expect(200);
  });

  it('after the manager changes, the old manager gets 404 and the new one can decide', async () => {
    const id = await submit(erin, '2026-12-14');
    await request(app)
      .patch(`/api/v1/admin/users/${erin.id}`)
      .set(as(a1))
      .send({ managerId: cara.id })
      .expect(200);
    await approve(id, max).expect(404);
    await approve(id, cara).expect(200);
  });

  it('an admin can decide any request, but nobody can decide their own', async () => {
    const own = await submit(a1, '2026-12-14');
    const res = await approve(own, a1).expect(403);
    expect(res.body).toMatchObject({
      code: 'FORBIDDEN',
      detail: 'You cannot decide your own request',
    });
    await reject(own, a1, { note: 'Self' }).expect(403);
    await approve(own, a2).expect(200);

    const erins = await submit(erin, '2026-12-15');
    await approve(erins, a1).expect(200);
    const mine = await submit(erin, '2026-12-16');
    await approve(mine, erin).expect(403);
  });

  it('deciding twice answers 409 LEAVE_INVALID_TRANSITION', async () => {
    const id = await submit(erin, '2026-12-14');
    await approve(id, max).expect(200);
    const again = await approve(id, a1).expect(409);
    expect(again.body).toMatchObject({ code: 'LEAVE_INVALID_TRANSITION' });
    await reject(id, max, { note: 'Changed my mind' }).expect(409);
    const cancelled = await submit(erin, '2026-12-15');
    await post(`${BASE}/requests/${cancelled}/cancel`, {}, erin).expect(200);
    await approve(cancelled, max).expect(409);
  });

  it('approving two requests at once after the entitlement was lowered cannot overdraw', async () => {
    const first = await submit(erin, '2026-12-14', '2026-12-18');
    const second = await submit(erin, '2026-12-21', '2026-12-25');
    await request(app)
      .put('/api/v1/admin/leave/entitlements')
      .set(as(a1))
      .send({ userId: erin.id, leaveTypeId: annual, year: 2026, days: 7 })
      .expect(200);

    const [a, b] = await Promise.all([approve(first, max), approve(second, max)]);
    expect([a.status, b.status].sort()).toEqual([200, 422]);
    const refused = a.status === 422 ? a : b;
    expect(refused.body).toMatchObject({ code: 'LEAVE_INSUFFICIENT_BALANCE' });

    const balances = await get(`${BASE}/balances`, erin).expect(200);
    expect((balances.body as { items: { approved: number }[] }).items[0]).toMatchObject({
      entitled: 7,
      approved: 5,
      pending: 5,
    });
  });

  it('approvals lists only what the caller may decide', async () => {
    const erins = await submit(erin, '2026-12-14');
    const vics = await submit(vic, '2026-12-14');
    const a1s = await submit(a1, '2026-12-14');
    const a2s = await submit(a2, '2026-12-14');
    const approvedAlready = await submit(cara, '2026-12-14');
    await approve(approvedAlready, a2).expect(200);

    const ids = async (user: UserRow): Promise<string[]> => {
      const res = await get(`${BASE}/approvals`, user).expect(200);
      return (res.body as { items: RequestBody[] }).items.map((r) => r.id).sort();
    };
    expect(await ids(cara)).toEqual([vics]);
    expect(await ids(erin)).toEqual([]);
    expect(await ids(max)).toEqual([erins]);
    expect(await ids(a1)).toEqual([erins, vics, a2s].sort());
    expect(await ids(a2)).toEqual([erins, vics, a1s].sort());
  });
});
