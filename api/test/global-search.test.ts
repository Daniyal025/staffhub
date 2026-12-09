import request from 'supertest';
import type { Express } from 'express';
import { FixedClock } from '../src/lib/clock';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const NOW = '2026-12-09T09:00:00.000Z';
const HOUR = 3_600_000;

const db = getTestDb();
const scoped = db.forOrg(TEST_ORG_ID);

let clock: FixedClock;
let app: Express;
let admin: UserRow;
let erin: UserRow;
let itDept: string;
let hrDept: string;

interface Results {
  people: { id: string; fullName: string; department: { id: string; name: string } | null }[];
  posts: { id: string; kind: string; title: string; summary: string; publishedAt: string }[];
  documents: {
    id: string;
    title: string;
    folder: { id: string; name: string } | null;
    updatedAt: string;
  }[];
}

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(NOW);
  ({ app } = buildTestApp({ clock }));
  const { rows } = await scoped.query<{ id: string; slug: string }>(
    `insert into departments (name, slug) values ('IT', 'it'), ('HR', 'hr') returning id, slug`,
  );
  itDept = rows.find((r) => r.slug === 'it')!.id;
  hrDept = rows.find((r) => r.slug === 'hr')!.id;
  admin = (await createUser(db, { role: 'admin', fullName: 'Ada Admin', departmentId: hrDept }))
    .user;
  erin = (await createUser(db, { fullName: 'Erin', departmentId: itDept })).user;
});

const as = (user: UserRow) => bearerFor(user, clock.now());
async function search(q: string, user: UserRow = erin, limit?: number): Promise<Results> {
  const query: Record<string, string> = { q };
  if (limit !== undefined) query.limit = String(limit);
  return (await request(app).get('/api/v1/search').query(query).set(as(user)).expect(200))
    .body as Results;
}

async function post(p: {
  title: string;
  summary?: string;
  status?: string;
  hoursAgo?: number;
  departmentId?: string | null;
}): Promise<void> {
  await scoped.query(
    `insert into posts (kind, title, summary, status, published_at, department_id)
     values ('news', $1, $2, $3, $4, $5)`,
    [
      p.title,
      p.summary ?? '',
      p.status ?? 'published',
      p.status === 'draft' ? null : new Date(Date.parse(NOW) - (p.hoursAgo ?? 1) * HOUR),
      p.departmentId ?? null,
    ],
  );
}

async function documentIn(title: string, folderName: string | null, departmentId: string | null) {
  let folderId: string | null = null;
  if (folderName) {
    const { rows } = await scoped.query<{ id: string }>(
      `insert into document_folders (name, department_id) values ($1, $2) returning id`,
      [folderName, departmentId],
    );
    folderId = rows[0]!.id;
  }
  await scoped.query(
    `insert into documents (folder_id, department_id, title) values ($1, $2, $3)`,
    [folderId, departmentId, title],
  );
}

describe('GET /api/v1/search', () => {
  it('one query finds a person, a post and a document', async () => {
    const zara = (await createUser(db, { fullName: 'Zara Quill', departmentId: itDept })).user;
    await post({ title: 'Quill pens arrive', summary: 'New stationery' });
    await documentIn('Quill ordering guide', 'Supplies', null);
    await post({ title: 'Unrelated news' });

    const body = await search('quill');
    expect(body.people).toEqual([
      expect.objectContaining({
        id: zara.id,
        fullName: 'Zara Quill',
        department: { id: itDept, name: 'IT' },
      }),
    ]);
    expect(body.posts).toEqual([
      {
        id: expect.any(String),
        kind: 'news',
        title: 'Quill pens arrive',
        summary: 'New stationery',
        publishedAt: new Date(Date.parse(NOW) - HOUR).toISOString(),
      },
    ]);
    expect(body.documents).toEqual([
      {
        id: expect.any(String),
        title: 'Quill ordering guide',
        folder: { id: expect.any(String), name: 'Supplies' },
        updatedAt: expect.any(String),
      },
    ]);
    // A prefix matches too.
    expect((await search('qui')).people.map((p) => p.fullName)).toEqual(['Zara Quill']);
  });

  it("inactive people, drafts, scheduled posts and another department's posts and documents never appear", async () => {
    await createUser(db, { fullName: 'Kestrel Gone', isActive: false });
    await post({ title: 'Kestrel draft', status: 'draft' });
    await post({ title: 'Kestrel scheduled', hoursAgo: -5 });
    await post({ title: 'Kestrel for HR', departmentId: hrDept });
    await post({ title: 'Kestrel for IT', departmentId: itDept });
    await documentIn('Kestrel HR handbook', 'HR forms', hrDept);
    await documentIn('Kestrel IT handbook', 'IT guides', itDept);

    const body = await search('kestrel');
    expect(body.people).toEqual([]);
    expect(body.posts.map((p) => p.title)).toEqual(['Kestrel for IT']);
    expect(body.documents.map((d) => d.title)).toEqual(['Kestrel IT handbook']);
  });

  it('an admin finds a scoped document that an employee cannot', async () => {
    await documentIn('Payroll calendar', 'Payroll', hrDept);
    expect((await search('payroll')).documents).toEqual([]);
    expect((await search('payroll', admin)).documents.map((d) => d.title)).toEqual([
      'Payroll calendar',
    ]);
  });

  it('limit caps each group; q with no letters gives empty groups; a missing q answers 400', async () => {
    for (let i = 0; i < 7; i += 1) {
      await createUser(db, { fullName: `Marlin ${String(i)}` });
      await post({ title: `Marlin post ${String(i)}`, hoursAgo: i + 1 });
      await documentIn(`Marlin doc ${String(i)}`, null, null);
    }
    const capped = await search('marlin', erin, 2);
    expect([capped.people.length, capped.posts.length, capped.documents.length]).toEqual([2, 2, 2]);
    const byDefault = await search('marlin');
    expect([byDefault.people.length, byDefault.posts.length, byDefault.documents.length]).toEqual([
      5, 5, 5,
    ]);
    expect(await search('!!! ???')).toEqual({ people: [], posts: [], documents: [] });

    const missing = await request(app).get('/api/v1/search').set(as(erin)).expect(400);
    expect(missing.body).toMatchObject({ errors: [expect.objectContaining({ path: 'q' })] });
    await request(app).get('/api/v1/search').query({ q: 'x', limit: 21 }).set(as(erin)).expect(400);
    await request(app).get('/api/v1/search').query({ q: 'x' }).expect(401);
  });
});
