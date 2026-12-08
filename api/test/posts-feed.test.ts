import request from 'supertest';
import type { Express } from 'express';
import { FixedClock } from '../src/lib/clock';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { createOrg, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const FEED = '/api/v1/posts';
const ADMIN = '/api/v1/admin/posts';
const NOW = '2026-12-10T09:00:00.000Z';
const HOUR = 3_600_000;

const db = getTestDb();

let clock: FixedClock;
let app: Express;
let deptD: string;
let deptE: string;
let admin: UserRow;
let d1: UserRow;
let d2: UserRow;
let e1: UserRow;
let n1: UserRow;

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
  admin = (await createUser(db, { role: 'admin', email: 'ada@staffhub.test', fullName: 'Ada' }))
    .user;
  d1 = (await createUser(db, { email: 'dee@staffhub.test', fullName: 'Dee', departmentId: deptD }))
    .user;
  d2 = (await createUser(db, { email: 'dan@staffhub.test', fullName: 'Dan', departmentId: deptD }))
    .user;
  e1 = (await createUser(db, { email: 'eli@staffhub.test', fullName: 'Eli', departmentId: deptE }))
    .user;
  n1 = (await createUser(db, { email: 'nia@staffhub.test', fullName: 'Nia' })).user;
});

const as = (user: UserRow) => bearerFor(user, clock.now());

interface Draft {
  kind?: 'news' | 'announcement';
  title: string;
  summary?: string;
  bodyMd?: string;
  departmentId?: string | null;
  isPinned?: boolean;
  requiresAck?: boolean;
}

/** Creates a post through the admin API and leaves it as a draft. */
async function draft(input: Draft): Promise<string> {
  const res = await request(app)
    .post(ADMIN)
    .set(as(admin))
    .send({ kind: 'announcement', ...input })
    .expect(201);
  return (res.body as { id: string }).id;
}

/** Creates and publishes a post, now or at the given time. */
async function published(input: Draft, publishedAt?: string): Promise<string> {
  const id = await draft(input);
  await request(app)
    .post(`${ADMIN}/${id}/publish`)
    .set(as(admin))
    .send(publishedAt ? { publishedAt } : {})
    .expect(200);
  return id;
}

async function feedTitles(user: UserRow, query: Record<string, string> = {}): Promise<string[]> {
  const res = await request(app).get(FEED).query(query).set(as(user)).expect(200);
  return (res.body as { items: { title: string }[] }).items.map((i) => i.title);
}

const acknowledge = (user: UserRow, id: string) =>
  request(app).post(`${FEED}/${id}/acknowledge`).set(as(user));

describe('GET /api/v1/posts', () => {
  it("shows only published posts for everyone or the caller's department, pinned first, then newest", async () => {
    await published({ title: 'Older everyone' });
    clock.advance(1000);
    await published({ title: 'Pinned everyone', isPinned: true });
    clock.advance(1000);
    await published({ title: 'Dispatch only', departmentId: deptD, kind: 'news' });
    clock.advance(1000);
    await published({ title: 'Estates only', departmentId: deptE });
    clock.advance(1000);
    await draft({ title: 'Still a draft' });
    const archivedId = await published({ title: 'Archived' });
    await request(app).post(`${ADMIN}/${archivedId}/archive`).set(as(admin)).expect(200);

    expect(await feedTitles(d1)).toEqual(['Pinned everyone', 'Dispatch only', 'Older everyone']);
    expect(await feedTitles(e1)).toEqual(['Pinned everyone', 'Estates only', 'Older everyone']);

    const res = await request(app).get(FEED).set(as(d1)).expect(200);
    expect(res.body).toMatchObject({ page: 1, pageSize: 20, total: 3 });
    expect(res.body.items[1]).toEqual({
      id: expect.any(String),
      kind: 'news',
      title: 'Dispatch only',
      summary: '',
      coverUrl: null,
      department: { id: deptD, name: 'Dispatch', slug: 'dispatch' },
      isPinned: false,
      requiresAck: false,
      publishedAt: '2026-12-10T09:00:02.000Z',
      author: { id: admin.id, fullName: 'Ada', jobTitle: '', avatarUrl: null },
      acknowledgedAt: null,
    });
    expect(res.body.items[1]).not.toHaveProperty('bodyMd');
    await request(app).get(FEED).expect(401);
  });

  it('a scheduled post is invisible until published_at and visible at exactly published_at', async () => {
    const at = new Date(Date.parse(NOW) + HOUR).toISOString();
    const id = await published({ title: 'Parking changes' }, at);
    expect(await feedTitles(d1)).toEqual([]);
    await request(app).get(`${FEED}/${id}`).set(as(d1)).expect(404);

    clock.advance(HOUR - 1);
    expect(await feedTitles(d1)).toEqual([]);
    await request(app).get(`${FEED}/${id}`).set(as(d1)).expect(404);

    clock.advance(1);
    expect(await feedTitles(d1)).toEqual(['Parking changes']);
    const detail = await request(app).get(`${FEED}/${id}`).set(as(d1)).expect(200);
    expect(detail.body).toMatchObject({ id, publishedAt: at, bodyMd: '' });
  });

  it('a department post is invisible to other departments in the list, the detail and acknowledge', async () => {
    const id = await published({ title: 'Dispatch rota', departmentId: deptD, requiresAck: true });
    expect(await feedTitles(e1)).toEqual([]);
    expect((await request(app).get(`${FEED}/${id}`).set(as(e1)).expect(404)).body.code).toBe(
      'NOT_FOUND',
    );
    await acknowledge(e1, id).expect(404);
    await request(app).get(`${FEED}/${id}`).set(as(d1)).expect(200);
  });

  it('someone without a department sees only posts for everyone, and moving department changes the feed at once', async () => {
    await published({ title: 'Everyone' });
    await published({ title: 'Dispatch only', departmentId: deptD });
    await published({ title: 'Estates only', departmentId: deptE });
    expect(await feedTitles(n1)).toEqual(['Everyone']);
    expect(sorted(await feedTitles(d1))).toEqual(['Dispatch only', 'Everyone']);

    await request(app)
      .patch(`/api/v1/admin/users/${d1.id}`)
      .set(as(admin))
      .send({ departmentId: deptE })
      .expect(200);
    // The same token: the department comes from the database on every request.
    expect(sorted(await feedTitles(d1))).toEqual(['Estates only', 'Everyone']);
  });

  it('filters by kind and searches title, summary and body by prefix', async () => {
    await published({ title: 'Results', kind: 'news', bodyMd: 'Our quarterly numbers are in.' });
    await published({ title: 'Fire drill', summary: 'Friday morning' });
    expect(await feedTitles(d1, { kind: 'news' })).toEqual(['Results']);
    expect(await feedTitles(d1, { kind: 'announcement' })).toEqual(['Fire drill']);
    expect(await feedTitles(d1, { q: 'quarter' })).toEqual(['Results']);
    expect(await feedTitles(d1, { q: 'fri' })).toEqual(['Fire drill']);
    expect(sorted(await feedTitles(d1, { q: '&|!' }))).toEqual(['Fire drill', 'Results']);
    await request(app)
      .get(FEED)
      .query({ q: 'x'.repeat(101) })
      .set(as(d1))
      .expect(400);
    await request(app).get(FEED).query({ kind: 'memo' }).set(as(d1)).expect(400);
  });
});

describe('POST /api/v1/posts/:id/acknowledge', () => {
  it('acknowledging records the time once; a repeat returns the first time; two at once both answer 200 with one row', async () => {
    const id = await published({ title: 'Policy update', requiresAck: true });
    const first = await acknowledge(d1, id).expect(200);
    expect(first.body).toEqual({ acknowledgedAt: NOW });
    clock.advance(60_000);
    const repeat = await acknowledge(d1, id).expect(200);
    expect(repeat.body).toEqual({ acknowledgedAt: NOW });

    const [a, b] = await Promise.all([acknowledge(d2, id), acknowledge(d2, id)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body).toEqual(b.body);
    const { rows } = await db
      .forOrg(TEST_ORG_ID)
      .query<{ n: number }>(
        'select count(*)::int as n from post_acknowledgements where post_id = $1 and user_id = $2',
        [id, d2.id],
      );
    expect(rows[0]!.n).toBe(1);
  });

  it("acknowledging a draft, a scheduled post, an archived post or another workspace's post answers 404; a post that needs no acknowledgement answers 409 ACK_NOT_REQUIRED", async () => {
    const draftId = await draft({ title: 'Draft', requiresAck: true });
    const scheduledId = await published(
      { title: 'Later', requiresAck: true },
      new Date(Date.parse(NOW) + HOUR).toISOString(),
    );
    const archivedId = await published({ title: 'Archived', requiresAck: true });
    await request(app).post(`${ADMIN}/${archivedId}/archive`).set(as(admin)).expect(200);
    for (const id of [draftId, scheduledId, archivedId]) await acknowledge(d1, id).expect(404);

    const other = await createOrg({ slug: 'other-org' });
    const { rows } = await db.forOrg(other.id).query<{ id: string }>(
      `insert into posts (kind, title, requires_ack, status, published_at)
         values ('announcement', 'Elsewhere', true, 'published', $1) returning id`,
      [new Date(NOW)],
    );
    await acknowledge(d1, rows[0]!.id).expect(404);
    await acknowledge(d1, 'not-a-uuid').expect(400);

    const plain = await published({ title: 'Just news', kind: 'news' });
    expect((await acknowledge(d1, plain).expect(409)).body.code).toBe('ACK_NOT_REQUIRED');
  });

  it("the list shows the caller's own acknowledgement only", async () => {
    const id = await published({ title: 'Policy update', requiresAck: true });
    await acknowledge(d1, id).expect(200);
    const mine = await request(app).get(FEED).set(as(d1)).expect(200);
    expect(mine.body.items[0]).toMatchObject({ id, acknowledgedAt: NOW });
    const theirs = await request(app).get(FEED).set(as(d2)).expect(200);
    expect(theirs.body.items[0]).toMatchObject({ id, acknowledgedAt: null });
    const detail = await request(app).get(`${FEED}/${id}`).set(as(d1)).expect(200);
    expect(detail.body.acknowledgedAt).toBe(NOW);
  });
});

describe('GET /api/v1/admin/posts/:id/acknowledgements', () => {
  it('read statistics count acknowledgements out of the active audience, list every acknowledgement oldest first and the active members still pending', async () => {
    const leaver = (
      await createUser(db, { email: 'lee@staffhub.test', fullName: 'Lee', departmentId: deptD })
    ).user;
    const id = await published({
      title: 'Dispatch policy',
      departmentId: deptD,
      requiresAck: true,
    });
    await acknowledge(leaver, id).expect(200);
    clock.advance(60_000);
    await acknowledge(d1, id).expect(200);
    await request(app)
      .post(`/api/v1/admin/users/${leaver.id}/deactivate`)
      .set(as(admin))
      .expect(200);

    const res = await request(app)
      .get(`${ADMIN}/${id}/acknowledgements`)
      .set(as(admin))
      .expect(200);
    const summary = (u: UserRow, name: string) => ({
      id: u.id,
      fullName: name,
      jobTitle: '',
      avatarUrl: null,
    });
    expect(res.body).toEqual({
      audienceCount: 2,
      acknowledgedCount: 1,
      acknowledged: [
        { user: summary(leaver, 'Lee'), acknowledgedAt: NOW },
        { user: summary(d1, 'Dee'), acknowledgedAt: '2026-12-10T09:01:00.000Z' },
      ],
      pending: [summary(d2, 'Dan')],
    });
    // The headline count is out of today's audience, so it never reads "all done" with people pending.
    const stats = res.body as {
      audienceCount: number;
      acknowledgedCount: number;
      pending: unknown[];
    };
    expect(stats.acknowledgedCount + stats.pending.length).toBe(stats.audienceCount);
    const detail = await request(app).get(`${ADMIN}/${id}`).set(as(admin)).expect(200);
    expect(detail.body.acknowledgedCount).toBe(1);
    await request(app)
      .get(`${ADMIN}/00000000-0000-4000-8000-000000000000/acknowledgements`)
      .set(as(admin))
      .expect(404);
  });

  it('an employee gets 403 on the read statistics', async () => {
    const id = await published({ title: 'Policy', requiresAck: true });
    await request(app).get(`${ADMIN}/${id}/acknowledgements`).set(as(d1)).expect(403);
  });
});

function sorted(values: string[]): string[] {
  return [...values].sort();
}
