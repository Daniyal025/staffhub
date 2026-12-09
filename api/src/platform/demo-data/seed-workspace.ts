import { randomUUID } from 'node:crypto';
import type { Queryable } from '../../db/db';
import type { FileStorage } from '../../lib/storage';
import { TEMPLATES } from '../../lib/templates';
import { insertTicketCategory } from '../../modules/helpdesk/helpdesk.repository';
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
import { generateDocuments, samplePdf } from './documents';
import { generateTickets } from './tickets';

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
  tickets: number;
  documents: number;
  /** Files to store once the transaction commits (see writeSeedFiles). */
  files: SeedFile[];
}

/** A file a seeded row points at, written to storage after the rows are committed. */
export interface SeedFile {
  key: string;
  body: Buffer;
  contentType: string;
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

/** The healthcare template's helpdesk categories (the demo departments are a hospital's), where missing. */
async function seedTicketCategories(q: Queryable, now: Date): Promise<void> {
  const { rows } = await q.query<{ name: string; position: number }>(
    'select lower(name) as name, position from ticket_categories',
  );
  const existing = new Set(rows.map((r) => r.name));
  let position = rows.reduce((max, r) => Math.max(max, r.position), -1) + 1;
  for (const name of TEMPLATES.healthcare.helpdeskCategories) {
    if (existing.has(name.toLowerCase())) continue;
    await insertTicketCategory(q, { name, position, at: now });
    position += 1;
  }
}

/**
 * About forty tickets (see generateTickets) with their comments and timelines, in three inserts,
 * and the ticket counter set past the highest number. No notifications. Runs only on a workspace
 * with no tickets yet.
 */
async function seedTickets(
  q: Queryable,
  seed: number,
  now: Date,
  people: SeedPerson[],
): Promise<number> {
  const { rows: existing } = await q.query('select 1 from tickets limit 1');
  if (existing.length > 0) return 0;
  await seedTicketCategories(q, now);
  const tickets = generateTickets(seed, now, people);
  const inserted = await q.query(
    `insert into tickets
       (number, requester_id, assignee_id, category_id, priority, status, subject, description,
        due_at, resolved_at, satisfaction, rated_at, created_at, updated_at)
     select t.number, r.id, a.id, c.id, t.priority, t.status, t.subject, t.description, t.due_at,
            t.resolved_at, t.satisfaction, t.rated_at, t.created_at, t.updated_at
       from unnest($1::int[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[],
                   $7::text[], $8::text[], $9::timestamptz[], $10::timestamptz[], $11::smallint[],
                   $12::timestamptz[], $13::timestamptz[], $14::timestamptz[])
            as t(number, requester_email, assignee_email, category_name, priority, status,
                 subject, description, due_at, resolved_at, satisfaction, rated_at, created_at,
                 updated_at)
       join users r on r.email = t.requester_email
       left join users a on a.email = t.assignee_email
       join ticket_categories c on lower(c.name) = lower(t.category_name)`,
    [
      tickets.map((t) => t.number),
      tickets.map((t) => t.requesterEmail),
      tickets.map((t) => t.assigneeEmail),
      tickets.map((t) => t.categoryName),
      tickets.map((t) => t.priority),
      tickets.map((t) => t.status),
      tickets.map((t) => t.subject),
      tickets.map((t) => t.description),
      tickets.map((t) => t.dueAt),
      tickets.map((t) => t.resolvedAt),
      tickets.map((t) => t.satisfaction),
      tickets.map((t) => t.ratedAt),
      tickets.map((t) => t.createdAt),
      tickets.map((t) => t.updatedAt),
    ],
  );
  const comments = tickets.flatMap((t) => t.comments.map((c) => ({ number: t.number, ...c })));
  await q.query(
    `insert into ticket_comments (ticket_id, author_id, body, is_internal, created_at)
     select t.id, u.id, c.body, c.is_internal, c.at
       from unnest($1::int[], $2::text[], $3::text[], $4::boolean[], $5::timestamptz[])
            as c(number, author_email, body, is_internal, at)
       join tickets t on t.number = c.number
       left join users u on u.email = c.author_email`,
    [
      comments.map((c) => c.number),
      comments.map((c) => c.authorEmail),
      comments.map((c) => c.body),
      comments.map((c) => c.isInternal),
      comments.map((c) => c.at),
    ],
  );
  const events = tickets.flatMap((t) => t.events.map((e) => ({ number: t.number, ...e })));
  await q.query(
    `insert into ticket_events (ticket_id, actor_id, type, from_value, to_value, created_at)
     select t.id, actor.id, e.type, e.from_value, coalesce(target.id::text, e.to_value), e.at
       from unnest($1::int[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[],
                   $7::timestamptz[])
            as e(number, actor_email, type, from_value, to_value, to_email, at)
       join tickets t on t.number = e.number
       left join users actor on actor.email = e.actor_email
       left join users target on target.email = e.to_email`,
    [
      events.map((e) => e.number),
      events.map((e) => e.actorEmail),
      events.map((e) => e.type),
      events.map((e) => e.fromValue),
      events.map((e) => e.toValue),
      events.map((e) => e.toUserEmail),
      events.map((e) => e.at),
    ],
  );
  await q.query(
    `insert into ticket_counters (last_number)
     select max(number) from tickets having max(number) is not null
     on conflict (org_id) do update
       set last_number = greatest(ticket_counters.last_number, excluded.last_number)`,
  );
  return inserted.rowCount ?? 0;
}

/**
 * The demo folders and documents (see generateDocuments), written by the demo admin. Returns the
 * files their versions point at, for the caller to store after commit. Runs only on a workspace
 * with no folders and no documents yet.
 */
async function seedDocuments(
  q: Queryable,
  seed: number,
  now: Date,
): Promise<{ documents: number; files: SeedFile[] }> {
  const { rows: existing } = await q.query(
    'select 1 from documents union all select 1 from document_folders limit 1',
  );
  if (existing.length > 0) return { documents: 0, files: [] };
  const { rows: org } = await q.query<{ id: string }>('select app_current_org() as id');
  const orgId = org[0]?.id;
  if (!orgId) throw new Error('seedDocuments needs a workspace-scoped transaction');
  const { folders, documents } = generateDocuments(seed, now);

  const folderIds = new Map<string, { id: string; departmentId: string | null }>();
  for (const f of folders) {
    const parent = f.parentName ? folderIds.get(f.parentName) : undefined;
    const { rows } = await q.query<{ id: string; departmentId: string | null }>(
      `insert into document_folders (name, parent_id, department_id, created_at, updated_at)
       values ($1, $2, coalesce($3::uuid, (select id from departments where slug = $4)), $5, $5)
       returning id, department_id as "departmentId"`,
      [f.name, parent?.id ?? null, parent ? parent.departmentId : null, f.departmentSlug, now],
    );
    const row = rows[0];
    if (!row) throw new Error(`Folder ${f.name} was not created`);
    folderIds.set(f.name, row);
  }

  const docs = documents.map((d) => {
    const folder = folderIds.get(d.folderName);
    return {
      ...d,
      id: randomUUID(),
      folderId: folder?.id ?? null,
      departmentId: folder?.departmentId ?? null,
    };
  });
  const firstAt = (d: (typeof docs)[number]): Date => d.versions[0]?.createdAt ?? now;
  const lastAt = (d: (typeof docs)[number]): Date => d.versions.at(-1)?.createdAt ?? now;
  await q.query(
    `insert into documents (id, folder_id, department_id, title, description, created_by,
                            created_at, updated_at)
     select d.id, d.folder_id, d.department_id, d.title, d.description,
            (select id from users where email = $8), d.created_at, d.updated_at
       from unnest($1::uuid[], $2::uuid[], $3::uuid[], $4::text[], $5::text[],
                   $6::timestamptz[], $7::timestamptz[])
            as d(id, folder_id, department_id, title, description, created_at, updated_at)`,
    [
      docs.map((d) => d.id),
      docs.map((d) => d.folderId),
      docs.map((d) => d.departmentId),
      docs.map((d) => d.title),
      docs.map((d) => d.description),
      docs.map(firstAt),
      docs.map(lastAt),
      DEMO_ADMIN_EMAIL,
    ],
  );

  const files: SeedFile[] = [];
  const versions = docs.flatMap((d) =>
    d.versions.map((v, i) => {
      const body = samplePdf(d.title);
      const key = `orgs/${orgId}/documents/${d.id}/${randomUUID()}.pdf`;
      files.push({ key, body, contentType: 'application/pdf' });
      return {
        documentId: d.id,
        versionNo: i + 1,
        key,
        fileName: v.fileName,
        size: body.length,
        at: v.createdAt,
      };
    }),
  );
  await q.query(
    `insert into document_versions
       (document_id, version_no, storage_key, file_name, mime, size_bytes, uploaded_by, created_at)
     select v.document_id, v.version_no, v.storage_key, v.file_name, 'application/pdf', v.size_bytes,
            (select id from users where email = $7), v.created_at
       from unnest($1::uuid[], $2::int[], $3::text[], $4::text[], $5::bigint[], $6::timestamptz[])
            as v(document_id, version_no, storage_key, file_name, size_bytes, created_at)`,
    [
      versions.map((v) => v.documentId),
      versions.map((v) => v.versionNo),
      versions.map((v) => v.key),
      versions.map((v) => v.fileName),
      versions.map((v) => v.size),
      versions.map((v) => v.at),
      DEMO_ADMIN_EMAIL,
    ],
  );
  return { documents: docs.length, files };
}

/**
 * Stores the files a seed run returned. Run it after the seed transaction commits; a file that
 * cannot be written is reported to `onError` and skipped. Returns how many were written.
 */
export async function writeSeedFiles(
  storage: FileStorage,
  files: SeedFile[],
  onError: (key: string, error: unknown) => void,
): Promise<number> {
  let written = 0;
  for (const file of files) {
    try {
      await storage.put(file.key, file.body, file.contentType);
      written += 1;
    } catch (error) {
      onError(file.key, error);
    }
  }
  return written;
}

/**
 * Fills a workspace with eight departments, the two demo accounts (the demo admin becomes the
 * owner), about sixty generated people with reporting lines and department heads, the demo
 * posts (see seedPosts), leave types, holidays, about three months of leave, about forty helpdesk
 * tickets and a small document library. The document files are returned, not written: store them
 * with writeSeedFiles after the transaction commits. Run it on a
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
  const tickets = await seedTickets(q, input.seed, input.now, people);
  const { documents, files } = await seedDocuments(q, input.seed, input.now);
  return {
    departments,
    users: demoUsers + inserted.size,
    ...links,
    owners,
    posts,
    leaveTypes,
    holidays,
    leaveRequests,
    tickets,
    documents,
    files,
  };
}
