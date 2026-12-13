/**
 * Cross-organisation sweep. Organisation A's owner calls every documented route with organisation
 * B's ids and slug, and B's data must never show up, change, or cause a server error.
 *
 * Any failure here is an isolation bug in the code under test. Fix the code, not the sweep. A new
 * mutating route fails the guard test until it gets a VALID_BODIES or a SKIP entry.
 */
import request from 'supertest';
import { orgPrefix } from '../src/lib/storage';
import { buildOpenApiDocument } from '../src/openapi/document';
import { enqueueEmail } from '../src/modules/mail/outbox.repository';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { createOrg, getPlatformTestDb, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser, DEFAULT_PASSWORD } from './helpers/factories';
import {
  documentedRoutes,
  fillPath,
  OPERATOR_PREFIX,
  PUBLIC_PATHS,
  type DocumentedRoute,
} from './helpers/routes';

const db = getTestDb();
const platform = getPlatformTestDb();
const { app, deps } = buildTestApp();

const B_SLUG = 'bravo-org';
const B_DEPARTMENT_SLUG = 'bravo-ops';
/** Every B email ends with this, and every B name contains 'Bravo'. */
const B_EMAIL_DOMAIN = '@bravo.test';

/** Stands for "a B id of the right kind" in the bodies of mutating routes without path parameters. */
const B_REF = '<b-id>';

/** Body fields that hold ids, and the kind of B row each one must point at. */
type IdKind = 'user' | 'department' | 'leaveType' | 'ticketCategory' | 'folder';
const ID_FIELDS: Record<string, IdKind> = {
  departmentId: 'department',
  managerId: 'user',
  headUserId: 'user',
  userId: 'user',
  leaveTypeId: 'leaveType',
  categoryId: 'ticketCategory',
  assigneeId: 'user',
  parentId: 'folder',
  folderId: 'folder',
};

/** Minimal valid bodies, by `METHOD template`. null means the route takes no body. */
const VALID_BODIES: Record<string, Record<string, unknown> | null> = {
  'POST /api/v1/admin/organization/transfer-ownership': { userId: B_REF },
  'POST /api/v1/admin/departments': { name: 'Sweep Department', headUserId: B_REF },
  'PATCH /api/v1/admin/departments/{id}': { description: 'Changed by the sweep' },
  'DELETE /api/v1/admin/departments/{id}': null,
  'POST /api/v1/admin/departments/{id}/links': { label: 'Sweep', url: 'https://sweep.test' },
  'PATCH /api/v1/admin/departments/{id}/links/{linkId}': { label: 'Sweep' },
  'DELETE /api/v1/admin/departments/{id}/links/{linkId}': null,
  'POST /api/v1/admin/users': {
    email: 'sweep-new@staffhub.test',
    fullName: 'Sweep New',
    departmentId: B_REF,
    managerId: B_REF,
  },
  'POST /api/v1/admin/users/import': {
    users: [
      {
        email: 'sweep-row@staffhub.test',
        fullName: 'Sweep Row',
        departmentId: B_REF,
        managerId: B_REF,
      },
    ],
  },
  'PATCH /api/v1/admin/users/{id}': { jobTitle: 'Changed by the sweep' },
  'POST /api/v1/admin/users/{id}/deactivate': null,
  'POST /api/v1/admin/users/{id}/reactivate': null,
  'POST /api/v1/admin/users/{id}/reset-password': null,
  'POST /api/v1/notifications/{id}/read': null,
  'POST /api/v1/admin/posts': {
    kind: 'announcement',
    title: 'Sweep Post',
    departmentId: B_REF,
  },
  'PATCH /api/v1/admin/posts/{id}': { title: 'Changed by the sweep' },
  'DELETE /api/v1/admin/posts/{id}': null,
  'POST /api/v1/admin/posts/{id}/publish': {},
  'POST /api/v1/admin/posts/{id}/unpublish': null,
  'POST /api/v1/admin/posts/{id}/archive': null,
  'DELETE /api/v1/admin/posts/{id}/cover': null,
  'POST /api/v1/posts/{id}/acknowledge': null,
  // Sent as JSON, without a file: the route looks the post up before asking for one.
  'PUT /api/v1/admin/posts/{id}/cover': {},
  'PATCH /api/v1/admin/leave/types/{id}': { name: 'Changed by the sweep' },
  'DELETE /api/v1/admin/leave/types/{id}': null,
  'PATCH /api/v1/admin/helpdesk/categories/{id}': { name: 'Changed by the sweep' },
  'DELETE /api/v1/admin/helpdesk/categories/{id}': null,
  'PATCH /api/v1/admin/leave/holidays/{id}': { name: 'Changed by the sweep' },
  'DELETE /api/v1/admin/leave/holidays/{id}': null,
  'PUT /api/v1/admin/leave/entitlements': {
    userId: B_REF,
    leaveTypeId: B_REF,
    year: 2026,
    days: 5,
  },
  'DELETE /api/v1/admin/leave/entitlements/{id}': null,
  'POST /api/v1/leave/requests': {
    leaveTypeId: B_REF,
    startDate: '2026-12-14',
    endDate: '2026-12-14',
  },
  'PATCH /api/v1/admin/helpdesk/tickets/{id}': { priority: 'high' },
  'POST /api/v1/admin/documents/folders': { name: 'Sweep', parentId: B_REF },
  'PATCH /api/v1/admin/documents/folders/{id}': { name: 'Sweep' },
  'DELETE /api/v1/admin/documents/folders/{id}': null,
  'POST /api/v1/admin/documents': { title: 'Sweep', folderId: B_REF },
  'PATCH /api/v1/admin/documents/{id}': { title: 'Sweep' },
  'DELETE /api/v1/admin/documents/{id}': null,
  'POST /api/v1/admin/documents/{id}/versions': null,
  'POST /api/v1/helpdesk/tickets/{id}/comments': { body: 'Sweep' },
  'POST /api/v1/helpdesk/tickets/{id}/attachments': null,
  'POST /api/v1/helpdesk/tickets/{id}/reopen': null,
  'POST /api/v1/helpdesk/tickets/{id}/close': null,
  'POST /api/v1/helpdesk/tickets/{id}/rating': { rating: 5 },
  'POST /api/v1/helpdesk/tickets': { categoryId: B_REF, subject: 'Sweep', description: 'Sweep' },
  'POST /api/v1/leave/requests/{id}/cancel': null,
  'POST /api/v1/leave/requests/{id}/approve': {},
  'POST /api/v1/leave/requests/{id}/reject': { note: 'Sweep' },
};

/** Mutating routes the sweep does not call, with the reason. */
const SKIP = new Map<string, string>([
  ['POST /api/v1/auth/logout-all', "revokes only the caller's own sessions; takes no ids"],
  ['POST /api/v1/auth/change-password', "changes only the caller's own password; takes no ids"],
  ['PATCH /api/v1/me/profile', "edits only the caller's own contact details; takes no ids"],
  ['PUT /api/v1/me/avatar', "replaces only the caller's own avatar; takes no ids"],
  ['DELETE /api/v1/me/avatar', "removes only the caller's own avatar; takes no ids"],
  [
    'PUT /api/v1/admin/organization/logo',
    "replaces only the caller's own workspace logo; takes no ids",
  ],
  [
    'DELETE /api/v1/admin/organization/logo',
    "removes only the caller's own workspace logo; takes no ids",
  ],
  ['DELETE /api/v1/me', "deletes only the caller's own account; takes no ids"],
  ['POST /api/v1/sandbox/persona', 'self-scoped, takes no ids'],
  ['POST /api/v1/admin/leave/types', "creates a type in the caller's own workspace; takes no ids"],
  [
    'POST /api/v1/admin/helpdesk/categories',
    "creates a category in the caller's own workspace; takes no ids",
  ],
  [
    'POST /api/v1/admin/leave/holidays',
    "creates a holiday in the caller's own workspace; takes no ids",
  ],
  [
    'POST /api/v1/notifications/read-all',
    "marks only the caller's own notifications; takes no ids",
  ],
  [
    'POST /api/v1/admin/organization/deletion',
    "schedules deletion of only the caller's own workspace; takes no ids",
  ],
  [
    'DELETE /api/v1/admin/organization/deletion',
    "cancels deletion of only the caller's own workspace; takes no ids",
  ],
]);

/** Extra query strings for GET routes without path parameters: searches and filters aimed at B. */
function queryVariants(key: string): Record<string, string>[] {
  const byDepartment = { departmentId: b.departmentId };
  switch (key) {
    case 'GET /api/v1/admin/users':
    case 'GET /api/v1/admin/users/export.csv':
      return [{}, { search: 'Bravo' }, { search: 'bravo' }, byDepartment, { status: 'all' }];
    case 'GET /api/v1/directory':
      return [{}, { q: 'Bravo' }, { q: 'bravo' }, byDepartment];
    case 'GET /api/v1/posts':
      return [{}, { q: 'Bravo' }, { q: 'bravo' }, { kind: 'announcement' }];
    case 'GET /api/v1/admin/posts':
      return [
        {},
        { q: 'Bravo' },
        { q: 'bravo' },
        { kind: 'announcement' },
        byDepartment,
        { status: 'published' },
      ];
    case 'GET /api/v1/admin/leave/requests':
    case 'GET /api/v1/admin/leave/requests/export.csv':
      return [
        {},
        byDepartment,
        { userId: b.reportId },
        { leaveTypeId: b.leaveTypeId },
        { status: 'pending' },
      ];
    case 'GET /api/v1/admin/leave/balances':
      // userId is required; a B user answers 404, which the admin leave tests cover.
      return [{ userId: aRefs.user }];
    case 'GET /api/v1/leave/calendar':
      return [{}, byDepartment, { from: '2026-12-01', to: '2026-12-31' }];
    case 'GET /api/v1/admin/helpdesk/tickets':
      return [
        {},
        { categoryId: b.ticketCategoryId },
        { assigneeId: b.adminId },
        { q: 'Bravo' },
        { q: 'HD-1001' },
      ];
    case 'GET /api/v1/helpdesk/tickets':
      return [{}, { status: 'open' }];
    case 'GET /api/v1/search':
      return [{ q: 'Alpha' }, { q: 'Bravo' }, { q: 'bravo' }];
    case 'GET /api/v1/documents':
      return [{}, { folderId: b.folderId }, { q: 'Bravo' }, { q: 'bravo' }];
    case 'GET /api/v1/leave/working-days':
      return [{ startDate: '2026-12-07', endDate: '2026-12-08' }];
    default:
      return [{}];
  }
}

/**
 * What A's own response to each list route must contain, so an empty list cannot pass for
 * "B's data does not show up".
 */
const A_OWNER_NAME = 'Alpha Owner';
const A_DEPARTMENT_NAME = 'Alpha Front Office';
const A_LEAVE_TYPE_NAME = 'Alpha Leave';
const A_CATEGORY_NAME = 'Alpha IT';
const A_FOLDER_NAME = 'Alpha Policies';
const A_TICKET_SUBJECT = 'Alpha printer';
const A_DOCUMENT_TITLE = 'Alpha Handbook';
const A_HOLIDAY_NAME = 'Alpha Day';
const A_REQUESTER_NAME = 'Alpha Requester';
const A_POST_TITLE = 'Alpha Notice';
const A_NOTIFICATION_TITLE = 'Alpha notice';
const LIST_MARKERS: Record<string, string> = {
  'GET /api/v1/posts': A_POST_TITLE,
  'GET /api/v1/admin/posts': A_POST_TITLE,
  'GET /api/v1/notifications': A_NOTIFICATION_TITLE,
  'GET /api/v1/admin/users': A_OWNER_NAME,
  'GET /api/v1/admin/users/export.csv': A_OWNER_NAME,
  'GET /api/v1/directory': A_OWNER_NAME,
  'GET /api/v1/departments': A_DEPARTMENT_NAME,
  'GET /api/v1/leave/types': A_LEAVE_TYPE_NAME,
  'GET /api/v1/admin/leave/types': A_LEAVE_TYPE_NAME,
  'GET /api/v1/leave/balances': A_LEAVE_TYPE_NAME,
  'GET /api/v1/leave/holidays': A_HOLIDAY_NAME,
  'GET /api/v1/admin/leave/holidays': A_HOLIDAY_NAME,
  'GET /api/v1/leave/requests': A_OWNER_NAME,
  'GET /api/v1/leave/calendar': A_OWNER_NAME,
  'GET /api/v1/leave/approvals': A_REQUESTER_NAME,
  'GET /api/v1/admin/leave/requests': A_REQUESTER_NAME,
  'GET /api/v1/admin/leave/entitlements': A_LEAVE_TYPE_NAME,
  'GET /api/v1/admin/leave/requests/export.csv': A_REQUESTER_NAME,
  'GET /api/v1/helpdesk/categories': A_CATEGORY_NAME,
  'GET /api/v1/admin/helpdesk/categories': A_CATEGORY_NAME,
  'GET /api/v1/helpdesk/tickets': A_TICKET_SUBJECT,
  'GET /api/v1/admin/helpdesk/tickets': A_TICKET_SUBJECT,
  'GET /api/v1/documents/folders': A_FOLDER_NAME,
  'GET /api/v1/documents': A_DOCUMENT_TITLE,
  'GET /api/v1/dashboard': A_LEAVE_TYPE_NAME,
  'GET /api/v1/admin/dashboard': A_DEPARTMENT_NAME,
  // Search needs a query; the marker is checked on its first variant, q=Alpha.
  'GET /api/v1/search': A_OWNER_NAME,
};

/** The rows seedBravo creates in each table with org_id, so the side-effect snapshot is not vacuous. */
const BRAVO_ROW_COUNTS: Record<string, number> = {
  abuse_reports: 1,
  audit_log: 1,
  department_links: 1,
  departments: 1,
  document_folders: 1,
  document_versions: 1,
  documents: 1,
  email_outbox: 1,
  leave_entitlements: 1,
  leave_requests: 1,
  leave_types: 1,
  notifications: 1,
  password_tokens: 1,
  post_acknowledgements: 1,
  posts: 1,
  public_holidays: 1,
  refresh_tokens: 1,
  ticket_attachments: 1,
  ticket_categories: 1,
  ticket_comments: 1,
  ticket_counters: 1,
  ticket_events: 1,
  tickets: 1,
  users: 3,
};

/** The path sweep makes a few hundred requests and runs past Jest's 5 s default. */
const PATH_SWEEP_TIMEOUT_MS = 60_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Bravo {
  orgId: string;
  departmentId: string;
  linkId: string;
  adminId: string;
  managerId: string;
  reportId: string;
  passwordTokenId: string;
  refreshTokenId: string;
  auditId: string;
  postId: string;
  acknowledgementId: string;
  notificationId: string;
  leaveTypeId: string;
  entitlementId: string;
  holidayId: string;
  leaveRequestId: string;
  ticketCategoryId: string;
  ticketId: string;
  ticketCommentId: string;
  ticketAttachmentId: string;
  folderId: string;
  documentId: string;
  documentVersionId: string;
}

let b: Bravo;
/** A valid A id of each kind, for the id fields a body variant does not aim at B. */
let aRefs: Record<IdKind, string>;
let bIds: string[];
let bUserIds: string[];
let ownerAuth: { Authorization: string };
let before: Record<string, unknown>;

/**
 * Organisation B: a department with a link, an admin, a manager with a report, tokens, an audit row
 * and a queued mail.
 */
async function seedBravo(): Promise<Bravo> {
  const org = await createOrg({ slug: B_SLUG, name: 'Bravo Org' });
  const scoped = db.forOrg(org.id);
  const { rows: depts } = await scoped.query<{ id: string }>(
    `insert into departments (name, slug, description)
     values ('Bravo Operations', $1, 'Bravo rota and rooms') returning id`,
    [B_DEPARTMENT_SLUG],
  );
  const departmentId = depts[0]!.id;
  const admin = await createUser(db, {
    orgId: org.id,
    role: 'admin',
    email: `admin${B_EMAIL_DOMAIN}`,
    fullName: 'Bravo Admin',
    departmentId,
  });
  const manager = await createUser(db, {
    orgId: org.id,
    email: `manager${B_EMAIL_DOMAIN}`,
    fullName: 'Bravo Manager',
    departmentId,
  });
  const report = await createUser(db, {
    orgId: org.id,
    email: `report${B_EMAIL_DOMAIN}`,
    fullName: 'Bravo Report',
    departmentId,
  });
  return scoped.withTransaction(async (tx) => {
    await tx.query('update users set manager_id = $1 where id = $2', [
      manager.user.id,
      report.user.id,
    ]);
    await tx.query('update departments set head_user_id = $1 where id = $2', [
      admin.user.id,
      departmentId,
    ]);
    const link = await tx.query<{ id: string }>(
      `insert into department_links (department_id, label, url)
       values ($1, 'Bravo Rota', 'https://rota.bravo.test') returning id`,
      [departmentId],
    );
    const passwordToken = await tx.query<{ id: string }>(
      `insert into password_tokens (user_id, purpose, token_hash, expires_at)
       values ($1, 'reset', 'bravo-password-token', now() + interval '1 hour') returning id`,
      [report.user.id],
    );
    const refreshToken = await tx.query<{ id: string }>(
      `insert into refresh_tokens (user_id, family_id, token_hash, expires_at)
       values ($1, gen_random_uuid(), 'bravo-refresh-token', now() + interval '1 day') returning id`,
      [manager.user.id],
    );
    const audit = await tx.query<{ id: string }>(
      `insert into audit_log (actor_id, action, entity_type, entity_id)
       values ($1, 'test.seeded', 'user', $2) returning id`,
      [admin.user.id, report.user.id],
    );
    const post = await tx.query<{ id: string }>(
      `insert into posts (kind, title, summary, department_id, requires_ack, status, published_at, author_id)
       values ('announcement', 'Bravo Notice', 'Bravo summary', $1, true, 'published',
               '2026-12-01T08:00:00Z', $2) returning id`,
      [departmentId, admin.user.id],
    );
    const acknowledgement = await tx.query<{ id: string }>(
      `insert into post_acknowledgements (post_id, user_id, acknowledged_at)
       values ($1, $2, '2026-12-01T09:00:00Z') returning id`,
      [post.rows[0]!.id, report.user.id],
    );
    const notification = await tx.query<{ id: string }>(
      `insert into notifications (user_id, type, title, link, created_at)
       values ($1, 'announcement.published', 'Bravo notice', $2, '2026-12-01T08:00:00Z') returning id`,
      [report.user.id, `/posts/${post.rows[0]!.id}`],
    );
    const leaveType = await tx.query<{ id: string }>(
      `insert into leave_types (name, default_days) values ('Bravo Leave', 20) returning id`,
    );
    const entitlement = await tx.query<{ id: string }>(
      `insert into leave_entitlements (user_id, leave_type_id, year, days)
       values ($1, $2, 2026, 22) returning id`,
      [report.user.id, leaveType.rows[0]!.id],
    );
    const holiday = await tx.query<{ id: string }>(
      `insert into public_holidays (date, name) values ('2026-12-28', 'Bravo Day') returning id`,
    );
    const leaveRequest = await tx.query<{ id: string }>(
      `insert into leave_requests (user_id, leave_type_id, start_date, end_date, working_days, reason)
       values ($1, $2, '2026-12-14', '2026-12-15', 2, 'Bravo trip') returning id`,
      [report.user.id, leaveType.rows[0]!.id],
    );
    const ticketCategory = await tx.query<{ id: string }>(
      `insert into ticket_categories (name, position) values ('Bravo IT', 0) returning id`,
    );
    await tx.query(`insert into ticket_counters (last_number) values (1001)`);
    const ticket = await tx.query<{ id: string }>(
      `insert into tickets
         (number, requester_id, assignee_id, category_id, priority, subject, description, due_at)
       values (1001, $1, $2, $3, 'medium', 'Bravo printer', 'Bravo jam', '2026-12-05T09:00:00Z')
       returning id`,
      [report.user.id, admin.user.id, ticketCategory.rows[0]!.id],
    );
    const ticketId = ticket.rows[0]!.id;
    const ticketComment = await tx.query<{ id: string }>(
      `insert into ticket_comments (ticket_id, author_id, body) values ($1, $2, 'Bravo reply')
       returning id`,
      [ticketId, admin.user.id],
    );
    await tx.query(
      `insert into ticket_events (ticket_id, actor_id, type, to_value)
       values ($1, $2, 'created', 'medium')`,
      [ticketId, report.user.id],
    );
    const ticketAttachment = await tx.query<{ id: string }>(
      `insert into ticket_attachments (ticket_id, storage_key, file_name, mime, size_bytes, uploaded_by)
       values ($1, $2, 'bravo.pdf', 'application/pdf', 10, $3) returning id`,
      [ticketId, `orgs/${org.id}/tickets/${ticketId}/seed.pdf`, report.user.id],
    );
    const folder = await tx.query<{ id: string }>(
      `insert into document_folders (name) values ('Bravo Policies') returning id`,
    );
    const document = await tx.query<{ id: string }>(
      `insert into documents (folder_id, title, created_by) values ($1, 'Bravo Handbook', $2)
       returning id`,
      [folder.rows[0]!.id, admin.user.id],
    );
    const documentVersion = await tx.query<{ id: string }>(
      `insert into document_versions
         (document_id, version_no, storage_key, file_name, mime, size_bytes, uploaded_by)
       values ($1, 1, $2, 'bravo.pdf', 'application/pdf', 10, $3) returning id`,
      [
        document.rows[0]!.id,
        `orgs/${org.id}/documents/${document.rows[0]!.id}/seed.pdf`,
        admin.user.id,
      ],
    );
    await enqueueEmail(
      tx,
      {
        kind: 'reset',
        to: `report${B_EMAIL_DOMAIN}`,
        subject: 'Bravo reset',
        body: 'Bravo reset body',
      },
      new Date('2026-12-02T08:00:00.000Z'),
    );
    return {
      orgId: org.id,
      departmentId,
      linkId: link.rows[0]!.id,
      adminId: admin.user.id,
      managerId: manager.user.id,
      reportId: report.user.id,
      passwordTokenId: passwordToken.rows[0]!.id,
      refreshTokenId: refreshToken.rows[0]!.id,
      auditId: audit.rows[0]!.id,
      postId: post.rows[0]!.id,
      acknowledgementId: acknowledgement.rows[0]!.id,
      notificationId: notification.rows[0]!.id,
      leaveTypeId: leaveType.rows[0]!.id,
      entitlementId: entitlement.rows[0]!.id,
      holidayId: holiday.rows[0]!.id,
      leaveRequestId: leaveRequest.rows[0]!.id,
      ticketCategoryId: ticketCategory.rows[0]!.id,
      ticketId,
      ticketCommentId: ticketComment.rows[0]!.id,
      ticketAttachmentId: ticketAttachment.rows[0]!.id,
      folderId: folder.rows[0]!.id,
      documentId: document.rows[0]!.id,
      documentVersionId: documentVersion.rows[0]!.id,
    };
  });
}

/** B's rows in every table that has org_id, plus its organizations row, read through the platform role. */
async function snapshotBravo(): Promise<Record<string, unknown>> {
  const { rows: tables } = await platform.query<{ table: string }>(
    `select table_name as table from information_schema.columns
      where table_schema = 'public' and column_name = 'org_id'
      order by table_name`,
  );
  const snapshot: Record<string, unknown> = {};
  for (const { table } of tables) {
    const { rows } = await platform.query<{ rows: unknown }>(
      `select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text), '[]'::jsonb) as rows
         from "${table}" t where t.org_id = $1`,
      [b.orgId],
    );
    snapshot[table] = rows[0]!.rows;
  }
  const { rows: org } = await platform.query<{ row: unknown }>(
    'select to_jsonb(o) as row from organizations o where o.id = $1',
    [b.orgId],
  );
  snapshot.organizations = org[0]!.row;
  expect(tables.length).toBeGreaterThanOrEqual(6);
  return snapshot;
}

/** Problems with one response under the no-leak rules; empty when it is clean. */
function leaks(res: request.Response): string[] {
  const problems: string[] = [];
  if (res.status >= 500) problems.push(`status ${String(res.status)}`);
  const text = `${JSON.stringify(res.headers)}\n${res.text}`;
  for (const needle of [B_EMAIL_DOMAIN, 'Bravo', ...bIds, b.auditId]) {
    if (text.includes(needle)) problems.push(`contains ${needle}`);
  }
  return problems;
}

function describeCall(route: DocumentedRoute, url: string, res: request.Response): string {
  const code = (res.body as { code?: unknown } | undefined)?.code;
  return `${route.method.toUpperCase()} ${url} -> ${String(res.status)} ${String(code)}`;
}

async function call(
  route: DocumentedRoute,
  url: string,
  body: Record<string, unknown> | null | undefined,
  query: Record<string, string> = {},
): Promise<request.Response> {
  const req = request(app)[route.method](url).set(ownerAuth).query(query);
  return body ? req.send(body) : req;
}

/**
 * Every way of filling the id fields of a body with B ids: each field alone (the other id fields
 * holding valid A ids, so a required field is never missing), then all together.
 */
function bodiesWithBravoIds(body: Record<string, unknown>): Record<string, unknown>[] {
  // A batch body (one row in a list, such as an invite import) is swept through its row.
  const batch = Object.entries(body).find(
    ([, value]) => Array.isArray(value) && value.length === 1 && typeof value[0] === 'object',
  );
  if (batch) {
    const [key, [row]] = batch as [string, [Record<string, unknown>]];
    return bodiesWithBravoIds(row).map((variant) => ({ ...body, [key]: [variant] }));
  }
  const fields = Object.keys(body).filter((f) => f in ID_FIELDS);
  const idsOf = (field: string): string[] => {
    const kind = ID_FIELDS[field];
    if (kind === 'department') return [b.departmentId];
    if (kind === 'leaveType') return [b.leaveTypeId];
    return bUserIds;
  };
  const without = Object.fromEntries(Object.entries(body).filter(([f]) => !(f in ID_FIELDS)));
  const alpha = Object.fromEntries(fields.map((f) => [f, aRefs[ID_FIELDS[f]!]]));
  const variants: Record<string, unknown>[] = [];
  for (const field of fields) {
    for (const id of idsOf(field)) variants.push({ ...without, ...alpha, [field]: id });
  }
  if (fields.length > 1) {
    variants.push({ ...without, ...Object.fromEntries(fields.map((f) => [f, idsOf(f)[0]])) });
  }
  return variants;
}

/** All combinations of candidates across the route's placeholders. */
function combinations(names: string[], candidates: string[]): Record<string, string>[] {
  let result: Record<string, string>[] = [{}];
  for (const name of names) {
    result = result.flatMap((partial) =>
      candidates.map((value) => ({ ...partial, [name]: value })),
    );
  }
  return result;
}

const sweptRoutes = (): DocumentedRoute[] =>
  documentedRoutes().filter(
    (r) =>
      r.template.startsWith('/api/v1/') &&
      !r.template.startsWith(OPERATOR_PREFIX) &&
      !PUBLIC_PATHS.has(r.template),
  );

beforeAll(async () => {
  await truncateAll();
  const { rows: aDepts } = await db
    .forOrg(TEST_ORG_ID)
    .query<{ id: string }>(
      `insert into departments (name, slug) values ($1, 'alpha-front-office') returning id`,
      [A_DEPARTMENT_NAME],
    );
  const { user: owner } = await createUser(db, {
    role: 'owner',
    fullName: A_OWNER_NAME,
    departmentId: aDepts[0]!.id,
  });
  ownerAuth = bearerFor(owner);
  // A's own post and notification, so the posts and notifications lists cannot pass while empty.
  const { rows: aPosts } = await db.forOrg(TEST_ORG_ID).query<{ id: string }>(
    `insert into posts (kind, title, summary, status, published_at, author_id)
     values ('announcement', $1, 'Alpha summary', 'published', '2026-12-01T08:00:00Z', $2)
     returning id`,
    [A_POST_TITLE, owner.id],
  );
  await db.forOrg(TEST_ORG_ID).query(
    `insert into notifications (user_id, type, title, link, created_at)
     values ($1, 'announcement.published', $2, $3, '2026-12-01T08:00:00Z')`,
    [owner.id, A_NOTIFICATION_TITLE, `/posts/${aPosts[0]!.id}`],
  );
  // A's own leave: a type, a holiday, an entitlement and an approved request for the owner, and a
  // pending request from another person, so every leave list has something of A's to show.
  const { rows: aLeaveTypes } = await db
    .forOrg(TEST_ORG_ID)
    .query<{ id: string }>(`insert into leave_types (name) values ($1) returning id`, [
      A_LEAVE_TYPE_NAME,
    ]);
  const aLeaveTypeId = aLeaveTypes[0]!.id;
  const { rows: aFolders } = await db
    .forOrg(TEST_ORG_ID)
    .query<{ id: string }>(`insert into document_folders (name) values ($1) returning id`, [
      A_FOLDER_NAME,
    ]);
  const { rows: aCategories } = await db
    .forOrg(TEST_ORG_ID)
    .query<{ id: string }>(`insert into ticket_categories (name) values ($1) returning id`, [
      A_CATEGORY_NAME,
    ]);
  // A's own ticket, raised by the owner, and a document at the top level with its one version.
  await db.forOrg(TEST_ORG_ID).withTransaction(async (tx) => {
    await tx.query(
      `insert into tickets (number, requester_id, category_id, priority, subject, description, due_at)
       values (1001, $1, $2, 'medium', $3, 'Alpha jam', '2026-12-10T09:00:00Z')`,
      [owner.id, aCategories[0]!.id, A_TICKET_SUBJECT],
    );
    const { rows: aDocs } = await tx.query<{ id: string }>(
      `insert into documents (title, created_by) values ($1, $2) returning id`,
      [A_DOCUMENT_TITLE, owner.id],
    );
    await tx.query(
      `insert into document_versions (document_id, version_no, storage_key, file_name, mime, size_bytes)
       values ($1, 1, $2, 'alpha.pdf', 'application/pdf', 100)`,
      [aDocs[0]!.id, `orgs/${TEST_ORG_ID}/documents/${aDocs[0]!.id}/alpha.pdf`],
    );
  });
  const { user: requester } = await createUser(db, { fullName: A_REQUESTER_NAME });
  await db.forOrg(TEST_ORG_ID).withTransaction(async (tx) => {
    await tx.query(`insert into public_holidays (date, name) values ('2026-12-31', $1)`, [
      A_HOLIDAY_NAME,
    ]);
    await tx.query(
      `insert into leave_entitlements (user_id, leave_type_id, year, days) values ($1, $2, 2026, 12)`,
      [owner.id, aLeaveTypeId],
    );
    await tx.query(
      `insert into leave_requests
         (user_id, leave_type_id, start_date, end_date, working_days, reason, status,
          decided_by, decided_at)
       values ($1, $2, '2026-12-03', '2026-12-04', 2, 'Alpha break', 'approved', $1,
               '2026-12-01T10:00:00Z')`,
      [owner.id, aLeaveTypeId],
    );
    await tx.query(
      `insert into leave_requests (user_id, leave_type_id, start_date, end_date, working_days, reason)
       values ($1, $2, '2026-12-21', '2026-12-22', 2, 'Alpha trip')`,
      [requester.id, aLeaveTypeId],
    );
  });
  aRefs = {
    user: owner.id,
    department: aDepts[0]!.id,
    leaveType: aLeaveTypeId,
    ticketCategory: aCategories[0]!.id,
    folder: aFolders[0]!.id,
  };
  b = await seedBravo();
  // An abuse report about B lives outside every organisation; no workspace route may touch it.
  await platform.query(
    `insert into abuse_reports (org_id, workspace_slug, category, details)
     values ($1, 'bravo', 'spam', 'Seeded report')`,
    [b.orgId],
  );
  bUserIds = [b.adminId, b.managerId, b.reportId];
  bIds = [
    b.orgId,
    b.departmentId,
    b.linkId,
    ...bUserIds,
    b.passwordTokenId,
    b.refreshTokenId,
    b.postId,
    b.acknowledgementId,
    b.notificationId,
    b.leaveTypeId,
    b.entitlementId,
    b.holidayId,
    b.leaveRequestId,
    b.ticketCategoryId,
    b.ticketId,
    b.ticketCommentId,
    b.ticketAttachmentId,
    b.folderId,
    b.documentId,
    b.documentVersionId,
  ];
  before = await snapshotBravo();
  const { organizations, ...tables } = before;
  expect(organizations).toMatchObject({ id: b.orgId, slug: B_SLUG });
  expect(
    Object.fromEntries(
      Object.entries(tables).map(([table, rows]) => [table, (rows as unknown[]).length]),
    ),
  ).toEqual(BRAVO_ROW_COUNTS);
});

describe("cross-organisation sweep: A's owner against B", () => {
  it('covers every mutating route with a valid body or a reasoned skip', () => {
    const missing = sweptRoutes()
      .filter((r) => r.method !== 'get')
      .filter((r) => !(r.key in VALID_BODIES) && !SKIP.has(r.key))
      .map((r) => r.key);
    expect(missing).toEqual([]);

    const documented = new Map(documentedRoutes().map((r) => [r.key, r]));
    const stale = [...Object.keys(VALID_BODIES), ...SKIP.keys()].filter((k) => !documented.has(k));
    expect(stale).toEqual([]);

    // A skipped route must not take an id in its path, or the path sweep would never reach it.
    const skippedWithPathParams = [...SKIP.keys()].filter(
      (k) => (documented.get(k)?.pathParams.length ?? 0) > 0,
    );
    expect(skippedWithPathParams).toEqual([]);
  });

  it(
    'routes with path parameters answer 404 to every B id and slug, or 400 when it does not fit',
    async () => {
      const candidates = [...bIds, B_DEPARTMENT_SLUG];
      const failures: string[] = [];
      let routes = 0;
      for (const route of sweptRoutes()) {
        if (route.pathParams.length === 0 || SKIP.has(route.key)) continue;
        routes += 1;
        let reachedLookup = false;
        const body = route.method === 'get' ? null : VALID_BODIES[route.key];
        for (const values of combinations(
          route.pathParams.map((p) => p.name),
          candidates,
        )) {
          const url = fillPath(route.template, (name) => values[name]!);
          const res = await call(route, url, body);
          const misfit = route.pathParams.some(
            (p) => p.format === 'uuid' && !UUID.test(values[p.name]!),
          );
          const expected = misfit ? 400 : 404;
          if (res.status === 404) reachedLookup = true;
          const problems = leaks(res);
          if (res.status !== expected) problems.push(`expected ${String(expected)}`);
          if (problems.length > 0) {
            failures.push(`${describeCall(route, url, res)}: ${problems.join(', ')}`);
          }
        }
        if (!reachedLookup) failures.push(`${route.key}: never answered 404`);
      }
      expect(failures).toEqual([]);
      expect(routes).toBeGreaterThanOrEqual(12);
    },
    PATH_SWEEP_TIMEOUT_MS,
  );

  it('mutating routes without path parameters reject B ids in the body with 404 or 422', async () => {
    const failures: string[] = [];
    let calls = 0;
    for (const route of sweptRoutes()) {
      if (route.method === 'get' || route.pathParams.length > 0 || SKIP.has(route.key)) continue;
      const body = VALID_BODIES[route.key];
      const variants = body ? bodiesWithBravoIds(body) : [];
      if (variants.length === 0) failures.push(`${route.key}: no id field to fill with a B id`);
      for (const variant of variants) {
        calls += 1;
        const res = await call(route, route.template, variant);
        const problems = leaks(res);
        if (res.status !== 404 && res.status !== 422) problems.push('expected 404 or 422');
        if (problems.length > 0) {
          failures.push(
            `${describeCall(route, route.template, res)} ${JSON.stringify(variant)}: ${problems.join(', ')}`,
          );
        }
      }
    }
    expect(failures).toEqual([]);
    expect(calls).toBeGreaterThanOrEqual(3);
  });

  it("PATCH routes on A's own rows reject B ids in the body with 404 or 422 and leave A's rows alone", async () => {
    const scoped = db.forOrg(TEST_ORG_ID);
    const { rows: depts } = await scoped.query<{ id: string }>(
      `insert into departments (name, slug) values ('Alpha Operations', 'alpha-ops') returning id`,
    );
    const aDepartmentId = depts[0]!.id;
    const { user: employee } = await createUser(db, {
      email: 'employee@alpha.test',
      fullName: 'Alpha Employee',
      departmentId: aDepartmentId,
    });
    const snapshotAlpha = async (): Promise<{ employee: unknown; department: unknown }> => {
      const { rows } = await platform.query<{ employee: unknown; department: unknown }>(
        `select (select to_jsonb(u) from users u where u.id = $1) as employee,
                (select to_jsonb(d) from departments d where d.id = $2) as department`,
        [employee.id, aDepartmentId],
      );
      return rows[0]!;
    };
    const alphaBefore = await snapshotAlpha();
    expect(alphaBefore.employee).toMatchObject({ id: employee.id, department_id: aDepartmentId });
    expect(alphaBefore.department).toMatchObject({ id: aDepartmentId, head_user_id: null });

    const cases: { method: 'patch'; url: string; body: Record<string, unknown> }[] = [
      ...bUserIds.map((id) => ({
        method: 'patch' as const,
        url: `/api/v1/admin/users/${employee.id}`,
        body: { managerId: id },
      })),
      {
        method: 'patch',
        url: `/api/v1/admin/users/${employee.id}`,
        body: { departmentId: b.departmentId },
      },
      ...bUserIds.map((id) => ({
        method: 'patch' as const,
        url: `/api/v1/admin/departments/${aDepartmentId}`,
        body: { headUserId: id },
      })),
    ];
    const failures: string[] = [];
    for (const { method, url, body } of cases) {
      const res = await request(app)[method](url).set(ownerAuth).send(body);
      const problems = leaks(res);
      if (res.status !== 404 && res.status !== 422) problems.push('expected 404 or 422');
      if (problems.length > 0) {
        const code = (res.body as { code?: unknown } | undefined)?.code;
        failures.push(
          `PATCH ${url} ${JSON.stringify(body)} -> ${String(res.status)} ${String(code)}: ${problems.join(', ')}`,
        );
      }
    }
    expect(failures).toEqual([]);
    expect(await snapshotAlpha()).toEqual(alphaBefore);
  });

  it("GET routes without path parameters answer 2xx and never show B's data", async () => {
    const failures: string[] = [];
    let routes = 0;
    for (const route of sweptRoutes()) {
      if (route.method !== 'get' || route.pathParams.length > 0) continue;
      routes += 1;
      for (const [index, query] of queryVariants(route.key).entries()) {
        const res = await call(route, route.template, null, query);
        const problems = leaks(res);
        if (res.status < 200 || res.status > 299) problems.push('expected 2xx');
        const marker = LIST_MARKERS[route.key];
        // The first variant is the plain list, or for a route that needs a query, its first one.
        if (marker && index === 0 && !res.text.includes(marker)) {
          problems.push(`A's own "${marker}" is missing from the list`);
        }
        if (problems.length > 0) {
          failures.push(
            `${describeCall(route, route.template, res)} ${JSON.stringify(query)}: ${problems.join(', ')}`,
          );
        }
      }
    }
    expect(failures).toEqual([]);
    expect(routes).toBeGreaterThanOrEqual(6);
  });

  it('lists A has data for: every list route has a marker, so none can pass while empty', () => {
    const listRoutes = sweptRoutes()
      .filter((r) => r.method === 'get' && r.pathParams.length === 0)
      .map((r) => r.key);
    for (const key of Object.keys(LIST_MARKERS)) expect(listRoutes).toContain(key);
  });

  it('every route is either in PUBLIC_PATHS without bearer auth, or requires bearer auth', () => {
    // Operator routes take the operator scheme; every other route takes the workspace one.
    const wrong: string[] = [];
    const publicSeen = new Set<string>();
    for (const route of documentedRoutes()) {
      const operation = buildOpenApiDocument().paths?.[route.template]?.[route.method];
      const scheme = route.template.startsWith(OPERATOR_PREFIX) ? 'operatorAuth' : 'bearerAuth';
      const security = JSON.stringify(operation?.security ?? []);
      const needsBearer = security.includes(scheme);
      if (security.includes(scheme === 'bearerAuth' ? 'operatorAuth' : 'bearerAuth')) {
        wrong.push(route.key);
      }
      const isPublic = PUBLIC_PATHS.has(route.template);
      if (isPublic) publicSeen.add(route.template);
      if (isPublic === needsBearer) wrong.push(route.key);
    }
    expect(wrong).toEqual([]);
    // No stale entry: every public path is a documented route.
    expect([...PUBLIC_PATHS].filter((p) => !publicSeen.has(p))).toEqual([]);
  });

  it('the public workspace lookup shows only the slug and name of B', async () => {
    const res = await request(app).get(`/api/v1/workspaces/${B_SLUG}`).expect(200);
    expect(res.body).toEqual({ slug: B_SLUG, name: 'Bravo Org' });
    for (const id of bIds) expect(res.text).not.toContain(id);
  });

  it("leaves every one of B's rows exactly as it was", async () => {
    expect(await snapshotBravo()).toEqual(before);
  });

  it("leaves B's queued mail exactly as it was: same row, still pending, nothing sent", async () => {
    const { rows } = await platform.query<{ id: string; status: string; sent_at: Date | null }>(
      'select id, status, sent_at from email_outbox where org_id = $1',
      [b.orgId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'pending', sent_at: null });
    expect((before.email_outbox as { id: string }[]).map((r) => r.id)).toEqual([rows[0]!.id]);
  });
});

describe('self-scoped lifecycle routes and operator routes: A against B', () => {
  it("A's account deletion and A's workspace deletion and cancellation leave B's status, users and files alone", async () => {
    const bFile = `${orgPrefix(b.orgId)}avatars/bravo.png`;
    await deps.storage.put(bFile, Buffer.from('bravo file'), 'image/png');
    const bUsage = await deps.storage.usage(orgPrefix(b.orgId));
    const snapshot = await snapshotBravo();

    const { user: leaver } = await createUser(db, { email: 'leaver@alpha.test' });
    await request(app)
      .delete('/api/v1/me')
      .set(bearerFor(leaver))
      .send({ password: DEFAULT_PASSWORD })
      .expect(204);
    await request(app)
      .post('/api/v1/admin/organization/deletion')
      .set(ownerAuth)
      .send({ password: DEFAULT_PASSWORD, confirmSlug: 'test-org' })
      .expect(200);
    await request(app).delete('/api/v1/admin/organization/deletion').set(ownerAuth).expect(200);

    expect(await snapshotBravo()).toEqual(snapshot);
    expect(await deps.storage.usage(orgPrefix(b.orgId))).toBe(bUsage);
    expect(bUsage).toBeGreaterThan(0);
  });

  it("every /api/v1/operator route answers 401 to a workspace owner's access token", async () => {
    const operatorRoutes = documentedRoutes().filter(
      (r) => r.template.startsWith(OPERATOR_PREFIX) && !PUBLIC_PATHS.has(r.template),
    );
    expect(operatorRoutes.length).toBeGreaterThanOrEqual(8);
    const wrong: string[] = [];
    for (const route of operatorRoutes) {
      const url = fillPath(route.template, () => b.orgId);
      const req = request(app)[route.method](url).set(ownerAuth);
      const res =
        route.method === 'get' ? await req : await req.send({ reason: 'x', status: 'resolved' });
      if (res.status !== 401) wrong.push(`${route.key} -> ${String(res.status)}`);
    }
    expect(wrong).toEqual([]);
  });
});
