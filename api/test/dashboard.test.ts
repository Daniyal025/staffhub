import request from 'supertest';
import type { Express } from 'express';
import { FixedClock } from '../src/lib/clock';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getPlatformTestDb, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const NOW = '2026-12-09T09:00:00.000Z';
const HOUR = 3_600_000;

const db = getTestDb();
const platform = getPlatformTestDb();
const scoped = db.forOrg(TEST_ORG_ID);

let clock: FixedClock;
let app: Express;
let owner: UserRow;
let admin: UserRow;
let erin: UserRow;
let itDept: string;
let hrDept: string;
let categoryId: string;
let ticketNumber = 1000;

beforeEach(async () => {
  await truncateAll();
  ticketNumber = 1000;
  clock = new FixedClock(NOW);
  ({ app } = buildTestApp({ clock }));
  const { rows } = await scoped.query<{ id: string; slug: string }>(
    `insert into departments (name, slug) values ('IT', 'it'), ('HR', 'hr') returning id, slug`,
  );
  itDept = rows.find((r) => r.slug === 'it')!.id;
  hrDept = rows.find((r) => r.slug === 'hr')!.id;
  owner = (await createUser(db, { role: 'owner', fullName: 'Olive Owner' })).user;
  admin = (await createUser(db, { role: 'admin', fullName: 'Ada Admin', departmentId: hrDept }))
    .user;
  erin = (await createUser(db, { fullName: 'Erin', departmentId: itDept })).user;
  const category = await scoped.query<{ id: string }>(
    `insert into ticket_categories (name) values ('IT') returning id`,
  );
  categoryId = category.rows[0]!.id;
});

const as = (user: UserRow) => bearerFor(user, clock.now());
const employeeDashboard = async (user: UserRow) =>
  (await request(app).get('/api/v1/dashboard').set(as(user)).expect(200)).body as Record<
    string,
    unknown
  >;
const adminDashboard = async (user: UserRow = admin) =>
  (await request(app).get('/api/v1/admin/dashboard').set(as(user)).expect(200)).body as Record<
    string,
    unknown
  >;

async function ticket(t: {
  requester: UserRow;
  status?: string;
  priority?: string;
  assignee?: UserRow;
  dueInHours?: number;
}): Promise<void> {
  ticketNumber += 1;
  await scoped.query(
    `insert into tickets (number, requester_id, assignee_id, category_id, priority, subject,
                          description, due_at, status, resolved_at)
     values ($1, $2, $3, $4, $5, 'S', 'D', $6, $7, case when $7 in ('resolved', 'closed') then $8::timestamptz end)`,
    [
      ticketNumber,
      t.requester.id,
      t.assignee?.id ?? null,
      categoryId,
      t.priority ?? 'medium',
      new Date(Date.parse(NOW) + (t.dueInHours ?? 24) * HOUR),
      t.status ?? 'open',
      NOW,
    ],
  );
}

async function post(p: {
  title: string;
  pinned?: boolean;
  departmentId?: string | null;
  hoursAgo: number;
  status?: string;
}): Promise<void> {
  await scoped.query(
    `insert into posts (kind, title, status, published_at, is_pinned, department_id)
     values ('news', $1, $2, $3, $4, $5)`,
    [
      p.title,
      p.status ?? 'published',
      new Date(Date.parse(NOW) - p.hoursAgo * HOUR),
      p.pinned ?? true,
      p.departmentId ?? null,
    ],
  );
}

async function leaveType(name: string, opts: { tracks?: boolean; active?: boolean } = {}) {
  const { rows } = await scoped.query<{ id: string }>(
    `insert into leave_types (name, default_days, tracks_balance, is_active)
     values ($1, 10, $2, $3) returning id`,
    [name, opts.tracks ?? true, opts.active ?? true],
  );
  return rows[0]!.id;
}

async function leaveRequest(r: {
  user: UserRow;
  typeId: string;
  start: string;
  days: number;
  status: string;
}): Promise<void> {
  await scoped.query(
    `insert into leave_requests
       (user_id, leave_type_id, start_date, end_date, working_days, status, decided_at)
     values ($1, $2, $3::date, $3::date + (ceil($4::numeric)::int - 1), $4, $5,
             case when $5 in ('approved', 'rejected') then $6::timestamptz end)`,
    [r.user.id, r.typeId, r.start, r.days, r.status, NOW],
  );
}

describe('employee dashboard', () => {
  it('the employee dashboard shows balances, own ticket counts, three pinned posts, the next three holidays and unread notifications', async () => {
    const annual = await leaveType('Annual');
    await leaveType('Unpaid', { tracks: false });
    await leaveType('Old', { active: false });
    await leaveRequest({
      user: erin,
      typeId: annual,
      start: '2026-12-14',
      days: 2,
      status: 'pending',
    });

    await ticket({ requester: erin, status: 'open' });
    await ticket({ requester: erin, status: 'open', dueInHours: -1 });
    await ticket({ requester: erin, status: 'in_progress' });
    await ticket({ requester: erin, status: 'resolved' });
    await ticket({ requester: erin, status: 'closed' });
    await ticket({ requester: admin, status: 'open' });

    await post({ title: 'Oldest pinned', hoursAgo: 40 });
    await post({ title: 'Newest pinned', hoursAgo: 1 });
    await post({ title: 'Middle pinned', hoursAgo: 10 });
    await post({ title: 'Older pinned', hoursAgo: 20 });
    await post({ title: 'Not pinned', hoursAgo: 0.5, pinned: false });
    await post({ title: 'Draft', hoursAgo: 0.5, status: 'draft' });

    await scoped.query(
      `insert into public_holidays (date, name) values
         ('2026-12-01', 'Past'), ('2026-12-09', 'Today'), ('2026-12-25', 'Christmas'),
         ('2027-01-01', 'New Year'), ('2027-03-23', 'Later')`,
    );
    await scoped.query(
      `insert into notifications (user_id, type, title, created_at, read_at) values
         ($1, 'post.published', 'A', $2, null), ($1, 'post.published', 'B', $2, null),
         ($1, 'post.published', 'C', $2, $2), ($3, 'post.published', 'D', $2, null)`,
      [erin.id, NOW, admin.id],
    );

    const body = await employeeDashboard(erin);
    expect(
      (body.leaveBalances as { leaveType: { name: string }; pending: number }[]).map((b) => [
        b.leaveType.name,
        b.pending,
      ]),
    ).toEqual([['Annual', 2]]);
    expect(body.tickets).toEqual({ open: 2, inProgress: 1, resolved: 1, overdue: 1 });
    expect(body.pinnedPosts).toEqual([
      {
        id: expect.any(String),
        kind: 'news',
        title: 'Newest pinned',
        publishedAt: expect.any(String),
      },
      expect.objectContaining({ title: 'Middle pinned' }),
      expect.objectContaining({ title: 'Older pinned' }),
    ]);
    expect(
      (body.upcomingHolidays as { name: string; date: string }[]).map((h) => [h.date, h.name]),
    ).toEqual([
      ['2026-12-09', 'Today'],
      ['2026-12-25', 'Christmas'],
      ['2027-01-01', 'New Year'],
    ]);
    expect(body.pendingApprovals).toBe(0);
    expect(body.unreadNotifications).toBe(2);
  });

  it('a manager sees their pending approvals count; an employee without reports sees 0', async () => {
    const annual = await leaveType('Annual');
    const manager = (await createUser(db, { fullName: 'Max Manager' })).user;
    const report = (await createUser(db, { fullName: 'Rae Report' })).user;
    await scoped.query('update users set manager_id = $1 where id = any($2)', [
      manager.id,
      [report.id, erin.id],
    ]);
    await leaveRequest({
      user: report,
      typeId: annual,
      start: '2026-12-14',
      days: 1,
      status: 'pending',
    });
    await leaveRequest({
      user: erin,
      typeId: annual,
      start: '2026-12-15',
      days: 1,
      status: 'pending',
    });
    await leaveRequest({
      user: erin,
      typeId: annual,
      start: '2026-12-21',
      days: 1,
      status: 'approved',
    });

    expect((await employeeDashboard(manager)).pendingApprovals).toBe(2);
    expect((await employeeDashboard(erin)).pendingApprovals).toBe(0);
    expect((await employeeDashboard(admin)).pendingApprovals).toBe(2);
  });

  it('pinned posts for another department never appear', async () => {
    await post({ title: 'For IT', hoursAgo: 1, departmentId: itDept });
    await post({ title: 'For HR', hoursAgo: 2, departmentId: hrDept });
    await post({ title: 'For all', hoursAgo: 3 });
    const titles = (body: Record<string, unknown>) =>
      (body.pinnedPosts as { title: string }[]).map((p) => p.title);
    expect(titles(await employeeDashboard(erin))).toEqual(['For IT', 'For all']);
    expect(titles(await employeeDashboard(admin))).toEqual(['For HR', 'For all']);
  });
});

describe('admin dashboard', () => {
  it('the admin dashboard counts tickets by status and priority, overdue and unassigned', async () => {
    await ticket({ requester: erin, status: 'open', priority: 'urgent', dueInHours: -2 });
    await ticket({ requester: erin, status: 'open', priority: 'high', assignee: admin });
    await ticket({
      requester: erin,
      status: 'in_progress',
      priority: 'high',
      assignee: admin,
      dueInHours: -1,
    });
    await ticket({ requester: erin, status: 'in_progress', priority: 'low' });
    await ticket({ requester: erin, status: 'resolved', priority: 'urgent', dueInHours: -5 });
    await ticket({ requester: erin, status: 'closed', priority: 'medium' });
    const annual = await leaveType('Annual');
    await leaveRequest({
      user: erin,
      typeId: annual,
      start: '2026-12-14',
      days: 1,
      status: 'pending',
    });
    await leaveRequest({
      user: admin,
      typeId: annual,
      start: '2026-12-15',
      days: 1,
      status: 'pending',
    });
    await leaveRequest({
      user: erin,
      typeId: annual,
      start: '2026-12-16',
      days: 1,
      status: 'rejected',
    });

    const body = await adminDashboard();
    expect(body.ticketsByStatus).toEqual({ open: 2, inProgress: 2, resolved: 1, closed: 1 });
    expect(body.openTicketsByPriority).toEqual({ low: 1, medium: 0, high: 2, urgent: 1 });
    expect(body.overdueTickets).toBe(2);
    expect(body.unassignedTickets).toBe(2);
    expect(body.pendingLeave).toBe(2);
  });

  it('headcount groups active people by department with no-department last', async () => {
    await createUser(db, { fullName: 'Gone', departmentId: itDept, isActive: false });
    await createUser(db, { fullName: 'Ivy', departmentId: itDept });
    const body = await adminDashboard(owner);
    expect(body.headcountByDepartment).toEqual([
      { department: { id: hrDept, name: 'HR' }, count: 1 },
      { department: { id: itDept, name: 'IT' }, count: 2 },
      { department: null, count: 1 },
    ]);
  });

  it('the leave trend has six zero-filled months ending 2026-12', async () => {
    const annual = await leaveType('Annual');
    await leaveRequest({
      user: erin,
      typeId: annual,
      start: '2026-05-20',
      days: 3,
      status: 'approved',
    });
    await leaveRequest({
      user: erin,
      typeId: annual,
      start: '2026-07-06',
      days: 2,
      status: 'approved',
    });
    await leaveRequest({
      user: admin,
      typeId: annual,
      start: '2026-07-20',
      days: 1.5,
      status: 'approved',
    });
    await leaveRequest({
      user: erin,
      typeId: annual,
      start: '2026-09-07',
      days: 4,
      status: 'rejected',
    });
    await leaveRequest({
      user: erin,
      typeId: annual,
      start: '2026-12-14',
      days: 2,
      status: 'approved',
    });
    await leaveRequest({
      user: erin,
      typeId: annual,
      start: '2027-01-04',
      days: 2,
      status: 'approved',
    });
    expect((await adminDashboard()).leaveTrend).toEqual([
      { month: '2026-07', workingDays: 3.5 },
      { month: '2026-08', workingDays: 0 },
      { month: '2026-09', workingDays: 0 },
      { month: '2026-10', workingDays: 0 },
      { month: '2026-11', workingDays: 0 },
      { month: '2026-12', workingDays: 2 },
    ]);
  });

  it('storage and users report usage against the workspace limits', async () => {
    await platform.query(
      'update organizations set storage_quota_bytes = 1000000, max_users = 25 where id = $1',
      [TEST_ORG_ID],
    );
    await ticket({ requester: erin });
    const { rows } = await scoped.query<{ id: string }>('select id from tickets limit 1');
    await scoped.query(
      `insert into ticket_attachments (ticket_id, storage_key, file_name, mime, size_bytes, uploaded_by)
       values ($1, 'k1', 'a.pdf', 'application/pdf', 1200, $2)`,
      [rows[0]!.id, erin.id],
    );
    await createUser(db, { fullName: 'Gone', isActive: false });
    const body = await adminDashboard();
    expect(body.storage).toEqual({ usedBytes: 1200, quotaBytes: 1000000 });
    expect(body.users).toEqual({ active: 3, max: 25 });
  });

  it('an employee gets 403 on the admin dashboard', async () => {
    await request(app).get('/api/v1/admin/dashboard').set(as(erin)).expect(403);
    await request(app).get('/api/v1/admin/dashboard').expect(401);
    await request(app).get('/api/v1/dashboard').expect(401);
  });
});
