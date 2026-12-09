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
let viewer: UserRow;
let nina: UserRow;
let omar: UserRow;
let gone: UserRow;
let nursing: string;

async function insert(userId: string, start: string, end: string, status: string, halfDay = false) {
  await db.forOrg(TEST_ORG_ID).query(
    `insert into leave_requests
       (user_id, leave_type_id, start_date, end_date, half_day, working_days, status, reason,
        decided_at)
     values ($1, (select id from leave_types limit 1), $2, $3, $4, 1, $5, 'Private reason',
             case when $5 in ('approved', 'rejected') then now() end)`,
    [userId, start, end, halfDay, status],
  );
}

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(NOW);
  ({ app } = buildTestApp({ clock }));
  const scoped = db.forOrg(TEST_ORG_ID);
  await scoped.query(`insert into leave_types (name, default_days) values ('Sick', 10)`);
  const dept = await scoped.query<{ id: string }>(
    `insert into departments (name, slug) values ('Nursing', 'nursing') returning id`,
  );
  nursing = dept.rows[0]!.id;
  viewer = (await createUser(db, { email: 'vee@staffhub.test', fullName: 'Vee Viewer' })).user;
  nina = (
    await createUser(db, {
      email: 'nina@staffhub.test',
      fullName: 'Nina Nurse',
      departmentId: nursing,
    })
  ).user;
  omar = (await createUser(db, { email: 'omar@staffhub.test', fullName: 'Omar Other' })).user;
  gone = (
    await createUser(db, {
      email: 'gone@staffhub.test',
      fullName: 'Gone Person',
      departmentId: nursing,
    })
  ).user;
  await insert(nina.id, '2026-12-14', '2026-12-15', 'approved');
  await insert(omar.id, '2026-12-10', '2026-12-10', 'approved', true);
  await insert(omar.id, '2026-12-16', '2026-12-16', 'pending');
  await insert(nina.id, '2026-12-17', '2026-12-17', 'rejected');
  await insert(nina.id, '2026-12-18', '2026-12-18', 'cancelled');
  await insert(gone.id, '2026-12-14', '2026-12-14', 'approved');
  await insert(nina.id, '2027-01-04', '2027-01-05', 'approved');
  await scoped.query('update users set is_active = false where id = $1', [gone.id]);
  await scoped.query(
    `insert into public_holidays (date, name) values ('2026-12-25', 'Christmas Day'), ('2027-01-01', 'New Year')`,
  );
});

const get = (url: string, user: UserRow = viewer) =>
  request(app).get(url).set(bearerFor(user, clock.now()));

interface CalendarBody {
  from: string;
  to: string;
  items: Record<string, unknown>[];
  holidays: { date: string; name: string }[];
}

describe('team calendar', () => {
  it('the calendar shows approved leave overlapping the range, by department, with holidays', async () => {
    const res = await get(`${BASE}/calendar?from=2026-12-09&to=2026-12-31`).expect(200);
    const body = res.body as CalendarBody;
    expect(body.from).toBe('2026-12-09');
    expect(body.to).toBe('2026-12-31');
    expect(body.items).toEqual([
      {
        user: { id: omar.id, fullName: 'Omar Other', jobTitle: '', avatarUrl: null },
        department: null,
        startDate: '2026-12-10',
        endDate: '2026-12-10',
        halfDay: true,
      },
      {
        user: { id: nina.id, fullName: 'Nina Nurse', jobTitle: '', avatarUrl: null },
        department: { id: nursing, name: 'Nursing', slug: 'nursing' },
        startDate: '2026-12-14',
        endDate: '2026-12-15',
        halfDay: false,
      },
    ]);
    expect(body.holidays).toEqual([
      { id: expect.any(String), date: '2026-12-25', name: 'Christmas Day' },
    ]);

    const nursingOnly = await get(
      `${BASE}/calendar?from=2026-12-09&to=2026-12-31&departmentId=${nursing}`,
    ).expect(200);
    expect((nursingOnly.body as CalendarBody).items.map((i) => i.startDate)).toEqual([
      '2026-12-14',
    ]);

    // A range that starts inside a request still shows it.
    const overlapping = await get(`${BASE}/calendar?from=2026-12-15&to=2026-12-15`).expect(200);
    expect((overlapping.body as CalendarBody).items).toHaveLength(1);
  });

  it('calendar entries carry no leave type or reason', async () => {
    const res = await get(`${BASE}/calendar?from=2026-12-09&to=2026-12-31`).expect(200);
    for (const item of (res.body as CalendarBody).items) {
      expect(Object.keys(item).sort()).toEqual([
        'department',
        'endDate',
        'halfDay',
        'startDate',
        'user',
      ]);
    }
    expect(res.text).not.toContain('Sick');
    expect(res.text).not.toContain('Private reason');
  });

  it('the calendar defaults to two weeks from today and refuses a range over 62 days or backwards', async () => {
    const res = await get(`${BASE}/calendar`).expect(200);
    expect(res.body).toMatchObject({ from: '2026-12-09', to: '2026-12-22' });
    const fromOnly = await get(`${BASE}/calendar?from=2026-12-20`).expect(200);
    expect(fromOnly.body).toMatchObject({ from: '2026-12-20', to: '2027-01-02' });
    await get(`${BASE}/calendar?from=2026-12-01&to=2027-01-31`).expect(200);
    const tooLong = await get(`${BASE}/calendar?from=2026-12-01&to=2027-02-01`).expect(422);
    expect(tooLong.body).toMatchObject({ errors: [{ path: 'to' }] });
    const backwards = await get(`${BASE}/calendar?from=2026-12-10&to=2026-12-09`).expect(422);
    expect(backwards.body).toMatchObject({ errors: [{ path: 'to' }] });
    await get(`${BASE}/calendar?from=2026-02-30`).expect(400);
  });

  it('holidays are listed by year for any signed-in user', async () => {
    const res = await get(`${BASE}/holidays`).expect(200);
    expect(res.body).toEqual({
      items: [{ id: expect.any(String), date: '2026-12-25', name: 'Christmas Day' }],
    });
    const next = await get(`${BASE}/holidays?year=2027`).expect(200);
    expect((next.body as { items: { name: string }[] }).items.map((h) => h.name)).toEqual([
      'New Year',
    ]);
  });
});
