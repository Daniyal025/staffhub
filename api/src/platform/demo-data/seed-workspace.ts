import type { Queryable } from '../../db/db';
import { TEMPLATES } from '../../lib/templates';
import { insertLeaveType } from '../../modules/leave/leave.repository';
import { ANNOUNCEMENT_NOTIFICATION_TYPE } from '../../modules/posts/announcement-notifications';
import {
  DEMO_ADMIN_EMAIL,
  DEMO_EMPLOYEE_EMAIL,
  generatePeople,
  SEED_DEPARTMENTS,
  mulberry32,
  type SeedPerson,
} from './people';
import { generateLeave, seedHolidayDates } from './leave';
import { generatePosts } from './posts';

/** What one run added to the workspace. Zero everywhere when it was already seeded. */
export interface SeedResult {
  departments: number;
  users: number;
  managers: number;
  heads: number;
  owners: number;
  posts: number;
  leaveTypes: number;
  holidays: number;
  leaveRequests: number;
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

/** The healthcare template's leave types (the demo departments are a hospital's), where missing. */
async function seedLeaveTypes(q: Queryable): Promise<number> {
  const { rows } = await q.query<{ name: string }>('select lower(name) as name from leave_types');
  const existing = new Set(rows.map((r) => r.name));
  let created = 0;
  for (const type of TEMPLATES.healthcare.leaveTypes) {
    if (existing.has(type.name.toLowerCase())) continue;
    await insertLeaveType(q, type);
    created += 1;
  }
  return created;
}

async function seedHolidays(q: Queryable, now: Date): Promise<number> {
  const holidays = seedHolidayDates(now);
  const res = await q.query(
    `insert into public_holidays (date, name)
     select * from unnest($1::date[], $2::text[])
     on conflict on constraint public_holidays_date_key do nothing`,
    [holidays.map((h) => h.date), holidays.map((h) => h.name)],
  );
  return res.rowCount ?? 0;
}

/**
 * About three months of leave (see generateLeave), in one insert, plus a read leave.approved
 * notification for the demo employee's past approved request. Runs only on a workspace with no
 * leave requests yet.
 */
async function seedLeaveRequests(
  q: Queryable,
  seed: number,
  now: Date,
  people: SeedPerson[],
): Promise<number> {
  const { rows: existing } = await q.query('select 1 from leave_requests limit 1');
  if (existing.length > 0) return 0;
  const { rows: holidayRows } = await q.query<{ date: string }>(
    'select date::text as date from public_holidays',
  );
  const leave = generateLeave(seed, now, people, new Set(holidayRows.map((h) => h.date)));
  const { rows: inserted } = await q.query<{
    id: string;
    email: string;
    status: string;
    typeName: string;
    startDate: string;
    endDate: string;
    decidedAt: Date | null;
  }>(
    `insert into leave_requests
       (user_id, leave_type_id, start_date, end_date, half_day, working_days, reason, status,
        decided_by, decided_at, cancelled_at, created_at)
     select u.id, t.id, r.start_date, r.end_date, r.half_day, r.working_days, r.reason, r.status,
            d.id, r.decided_at,
            case when r.status = 'cancelled' then r.created_at + interval '1 day' end,
            r.created_at
       from unnest($1::text[], $2::text[], $3::date[], $4::date[], $5::boolean[], $6::numeric[],
                   $7::text[], $8::text[], $9::timestamptz[], $10::timestamptz[], $11::text[])
            as r(email, type_name, start_date, end_date, half_day, working_days, reason, status,
                 created_at, decided_at, decided_by_email)
       join users u on u.email = r.email
       join leave_types t on lower(t.name) = lower(r.type_name)
       left join users d on d.email = r.decided_by_email
     returning id, (select email::text from users where id = user_id) as email, status,
               (select name from leave_types where id = leave_type_id) as "typeName",
               start_date::text as "startDate", end_date::text as "endDate",
               decided_at as "decidedAt"`,
    [
      leave.map((r) => r.email),
      leave.map((r) => r.leaveTypeName),
      leave.map((r) => r.startDate),
      leave.map((r) => r.endDate),
      leave.map((r) => r.halfDay),
      leave.map((r) => r.workingDays),
      leave.map((r) => r.reason),
      leave.map((r) => r.status),
      leave.map((r) => r.createdAt),
      leave.map((r) => r.decidedAt),
      leave.map((r) => r.decidedByEmail),
    ],
  );
  const approvedPast = inserted.find(
    (r) => r.email === DEMO_EMPLOYEE_EMAIL && r.status === 'approved' && r.decidedAt !== null,
  );
  if (approvedPast?.decidedAt) {
    await q.query(
      `insert into notifications (user_id, type, title, body, link, created_at, read_at)
       select id, 'leave.approved', $2, $3, $4, $5, $5::timestamptz + interval '1 hour'
         from users where email = $1`,
      [
        DEMO_EMPLOYEE_EMAIL,
        `Your ${approvedPast.typeName} leave was approved`,
        `${approvedPast.startDate} to ${approvedPast.endDate}`,
        `/leave/requests/${approvedPast.id}`,
        approvedPast.decidedAt,
      ],
    );
  }
  return inserted.length;
}

/**
 * Fills a workspace with eight departments, the two demo accounts (the demo admin becomes the
 * owner), about sixty generated people with reporting lines and department heads, the demo
 * posts (see seedPosts), leave types, holidays and about three months of leave. Run it on a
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
  const leaveTypes = await seedLeaveTypes(q);
  const holidays = await seedHolidays(q, input.now);
  const leaveRequests = await seedLeaveRequests(q, input.seed, input.now, people);
  return {
    departments,
    users: demoUsers + inserted.size,
    ...links,
    owners,
    posts,
    leaveTypes,
    holidays,
    leaveRequests,
  };
}
