import jwt from 'jsonwebtoken';
import request from 'supertest';
import {
  DEMO_ADMIN_EMAIL,
  DEMO_EMPLOYEE_EMAIL,
  generatePeople,
  SEED_DEPARTMENTS,
  type SeedPerson,
} from '../src/platform/demo-data/people';
import { generatePosts } from '../src/platform/demo-data/posts';
import { generateLeave, seedHolidayDates } from '../src/platform/demo-data/leave';
import { generateTickets } from '../src/platform/demo-data/tickets';
import { generateDocuments, samplePdf } from '../src/platform/demo-data/documents';
import { ALLOWED_TRANSITIONS } from '../src/modules/helpdesk/helpdesk.service';
import { nextTicketNumber, type TicketStatus } from '../src/modules/helpdesk/helpdesk.repository';
import { createDocumentsService } from '../src/modules/documents/documents.service';
import { detectFileType } from '../src/lib/file-type';
import { dueAtFor } from '../src/lib/sla';
import { TEMPLATES } from '../src/lib/templates';
import { createLogger } from '../src/lib/logger';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createLeaveService } from '../src/modules/leave/leave.service';
import { countWorkingDays, utcToday, yearOf } from '../src/lib/working-days';
import { FixedClock } from '../src/lib/clock';
import { createPostFeedService } from '../src/modules/posts/posts.feed.service';
import { SEED_ORGANIZATIONS, seedOrganization, type SeedOrganizationResult } from '../db/seed/seed';
import { buildTestApp } from './helpers/app';
import { getPlatformTestDb, getTestDb, truncateAll } from './helpers/db';
import { testEnv } from './helpers/env';
import { createTestStorage, TEST_STORAGE_DIR } from './helpers/storage';

const SEED_NOW = new Date('2026-12-08T12:00:00.000Z');
const DAY_MS = 86_400_000;

function inDepartment(people: SeedPerson[], slug: string): SeedPerson[] {
  return people.filter((p) => p.departmentSlug === slug);
}

describe('generatePeople', () => {
  const people = generatePeople(42);

  it('is deterministic and varies with the seed', () => {
    expect(generatePeople(42)).toEqual(people);
    expect(generatePeople(43)).not.toEqual(people);
  });

  it('defines eight departments including the three existing slugs', () => {
    expect(SEED_DEPARTMENTS).toHaveLength(8);
    const slugs = SEED_DEPARTMENTS.map((d) => d.slug);
    expect(new Set(slugs).size).toBe(8);
    expect(slugs).toEqual(expect.arrayContaining(['people-culture', 'it-services', 'facilities']));
  });

  it('is well formed', () => {
    expect(people.length).toBeGreaterThanOrEqual(55);
    expect(new Set(people.map((p) => p.email)).size).toBe(people.length);
    const byEmail = new Map(people.map((p) => [p.email, p]));
    for (const p of people) {
      expect(p.email).toMatch(/^[a-z]+\.[a-z]+\d*@staffhub\.test$/);
      expect(p.managerEmail).not.toBe(p.email);
      expect(p.managerEmail === null).toBe(p.isHead);
      if (p.managerEmail !== null && p.managerEmail !== DEMO_ADMIN_EMAIL) {
        expect(byEmail.get(p.managerEmail)?.departmentSlug).toBe(p.departmentSlug);
      }
      expect(p.phone).toMatch(/^\+1 555 01\d\d$/);
      expect(p.extension).toMatch(/^\d{1,10}$/);
      expect(p.location.length).toBeLessThanOrEqual(80);
      expect(p.hiredOn >= '2015-01-01' && p.hiredOn <= '2026-11-30').toBe(true);
      expect(p.jobTitle.length).toBeGreaterThan(0);
    }
  });

  it('gives every department a head and one or two managers', () => {
    const byEmail = new Map(people.map((p) => [p.email, p]));
    for (const d of SEED_DEPARTMENTS) {
      const members = inDepartment(people, d.slug);
      expect(members.length).toBeGreaterThan(0);
      const heads = members.filter((p) => p.isHead);
      // People & Culture is headed by the demo admin, not a generated person.
      expect(heads).toHaveLength(d.slug === 'people-culture' ? 0 : 1);
      const managers = members.filter((p) => p.isManager);
      expect(managers.length).toBeGreaterThanOrEqual(1);
      expect(managers.length).toBeLessThanOrEqual(2);
      const headEmail = heads[0]?.email ?? DEMO_ADMIN_EMAIL;
      for (const m of managers) expect(m.managerEmail).toBe(headEmail);
      for (const p of members.filter((x) => !x.isHead && !x.isManager)) {
        expect(byEmail.get(p.managerEmail ?? '')?.isManager).toBe(true);
      }
    }
  });

  it('never reuses the demo account emails', () => {
    const emails = people.map((p) => p.email);
    expect(emails).not.toContain('admin@staffhub.test');
    expect(emails).not.toContain('employee@staffhub.test');
  });
});

describe('generatePosts', () => {
  const posts = generatePosts(42, SEED_NOW);

  it('generatePosts is deterministic for one seed and time, and varies with the seed', () => {
    expect(generatePosts(42, SEED_NOW)).toEqual(posts);
    expect(generatePosts(43, SEED_NOW)).not.toEqual(posts);
  });

  it('generated posts are well formed', () => {
    const published = posts.filter((p) => p.status === 'published');
    const now = SEED_NOW.getTime();
    const past = published.filter((p) => (p.publishedAt?.getTime() ?? 0) <= now);
    const scheduled = published.filter((p) => (p.publishedAt?.getTime() ?? 0) > now);
    expect(past.filter((p) => p.kind === 'news')).toHaveLength(10);
    expect(past.filter((p) => p.kind === 'announcement')).toHaveLength(10);
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0]).toMatchObject({ kind: 'announcement' });
    expect(scheduled[0]?.publishedAt?.getTime()).toBe(now + 6 * 3_600_000);
    expect(posts.filter((p) => p.status === 'draft')).toEqual([
      expect.objectContaining({ publishedAt: null }),
    ]);
    for (const p of past) {
      const at = p.publishedAt?.getTime() ?? 0;
      expect(at).toBeGreaterThanOrEqual(now - 90 * DAY_MS);
      expect(at).toBeLessThanOrEqual(now - 3_600_000);
    }
    const pinned = posts.filter((p) => p.isPinned);
    expect(pinned).toHaveLength(2);
    expect(pinned.every((p) => p.kind === 'announcement')).toBe(true);
    expect(pinned.some((p) => p.departmentSlug === null)).toBe(true);
    const ack = posts.filter((p) => p.requiresAck);
    expect(ack).toHaveLength(3);
    expect(ack.every((p) => p.kind === 'announcement' && p.status === 'published')).toBe(true);
    expect(ack.some((p) => p.departmentSlug === 'it-services')).toBe(true);
    const scoped = posts.filter((p) => p.departmentSlug !== null);
    expect(scoped).toHaveLength(4);
    const slugs = SEED_DEPARTMENTS.map((d) => d.slug);
    for (const p of scoped) expect(slugs).toContain(p.departmentSlug);
    expect(scoped.map((p) => p.departmentSlug)).toEqual(
      expect.arrayContaining(['it-services', 'people-culture']),
    );
    expect(new Set(posts.map((p) => p.title)).size).toBe(posts.length);
    for (const p of posts) {
      expect(p.title).toBe(p.title.trim());
      expect(p.title.length).toBeGreaterThanOrEqual(1);
      expect(p.title.length).toBeLessThanOrEqual(200);
      expect(p.summary).toBe(p.summary.trim());
      expect(p.summary.length).toBeLessThanOrEqual(500);
      expect(p.bodyMd.length).toBeGreaterThan(0);
      expect(p.bodyMd.length).toBeLessThanOrEqual(50_000);
    }
  });
});

describe('generateLeave', () => {
  const people = generatePeople(42);
  const holidays = new Set(seedHolidayDates(SEED_NOW).map((h) => h.date));
  const leave = generateLeave(42, SEED_NOW, people, holidays);

  it('generateLeave is deterministic for one seed and time, and varies with the seed', () => {
    expect(generateLeave(42, SEED_NOW, people, holidays)).toEqual(leave);
    expect(generateLeave(43, SEED_NOW, people, holidays)).not.toEqual(leave);
  });

  it('generated leave keeps the rules', () => {
    const today = utcToday(SEED_NOW);
    const managers = new Map(people.map((p) => [p.email, p.managerEmail ?? DEMO_ADMIN_EMAIL]));
    const itManager = people.find((p) => p.departmentSlug === 'it-services' && p.isManager)!;
    managers.set(DEMO_EMPLOYEE_EMAIL, itManager.email);
    const byPerson = new Map<string, typeof leave>();
    for (const r of leave) byPerson.set(r.email, [...(byPerson.get(r.email) ?? []), r]);

    for (const r of leave) {
      expect(yearOf(r.startDate)).toBe(yearOf(r.endDate));
      expect(r.endDate >= r.startDate).toBe(true);
      expect(r.workingDays).toBe(countWorkingDays(r.startDate, r.endDate, holidays, r.halfDay));
      expect(r.workingDays).toBeGreaterThan(0);
      expect(r.workingDays).toBeLessThanOrEqual(3);
      expect(r.createdAt.getTime()).toBeLessThanOrEqual(SEED_NOW.getTime());
      expect(r.startDate >= utcToday(new Date(SEED_NOW.getTime() - 91 * DAY_MS))).toBe(true);
      if (r.status === 'approved' || r.status === 'rejected') {
        expect(r.decidedByEmail).toBe(managers.get(r.email));
        expect(r.decidedAt!.getTime()).toBeGreaterThanOrEqual(r.createdAt.getTime());
        expect(r.decidedAt!.getTime()).toBeLessThanOrEqual(Date.parse(`${r.startDate}T00:00:00Z`));
      } else {
        expect(r.decidedAt).toBeNull();
        expect(r.decidedByEmail).toBeNull();
      }
      if (r.status === 'pending') expect(r.startDate > today).toBe(true);
    }
    for (const requests of byPerson.values()) {
      const types = requests.map((r) => r.leaveTypeName);
      expect(new Set(types).size).toBe(types.length);
      const sorted = [...requests].sort((x, y) => (x.startDate < y.startDate ? -1 : 1));
      for (let i = 1; i < sorted.length; i += 1) {
        expect(sorted[i]!.startDate > sorted[i - 1]!.endDate).toBe(true);
      }
    }
    expect(leave.filter((r) => r.status === 'pending').length).toBeGreaterThanOrEqual(6);
    expect(
      leave.filter((r) => r.status === 'approved' && r.startDate > today).length,
    ).toBeGreaterThan(0);
    expect(leave.filter((r) => r.status === 'rejected').length).toBeGreaterThan(0);
    const demo = byPerson.get(DEMO_EMPLOYEE_EMAIL) ?? [];
    expect(demo.map((r) => [r.leaveTypeName, r.status]).sort()).toEqual([
      ['Annual', 'approved'],
      ['Casual', 'pending'],
    ]);
    expect(byPerson.size).toBeGreaterThan(people.length / 3);
  });
});

describe('generateTickets', () => {
  const people = generatePeople(42);
  const tickets = generateTickets(42, SEED_NOW, people);
  const nowMs = SEED_NOW.getTime();

  it('generateTickets is deterministic and keeps the rules', () => {
    expect(generateTickets(42, SEED_NOW, people)).toEqual(tickets);
    expect(generateTickets(43, SEED_NOW, people)).not.toEqual(tickets);
    expect(tickets).toHaveLength(40);
    const byStatus: Record<string, number> = {};
    for (const t of tickets) byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
    expect(byStatus).toEqual({ open: 10, in_progress: 8, resolved: 12, closed: 10 });
    expect(tickets.map((t) => t.number)).toEqual(tickets.map((_, i) => 1001 + i));
    const emails = new Set([...people.map((p) => p.email), DEMO_EMPLOYEE_EMAIL]);

    for (const t of tickets) {
      const created = t.createdAt.getTime();
      expect(created).toBeGreaterThanOrEqual(nowMs - 90 * DAY_MS);
      expect(created).toBeLessThanOrEqual(nowMs - 3_600_000);
      expect(TEMPLATES.healthcare.helpdeskCategories).toContain(t.categoryName);
      expect(emails.has(t.requesterEmail)).toBe(true);
      expect(t.dueAt).toEqual(dueAtFor(t.createdAt, t.priority));
      const times = [...t.comments.map((c) => c.at), ...t.events.map((e) => e.at)];
      if (t.resolvedAt) times.push(t.resolvedAt);
      if (t.ratedAt) times.push(t.ratedAt);
      for (const at of times) {
        expect(at.getTime()).toBeGreaterThanOrEqual(created);
        expect(at.getTime()).toBeLessThanOrEqual(nowMs);
      }

      expect(t.events[0]).toMatchObject({
        type: 'created',
        actorEmail: t.requesterEmail,
        toValue: t.priority,
      });
      let state: TicketStatus = 'open';
      let assignee: string | null = null;
      for (const e of t.events.slice(1)) {
        if (e.type === 'status_changed') {
          expect(e.fromValue).toBe(state);
          expect(ALLOWED_TRANSITIONS[state]).toContain(e.toValue);
          state = e.toValue as TicketStatus;
        } else if (e.type === 'assigned') {
          assignee = e.toUserEmail;
        } else {
          expect(e.type).toBe('rated');
          expect(['resolved', 'closed']).toContain(state);
        }
      }
      expect(state).toBe(t.status);
      expect(assignee).toBe(t.assigneeEmail);
      const sorted = [...t.events].sort((a, b) => a.at.getTime() - b.at.getTime());
      expect(sorted).toEqual(t.events);

      if (t.status === 'resolved' || t.status === 'closed') {
        expect(t.assigneeEmail).toBe(DEMO_ADMIN_EMAIL);
        expect(t.resolvedAt).not.toBeNull();
      } else {
        expect(t.resolvedAt).toBeNull();
        expect(t.satisfaction).toBeNull();
      }
      if (t.status === 'in_progress') expect(t.assigneeEmail).toBe(DEMO_ADMIN_EMAIL);
      expect(t.satisfaction === null).toBe(t.ratedAt === null);
      if (t.satisfaction !== null) {
        expect(t.satisfaction).toBeGreaterThanOrEqual(3);
        expect(t.satisfaction).toBeLessThanOrEqual(5);
        expect(t.events.filter((e) => e.type === 'rated')).toHaveLength(1);
      }
      expect(t.comments.length).toBeLessThanOrEqual(3);
      for (const c of t.comments) {
        expect([t.requesterEmail, DEMO_ADMIN_EMAIL]).toContain(c.authorEmail);
        if (c.isInternal) expect(c.authorEmail).toBe(DEMO_ADMIN_EMAIL);
      }
    }

    const rated = tickets.filter((t) => t.satisfaction !== null).length;
    expect(rated).toBeGreaterThanOrEqual(10);
    expect(rated).toBeLessThanOrEqual(20);
    const unassignedOpen = tickets.filter((t) => t.status === 'open' && !t.assigneeEmail).length;
    expect(unassignedOpen).toBeGreaterThanOrEqual(3);
    expect(unassignedOpen).toBeLessThanOrEqual(7);

    const own = tickets.filter((t) => t.requesterEmail === DEMO_EMPLOYEE_EMAIL);
    expect(own.map((t) => t.status).sort()).toEqual(['in_progress', 'resolved']);
    const working = own.find((t) => t.status === 'in_progress');
    expect(working?.comments).toContainEqual(
      expect.objectContaining({ authorEmail: DEMO_ADMIN_EMAIL, isInternal: false }),
    );
    expect(own.find((t) => t.status === 'resolved')?.satisfaction).toBeNull();
  });

  it('generateDocuments gives four folders, six documents and valid small PDFs', () => {
    const docs = generateDocuments(42, SEED_NOW);
    expect(generateDocuments(42, SEED_NOW)).toEqual(docs);
    expect(docs.folders).toEqual([
      { name: 'Policies', parentName: null, departmentSlug: null },
      { name: 'HR policies', parentName: 'Policies', departmentSlug: null },
      { name: 'IT guides', parentName: null, departmentSlug: 'it-services' },
      { name: 'People & Culture forms', parentName: null, departmentSlug: 'people-culture' },
    ]);
    expect(docs.documents).toHaveLength(6);
    expect(docs.documents.map((d) => d.versions.length).sort()).toEqual([1, 1, 1, 1, 1, 2]);
    for (const d of docs.documents) {
      for (const v of d.versions)
        expect(v.createdAt.getTime()).toBeLessThanOrEqual(SEED_NOW.getTime());
    }
    const pdf = samplePdf('Leave policy (draft) \\ v2');
    expect(detectFileType(pdf)).toBe('pdf');
    expect(pdf.length).toBeLessThan(2048);
    expect(pdf.toString('latin1')).toMatch(/%%EOF\n?$/);
  });
});

describe('seedOrganization', () => {
  const platform = getPlatformTestDb();
  const db = getTestDb();
  const demoPassword = 'Seed-Demo-Pass-1!';
  const storage = createTestStorage();
  let first: SeedOrganizationResult[];

  const seedAll = async (): Promise<SeedOrganizationResult[]> => {
    const results: SeedOrganizationResult[] = [];
    for (const org of SEED_ORGANIZATIONS) {
      results.push(
        await seedOrganization(platform, db, {
          ...org,
          demoPassword,
          now: SEED_NOW,
          storage,
        }),
      );
    }
    return results;
  };

  /** Row counts per organisation and table, read through the platform role. */
  async function counts(): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const table of ['users', 'departments']) {
      const { rows } = await platform.query<{ org_id: string; n: number }>(
        `select org_id, count(*)::int as n from ${table} group by org_id`,
      );
      for (const row of rows) out[`${table}:${row.org_id}`] = row.n;
    }
    return out;
  }

  async function namesOf(orgId: string): Promise<string[]> {
    const { rows } = await platform.query<{ full_name: string }>(
      `select full_name from users where org_id = $1 and email <> all($2) order by full_name`,
      [orgId, [DEMO_ADMIN_EMAIL, DEMO_EMPLOYEE_EMAIL]],
    );
    return rows.map((row) => row.full_name);
  }

  beforeAll(async () => {
    await truncateAll();
    first = await seedAll();
  });

  it('seeding twice creates nothing new', async () => {
    const before = await counts();
    const again = await seedAll();
    expect(again).toEqual(
      first.map((r) => ({
        orgId: r.orgId,
        departments: 0,
        users: 0,
        managers: 0,
        heads: 0,
        owners: 0,
        posts: 0,
        leaveTypes: 0,
        holidays: 0,
        leaveRequests: 0,
        tickets: 0,
        documents: 0,
        files: [],
      })),
    );
    expect(await counts()).toEqual(before);
  });

  it('every seeded document version has its file in storage and it is a PDF', async () => {
    expect(first.map((r) => [r.tickets, r.documents])).toEqual([
      [40, 6],
      [40, 6],
    ]);
    const { rows } = await platform.query<{
      storage_key: string;
      size_bytes: string;
      mime: string;
    }>('select storage_key, size_bytes, mime from document_versions');
    expect(rows).toHaveLength(14);
    for (const row of rows) {
      const body = readFileSync(join(TEST_STORAGE_DIR, row.storage_key));
      expect(detectFileType(body)).toBe('pdf');
      expect(body.length).toBe(Number(row.size_bytes));
      expect(row.mime).toBe('application/pdf');
    }
  });

  it('the ticket counter continues after the seeded numbers', async () => {
    const orgId = first[0]!.orgId;
    const next = await db.forOrg(orgId).withTransaction((tx) => nextTicketNumber(tx));
    expect(next).toBe(1041);
  });

  it('an employee of another department sees no scoped folder', async () => {
    const orgId = first[0]!.orgId;
    const service = createDocumentsService({
      db,
      clock: new FixedClock(SEED_NOW.toISOString()),
      storage,
      logger: createLogger(testEnv),
    });
    const { rows } = await platform.query<{ id: string; slug: string }>(
      `select id, slug from departments where org_id = $1 and slug in ('facilities', 'it-services')`,
      [orgId],
    );
    const dept = (slug: string) => rows.find((r) => r.slug === slug)?.id ?? null;
    const names = async (departmentId: string | null) =>
      (
        await service.listFolders({ orgId, userId: orgId, role: 'employee', departmentId })
      ).items.map((f) => f.name);
    expect(await names(dept('facilities'))).toEqual(['HR policies', 'Policies']);
    expect(await names(dept('it-services'))).toEqual(['HR policies', 'IT guides', 'Policies']);
  });

  it('seeding twice creates no new posts', async () => {
    expect(first.map((r) => r.posts)).toEqual([22, 22]);
    const total = async () =>
      (await platform.query<{ n: number }>('select count(*)::int as n from posts')).rows[0]?.n;
    const before = await total();
    await seedAll();
    expect(await total()).toBe(before);
    expect(before).toBe(44);
  });

  it("the demo employee's feed shows pinned posts first and at least one post that needs acknowledgement", async () => {
    const feed = createPostFeedService({
      db,
      clock: new FixedClock(SEED_NOW.toISOString()),
      storage: createTestStorage(),
    });
    for (const { orgId } of first) {
      const { rows } = await platform.query<{ id: string; departmentId: string | null }>(
        `select id, department_id as "departmentId" from users where org_id = $1 and email = $2`,
        [orgId, DEMO_EMPLOYEE_EMAIL],
      );
      const employee = rows[0]!;
      const page = await feed.list(
        { orgId, userId: employee.id, departmentId: employee.departmentId },
        { page: 1, pageSize: 100 },
      );
      expect(page.items.length).toBeGreaterThan(0);
      const firstUnpinned = page.items.findIndex((p) => !p.isPinned);
      expect(firstUnpinned).toBeGreaterThan(0);
      expect(page.items.slice(firstUnpinned).every((p) => !p.isPinned)).toBe(true);
      expect(page.items.some((p) => p.requiresAck && p.acknowledgedAt === null)).toBe(true);
      // Nothing scheduled, drafted or for another department reaches the feed.
      expect(page.items.every((p) => Date.parse(p.publishedAt) <= SEED_NOW.getTime())).toBe(true);
      expect(
        page.items.every((p) => p.department === null || p.department.slug === 'it-services'),
      ).toBe(true);

      const { rows: notes } = await platform.query<{ readAt: Date | null }>(
        `select read_at as "readAt" from notifications where org_id = $1 and user_id = $2`,
        [orgId, employee.id],
      );
      expect(notes).toHaveLength(4);
      expect(notes.filter((n) => n.readAt === null)).toHaveLength(1);
      const { rows: acks } = await platform.query<{ n: number }>(
        `select count(*)::int as n from post_acknowledgements a join posts p on p.id = a.post_id
          where a.org_id = $1 and a.acknowledged_at > p.published_at
            and a.acknowledged_at <= $2`,
        [orgId, SEED_NOW],
      );
      const { rows: allAcks } = await platform.query<{ n: number }>(
        'select count(*)::int as n from post_acknowledgements where org_id = $1',
        [orgId],
      );
      expect(allAcks[0]?.n).toBeGreaterThan(0);
      expect(acks[0]?.n).toBe(allAcks[0]?.n);
    }
  });

  it('seeding twice creates no new leave', async () => {
    expect(first.map((r) => r.leaveTypes)).toEqual([5, 5]);
    expect(first.map((r) => r.holidays)).toEqual([8, 8]);
    expect(first.every((r) => r.leaveRequests > 20)).toBe(true);
    const total = async () =>
      (await platform.query<{ n: number }>('select count(*)::int as n from leave_requests')).rows[0]
        ?.n;
    const before = await total();
    await seedAll();
    expect(await total()).toBe(before);
  });

  it('seeded balances are never negative', async () => {
    for (const { orgId } of first) {
      const { rows } = await db.forOrg(orgId).query<{ n: number }>(
        `select count(*)::int as n from leave_balances($1) b
           join leave_types t on t.id = b.leave_type_id
          where t.tracks_balance and b.available < 0`,
        [yearOf(utcToday(SEED_NOW))],
      );
      expect(rows[0]?.n).toBe(0);
    }
  });

  it("the demo employee's manager sees their pending request in approvals", async () => {
    const leave = createLeaveService({
      db,
      clock: new FixedClock(SEED_NOW.toISOString()),
      storage: createTestStorage(),
    });
    for (const { orgId } of first) {
      const { rows } = await platform.query<{ id: string; managerId: string }>(
        `select id, manager_id as "managerId" from users where org_id = $1 and email = $2`,
        [orgId, DEMO_EMPLOYEE_EMAIL],
      );
      const employee = rows[0]!;
      const page = await leave.listApprovals(
        { orgId, userId: employee.managerId, role: 'employee' },
        { page: 1, pageSize: 100 },
      );
      expect(page.items.filter((r) => r.user.id === employee.id)).toEqual([
        expect.objectContaining({ status: 'pending', canDecide: true }),
      ]);
      const { rows: notes } = await platform.query<{ type: string; readAt: Date | null }>(
        `select type, read_at as "readAt" from notifications where org_id = $1 and user_id = $2
          and type like 'leave.%'`,
        [orgId, employee.id],
      );
      expect(notes).toEqual([{ type: 'leave.approved', readAt: expect.any(Date) }]);
    }
  });

  it('both organisations get eight departments and the same demo emails', async () => {
    expect(first.map((r) => r.departments)).toEqual([8, 8]);
    for (const { orgId } of first) {
      const { rows: depts } = await platform.query<{ n: number }>(
        'select count(*)::int as n from departments where org_id = $1',
        [orgId],
      );
      expect(depts[0]?.n).toBe(8);
      const { rows: demo } = await platform.query<{ email: string }>(
        'select email from users where org_id = $1 and email = any($2) order by email',
        [orgId, [DEMO_ADMIN_EMAIL, DEMO_EMPLOYEE_EMAIL]],
      );
      expect(demo.map((row) => row.email)).toEqual([DEMO_ADMIN_EMAIL, DEMO_EMPLOYEE_EMAIL]);
    }
    const { rows: orgs } = await platform.query<{ slug: string; name: string; max_users: number }>(
      'select slug, name, max_users from organizations where id = any($1) order by slug',
      [first.map((r) => r.orgId)],
    );
    // About sixty people each, so the sample workspaces get room for 100 active users.
    expect(orgs).toEqual([
      { slug: 'sample-college', name: 'Sample College', max_users: 100 },
      { slug: 'sample-hospital', name: 'Sample Hospital', max_users: 100 },
    ]);
  });

  it('each organisation has exactly one owner', async () => {
    for (const { orgId } of first) {
      const { rows } = await platform.query<{ email: string }>(
        `select email from users where org_id = $1 and role = 'owner'`,
        [orgId],
      );
      expect(rows).toEqual([{ email: DEMO_ADMIN_EMAIL }]);
    }
  });

  it('people differ between the two organisations', async () => {
    const [hospital, college] = first;
    const hospitalNames = await namesOf(hospital!.orgId);
    const collegeNames = await namesOf(college!.orgId);
    expect(hospitalNames.length).toBeGreaterThanOrEqual(55);
    expect(collegeNames.length).toBeGreaterThanOrEqual(55);
    expect(collegeNames).not.toEqual(hospitalNames);
  });

  it('the demo owner signs in to each workspace separately, with the same email', async () => {
    const { app } = buildTestApp();
    const orgs: string[] = [];
    for (const { slug } of SEED_ORGANIZATIONS) {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ workspace: slug, email: DEMO_ADMIN_EMAIL, password: demoPassword })
        .expect(200);
      const claims = jwt.decode(res.body.accessToken as string) as { org: string; role: string };
      expect(claims.role).toBe('owner');
      orgs.push(claims.org);
    }
    expect(orgs).toEqual(first.map((r) => r.orgId));
  });
});
