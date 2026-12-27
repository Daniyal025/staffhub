/**
 * The responses the mobile app reads, captured from a seeded workspace. contracts.test.ts checks
 * each against its response schema; scripts/export-contracts.ts writes them to
 * test/fixtures/contracts for the mobile tests to decode.
 */
import request from 'supertest';
import type { ZodType } from 'zod';
import { recordAudit } from '../../src/lib/audit';
import { FixedClock } from '../../src/lib/clock';
import type { Role } from '../../src/lib/tokens';
import { meResponse } from '../../src/modules/auth/auth.schemas';
import { auditLogPageSchema } from '../../src/modules/audit/audit.schemas';
import { organizationSchema } from '../../src/modules/organization/organization.schemas';
import {
  adminDashboardSchema,
  employeeDashboardSchema,
} from '../../src/modules/dashboard/dashboard.schemas';
import { departmentListSchema } from '../../src/modules/departments/departments.schemas';
import {
  directoryPageSchema,
  directoryProfileSchema,
} from '../../src/modules/directory/directory.schemas';
import {
  ticketAttachmentListSchema,
  ticketCategoryRefListSchema,
  ticketCommentListSchema,
  ticketEventListSchema,
  ticketPageSchema,
  ticketSchema,
} from '../../src/modules/helpdesk/helpdesk.schemas';
import {
  calendarSchema,
  entitlementPageSchema,
  holidayListSchema,
  leaveBalancesSchema,
  leaveRequestPageSchema,
  leaveRequestSchema,
  leaveTypeListSchema,
  leaveTypeRefListSchema,
} from '../../src/modules/leave/leave.schemas';
import { folderListSchema } from '../../src/modules/documents/documents.schemas';
import { adminUserPageSchema } from '../../src/modules/users/admin-users.schemas';
import {
  notificationPageSchema,
  unreadCountSchema,
} from '../../src/modules/notifications/notifications.schemas';
import {
  adminPostPageSchema,
  feedPageSchema,
  feedPostDetailSchema,
} from '../../src/modules/posts/posts.schemas';
import { searchResultsSchema } from '../../src/modules/search/search.schemas';
import { abuseReportPage } from '../../src/platform/abuse/abuse.schemas';
import { createOperator } from '../../src/platform/operator/create-operator';
import { signOperatorToken } from '../../src/platform/operator/operator-auth';
import {
  operatorOverview,
  operatorWorkspacePage,
} from '../../src/platform/operator/operator.schemas';
import { DEMO_ADMIN_EMAIL, DEMO_EMPLOYEE_EMAIL } from '../../src/platform/demo-data/people';
import {
  seedWorkspace,
  UNUSABLE_PASSWORD_HASH,
  writeSeedFiles,
} from '../../src/platform/demo-data/seed-workspace';
import { buildTestApp } from '../helpers/app';
import { PASSING_TURNSTILE_TOKEN } from '../helpers/bot-check';
import { bearerFor } from '../helpers/auth';
import { createOrg, getPlatformTestDb, getTestDb, TEST_ORG_ID, truncateAll } from '../helpers/db';
import { testEnv } from '../helpers/env';
import { createTestStorage } from '../helpers/storage';

export const CONTRACT_SEED = 20261209;
export const CONTRACT_NOW = '2026-12-09T09:00:00.000Z';

export interface Contract {
  name: string;
  method: 'get';
  /** May hold {postId}, {userId}, {leaveRequestId} or {ticketId}, filled from the seed. */
  path: string;
  /** operator: the platform operator's token, outside every workspace. */
  as: 'admin' | 'employee' | 'operator';
  schema: ZodType;
}

/** A contract as listed: GET, and the demo employee unless `as` says otherwise. */
type ContractEntry = Omit<Contract, 'method' | 'as'> & { as?: Contract['as'] };

const ENTRIES: ContractEntry[] = [
  { name: 'auth-me', path: '/api/v1/auth/me', schema: meResponse },
  { name: 'posts-feed', path: '/api/v1/posts', schema: feedPageSchema },
  { name: 'post-detail', path: '/api/v1/posts/{postId}', schema: feedPostDetailSchema },
  { name: 'notifications', path: '/api/v1/notifications', schema: notificationPageSchema },
  {
    name: 'notifications-unread-count',
    path: '/api/v1/notifications/unread-count',
    schema: unreadCountSchema,
  },
  { name: 'directory', path: '/api/v1/directory', schema: directoryPageSchema },
  {
    name: 'directory-profile',
    path: '/api/v1/directory/{userId}',
    schema: directoryProfileSchema,
  },
  { name: 'departments', path: '/api/v1/departments', schema: departmentListSchema },
  { name: 'leave-types', path: '/api/v1/leave/types', schema: leaveTypeRefListSchema },
  { name: 'leave-balances', path: '/api/v1/leave/balances', schema: leaveBalancesSchema },
  { name: 'leave-requests', path: '/api/v1/leave/requests', schema: leaveRequestPageSchema },
  {
    name: 'leave-request',
    path: '/api/v1/leave/requests/{leaveRequestId}',
    schema: leaveRequestSchema,
  },
  {
    name: 'leave-approvals',
    path: '/api/v1/leave/approvals',
    as: 'admin',
    schema: leaveRequestPageSchema,
  },
  { name: 'leave-calendar', path: '/api/v1/leave/calendar', schema: calendarSchema },
  { name: 'leave-holidays', path: '/api/v1/leave/holidays', schema: holidayListSchema },
  {
    name: 'helpdesk-categories',
    path: '/api/v1/helpdesk/categories',
    schema: ticketCategoryRefListSchema,
  },
  { name: 'helpdesk-tickets', path: '/api/v1/helpdesk/tickets', schema: ticketPageSchema },
  { name: 'helpdesk-ticket', path: '/api/v1/helpdesk/tickets/{ticketId}', schema: ticketSchema },
  {
    name: 'helpdesk-comments',
    path: '/api/v1/helpdesk/tickets/{ticketId}/comments',
    schema: ticketCommentListSchema,
  },
  {
    name: 'helpdesk-events',
    path: '/api/v1/helpdesk/tickets/{ticketId}/events',
    schema: ticketEventListSchema,
  },
  {
    name: 'helpdesk-attachments',
    path: '/api/v1/helpdesk/tickets/{ticketId}/attachments',
    schema: ticketAttachmentListSchema,
  },
  {
    name: 'admin-helpdesk-queue',
    path: '/api/v1/admin/helpdesk/tickets',
    as: 'admin',
    schema: ticketPageSchema,
  },
  { name: 'organization', path: '/api/v1/organization', schema: organizationSchema },
  { name: 'dashboard', path: '/api/v1/dashboard', schema: employeeDashboardSchema },
  {
    name: 'admin-dashboard',
    path: '/api/v1/admin/dashboard',
    as: 'admin',
    schema: adminDashboardSchema,
  },
  { name: 'admin-users', path: '/api/v1/admin/users', as: 'admin', schema: adminUserPageSchema },
  { name: 'admin-posts', path: '/api/v1/admin/posts', as: 'admin', schema: adminPostPageSchema },
  {
    name: 'admin-leave-types',
    path: '/api/v1/admin/leave/types',
    as: 'admin',
    schema: leaveTypeListSchema,
  },
  {
    name: 'admin-entitlements',
    path: '/api/v1/admin/leave/entitlements',
    as: 'admin',
    schema: entitlementPageSchema,
  },
  // No admin-only folder list exists: admins read the same route and see every folder.
  {
    name: 'admin-folders',
    path: '/api/v1/documents/folders',
    as: 'admin',
    schema: folderListSchema,
  },
  {
    name: 'admin-audit-log',
    path: '/api/v1/admin/audit-log',
    as: 'admin',
    schema: auditLogPageSchema,
  },
  { name: 'search', path: '/api/v1/search?q=policy', schema: searchResultsSchema },
  {
    name: 'operator-overview',
    path: '/api/v1/operator/overview',
    as: 'operator',
    schema: operatorOverview,
  },
  {
    name: 'operator-workspaces',
    path: '/api/v1/operator/workspaces',
    as: 'operator',
    schema: operatorWorkspacePage,
  },
  {
    name: 'operator-abuse-reports',
    path: '/api/v1/operator/abuse-reports',
    as: 'operator',
    schema: abuseReportPage,
  },
];

export const CONTRACTS: Contract[] = ENTRIES.map((c) => ({
  ...c,
  method: 'get',
  as: c.as ?? 'employee',
}));

interface DemoUser {
  id: string;
  orgId: string;
  role: Role;
  departmentId: string | null;
}

/**
 * Empties the test database, seeds one workspace, then calls every contract as the demo admin or
 * the demo employee. Returns the bodies by contract name; throws on any answer other than 200.
 */
export async function buildContractFixtures(): Promise<Record<string, unknown>> {
  await truncateAll();
  const db = getTestDb();
  const storage = createTestStorage();
  const clock = new FixedClock(CONTRACT_NOW);
  const scoped = db.forOrg(TEST_ORG_ID);
  const seeded = await scoped.withTransaction((tx) =>
    seedWorkspace(tx, {
      seed: CONTRACT_SEED,
      demoPasswordHash: UNUSABLE_PASSWORD_HASH,
      now: clock.now(),
    }),
  );
  await writeSeedFiles(storage, seeded.files, (key) => {
    throw new Error(`Could not write ${key}`);
  });

  const { rows: users } = await scoped.query<DemoUser & { email: string }>(
    `select id, org_id as "orgId", role, department_id as "departmentId", email::text as email
       from users where email = any($1)`,
    [[DEMO_ADMIN_EMAIL, DEMO_EMPLOYEE_EMAIL]],
  );
  const admin = users.find((u) => u.email === DEMO_ADMIN_EMAIL);
  const employee = users.find((u) => u.email === DEMO_EMPLOYEE_EMAIL);
  if (!admin || !employee) throw new Error('The seeded workspace has no demo accounts');

  const one = async (sql: string, params: unknown[]): Promise<string> => {
    const { rows } = await scoped.query<{ id: string }>(sql, params);
    const id = rows[0]?.id;
    if (!id) throw new Error(`No seeded row for: ${sql}`);
    return id;
  };
  const ids: Record<string, string> = {
    postId: await one(
      `select id from posts
        where status = 'published' and published_at <= $1 and department_id is null
        order by published_at desc limit 1`,
      [clock.now()],
    ),
    userId: admin.id,
    leaveRequestId: await one(
      `select id from leave_requests where user_id = $1 order by created_at limit 1`,
      [employee.id],
    ),
    ticketId: await one(
      `select id from tickets where requester_id = $1 and status = 'in_progress'`,
      [employee.id],
    ),
  };

  // The seed writes no audit rows: one by the admin and one by a scheduled job show both shapes.
  await scoped.withTransaction(async (tx) => {
    await recordAudit(tx, {
      actorId: admin.id,
      action: 'user.updated',
      entityType: 'user',
      entityId: employee.id,
      changes: { before: { jobTitle: 'Nurse' }, after: { jobTitle: 'Senior nurse' } },
      ip: '203.0.113.7',
      at: new Date(clock.now().getTime() - 60 * 60 * 1000),
    });
    await recordAudit(tx, {
      actorId: null,
      action: 'post.published',
      entityType: 'post',
      entityId: ids.postId ?? null,
      at: new Date(clock.now().getTime() - 2 * 60 * 60 * 1000),
    });
  });

  const { app } = buildTestApp({ clock, storage });

  // The operator console's view: a second, suspended workspace and one open abuse report.
  const operator = await createOperator(getPlatformTestDb(), 'ops@staffhub.test', 'StaffHub');
  await createOrg({ slug: 'northwind', name: 'Northwind Clinic', status: 'suspended' });
  const reported = await request(app).post('/api/v1/abuse-reports').send({
    workspace: 'test-org',
    reporterEmail: 'witness@example.com',
    category: 'spam',
    details: 'This workspace sends unsolicited mail.',
    turnstileToken: PASSING_TURNSTILE_TOKEN,
  });
  if (reported.status >= 300) {
    throw new Error(`Could not file the abuse report: ${String(reported.status)}`);
  }
  const callers: Record<Contract['as'], Record<string, string>> = {
    admin: bearerFor(admin, clock.now()),
    employee: bearerFor(employee, clock.now()),
    operator: { Authorization: `Bearer ${signOperatorToken(testEnv, operator.id, clock.now())}` },
  };

  const bodies: Record<string, unknown> = {};
  for (const contract of CONTRACTS) {
    const path = contract.path.replace(/\{(\w+)\}/g, (_, key: string) => {
      const id = ids[key];
      if (!id) throw new Error(`${contract.name}: no value for {${key}}`);
      return id;
    });
    const res = await request(app).get(path).set(callers[contract.as]);
    if (res.status !== 200) {
      throw new Error(`${contract.name}: GET ${path} answered ${String(res.status)}`);
    }
    bodies[contract.name] = res.body;
  }
  return bodies;
}
