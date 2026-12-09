import request from 'supertest';
import type { Express } from 'express';
import { FixedClock } from '../src/lib/clock';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const BASE = '/api/v1/admin/leave';
const NOW = '2026-12-09T09:00:00.000Z';

const db = getTestDb();

let clock: FixedClock;
let app: Express;
let admin: UserRow;
let erin: UserRow;
let dan: UserRow;
let annual: string;
let sick: string;
let nursing: string;
let ids: { erinPending: string; erinApproved: string; danSick: string; danOld: string };

async function insertRequest(
  userId: string,
  typeId: string,
  start: string,
  end: string,
  extra: { status?: string; reason?: string; decidedBy?: string; note?: string } = {},
): Promise<string> {
  const decided = extra.status === 'approved' || extra.status === 'rejected';
  const { rows } = await db.forOrg(TEST_ORG_ID).query<{ id: string }>(
    `insert into leave_requests
       (user_id, leave_type_id, start_date, end_date, working_days, status, reason, decided_by,
        decided_at, decision_note, created_at)
     values ($1, $2, $3, $4, 1, $5, $6, $7, $8, $9, '2026-12-01T10:00:00Z') returning id`,
    [
      userId,
      typeId,
      start,
      end,
      extra.status ?? 'pending',
      extra.reason ?? '',
      extra.decidedBy ?? null,
      decided ? '2026-12-02T10:00:00Z' : null,
      extra.note ?? '',
    ],
  );
  return rows[0]!.id;
}

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(NOW);
  ({ app } = buildTestApp({ clock }));
  const scoped = db.forOrg(TEST_ORG_ID);
  const types = await scoped.query<{ id: string; name: string }>(
    `insert into leave_types (name, default_days) values ('Annual', 20), ('Sick', 10)
     returning id, name`,
  );
  annual = types.rows.find((t) => t.name === 'Annual')!.id;
  sick = types.rows.find((t) => t.name === 'Sick')!.id;
  const dept = await scoped.query<{ id: string }>(
    `insert into departments (name, slug) values ('Nursing', 'nursing') returning id`,
  );
  nursing = dept.rows[0]!.id;
  admin = (
    await createUser(db, { role: 'admin', email: 'ada@staffhub.test', fullName: 'Ada Admin' })
  ).user;
  erin = (
    await createUser(db, {
      email: 'erin@staffhub.test',
      fullName: 'Erin Employee',
      departmentId: nursing,
    })
  ).user;
  dan = (await createUser(db, { email: 'dan@staffhub.test', fullName: 'Dan Driver' })).user;
  ids = {
    erinPending: await insertRequest(erin.id, annual, '2026-12-14', '2026-12-15', {
      reason: '=HYPERLINK("x")',
    }),
    erinApproved: await insertRequest(erin.id, annual, '2026-12-21', '2026-12-22', {
      status: 'approved',
      decidedBy: admin.id,
      note: 'Fine',
    }),
    danSick: await insertRequest(dan.id, sick, '2026-12-16', '2026-12-16', {
      status: 'rejected',
      decidedBy: admin.id,
      note: 'No cover',
    }),
    danOld: await insertRequest(dan.id, annual, '2026-11-10', '2026-11-12', {
      status: 'cancelled',
    }),
  };
});

const as = (user: UserRow) => bearerFor(user, clock.now());
const get = (url: string, user: UserRow = admin) => request(app).get(url).set(as(user));

async function listIds(query: string): Promise<string[]> {
  const res = await get(`${BASE}/requests${query}`).expect(200);
  return (res.body as { items: { id: string }[] }).items.map((r) => r.id);
}

describe('admin leave requests', () => {
  it('lists every request with each filter', async () => {
    const all = await get(`${BASE}/requests`).expect(200);
    expect(all.body).toMatchObject({ total: 4, page: 1, pageSize: 20 });
    expect(await listIds('')).toEqual([ids.erinApproved, ids.danSick, ids.erinPending, ids.danOld]);
    expect(await listIds('?status=pending')).toEqual([ids.erinPending]);
    expect(await listIds(`?userId=${dan.id}`)).toEqual([ids.danSick, ids.danOld]);
    expect(await listIds(`?departmentId=${nursing}`)).toEqual([ids.erinApproved, ids.erinPending]);
    expect(await listIds(`?leaveTypeId=${sick}`)).toEqual([ids.danSick]);
    expect(await listIds('?from=2026-12-15&to=2026-12-16')).toEqual([ids.danSick, ids.erinPending]);
    expect(await listIds('?from=2026-12-20')).toEqual([ids.erinApproved]);
    expect(await listIds('?to=2026-11-30')).toEqual([ids.danOld]);
    await get(`${BASE}/requests?from=2026-02-30`).expect(400);
  });

  it('exports the filtered requests as CSV with the fixed columns, neutralising formulas', async () => {
    const res = await get(`${BASE}/requests/export.csv?userId=${erin.id}`).expect(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="leave-requests-2026-12-09.csv"',
    );
    expect(res.text.charCodeAt(0)).toBe(0xfeff);
    const lines = res.text.slice(1).split('\r\n');
    expect(lines[0]).toBe(
      'Employee,Email,Department,Leave type,Start,End,Half day,Working days,Status,Decided by,Decided at,Decision note,Reason,Requested at',
    );
    expect(lines[1]).toBe(
      'Erin Employee,erin@staffhub.test,Nursing,Annual,2026-12-21,2026-12-22,No,1,approved,Ada Admin,2026-12-02T10:00:00.000Z,Fine,,2026-12-01T10:00:00.000Z',
    );
    expect(lines[2]).toBe(
      `Erin Employee,erin@staffhub.test,Nursing,Annual,2026-12-14,2026-12-15,No,1,pending,,,,"'=HYPERLINK(""x"")",2026-12-01T10:00:00.000Z`,
    );
    expect(lines).toHaveLength(4);
    expect(lines[3]).toBe('');
  });

  it("reads a person's balances", async () => {
    const res = await get(`${BASE}/balances?userId=${erin.id}&year=2026`).expect(200);
    expect(res.body).toMatchObject({
      year: 2026,
      items: [
        {
          leaveType: { id: annual, name: 'Annual' },
          entitled: 20,
          approved: 1,
          pending: 1,
          available: 18,
        },
        {
          leaveType: { id: sick, name: 'Sick' },
          entitled: 10,
          approved: 0,
          pending: 0,
          available: 10,
        },
      ],
    });
    await get(`${BASE}/balances?userId=00000000-0000-4000-8000-00000000ffff`).expect(404);
    await get(`${BASE}/balances`).expect(400);
  });

  it('an employee gets 403', async () => {
    await get(`${BASE}/requests`, erin).expect(403);
    await get(`${BASE}/requests/export.csv`, erin).expect(403);
    await get(`${BASE}/balances?userId=${erin.id}`, erin).expect(403);
  });
});
