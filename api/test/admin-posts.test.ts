import request from 'supertest';
import type { Express } from 'express';
import { FixedClock } from '../src/lib/clock';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const BASE = '/api/v1/admin/posts';
const NOW = '2026-12-10T09:00:00.000Z';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const db = getTestDb();

let clock: FixedClock;
let app: Express;
let deptD: string;
let deptE: string;
let admin: UserRow;
let admin2: UserRow;
let d1: UserRow;
let dGone: UserRow;
let e1: UserRow;

async function createDepartment(name: string, slug: string): Promise<string> {
  const { rows } = await db
    .forOrg(TEST_ORG_ID)
    .query<{ id: string }>(`insert into departments (name, slug) values ($1, $2) returning id`, [
      name,
      slug,
    ]);
  return rows[0]!.id;
}

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(NOW);
  ({ app } = buildTestApp({ clock }));
  deptD = await createDepartment('Dispatch', 'dispatch');
  deptE = await createDepartment('Estates', 'estates');
  admin = (
    await createUser(db, {
      role: 'admin',
      email: 'ada@staffhub.test',
      fullName: 'Ada Admin',
      departmentId: deptD,
    })
  ).user;
  admin2 = (await createUser(db, { role: 'admin', email: 'abe@staffhub.test' })).user;
  d1 = (await createUser(db, { email: 'dee@staffhub.test', departmentId: deptD })).user;
  dGone = (
    await createUser(db, { email: 'gone@staffhub.test', departmentId: deptD, isActive: false })
  ).user;
  e1 = (await createUser(db, { email: 'eli@staffhub.test', departmentId: deptE })).user;
});

const as = (user: UserRow) => bearerFor(user, clock.now());
const post = (url: string, body?: object, user: UserRow = admin) =>
  request(app)
    .post(url)
    .set(as(user))
    .send(body ?? {});
const patch = (url: string, body: object, user: UserRow = admin) =>
  request(app).patch(url).set(as(user)).send(body);

interface PostBody {
  id: string;
  status: string;
  publishedAt: string | null;
}

async function createPost(body: Record<string, unknown> = {}): Promise<PostBody> {
  const res = await post(BASE, { kind: 'announcement', title: 'Fire drill', ...body }).expect(201);
  return res.body as PostBody;
}

async function notifiedUsers(): Promise<string[]> {
  const { rows } = await db
    .forOrg(TEST_ORG_ID)
    .query<{ user_id: string }>('select user_id from notifications order by user_id');
  return rows.map((r) => r.user_id);
}

async function audits(): Promise<{ action: string; changes: Record<string, unknown> }[]> {
  const { rows } = await db
    .forOrg(TEST_ORG_ID)
    .query<{ action: string; changes: Record<string, unknown> }>(
      `select action, changes from audit_log where entity_type = 'post' order by at, id`,
    );
  return rows;
}

const sorted = (ids: string[]): string[] => [...ids].sort();

describe('creating and editing', () => {
  it('creates a draft announcement and records post.created', async () => {
    const res = await post(BASE, {
      kind: 'announcement',
      title: '  Fire drill  ',
      summary: 'Friday at ten',
      bodyMd: '# Assemble in the car park',
      departmentId: deptD,
      isPinned: true,
      requiresAck: true,
    }).expect(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      kind: 'announcement',
      title: 'Fire drill',
      summary: 'Friday at ten',
      bodyMd: '# Assemble in the car park',
      coverUrl: null,
      department: { id: deptD, name: 'Dispatch', slug: 'dispatch' },
      isPinned: true,
      requiresAck: true,
      status: 'draft',
      publishedAt: null,
      author: { id: admin.id, fullName: 'Ada Admin', jobTitle: '', avatarUrl: null },
      acknowledgedCount: 0,
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect((await audits()).map((a) => a.action)).toEqual(['post.created']);
    const detail = await request(app).get(`${BASE}/${res.body.id}`).set(as(admin2)).expect(200);
    expect(detail.body).toEqual(res.body);
  });

  it('validates the fields', async () => {
    const long = await post(BASE, { kind: 'news', title: 'x'.repeat(201) }).expect(400);
    expect(long.body.code).toBe('VALIDATION_FAILED');
    await post(BASE, { kind: 'news', title: '   ' }).expect(400);
    await post(BASE, { kind: 'memo', title: 'X' }).expect(400);

    const ack = await post(BASE, { kind: 'news', title: 'X', requiresAck: true }).expect(422);
    expect(ack.body.errors).toEqual([{ path: 'requiresAck', message: expect.any(String) }]);

    const dept = await post(BASE, {
      kind: 'news',
      title: 'X',
      departmentId: '00000000-0000-4000-8000-000000000000',
    }).expect(422);
    expect(dept.body.errors).toEqual([{ path: 'departmentId', message: expect.any(String) }]);

    const news = await createPost({ kind: 'news' });
    await patch(`${BASE}/${news.id}`, { requiresAck: true }).expect(422);
  });

  it('edits a post and records only the changed fields', async () => {
    const created = await createPost({ bodyMd: 'Old body' });
    clock.advance(60_000);
    const res = await patch(`${BASE}/${created.id}`, {
      title: 'Evacuation drill',
      bodyMd: 'New body',
      departmentId: deptE,
    }).expect(200);
    expect(res.body).toMatchObject({
      title: 'Evacuation drill',
      bodyMd: 'New body',
      department: { id: deptE },
    });
    const updated = (await audits()).at(-1)!;
    expect(updated.action).toBe('post.updated');
    expect(updated.changes).toEqual({
      before: { title: 'Fire drill', departmentId: null },
      after: { title: 'Evacuation drill', departmentId: deptE },
      bodyChanged: true,
    });
    expect(JSON.stringify(updated.changes)).not.toContain('New body');

    const cleared = await patch(`${BASE}/${created.id}`, { departmentId: null }).expect(200);
    expect(cleared.body.department).toBeNull();
    await patch(`${BASE}/00000000-0000-4000-8000-000000000000`, { title: 'X' }).expect(404);
  });
});

describe('publishing', () => {
  it('publishing an announcement for everyone notifies every active user except the author, once', async () => {
    const created = await createPost({ summary: 'Friday at ten' });
    clock.advance(1000);
    const res = await post(`${BASE}/${created.id}/publish`).expect(200);
    expect(res.body).toMatchObject({
      status: 'published',
      publishedAt: '2026-12-10T09:00:01.000Z',
    });
    expect(await notifiedUsers()).toEqual(sorted([admin2.id, d1.id, e1.id]));
    expect(await notifiedUsers()).not.toContain(dGone.id);
    clock.advance(1000);
    const { rows } = await db
      .forOrg(TEST_ORG_ID)
      .query<{ type: string; title: string; body: string; link: string }>(
        'select type, title, body, link from notifications where user_id = $1',
        [d1.id],
      );
    expect(rows).toEqual([
      {
        type: 'announcement.published',
        title: 'Fire drill',
        body: 'Friday at ten',
        link: `/posts/${created.id}`,
      },
    ]);

    await post(`${BASE}/${created.id}/unpublish`).expect(200);
    clock.advance(1000);
    await post(`${BASE}/${created.id}/publish`).expect(200);
    expect(await notifiedUsers()).toHaveLength(3);
    expect((await audits()).map((a) => a.action)).toEqual([
      'post.created',
      'post.published',
      'post.unpublished',
      'post.published',
    ]);
  });

  it("publishing a department announcement notifies only that department's active members", async () => {
    const created = await createPost({ departmentId: deptD });
    await post(`${BASE}/${created.id}/publish`).expect(200);
    expect(await notifiedUsers()).toEqual([d1.id]);
  });

  it('publishing news notifies nobody', async () => {
    const created = await createPost({ kind: 'news' });
    await post(`${BASE}/${created.id}/publish`).expect(200);
    expect(await notifiedUsers()).toEqual([]);
  });

  it('a scheduled publish stores the time and notifies nobody yet', async () => {
    const created = await createPost();
    const at = new Date(Date.parse(NOW) + DAY).toISOString();
    const res = await post(`${BASE}/${created.id}/publish`, { publishedAt: at }).expect(200);
    expect(res.body).toMatchObject({ status: 'published', publishedAt: at });
    expect(await notifiedUsers()).toEqual([]);
  });

  it('publish refuses a time in the past or more than 365 days ahead with 422, and a published post with 409 POST_INVALID_TRANSITION', async () => {
    const created = await createPost();
    const past = await post(`${BASE}/${created.id}/publish`, {
      publishedAt: new Date(Date.parse(NOW) - 1000).toISOString(),
    }).expect(422);
    expect(past.body.errors).toEqual([{ path: 'publishedAt', message: expect.any(String) }]);
    await post(`${BASE}/${created.id}/publish`, {
      publishedAt: new Date(Date.parse(NOW) + 366 * DAY).toISOString(),
    }).expect(422);
    await post(`${BASE}/${created.id}/publish`, { publishedAt: 'tomorrow' }).expect(400);

    await post(`${BASE}/${created.id}/publish`).expect(200);
    const again = await post(`${BASE}/${created.id}/publish`).expect(409);
    expect(again.body.code).toBe('POST_INVALID_TRANSITION');
  });

  it('archive only from published, unpublish from published or archived; each records its audit action', async () => {
    const created = await createPost();
    expect((await post(`${BASE}/${created.id}/archive`).expect(409)).body.code).toBe(
      'POST_INVALID_TRANSITION',
    );
    expect((await post(`${BASE}/${created.id}/unpublish`).expect(409)).body.code).toBe(
      'POST_INVALID_TRANSITION',
    );
    clock.advance(1000);
    await post(`${BASE}/${created.id}/publish`).expect(200);
    clock.advance(1000);
    const archived = await post(`${BASE}/${created.id}/archive`).expect(200);
    expect(archived.body.status).toBe('archived');
    await post(`${BASE}/${created.id}/archive`).expect(409);
    clock.advance(1000);
    const draft = await post(`${BASE}/${created.id}/unpublish`).expect(200);
    expect(draft.body.status).toBe('draft');
    expect((await audits()).map((a) => a.action)).toEqual([
      'post.created',
      'post.published',
      'post.archived',
      'post.unpublished',
    ]);
    await post(`${BASE}/00000000-0000-4000-8000-000000000000/publish`).expect(404);
  });
});

describe('listing and deleting', () => {
  it('the list filters by status, including scheduled, by kind, by department and by text', async () => {
    const draft = await createPost({ kind: 'news', title: 'Canteen menu' });
    clock.advance(1000);
    const live = await createPost({ title: 'Quarterly results', departmentId: deptD });
    await post(`${BASE}/${live.id}/publish`).expect(200);
    clock.advance(1000);
    const later = await createPost({ title: 'Parking changes' });
    await post(`${BASE}/${later.id}/publish`, {
      publishedAt: new Date(Date.parse(NOW) + HOUR).toISOString(),
    }).expect(200);
    clock.advance(1000);
    const old = await createPost({ kind: 'news', title: 'Old news' });
    await post(`${BASE}/${old.id}/publish`).expect(200);
    await post(`${BASE}/${old.id}/archive`).expect(200);

    const ids = async (query: Record<string, string>): Promise<string[]> => {
      const res = await request(app).get(BASE).query(query).set(as(admin)).expect(200);
      return (res.body as { items: { id: string }[] }).items.map((i) => i.id);
    };
    expect(await ids({})).toEqual([old.id, later.id, live.id, draft.id]);
    expect(await ids({ status: 'draft' })).toEqual([draft.id]);
    expect(await ids({ status: 'published' })).toEqual([live.id]);
    expect(await ids({ status: 'scheduled' })).toEqual([later.id]);
    expect(await ids({ status: 'archived' })).toEqual([old.id]);
    expect(await ids({ kind: 'news' })).toEqual([old.id, draft.id]);
    expect(await ids({ departmentId: deptD })).toEqual([live.id]);
    expect(await ids({ q: 'quarter' })).toEqual([live.id]);

    const page = await request(app).get(BASE).query({ pageSize: '1' }).set(as(admin)).expect(200);
    expect(page.body).toMatchObject({ page: 1, pageSize: 1, total: 4 });
    expect(page.body.items[0]).not.toHaveProperty('bodyMd');
    await request(app).get(BASE).query({ status: 'gone' }).set(as(admin)).expect(400);
  });

  it('an employee gets 403 on every admin posts route', async () => {
    const created = await createPost();
    const id = created.id;
    await request(app).get(BASE).set(as(d1)).expect(403);
    await post(BASE, { kind: 'news', title: 'X' }, d1).expect(403);
    await request(app).get(`${BASE}/${id}`).set(as(d1)).expect(403);
    await patch(`${BASE}/${id}`, { title: 'X' }, d1).expect(403);
    await request(app).delete(`${BASE}/${id}`).set(as(d1)).expect(403);
    for (const action of ['publish', 'unpublish', 'archive']) {
      await post(`${BASE}/${id}/${action}`, {}, d1).expect(403);
    }
  });

  it('delete removes the post and its acknowledgements and records post.deleted', async () => {
    const created = await createPost({ requiresAck: true });
    await post(`${BASE}/${created.id}/publish`).expect(200);
    await db
      .forOrg(TEST_ORG_ID)
      .query(
        `insert into post_acknowledgements (post_id, user_id, acknowledged_at) values ($1, $2, now())`,
        [created.id, d1.id],
      );
    clock.advance(1000);
    await request(app).delete(`${BASE}/${created.id}`).set(as(admin)).expect(204);
    await request(app).get(`${BASE}/${created.id}`).set(as(admin)).expect(404);
    const { rows } = await db
      .forOrg(TEST_ORG_ID)
      .query<{ n: number }>('select count(*)::int as n from post_acknowledgements');
    expect(rows[0]!.n).toBe(0);
    expect((await audits()).at(-1)).toMatchObject({
      action: 'post.deleted',
      changes: { before: { title: 'Fire drill', kind: 'announcement', status: 'published' } },
    });
    await request(app).delete(`${BASE}/${created.id}`).set(as(admin)).expect(404);
  });
});
