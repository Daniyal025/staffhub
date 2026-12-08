import type { Queryable } from '../../db/db';
import { ANNOUNCEMENT_NOTIFICATION_TYPE } from '../../modules/posts/announcement-notifications';
import {
  DEMO_ADMIN_EMAIL,
  DEMO_EMPLOYEE_EMAIL,
  generatePeople,
  SEED_DEPARTMENTS,
  mulberry32,
  type SeedPerson,
} from './people';
import { generatePosts } from './posts';

/** What one run added to the workspace. Zero everywhere when it was already seeded. */
export interface SeedResult {
  departments: number;
  users: number;
  managers: number;
  heads: number;
  owners: number;
  posts: number;
}

export interface SeedWorkspaceInput {
  /** Picks the generated people: the same seed always gives the same people. */
  seed: number;
  /** The password hash both demo accounts get. Sandboxes pass UNUSABLE_PASSWORD_HASH. */
  demoPasswordHash: string;
  /** Posts are dated relative to this time. */
  now: Date;
}

/** Not a valid argon2 hash, so verification fails and nobody can sign in with a password. */
export const UNUSABLE_PASSWORD_HASH = '!seeded';

async function seedDepartments(q: Queryable): Promise<number> {
  let created = 0;
  for (const d of SEED_DEPARTMENTS) {
    const res = await q.query(
      `insert into departments (name, slug, description) values ($1, $2, $3)
       on conflict (org_id, slug) do nothing`,
      [d.name, d.slug, d.description],
    );
    created += res.rowCount ?? 0;
  }
  return created;
}

async function seedDemoUsers(q: Queryable, passwordHash: string): Promise<number> {
  const users = [
    {
      email: DEMO_ADMIN_EMAIL,
      fullName: 'Alex Morgan',
      jobTitle: 'Intranet Administrator',
      role: 'admin',
      dept: 'people-culture',
    },
    {
      email: DEMO_EMPLOYEE_EMAIL,
      fullName: 'Sam Rivera',
      jobTitle: 'Service Desk Analyst',
      role: 'employee',
      dept: 'it-services',
    },
  ];
  let created = 0;
  for (const u of users) {
    const res = await q.query(
      `insert into users (email, password_hash, full_name, job_title, role, department_id)
       values ($1, $2, $3, $4, $5, (select id from departments where slug = $6))
       on conflict (org_id, email) do nothing`,
      [u.email, passwordHash, u.fullName, u.jobTitle, u.role, u.dept],
    );
    created += res.rowCount ?? 0;
  }
  return created;
}

/** First pass: insert people without reporting lines. Returns the emails that were new. */
async function seedPeople(q: Queryable, people: SeedPerson[]): Promise<Set<string>> {
  const inserted = new Set<string>();
  for (const p of people) {
    const res = await q.query(
      `insert into users
         (email, password_hash, full_name, job_title, phone, extension, location,
          department_id, role, hired_on)
       values ($1, $2, $3, $4, $5, $6, $7,
               (select id from departments where slug = $8), 'employee', $9)
       on conflict (org_id, email) do nothing`,
      [
        p.email,
        UNUSABLE_PASSWORD_HASH,
        p.fullName,
        p.jobTitle,
        p.phone,
        p.extension,
        p.location,
        p.departmentSlug,
        p.hiredOn,
      ],
    );
    if ((res.rowCount ?? 0) > 0) inserted.add(p.email);
  }
  return inserted;
}

/** Fills a manager only where none is set, so edits made later are never overwritten. */
async function setManager(q: Queryable, email: string, managerEmail: string): Promise<number> {
  const res = await q.query(
    `update users set manager_id = (select id from users where email = $2)
     where email = $1 and manager_id is null`,
    [email, managerEmail],
  );
  return res.rowCount ?? 0;
}

/** Fills a department head only where none is set. */
async function setHead(q: Queryable, slug: string, headEmail: string): Promise<number> {
  const res = await q.query(
    `update departments set head_user_id = (select id from users where email = $2)
     where slug = $1 and head_user_id is null`,
    [slug, headEmail],
  );
  return res.rowCount ?? 0;
}

/** Second pass: reporting lines and department heads, by email. */
async function linkPeople(
  q: Queryable,
  people: SeedPerson[],
  inserted: Set<string>,
): Promise<{ managers: number; heads: number }> {
  let managers = 0;
  let heads = 0;
  for (const p of people) {
    if (inserted.has(p.email) && p.managerEmail !== null) {
      managers += await setManager(q, p.email, p.managerEmail);
    }
    if (p.isHead) heads += await setHead(q, p.departmentSlug, p.email);
  }
  // The demo admin heads People & Culture; its managers report to the admin via managerEmail.
  heads += await setHead(q, 'people-culture', DEMO_ADMIN_EMAIL);
  const itManager = people.find((p) => p.departmentSlug === 'it-services' && p.isManager);
  if (itManager) managers += await setManager(q, DEMO_EMPLOYEE_EMAIL, itManager.email);
  return { managers, heads };
}

/** Makes the demo admin the owner, unless the workspace already has one. */
async function setOwner(q: Queryable): Promise<number> {
  const res = await q.query(
    `update users set role = 'owner'
      where email = $1 and not exists (select 1 from users where role = 'owner')`,
    [DEMO_ADMIN_EMAIL],
  );
  return res.rowCount ?? 0;
}

interface InsertedPost {
  id: string;
  kind: string;
  title: string;
  summary: string;
  departmentId: string | null;
  requiresAck: boolean;
  publishedAt: Date | null;
}

interface SeededUser {
  id: string;
  email: string;
  departmentId: string | null;
}

const MINUTE_MS = 60_000;

/** Whether the post is live today and the user is in its audience. */
function sees(user: SeededUser, post: InsertedPost, now: Date): boolean {
  return (
    post.publishedAt !== null &&
    post.publishedAt <= now &&
    (post.departmentId === null || post.departmentId === user.departmentId)
  );
}

/**
 * The demo posts, written by the demo admin, in one insert. Past announcements count as already
 * notified, so the scheduled-announcement job leaves the back catalogue alone. About half of each
 * acknowledgement post's audience has acknowledged it; the demo employee never has, so the demo
 * always shows something to acknowledge. The demo employee has notifications for the three newest
 * announcements they can see, the newest unread. Runs only on a workspace with no posts yet.
 */
async function seedPosts(q: Queryable, seed: number, now: Date): Promise<number> {
  const { rows: existing } = await q.query('select 1 from posts limit 1');
  if (existing.length > 0) return 0;
  const { rows: users } = await q.query<SeededUser>(
    `select id, email, department_id as "departmentId" from users where is_active order by email`,
  );
  const admin = users.find((u) => u.email === DEMO_ADMIN_EMAIL);
  const employee = users.find((u) => u.email === DEMO_EMPLOYEE_EMAIL);

  const posts = generatePosts(seed, now);
  const { rows: inserted } = await q.query<InsertedPost>(
    `insert into posts
       (kind, title, summary, body_md, department_id, is_pinned, requires_ack, status,
        published_at, notified_at, author_id)
     select p.kind, p.title, p.summary, p.body_md, d.id, p.is_pinned, p.requires_ack, p.status,
            p.published_at,
            case when p.kind = 'announcement' and p.published_at <= $10 then p.published_at end,
            $11
       from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::boolean[],
                   $7::boolean[], $8::text[], $9::timestamptz[])
            as p(kind, title, summary, body_md, department_slug, is_pinned, requires_ack, status,
                 published_at)
       left join departments d on d.slug = p.department_slug
     returning id, kind, title, summary, department_id as "departmentId",
               requires_ack as "requiresAck", published_at as "publishedAt"`,
    [
      posts.map((p) => p.kind),
      posts.map((p) => p.title),
      posts.map((p) => p.summary),
      posts.map((p) => p.bodyMd),
      posts.map((p) => p.departmentSlug),
      posts.map((p) => p.isPinned),
      posts.map((p) => p.requiresAck),
      posts.map((p) => p.status),
      posts.map((p) => p.publishedAt),
      now,
      admin?.id ?? null,
    ],
  );
  // Ordered by title so the acknowledgements depend on the seed alone, not on insert order.
  const byTitle = [...inserted].sort((x, y) => (x.title < y.title ? -1 : 1));

  const rand = mulberry32(seed ^ 0x5eed);
  const ackPosts: string[] = [];
  const ackUsers: string[] = [];
  const ackTimes: Date[] = [];
  for (const post of byTitle) {
    if (!post.requiresAck || !post.publishedAt || post.publishedAt > now) continue;
    const spanMinutes = Math.floor((now.getTime() - post.publishedAt.getTime()) / MINUTE_MS);
    for (const user of users) {
      if (user === admin || user === employee || !sees(user, post, now)) continue;
      if (rand() >= 0.5) continue;
      const after = 1 + Math.floor(rand() * Math.max(spanMinutes - 1, 1));
      ackPosts.push(post.id);
      ackUsers.push(user.id);
      ackTimes.push(new Date(post.publishedAt.getTime() + after * MINUTE_MS));
    }
  }
  if (ackPosts.length > 0) {
    await q.query(
      `insert into post_acknowledgements (post_id, user_id, acknowledged_at)
       select * from unnest($1::uuid[], $2::uuid[], $3::timestamptz[])`,
      [ackPosts, ackUsers, ackTimes],
    );
  }

  if (employee) {
    const newest = inserted
      .filter((p) => p.kind === 'announcement' && sees(employee, p, now))
      .sort((x, y) => (y.publishedAt?.getTime() ?? 0) - (x.publishedAt?.getTime() ?? 0))
      .slice(0, 3);
    await q.query(
      `insert into notifications (user_id, type, title, body, link, created_at, read_at)
       select $1, $2, n.title, n.body, '/posts/' || n.post_id, n.at,
              case when n.ord > 1 then least(n.at + interval '1 hour', $6) end
         from unnest($3::uuid[], $4::text[], $5::text[], $7::timestamptz[])
              with ordinality as n(post_id, title, body, at, ord)`,
      [
        employee.id,
        ANNOUNCEMENT_NOTIFICATION_TYPE,
        newest.map((p) => p.id),
        newest.map((p) => p.title),
        newest.map((p) => p.summary),
        now,
        newest.map((p) => p.publishedAt),
      ],
    );
  }
  return inserted.length;
}

/**
 * Fills a workspace with eight departments, the two demo accounts (the demo admin becomes the
 * owner), about sixty generated people with reporting lines and department heads, and the demo
 * posts (see seedPosts). Run it on a
 * transaction scoped to the workspace (db.forOrg(id).withTransaction). Safe to run again: rows
 * that already exist are left alone, and links and the owner are only filled in where still empty.
 */
export async function seedWorkspace(q: Queryable, input: SeedWorkspaceInput): Promise<SeedResult> {
  const people = generatePeople(input.seed);
  const departments = await seedDepartments(q);
  const demoUsers = await seedDemoUsers(q, input.demoPasswordHash);
  const inserted = await seedPeople(q, people);
  const links = await linkPeople(q, people, inserted);
  const owners = await setOwner(q);
  const posts = await seedPosts(q, input.seed, input.now);
  return { departments, users: demoUsers + inserted.size, ...links, owners, posts };
}
