import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Queryable } from '../src/db/db';
import * as repo from '../src/modules/documents/documents.repository';
import type { Express } from 'express';
import { FixedClock } from '../src/lib/clock';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const ADMIN = '/api/v1/admin/documents/folders';
const PUBLIC = '/api/v1/documents/folders';
const NOW = '2026-12-09T09:00:00.000Z';

const db = getTestDb();
const scoped = db.forOrg(TEST_ORG_ID);

let clock: FixedClock;
let app: Express;
let admin: UserRow;
let erin: UserRow;
let itDept: string;
let hrDept: string;

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(NOW);
  ({ app } = buildTestApp({ clock }));
  const { rows } = await scoped.query<{ id: string; slug: string }>(
    `insert into departments (name, slug) values ('IT', 'it'), ('HR', 'hr') returning id, slug`,
  );
  itDept = rows.find((r) => r.slug === 'it')!.id;
  hrDept = rows.find((r) => r.slug === 'hr')!.id;
  admin = (await createUser(db, { role: 'admin', fullName: 'Ada Admin' })).user;
  erin = (await createUser(db, { fullName: 'Erin', departmentId: itDept })).user;
});

const as = (user: UserRow) => bearerFor(user, clock.now());
const post = (body: object, user: UserRow = admin) =>
  request(app).post(ADMIN).set(as(user)).send(body);
const patch = (id: string, body: object, user: UserRow = admin) =>
  request(app).patch(`${ADMIN}/${id}`).set(as(user)).send(body);
const del = (id: string, user: UserRow = admin) =>
  request(app).delete(`${ADMIN}/${id}`).set(as(user));

interface FolderBody {
  id: string;
  name: string;
  parentId: string | null;
  department: { id: string; name: string } | null;
  documentCount: number;
  createdAt: string;
}

async function folder(body: Record<string, unknown>): Promise<FolderBody> {
  return (await post(body).expect(201)).body as FolderBody;
}

async function insertDocument(folderId: string, departmentId: string | null): Promise<string> {
  const { rows } = await scoped.query<{ id: string }>(
    `insert into documents (folder_id, department_id, title) values ($1, $2, 'Doc') returning id`,
    [folderId, departmentId],
  );
  return rows[0]!.id;
}

async function departmentsOf(table: 'document_folders' | 'documents'): Promise<(string | null)[]> {
  const { rows } = await scoped.query<{ department_id: string | null }>(
    `select department_id from ${table} order by department_id nulls first`,
  );
  return rows.map((r) => r.department_id);
}

describe('document folders', () => {
  it("an admin builds a tree; a subfolder inherits its parent's department", async () => {
    const policies = await folder({ name: 'Policies' });
    expect(policies).toEqual({
      id: expect.any(String),
      name: 'Policies',
      parentId: null,
      department: null,
      documentCount: 0,
      createdAt: NOW,
    });
    const guides = await folder({ name: 'IT guides', departmentId: itDept });
    expect(guides.department).toEqual({ id: itDept, name: 'IT' });
    const vpn = await folder({ name: 'VPN', parentId: guides.id });
    expect(vpn).toMatchObject({ parentId: guides.id, department: { id: itDept, name: 'IT' } });
    const mac = await folder({ name: 'Mac', parentId: vpn.id });
    expect(mac.department?.id).toBe(itDept);

    const { rows } = await scoped.query<{ action: string }>(
      `select action from audit_log where entity_type = 'document_folder'`,
    );
    expect(rows).toHaveLength(4);
  });

  it('departmentId on a subfolder answers 422', async () => {
    const guides = await folder({ name: 'IT guides', departmentId: itDept });
    const res = await post({ name: 'VPN', parentId: guides.id, departmentId: hrDept }).expect(422);
    expect(res.body).toMatchObject({ errors: [expect.objectContaining({ path: 'departmentId' })] });
    const vpn = await folder({ name: 'VPN', parentId: guides.id });
    await patch(vpn.id, { departmentId: hrDept }).expect(422);
    const missing = '00000000-0000-4000-8000-000000000099';
    await post({ name: 'X', parentId: missing }).expect(422);
    await post({ name: 'X', departmentId: missing }).expect(422);
  });

  it('a duplicate name under one parent answers 409; the same name elsewhere is fine', async () => {
    const a = await folder({ name: 'Forms' });
    const b = await folder({ name: 'Guides' });
    const res = await post({ name: 'forms' }).expect(409);
    expect(res.body).toMatchObject({ code: 'FOLDER_EXISTS' });
    await folder({ name: 'Forms', parentId: b.id });
    await post({ name: 'FORMS', parentId: b.id }).expect(409);
    await folder({ name: 'Forms', parentId: a.id });
    await patch(b.id, { name: 'Forms' }).expect(409);
  });

  it("changing a top-level folder's department moves its whole subtree and their documents", async () => {
    const guides = await folder({ name: 'IT guides', departmentId: itDept });
    const vpn = await folder({ name: 'VPN', parentId: guides.id });
    const mac = await folder({ name: 'Mac', parentId: vpn.id });
    const other = await folder({ name: 'Other', departmentId: itDept });
    await insertDocument(vpn.id, itDept);
    await insertDocument(mac.id, itDept);
    await insertDocument(other.id, itDept);

    const moved = (await patch(guides.id, { departmentId: hrDept }).expect(200)).body as FolderBody;
    expect(moved.department).toEqual({ id: hrDept, name: 'HR' });
    const folders = await scoped.query<{ name: string; department_id: string }>(
      'select name, department_id from document_folders order by name',
    );
    expect(folders.rows).toEqual([
      { name: 'IT guides', department_id: hrDept },
      { name: 'Mac', department_id: hrDept },
      { name: 'Other', department_id: itDept },
      { name: 'VPN', department_id: hrDept },
    ]);
    expect((await departmentsOf('documents')).sort()).toEqual([hrDept, hrDept, itDept].sort());

    await patch(guides.id, { departmentId: null }).expect(200);
    expect(await departmentsOf('documents')).toEqual([null, null, itDept]);
  });

  it("an employee sees workspace-wide folders and their own department's, never another department's", async () => {
    const policies = await folder({ name: 'Policies' });
    const guides = await folder({ name: 'IT guides', departmentId: itDept });
    await folder({ name: 'VPN', parentId: guides.id });
    const hr = await folder({ name: 'HR forms', departmentId: hrDept });
    await folder({ name: 'Payroll', parentId: hr.id });
    await insertDocument(policies.id, null);
    await insertDocument(hr.id, hrDept);

    const forErin = (await request(app).get(PUBLIC).set(as(erin)).expect(200)).body as {
      items: FolderBody[];
    };
    expect(forErin.items.map((f) => [f.name, f.documentCount])).toEqual([
      ['IT guides', 0],
      ['Policies', 1],
      ['VPN', 0],
    ]);
    const forAdmin = (await request(app).get(PUBLIC).set(as(admin)).expect(200)).body as {
      items: FolderBody[];
    };
    expect(forAdmin.items.map((f) => [f.name, f.documentCount])).toEqual([
      ['HR forms', 1],
      ['IT guides', 0],
      ['Payroll', 0],
      ['Policies', 1],
      ['VPN', 0],
    ]);
  });

  it('deleting a folder with a subfolder or a document answers 409; an empty one is deleted', async () => {
    const parent = await folder({ name: 'Parent' });
    const child = await folder({ name: 'Child', parentId: parent.id });
    const withDoc = await folder({ name: 'With doc' });
    await insertDocument(withDoc.id, null);
    const res = await del(parent.id).expect(409);
    expect(res.body).toMatchObject({ code: 'FOLDER_NOT_EMPTY' });
    await del(withDoc.id).expect(409);
    await del(child.id).expect(204);
    await del(parent.id).expect(204);
    await del(parent.id).expect(404);
  });

  it('an employee gets 403 on the admin routes', async () => {
    const f = await folder({ name: 'Policies' });
    await post({ name: 'Mine' }, erin).expect(403);
    await patch(f.id, { name: 'Mine' }, erin).expect(403);
    await del(f.id, erin).expect(403);
  });
});

describe('re-scoping a folder while something is added deeper in its tree', () => {
  /**
   * Runs `first` in a transaction up to its `hold`, starts `second` (which blocks on first's lock),
   * then lets first commit and waits for both.
   */
  async function race(
    first: (tx: Queryable) => Promise<void>,
    second: (tx: Queryable) => Promise<void>,
  ): Promise<void> {
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let ready = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      ready = resolve;
    });
    const one = scoped.withTransaction(async (tx) => {
      await first(tx);
      ready();
      await gate;
    });
    await held;
    const two = scoped.withTransaction(second);
    await new Promise((resolve) => setTimeout(resolve, 300));
    release();
    await Promise.all([one, two]);
  }

  async function tree(): Promise<{ top: string; sub: string }> {
    const { rows: top } = await scoped.query<{ id: string }>(
      `insert into document_folders (name) values ('Top') returning id`,
    );
    const { rows: sub } = await scoped.query<{ id: string }>(
      `insert into document_folders (name, parent_id) values ('Sub', $1) returning id`,
      [top[0]!.id],
    );
    return { top: top[0]!.id, sub: sub[0]!.id };
  }

  const rescope = (top: string) => async (tx: Queryable) => {
    await repo.lockFolder(tx, top);
    await repo.setSubtreeDepartment(tx, top, hrDept);
  };

  it('a document filed in a subfolder at the same moment takes the new department', async () => {
    const { top, sub } = await tree();
    await race(async (tx) => {
      const folder = await repo.shareLockFolder(tx, sub);
      await repo.insertDocument(tx, {
        id: randomUUID(),
        folderId: sub,
        departmentId: folder?.departmentId ?? null,
        title: 'Salaries',
        description: '',
        createdBy: admin.id,
        at: clock.now(),
      });
    }, rescope(top));
    const { rows } = await scoped.query<{ dept: string | null }>(
      `select department_id as dept from documents where title = 'Salaries'`,
    );
    expect(rows).toEqual([{ dept: hrDept }]);
  });

  it('a subfolder created below a subfolder at the same moment takes the new department', async () => {
    const { top, sub } = await tree();
    await race(async (tx) => {
      const parent = await repo.lockFolder(tx, sub);
      await repo.insertFolder(tx, {
        name: 'Deep',
        parentId: sub,
        departmentId: parent?.departmentId ?? null,
        at: clock.now(),
      });
    }, rescope(top));
    const { rows } = await scoped.query<{ name: string; dept: string | null }>(
      `select name, department_id as dept from document_folders order by name`,
    );
    expect(rows).toEqual([
      { name: 'Deep', dept: hrDept },
      { name: 'Sub', dept: hrDept },
      { name: 'Top', dept: hrDept },
    ]);
  });
});
