import request from 'supertest';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getOwnerTestDb, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const db = getTestDb();
const owner = getOwnerTestDb();

/** Moves one millisecond per reading, so audit rows written in one test sort in call order. */
let tick = 0;
const clock = { now: (): Date => new Date(Date.parse('2026-12-02T09:00:00.000Z') + tick++) };
const { app } = buildTestApp({ clock });
const ADMIN = '/api/v1/admin/departments';
const PUBLIC = '/api/v1/departments';
const MISSING = '11111111-1111-4111-8111-111111111111';

let admin: UserRow;
let employee: UserRow;

beforeEach(async () => {
  await truncateAll();
  admin = (await createUser(db, { role: 'admin', fullName: 'Ada Admin' })).user;
  employee = (await createUser(db, { fullName: 'Eve Employee' })).user;
});

const adminPost = (path: string, body: object): request.Test =>
  request(app).post(path).set(bearerFor(admin)).send(body);
const adminPatch = (path: string, body: object): request.Test =>
  request(app).patch(path).set(bearerFor(admin)).send(body);
const adminDelete = (path: string): request.Test => request(app).delete(path).set(bearerFor(admin));
const employeeGetAs = (path: string): request.Test => request(app).get(path).set(bearerFor(admin));
const employeeGet = (path: string): request.Test => request(app).get(path).set(bearerFor(employee));

async function createDept(name: string, extra: object = {}): Promise<{ id: string; slug: string }> {
  const res = await adminPost(ADMIN, { name, ...extra }).expect(201);
  return res.body as { id: string; slug: string };
}

interface AuditRow {
  action: string;
  entity_type: string;
  entity_id: string;
  changes: Record<string, unknown>;
}

async function audits(): Promise<AuditRow[]> {
  const { rows } = await owner.query<AuditRow>(
    'select action, entity_type, entity_id, changes from audit_log order by at',
  );
  return rows;
}

describe('GET /api/v1/departments', () => {
  it('requires authentication', async () => {
    await request(app).get(PUBLIC).expect(401);
  });

  it('lists departments by name with active member counts and head', async () => {
    const sales = await createDept('Sales');
    const eng = await createDept('Engineering', { headUserId: admin.id });
    await owner.query('update users set department_id = $1 where id = any($2)', [
      eng.id,
      [admin.id, employee.id],
    ]);
    await createUser(db, { isActive: false, departmentId: eng.id });

    const res = await employeeGet(PUBLIC).expect(200);
    const items = (res.body as { items: { slug: string }[] }).items;
    expect(items.map((i) => i.slug)).toEqual(['engineering', 'sales']);
    expect(items[0]).toEqual({
      id: eng.id,
      name: 'Engineering',
      slug: 'engineering',
      description: '',
      memberCount: 2,
      head: { id: admin.id, fullName: 'Ada Admin', jobTitle: '', avatarUrl: null },
    });
    expect(items[1]).toMatchObject({ id: sales.id, memberCount: 0, head: null });
  });
});

describe('GET /api/v1/departments/:slug', () => {
  it('shows active members only, sorted, with links in position order', async () => {
    const dept = await createDept('Engineering');
    const zed = (await createUser(db, { fullName: 'Zed', departmentId: dept.id })).user;
    const amy = (await createUser(db, { fullName: 'Amy', departmentId: dept.id })).user;
    await createUser(db, { fullName: 'Inactive', departmentId: dept.id, isActive: false });
    await createUser(db, { fullName: 'Elsewhere' });
    const links = `${ADMIN}/${dept.id}/links`;
    await adminPost(links, { label: 'B', url: 'https://b.test', position: 2 });
    await adminPost(links, { label: 'Z', url: 'https://z.test', position: 1 });
    await adminPost(links, { label: 'A', url: 'https://a.test', position: 1 });

    const res = await employeeGet(`${PUBLIC}/engineering`).expect(200);
    const body = res.body as {
      memberCount: number;
      members: { id: string; fullName: string }[];
      links: { label: string; position: number }[];
    };
    expect(body.memberCount).toBe(2);
    expect(body.members.map((m) => [m.id, m.fullName])).toEqual([
      [amy.id, 'Amy'],
      [zed.id, 'Zed'],
    ]);
    expect(body.links.map((l) => l.label)).toEqual(['A', 'Z', 'B']);
  });

  it('hides an inactive head and shows them again once reactivated', async () => {
    const dept = await createDept('Engineering', { headUserId: employee.id });
    await adminPost(`/api/v1/admin/users/${employee.id}/deactivate`, {}).expect(200);
    const list = await employeeGetAs(PUBLIC);
    expect((list.body as { items: { head: unknown }[] }).items[0]?.head).toBeNull();
    const one = await employeeGetAs(`${PUBLIC}/${dept.slug}`);
    expect((one.body as { head: unknown }).head).toBeNull();

    await adminPost(`/api/v1/admin/users/${employee.id}/reactivate`, {}).expect(200);
    const back = await employeeGetAs(`${PUBLIC}/${dept.slug}`);
    expect((back.body as { head: { id: string } }).head.id).toBe(employee.id);
  });

  it('404s for an unknown slug', async () => {
    const res = await employeeGet(`${PUBLIC}/nope`).expect(404);
    expect((res.body as { code: string }).code).toBe('NOT_FOUND');
  });
});

describe('POST /api/v1/admin/departments', () => {
  it('creates a department with a derived slug and audits it', async () => {
    const res = await adminPost(ADMIN, { name: 'Research & Development' }).expect(201);
    expect(res.body).toMatchObject({
      name: 'Research & Development',
      slug: 'research-development',
      description: '',
      memberCount: 0,
      head: null,
    });
    const rows = await audits();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'department.created',
      entity_type: 'department',
      entity_id: (res.body as { id: string }).id,
    });
  });

  it('strips diacritics and caps the slug at 60 characters', async () => {
    const accent = await adminPost(ADMIN, { name: 'Ünïcode Café' }).expect(201);
    expect((accent.body as { slug: string }).slug).toBe('unicode-cafe');
    const long = await adminPost(ADMIN, { name: 'a'.repeat(100) }).expect(201);
    expect((long.body as { slug: string }).slug).toHaveLength(60);
  });

  it('422s when the name yields no slug', async () => {
    const res = await adminPost(ADMIN, { name: '!!!' }).expect(422);
    expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED', errors: [{ path: 'name' }] });
  });

  it('409 DEPARTMENT_EXISTS on duplicate name or slug', async () => {
    await createDept('Sales');
    const dup = await adminPost(ADMIN, { name: 'Sales' }).expect(409);
    expect((dup.body as { code: string }).code).toBe('DEPARTMENT_EXISTS');
    await adminPost(ADMIN, { name: 'SALES!' }).expect(409);
  });

  it('422s when the head is unknown or inactive', async () => {
    const gone = (await createUser(db, { isActive: false })).user;
    for (const headUserId of [gone.id, MISSING]) {
      const res = await adminPost(ADMIN, { name: 'X', headUserId }).expect(422);
      expect(res.body).toMatchObject({
        code: 'VALIDATION_FAILED',
        errors: [{ path: 'headUserId' }],
      });
    }
  });
});

describe('PATCH /api/v1/admin/departments/:id', () => {
  it('writes an audit row with before/after for an update, keeping the slug', async () => {
    const dept = await createDept('Sales', { description: 'old' });
    const res = await adminPatch(`${ADMIN}/${dept.id}`, {
      name: 'Revenue',
      description: 'new',
    }).expect(200);
    expect(res.body).toMatchObject({ name: 'Revenue', slug: 'sales', description: 'new' });
    const rows = await audits();
    expect(rows.at(-1)).toMatchObject({
      action: 'department.updated',
      changes: {
        before: { name: 'Sales', description: 'old' },
        after: { name: 'Revenue', description: 'new' },
      },
    });
  });

  it('answers 200 without an audit row when nothing changes', async () => {
    const dept = await createDept('Sales');
    await adminPatch(`${ADMIN}/${dept.id}`, { description: '' }).expect(200);
    expect(await audits()).toHaveLength(1);
  });

  it('sets and clears the head', async () => {
    const dept = await createDept('Sales');
    const set = await adminPatch(`${ADMIN}/${dept.id}`, { headUserId: employee.id }).expect(200);
    expect((set.body as { head: { id: string } }).head.id).toBe(employee.id);
    const cleared = await adminPatch(`${ADMIN}/${dept.id}`, { headUserId: null }).expect(200);
    expect((cleared.body as { head: unknown }).head).toBeNull();
  });

  it('404s for an unknown id, 400s for a malformed one, 409s on a duplicate name', async () => {
    await adminPatch(`${ADMIN}/${MISSING}`, { name: 'X' }).expect(404);
    await adminPatch(`${ADMIN}/not-a-uuid`, { name: 'X' }).expect(400);
    await createDept('Sales');
    const other = await createDept('Ops');
    const res = await adminPatch(`${ADMIN}/${other.id}`, { name: 'Sales' }).expect(409);
    expect((res.body as { code: string }).code).toBe('DEPARTMENT_EXISTS');
  });

  it('422s for an inactive head', async () => {
    const dept = await createDept('Sales');
    const gone = (await createUser(db, { isActive: false })).user;
    await adminPatch(`${ADMIN}/${dept.id}`, { headUserId: gone.id }).expect(422);
  });
});

describe('DELETE /api/v1/admin/departments/:id', () => {
  it('deletes an empty department and audits it', async () => {
    const dept = await createDept('Sales');
    await adminDelete(`${ADMIN}/${dept.id}`).expect(204);
    await employeeGet(`${PUBLIC}/sales`).expect(404);
    expect((await audits()).at(-1)).toMatchObject({ action: 'department.deleted' });
  });

  it('deleting a department that a post targets answers 409 DEPARTMENT_HAS_POSTS and keeps both', async () => {
    const dept = await createDept('Sales');
    await db
      .forOrg(TEST_ORG_ID)
      .query(`insert into posts (kind, title, department_id) values ('news', 'Targets', $1)`, [
        dept.id,
      ]);
    const res = await adminDelete(`${ADMIN}/${dept.id}`).expect(409);
    expect((res.body as { code: string }).code).toBe('DEPARTMENT_HAS_POSTS');
    await employeeGet(`${PUBLIC}/sales`).expect(200);
    const { rows } = await db
      .forOrg(TEST_ORG_ID)
      .query<{ n: number }>('select count(*)::int as n from posts where department_id = $1', [
        dept.id,
      ]);
    expect(rows[0]!.n).toBe(1);
  });

  it('a department with folders cannot be deleted (409 DEPARTMENT_HAS_DOCUMENTS)', async () => {
    const dept = await createDept('Sales');
    await db
      .forOrg(TEST_ORG_ID)
      .query(`insert into document_folders (name, department_id) values ('Sales docs', $1)`, [
        dept.id,
      ]);
    const res = await adminDelete(`${ADMIN}/${dept.id}`).expect(409);
    expect((res.body as { code: string }).code).toBe('DEPARTMENT_HAS_DOCUMENTS');
    await employeeGet(`${PUBLIC}/sales`).expect(200);
  });

  it('409 DEPARTMENT_NOT_EMPTY when deleting a department with members', async () => {
    const dept = await createDept('Sales');
    await createUser(db, { departmentId: dept.id, isActive: false });
    const res = await adminDelete(`${ADMIN}/${dept.id}`).expect(409);
    expect((res.body as { code: string }).code).toBe('DEPARTMENT_NOT_EMPTY');
    await employeeGet(`${PUBLIC}/sales`).expect(200);
  });

  it('404s for an unknown department', async () => {
    await adminDelete(`${ADMIN}/${MISSING}`).expect(404);
  });
});

describe('department links', () => {
  it('creates, updates and deletes a link with audit rows', async () => {
    const dept = await createDept('Sales');
    const created = await adminPost(`${ADMIN}/${dept.id}/links`, {
      label: 'Wiki',
      url: 'https://wiki.test/sales',
    }).expect(201);
    const link = created.body as { id: string };
    expect(created.body).toMatchObject({
      label: 'Wiki',
      url: 'https://wiki.test/sales',
      position: 0,
    });

    const patched = await adminPatch(`${ADMIN}/${dept.id}/links/${link.id}`, {
      label: 'Handbook',
      position: 3,
    }).expect(200);
    expect(patched.body).toMatchObject({ id: link.id, label: 'Handbook', position: 3 });

    await adminDelete(`${ADMIN}/${dept.id}/links/${link.id}`).expect(204);
    const rows = await audits();
    expect(rows.map((a) => a.action)).toEqual([
      'department.created',
      'department_link.created',
      'department_link.updated',
      'department_link.deleted',
    ]);
    expect(rows[2]?.changes).toEqual({
      before: { label: 'Wiki', position: 0 },
      after: { label: 'Handbook', position: 3 },
    });
  });

  it('defaults the position to after the last link', async () => {
    const dept = await createDept('Sales');
    const links = `${ADMIN}/${dept.id}/links`;
    await adminPost(links, { label: 'A', url: 'https://a.test', position: 4 });
    const res = await adminPost(links, { label: 'B', url: 'https://b.test' });
    expect((res.body as { position: number }).position).toBe(5);
  });

  it('rejects javascript: link urls with VALIDATION_FAILED', async () => {
    const dept = await createDept('Sales');
    for (const url of ['javascript:alert(1)', 'ftp://x.test', 'not a url']) {
      const res = await adminPost(`${ADMIN}/${dept.id}/links`, { label: 'X', url }).expect(400);
      expect((res.body as { code: string }).code).toBe('VALIDATION_FAILED');
    }
  });

  it('normalises an upper-case scheme instead of failing the database check', async () => {
    const dept = await createDept('Sales');
    const res = await adminPost(`${ADMIN}/${dept.id}/links`, {
      label: 'X',
      url: 'HTTPS://Example.test/a',
    }).expect(201);
    expect((res.body as { url: string }).url).toBe('https://example.test/a');
  });

  it('404s for a link of another department or an unknown department', async () => {
    const a = await createDept('Sales');
    const b = await createDept('Ops');
    const created = await adminPost(`${ADMIN}/${a.id}/links`, {
      label: 'A',
      url: 'https://a.test',
    }).expect(201);
    const link = created.body as { id: string };
    await adminPatch(`${ADMIN}/${b.id}/links/${link.id}`, { label: 'X' }).expect(404);
    await adminDelete(`${ADMIN}/${b.id}/links/${link.id}`).expect(404);
    await adminPost(`${ADMIN}/${MISSING}/links`, { label: 'A', url: 'https://a.test' }).expect(404);
  });
});

describe('admin guard', () => {
  it('employee gets 403 on every department admin route', async () => {
    const dept = await createDept('Sales');
    const created = await adminPost(`${ADMIN}/${dept.id}/links`, {
      label: 'A',
      url: 'https://a.test',
    });
    const link = created.body as { id: string };
    const as = (r: request.Test): request.Test => r.set(bearerFor(employee));
    const calls = [
      as(request(app).post(ADMIN).send({ name: 'X' })),
      as(request(app).patch(`${ADMIN}/${dept.id}`).send({ name: 'X' })),
      as(request(app).delete(`${ADMIN}/${dept.id}`)),
      as(
        request(app).post(`${ADMIN}/${dept.id}/links`).send({ label: 'A', url: 'https://a.test' }),
      ),
      as(request(app).patch(`${ADMIN}/${dept.id}/links/${link.id}`).send({ label: 'B' })),
      as(request(app).delete(`${ADMIN}/${dept.id}/links/${link.id}`)),
    ];
    for (const call of calls) {
      const res = await call;
      expect(res.status).toBe(403);
      expect((res.body as { code: string }).code).toBe('FORBIDDEN');
    }
  });

  it('401s without a token', async () => {
    await request(app).post(ADMIN).send({ name: 'X' }).expect(401);
  });
});
