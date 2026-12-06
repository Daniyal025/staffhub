import request from 'supertest';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const db = getTestDb();
const { app } = buildTestApp();

async function createDepartment(name: string): Promise<string> {
  const { rows } = await db
    .forOrg(TEST_ORG_ID)
    .query<{ id: string }>(`insert into departments (name, slug) values ($1, $2) returning id`, [
      name,
      name.toLowerCase(),
    ]);
  const row = rows[0];
  if (!row) throw new Error('no department');
  return row.id;
}

/** Sets columns the factories do not cover, through the app role scoped to the test organisation. */
async function setFields(id: string, fields: Record<string, unknown>): Promise<void> {
  const scoped = db.forOrg(TEST_ORG_ID);
  for (const [column, value] of Object.entries(fields)) {
    await scoped.query(`update users set ${column} = $2 where id = $1`, [id, value]);
  }
}

let auth: { Authorization: string };
let me: Awaited<ReturnType<typeof createUser>>['user'];

beforeEach(async () => {
  await truncateAll();
  me = (await createUser(db, { fullName: 'Viewer Vee' })).user;
  auth = bearerFor(me);
});

const names = (body: unknown): string[] =>
  (body as { items: { fullName: string }[] }).items.map((i) => i.fullName);

describe('GET /api/v1/directory', () => {
  it('requires authentication', async () => {
    await request(app).get('/api/v1/directory').expect(401);
  });

  it('finds people by name, title or email prefix, active only', async () => {
    const fatima = (await createUser(db, { fullName: 'Fatima Khan', email: 'fkhan@staffhub.test' }))
      .user;
    await setFields(fatima.id, { job_title: 'Pharmacist' });
    await createUser(db, { fullName: 'Fatima Gone', isActive: false });
    await createUser(db, { fullName: 'Someone Else' });

    const byName = await request(app).get('/api/v1/directory').query({ q: 'fat' }).set(auth);
    expect(names(byName.body)).toEqual(['Fatima Khan']);
    const byTitle = await request(app).get('/api/v1/directory').query({ q: 'pharm' }).set(auth);
    expect(names(byTitle.body)).toEqual(['Fatima Khan']);
    const byEmail = await request(app).get('/api/v1/directory').query({ q: 'fkh' }).set(auth);
    expect(names(byEmail.body)).toEqual(['Fatima Khan']);
    expect(byName.body).toMatchObject({ page: 1, pageSize: 20, total: 1 });
    expect(byName.body).toMatchObject({
      items: [
        {
          id: fatima.id,
          email: 'fkhan@staffhub.test',
          jobTitle: 'Pharmacist',
          departmentId: null,
          departmentName: null,
          phone: null,
          extension: null,
          location: null,
          avatarUrl: null,
        },
      ],
    });
  });

  it('lists active users by name when there is no query', async () => {
    await createUser(db, { fullName: 'Zed' });
    await createUser(db, { fullName: 'Amy' });
    await createUser(db, { fullName: 'Hidden', isActive: false });
    const res = await request(app).get('/api/v1/directory').set(auth).expect(200);
    expect(names(res.body)).toEqual(['Amy', 'Viewer Vee', 'Zed']);
  });

  it('finds people by their department name', async () => {
    const pharmacy = await createDepartment('Pharmacy');
    const retail = await createDepartment('Retail');
    await createUser(db, { fullName: 'Pia', departmentId: pharmacy });
    await createUser(db, { fullName: 'Pax', departmentId: pharmacy });
    await createUser(db, { fullName: 'Pam Inactive', departmentId: pharmacy, isActive: false });
    await createUser(db, { fullName: 'Rex', departmentId: retail });
    const res = await request(app).get('/api/v1/directory').query({ q: 'pharm' }).set(auth);
    expect(names(res.body)).toEqual(['Pax', 'Pia']);
    expect(res.body).toMatchObject({ items: [{ departmentName: 'Pharmacy' }, {}] });
  });

  it.each(["O'Brien", 'R&D', '***', ':*', '!', 'a & | b', '', '   '])(
    'never 500s on %p',
    async (q) => {
      await request(app).get('/api/v1/directory').query({ q }).set(auth).expect(200);
    },
  );

  it('filters by department and paginates', async () => {
    const pharmacy = await createDepartment('Pharmacy');
    for (const n of ['A', 'B', 'C']) {
      await createUser(db, { fullName: `Pharm ${n}`, departmentId: pharmacy });
    }
    await createUser(db, { fullName: 'Other' });
    const page1 = await request(app)
      .get('/api/v1/directory')
      .query({ departmentId: pharmacy, pageSize: 2 })
      .set(auth)
      .expect(200);
    expect(names(page1.body)).toEqual(['Pharm A', 'Pharm B']);
    expect(page1.body).toMatchObject({ total: 3, page: 1, pageSize: 2 });
    const page2 = await request(app)
      .get('/api/v1/directory')
      .query({ departmentId: pharmacy, pageSize: 2, page: 2 })
      .set(auth);
    expect(names(page2.body)).toEqual(['Pharm C']);
  });

  it('400 for a bad department id or page size', async () => {
    await request(app).get('/api/v1/directory').query({ departmentId: 'x' }).set(auth).expect(400);
    await request(app).get('/api/v1/directory').query({ pageSize: 101 }).set(auth).expect(400);
  });
});

describe('GET /api/v1/directory/:id', () => {
  it('shows the manager and only active direct reports, sorted by name', async () => {
    const dept = await createDepartment('Pharmacy');
    const boss = (await createUser(db, { fullName: 'Boss Bea' })).user;
    const target = (await createUser(db, { fullName: 'Target Tim', departmentId: dept })).user;
    await setFields(target.id, {
      manager_id: boss.id,
      hired_on: '2024-05-01',
      phone: '555-1',
      extension: '12',
      location: 'HQ',
    });
    const zed = (await createUser(db, { fullName: 'Zed Report' })).user;
    const amy = (await createUser(db, { fullName: 'Amy Report' })).user;
    const gone = (await createUser(db, { fullName: 'Gone Report', isActive: false })).user;
    for (const r of [zed, amy, gone]) await setFields(r.id, { manager_id: target.id });

    const res = await request(app).get(`/api/v1/directory/${target.id}`).set(auth).expect(200);
    expect(res.body).toMatchObject({
      id: target.id,
      fullName: 'Target Tim',
      departmentName: 'Pharmacy',
      hiredOn: '2024-05-01',
      phone: '555-1',
      extension: '12',
      location: 'HQ',
      manager: { id: boss.id, fullName: 'Boss Bea' },
    });
    const reports = (res.body as { directReports: { fullName: string }[] }).directReports;
    expect(reports.map((r) => r.fullName)).toEqual(['Amy Report', 'Zed Report']);
    expect(res.body).not.toHaveProperty('role');
    expect(res.body).not.toHaveProperty('passwordHash');
  });

  it('has a null manager and no reports when there are none', async () => {
    const res = await request(app).get(`/api/v1/directory/${me.id}`).set(auth).expect(200);
    expect(res.body).toMatchObject({ manager: null, directReports: [], hiredOn: null });
  });

  it('404 for inactive and missing users, 400 for a non-uuid', async () => {
    const gone = (await createUser(db, { isActive: false })).user;
    await request(app).get(`/api/v1/directory/${gone.id}`).set(auth).expect(404);
    const missing = await request(app)
      .get('/api/v1/directory/6f1c0f0e-8a54-4b43-9a37-1d1f2b7c9a10')
      .set(auth)
      .expect(404);
    expect(missing.body).toMatchObject({ code: 'NOT_FOUND' });
    await request(app).get('/api/v1/directory/not-a-uuid').set(auth).expect(400);
    await request(app).get(`/api/v1/directory/${me.id}`).expect(401);
  });
});
