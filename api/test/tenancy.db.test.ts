import pg from 'pg';
import type { Queryable } from '../src/db/db';
import { createOrg, getOwnerTestDb, getPlatformTestDb, getTestDb, truncateAll } from './helpers/db';
import { testEnv } from './helpers/env';

const TENANT_TABLES = [
  'users',
  'departments',
  'department_links',
  'refresh_tokens',
  'password_tokens',
  'audit_log',
  'posts',
  'post_acknowledgements',
  'notifications',
  'leave_types',
  'leave_entitlements',
  'public_holidays',
  'leave_requests',
  'ticket_categories',
  'ticket_counters',
  'tickets',
  'ticket_comments',
  'ticket_events',
  'ticket_attachments',
  'document_folders',
  'documents',
  'document_versions',
];

/**
 * Tables with org_id that are not tenant tables. The outbox holds mail queued by every organisation
 * and the dispatcher reads it across them: the app role may only insert, for its own organisation.
 */
const PLATFORM_TABLES = ['email_outbox'];

/**
 * Tables outside every organisation, with no org_id: only the platform role may touch them, through
 * forced RLS and a single platform_access policy. The app role holds no privilege on them.
 */
const PLATFORM_ONLY_TABLES = [
  'abuse_reports',
  'platform_audit_log',
  'platform_operators',
  'storage_purge_queue',
];

/** Platform-only tables that point at an organisation (nullable, set null when it is purged). */
const PLATFORM_ONLY_WITH_ORG_ID = ['abuse_reports'];

// The policy expression exactly as Postgres stores it (pg_policies.qual and with_check).
const TENANT_EXPRESSION = '(org_id = ( SELECT app_current_org() AS app_current_org))';

const db = getTestDb();
const owner = getOwnerTestDb();

interface OrgRows {
  orgId: string;
  departmentId: string;
  userId: string;
  postId: string;
  leaveTypeId: string;
  ticketCategoryId: string;
  folderId: string;
}

let a: OrgRows;
let b: OrgRows;

/** One row in every tenant table, inserted through the app role for that organisation. */
async function seedOrg(slug: string): Promise<OrgRows> {
  const org = await createOrg({ slug });
  return db.forOrg(org.id).withTransaction(async (tx) => {
    const dept = await tx.query<{ id: string }>(
      `insert into departments (name, slug) values ($1, $2) returning id`,
      [`Operations ${slug}`, `operations-${slug}`],
    );
    const departmentId = dept.rows[0]!.id;
    await tx.query(
      `insert into department_links (department_id, label, url) values ($1, 'Rota', 'https://rota.test')`,
      [departmentId],
    );
    const user = await tx.query<{ id: string }>(
      `insert into users (email, password_hash, full_name, department_id)
       values ($1, 'h', 'Person', $2) returning id`,
      [`person@${slug}.test`, departmentId],
    );
    const userId = user.rows[0]!.id;
    await tx.query(
      `insert into refresh_tokens (user_id, family_id, token_hash, expires_at)
       values ($1, gen_random_uuid(), $2, now() + interval '1 day')`,
      [userId, `refresh-${slug}`],
    );
    await tx.query(
      `insert into password_tokens (user_id, purpose, token_hash, expires_at)
       values ($1, 'reset', $2, now() + interval '1 hour')`,
      [userId, `password-${slug}`],
    );
    await tx.query(
      `insert into audit_log (actor_id, action, entity_type, entity_id)
       values ($1, 'test.seeded', 'user', $1)`,
      [userId],
    );
    const post = await tx.query<{ id: string }>(
      `insert into posts (kind, title, status, published_at, requires_ack, author_id)
       values ('announcement', 'Notice', 'published', now(), true, $1) returning id`,
      [userId],
    );
    const postId = post.rows[0]!.id;
    await tx.query(
      `insert into post_acknowledgements (post_id, user_id, acknowledged_at) values ($1, $2, now())`,
      [postId, userId],
    );
    await tx.query(
      `insert into notifications (user_id, type, title, link, created_at)
       values ($1, 'announcement.published', 'Notice', $2, now())`,
      [userId, `/posts/${postId}`],
    );
    const leaveType = await tx.query<{ id: string }>(
      `insert into leave_types (name, default_days) values ('Annual', 20) returning id`,
    );
    const leaveTypeId = leaveType.rows[0]!.id;
    await tx.query(
      `insert into leave_entitlements (user_id, leave_type_id, year, days) values ($1, $2, 2026, 22)`,
      [userId, leaveTypeId],
    );
    await tx.query(
      `insert into public_holidays (date, name) values ('2026-12-25', 'Christmas Day')`,
    );
    await tx.query(
      `insert into leave_requests (user_id, leave_type_id, start_date, end_date, working_days)
       values ($1, $2, '2026-12-14', '2026-12-15', 2)`,
      [userId, leaveTypeId],
    );
    const category = await tx.query<{ id: string }>(
      `insert into ticket_categories (name, position) values ('IT', 0) returning id`,
    );
    const ticketCategoryId = category.rows[0]!.id;
    await tx.query(`insert into ticket_counters (last_number) values (1001)`);
    const ticket = await tx.query<{ id: string }>(
      `insert into tickets (number, requester_id, category_id, priority, subject, description, due_at)
       values (1001, $1, $2, 'medium', 'Printer', 'It jams', now() + interval '3 days')
       returning id`,
      [userId, ticketCategoryId],
    );
    const ticketId = ticket.rows[0]!.id;
    await tx.query(
      `insert into ticket_comments (ticket_id, author_id, body) values ($1, $2, 'On it')`,
      [ticketId, userId],
    );
    await tx.query(
      `insert into ticket_events (ticket_id, actor_id, type, to_value) values ($1, $2, 'created', 'medium')`,
      [ticketId, userId],
    );
    await tx.query(
      `insert into ticket_attachments (ticket_id, storage_key, file_name, mime, size_bytes, uploaded_by)
       values ($1, $2, 'a.pdf', 'application/pdf', 10, $3)`,
      [ticketId, `orgs/${org.id}/tickets/${ticketId}/a.pdf`, userId],
    );
    const folder = await tx.query<{ id: string }>(
      `insert into document_folders (name, department_id) values ('Policies', $1) returning id`,
      [departmentId],
    );
    const folderId = folder.rows[0]!.id;
    const document = await tx.query<{ id: string }>(
      `insert into documents (folder_id, department_id, title, created_by)
       values ($1, $2, 'Handbook', $3) returning id`,
      [folderId, departmentId, userId],
    );
    await tx.query(
      `insert into document_versions (document_id, version_no, storage_key, file_name, mime, size_bytes, uploaded_by)
       values ($1, 1, $2, 'h.pdf', 'application/pdf', 10, $3)`,
      [document.rows[0]!.id, `orgs/${org.id}/documents/${document.rows[0]!.id}/h.pdf`, userId],
    );
    return {
      orgId: org.id,
      departmentId,
      userId,
      postId,
      leaveTypeId,
      ticketCategoryId,
      folderId,
    };
  });
}

async function countRows(q: Queryable, table: string): Promise<number> {
  const { rows } = await q.query<{ n: number }>(`select count(*)::int as n from ${table}`);
  return rows[0]!.n;
}

beforeEach(async () => {
  await truncateAll();
  a = await seedOrg('org-a');
  b = await seedOrg('org-b');
});

describe('tenancy', () => {
  it('every table except organizations, schema_migrations and the outbox is a tenant table with forced RLS and both policies', async () => {
    const { rows } = await owner.query<{
      table: string;
      rls: boolean;
      forced: boolean;
      hasOrgId: boolean;
      policies: string[];
    }>(
      `select c.relname as table,
              c.relrowsecurity as rls,
              c.relforcerowsecurity as forced,
              exists (select 1 from pg_attribute att
                       where att.attrelid = c.oid and att.attname = 'org_id' and not att.attisdropped)
                as "hasOrgId",
              array(select p.polname || ':' || r.rolname
                      from pg_policy p
                      cross join lateral unnest(p.polroles) as pr(oid)
                      join pg_roles r on r.oid = pr.oid
                     where p.polrelid = c.oid
                     order by 1) as policies
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('r', 'p')`,
    );
    const byName = new Map(rows.map((row) => [row.table, row]));
    expect([...byName.keys()].sort()).toEqual(
      [
        ...TENANT_TABLES,
        ...PLATFORM_TABLES,
        ...PLATFORM_ONLY_TABLES,
        'organizations',
        'schema_migrations',
      ].sort(),
    );
    // Every table with org_id is a tenant table, except the platform mail tables.
    expect(
      rows
        .filter(
          (row) =>
            row.hasOrgId &&
            !PLATFORM_TABLES.includes(row.table) &&
            !PLATFORM_ONLY_WITH_ORG_ID.includes(row.table),
        )
        .map((row) => row.table)
        .sort(),
    ).toEqual([...TENANT_TABLES].sort());
    for (const table of TENANT_TABLES) {
      expect({ table, ...byName.get(table) }).toEqual({
        table,
        rls: true,
        forced: true,
        hasOrgId: true,
        policies: ['platform_access:staffhub_platform', 'tenant_isolation:staffhub_app'],
      });
    }
    expect(byName.get('email_outbox')).toEqual({
      table: 'email_outbox',
      rls: true,
      forced: true,
      hasOrgId: true,
      policies: ['platform_access:staffhub_platform', 'tenant_enqueue:staffhub_app'],
    });
    for (const table of PLATFORM_ONLY_TABLES) {
      expect({ table, ...byName.get(table) }).toEqual({
        table,
        rls: true,
        forced: true,
        hasOrgId: PLATFORM_ONLY_WITH_ORG_ID.includes(table),
        policies: ['platform_access:staffhub_platform'],
      });
    }
    expect(byName.get('organizations')).toMatchObject({
      rls: true,
      forced: true,
      policies: [
        'org_self:staffhub_app',
        'org_self_touch:staffhub_app',
        'platform_access:staffhub_platform',
      ],
    });
  });

  it('each tenant table has the canonical tenant_isolation and platform_access policies', async () => {
    const { rows } = await owner.query<{
      table: string;
      policy: string;
      permissive: string;
      roles: string[];
      cmd: string;
      qual: string | null;
      withCheck: string | null;
    }>(
      `select tablename as table, policyname as policy, permissive, roles::text[] as roles, cmd,
              qual, with_check as "withCheck"
         from pg_policies
        where schemaname = 'public' and tablename = any($1::text[])
        order by tablename, policyname`,
      [TENANT_TABLES],
    );
    const policies = new Map(rows.map((row) => [`${row.table}.${row.policy}`, row]));
    expect(rows).toHaveLength(TENANT_TABLES.length * 2);
    for (const table of TENANT_TABLES) {
      expect(policies.get(`${table}.tenant_isolation`)).toEqual({
        table,
        policy: 'tenant_isolation',
        permissive: 'PERMISSIVE',
        roles: ['staffhub_app'],
        cmd: 'ALL',
        qual: TENANT_EXPRESSION,
        withCheck: TENANT_EXPRESSION,
      });
      expect(policies.get(`${table}.platform_access`)).toEqual({
        table,
        policy: 'platform_access',
        permissive: 'PERMISSIVE',
        roles: ['staffhub_platform'],
        cmd: 'ALL',
        qual: 'true',
        withCheck: 'true',
      });
    }
  });

  it('the app role has full DML on every tenant table and the platform role only SELECT', async () => {
    // has_table_privilege with a comma list is true if any one is held, so each is checked alone.
    const { rows } = await owner.query<{ table: string; role: string; privileges: string[] }>(
      `select t.name as table, r.role,
              array(select p.priv from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) as p(priv)
                     where has_table_privilege(r.role, format('public.%I', t.name), p.priv)
                     order by p.priv) as privileges
         from unnest($1::text[]) as t(name)
        cross join (values ('staffhub_app'), ('staffhub_platform')) as r(role)
        order by t.name collate "C", r.role`,
      [TENANT_TABLES],
    );
    expect(rows).toEqual(
      [...TENANT_TABLES].sort().flatMap((table) => [
        { table, role: 'staffhub_app', privileges: ['DELETE', 'INSERT', 'SELECT', 'UPDATE'] },
        { table, role: 'staffhub_platform', privileges: ['SELECT'] },
      ]),
    );
  });

  it('the outbox lets the app role only insert for its own organisation and the platform role read, update and prune it', async () => {
    const { rows } = await owner.query<{
      policy: string;
      permissive: string;
      roles: string[];
      cmd: string;
      qual: string | null;
      withCheck: string | null;
    }>(
      `select policyname as policy, permissive, roles::text[] as roles, cmd, qual,
              with_check as "withCheck"
         from pg_policies
        where schemaname = 'public' and tablename = 'email_outbox'
        order by policyname`,
    );
    expect(rows).toEqual([
      {
        policy: 'platform_access',
        permissive: 'PERMISSIVE',
        roles: ['staffhub_platform'],
        cmd: 'ALL',
        qual: 'true',
        withCheck: 'true',
      },
      {
        policy: 'tenant_enqueue',
        permissive: 'PERMISSIVE',
        roles: ['staffhub_app'],
        cmd: 'INSERT',
        qual: null,
        withCheck: TENANT_EXPRESSION,
      },
    ]);

    const grants = await owner.query<{ role: string; privileges: string[] }>(
      `select r.role,
              array(select p.priv from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) as p(priv)
                     where has_table_privilege(r.role, 'public.email_outbox', p.priv)
                     order by p.priv) as privileges
         from (values ('staffhub_app'), ('staffhub_platform')) as r(role)
        order by r.role`,
    );
    expect(grants.rows).toEqual([
      { role: 'staffhub_app', privileges: ['INSERT'] },
      { role: 'staffhub_platform', privileges: ['DELETE', 'INSERT', 'SELECT', 'UPDATE'] },
    ]);
  });

  it('public has no view without security_invoker and neither app role may create objects in it', async () => {
    const views = await owner.query<{ name: string }>(
      `select c.relname as name
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('v', 'm')
          and not exists (
            select 1 from unnest(coalesce(c.reloptions, '{}'::text[])) as o(opt)
             where lower(o.opt) in ('security_invoker=true', 'security_invoker=on',
                                    'security_invoker=1', 'security_invoker=yes'))`,
    );
    expect(views.rows).toEqual([]);
    const { rows } = await owner.query<{ app: boolean; platform: boolean }>(
      `select has_schema_privilege('staffhub_app', 'public', 'CREATE') as app,
              has_schema_privilege('staffhub_platform', 'public', 'CREATE') as platform`,
    );
    expect(rows).toEqual([{ app: false, platform: false }]);
  });

  it('platform_audit_log is platform-only and append-only', async () => {
    const { rows } = await owner.query<{ role: string; privileges: string[] }>(
      `select r.role,
              array(select p.priv from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) as p(priv)
                     where has_table_privilege(r.role, 'public.platform_audit_log', p.priv)
                     order by p.priv) as privileges
         from (values ('staffhub_app'), ('staffhub_platform')) as r(role)
        order by r.role`,
    );
    expect(rows).toEqual([
      { role: 'staffhub_app', privileges: [] },
      { role: 'staffhub_platform', privileges: ['INSERT', 'SELECT'] },
    ]);
  });

  it('abuse_reports is platform-only', async () => {
    const { rows } = await owner.query<{ role: string; privileges: string[] }>(
      `select r.role,
              array(select p.priv from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) as p(priv)
                     where has_table_privilege(r.role, 'public.abuse_reports', p.priv)
                     order by p.priv) as privileges
         from (values ('staffhub_app'), ('staffhub_platform')) as r(role)
        order by r.role`,
    );
    expect(rows).toEqual([
      { role: 'staffhub_app', privileges: [] },
      { role: 'staffhub_platform', privileges: ['INSERT', 'SELECT', 'UPDATE'] },
    ]);
  });

  it('platform_operators is platform-only', async () => {
    const { rows } = await owner.query<{ role: string; privileges: string[] }>(
      `select r.role,
              array(select p.priv from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) as p(priv)
                     where has_table_privilege(r.role, 'public.platform_operators', p.priv)
                     order by p.priv) as privileges
         from (values ('staffhub_app'), ('staffhub_platform')) as r(role)
        order by r.role`,
    );
    expect(rows).toEqual([
      { role: 'staffhub_app', privileges: [] },
      { role: 'staffhub_platform', privileges: ['INSERT', 'SELECT', 'UPDATE'] },
    ]);
  });

  it('organization id and slug cannot change', async () => {
    const platform = getPlatformTestDb();
    await expect(
      platform.query(`update organizations set slug = 'other-name' where id = $1`, [a.orgId]),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      platform.query(`update organizations set id = gen_random_uuid() where id = $1`, [a.orgId]),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      platform.query(`update organizations set name = 'Renamed' where id = $1`, [a.orgId]),
    ).resolves.toMatchObject({ rowCount: 1 });
  });

  it('the app role may set only last_active_at and logo_key, and only on the organisation it is serving', async () => {
    const at = new Date('2026-12-02T09:00:00.000Z');
    const scoped = db.forOrg(a.orgId);
    await scoped.query('update organizations set last_active_at = $1', [at]);
    await scoped.query(`update organizations set logo_key = 'orgs/x/logo/y.png'`);
    await scoped.query('update organizations set logo_key = null');
    await expect(scoped.query(`update organizations set status = 'active'`)).rejects.toMatchObject({
      code: '42501',
    });
    const { rows } = await getPlatformTestDb().query<{ id: string; last_active_at: Date | null }>(
      'select id, last_active_at from organizations where id = any($1) order by slug',
      [[a.orgId, b.orgId]],
    );
    expect(rows).toEqual([
      { id: a.orgId, last_active_at: at },
      { id: b.orgId, last_active_at: null },
    ]);
  });

  it('with no organisation set the app role sees zero rows in every tenant table and no organisations', async () => {
    const client = new pg.Client({ connectionString: testEnv.DATABASE_URL });
    await client.connect();
    try {
      const { rows } = await client.query<{ user: string }>('select current_user as user');
      expect(rows[0]?.user).toBe('staffhub_app');
      for (const table of TENANT_TABLES) {
        expect({ table, count: await countRows(client, table) }).toEqual({ table, count: 0 });
      }
      expect(await countRows(client, 'organizations')).toBe(0);
    } finally {
      await client.end();
    }
  });

  it("with organisation A set the app role sees exactly A's rows and only A in organizations", async () => {
    await db.forOrg(a.orgId).withTransaction(async (tx) => {
      for (const table of TENANT_TABLES) {
        const { rows } = await tx.query<{ org_id: string }>(`select org_id from ${table}`);
        expect({ table, orgIds: rows.map((row) => row.org_id) }).toEqual({
          table,
          orgIds: [a.orgId],
        });
      }
      const orgs = await tx.query<{ id: string }>('select id from organizations');
      expect(orgs.rows.map((row) => row.id)).toEqual([a.orgId]);
    });
  });

  it("inserting a row tagged with organisation B inside A's transaction fails with 42501", async () => {
    await expect(
      db
        .forOrg(a.orgId)
        .query(`insert into departments (org_id, name, slug) values ($1, 'Smuggled', 'smuggled')`, [
          b.orgId,
        ]),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('updating a row to move it to organisation B fails with 42501', async () => {
    await expect(
      db
        .forOrg(a.orgId)
        .query(`update audit_log set org_id = $1 where actor_id = $2`, [b.orgId, a.userId]),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it("a reference to another organisation's row fails the composite foreign key with 23503", async () => {
    const scoped = db.forOrg(a.orgId);
    await expect(
      scoped.query(
        `insert into users (email, password_hash, full_name, department_id)
         values ('x@org-a.test', 'h', 'X', $1)`,
        [b.departmentId],
      ),
    ).rejects.toMatchObject({ code: '23503' });
    await expect(
      scoped.query(`update users set manager_id = $1 where id = $2`, [b.userId, a.userId]),
    ).rejects.toMatchObject({ code: '23503' });
    await expect(
      scoped.query(
        `insert into department_links (department_id, label, url) values ($1, 'x', 'https://x.test')`,
        [b.departmentId],
      ),
    ).rejects.toMatchObject({ code: '23503' });
  });

  it("a post cannot target another organisation's department, and acknowledgements and notifications cannot point at another organisation's user", async () => {
    const scoped = db.forOrg(a.orgId);
    await expect(
      scoped.query(`insert into posts (kind, title, department_id) values ('news', 'X', $1)`, [
        b.departmentId,
      ]),
    ).rejects.toMatchObject({ code: '23503' });
    await expect(
      scoped.query(
        `insert into post_acknowledgements (post_id, user_id, acknowledged_at) values ($1, $2, now())`,
        [a.postId, b.userId],
      ),
    ).rejects.toMatchObject({ code: '23503' });
    await expect(
      scoped.query(
        `insert into notifications (user_id, type, title, created_at)
         values ($1, 'announcement.published', 'X', now())`,
        [b.userId],
      ),
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('posts reject requires_ack on news, a published post without published_at, and a notification link that is not a path', async () => {
    const scoped = db.forOrg(a.orgId);
    await expect(
      scoped.query(`insert into posts (kind, title, requires_ack) values ('news', 'X', true)`),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      scoped.query(`insert into posts (kind, title, status) values ('news', 'X', 'published')`),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      scoped.query(
        `insert into notifications (user_id, type, title, link, created_at)
         values ($1, 'announcement.published', 'X', 'https://evil.example', now())`,
        [a.userId],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it("leave rows cannot reference another organisation's user or leave type", async () => {
    const scoped = db.forOrg(a.orgId);
    await expect(
      scoped.query(
        `insert into leave_requests (user_id, leave_type_id, start_date, end_date, working_days)
         values ($1, $2, '2026-11-02', '2026-11-02', 1)`,
        [a.userId, b.leaveTypeId],
      ),
    ).rejects.toMatchObject({ code: '23503' });
    await expect(
      scoped.query(
        `insert into leave_entitlements (user_id, leave_type_id, year, days) values ($1, $2, 2026, 5)`,
        [b.userId, a.leaveTypeId],
      ),
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('the leave checks hold', async () => {
    const scoped = db.forOrg(a.orgId);
    const insertRequest = (start: string, end: string, halfDay: boolean, days: number) =>
      scoped.query(
        `insert into leave_requests (user_id, leave_type_id, start_date, end_date, half_day, working_days)
         values ($1, $2, $3, $4, $5, $6)`,
        [a.userId, a.leaveTypeId, start, end, halfDay, days],
      );
    await expect(insertRequest('2026-11-02', '2026-11-03', true, 0.5)).rejects.toMatchObject({
      code: '23514',
    });
    await expect(insertRequest('2026-12-30', '2027-01-04', false, 3)).rejects.toMatchObject({
      code: '23514',
    });
    await expect(insertRequest('2026-11-02', '2026-11-02', false, 0)).rejects.toMatchObject({
      code: '23514',
    });
    await expect(
      scoped.query(`insert into leave_types (name, colour) values ('Odd', '#abc')`),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('two overlapping pending requests of one person are refused, and a cancelled one does not block', async () => {
    const scoped = db.forOrg(a.orgId);
    const insert = () =>
      scoped.query<{ id: string }>(
        `insert into leave_requests (user_id, leave_type_id, start_date, end_date, working_days)
         values ($1, $2, '2026-12-15', '2026-12-16', 2) returning id`,
        [a.userId, a.leaveTypeId],
      );
    // seedOrg already holds a pending request for 2026-12-14 to 2026-12-15.
    await expect(insert()).rejects.toMatchObject({ code: '23P01' });
    await scoped.query(
      `update leave_requests set status = 'cancelled', cancelled_at = now() where user_id = $1`,
      [a.userId],
    );
    await expect(insert()).resolves.toMatchObject({ rowCount: 1 });
  });

  it("leave_balances falls back to the type's default and subtracts approved and pending in that year only", async () => {
    await db.forOrg(a.orgId).withTransaction(async (tx) => {
      const type = await tx.query<{ id: string }>(
        `insert into leave_types (name, default_days) values ('Study', 20) returning id`,
      );
      const typeId = type.rows[0]!.id;
      const people = await tx.query<{ id: string }>(
        `insert into users (email, password_hash, full_name)
         values ('one@org-a.test', 'h', 'One'), ('two@org-a.test', 'h', 'Two') returning id`,
      );
      const [one, two] = people.rows.map((row) => row.id);
      await tx.query(
        `insert into leave_entitlements (user_id, leave_type_id, year, days) values ($1, $2, 2026, 25)`,
        [one, typeId],
      );
      await tx.query(
        `insert into leave_requests
           (user_id, leave_type_id, start_date, end_date, working_days, status, decided_at)
         values ($1, $2, '2026-03-02', '2026-03-04', 3, 'approved', now()),
                ($1, $2, '2026-04-06', '2026-04-07', 2, 'pending', null),
                ($1, $2, '2027-03-01', '2027-03-04', 4, 'approved', now())`,
        [one, typeId],
      );
      const { rows } = await tx.query<{
        user_id: string;
        entitled: number;
        approved: number;
        pending: number;
        available: number;
      }>(
        `select user_id, entitled::float8 as entitled, approved::float8 as approved,
                pending::float8 as pending, available::float8 as available
           from leave_balances(2026) where leave_type_id = $1 order by user_id = $2 desc`,
        [typeId, one],
      );
      const byUser = new Map(rows.map((row) => [row.user_id, row]));
      expect(byUser.get(one!)).toMatchObject({
        entitled: 25,
        approved: 3,
        pending: 2,
        available: 20,
      });
      expect(byUser.get(two!)).toMatchObject({
        entitled: 20,
        approved: 0,
        pending: 0,
        available: 20,
      });
    });
  });

  it('leave_balances respects row-level security', async () => {
    const { rows } = await db
      .forOrg(a.orgId)
      .query<{ user_id: string; leave_type_id: string }>(
        'select user_id, leave_type_id from leave_balances(2026)',
      );
    expect(rows.length).toBeGreaterThan(0);
    expect(
      rows.some((row) => row.user_id === b.userId || row.leave_type_id === b.leaveTypeId),
    ).toBe(false);
  });

  it('two tickets in one workspace get distinct numbers; each workspace starts at 1001', async () => {
    const next = (orgId: string) =>
      db
        .forOrg(orgId)
        .query<{ last_number: number }>(
          `insert into ticket_counters (last_number) values (1001)
           on conflict (org_id) do update set last_number = ticket_counters.last_number + 1
           returning last_number`,
        )
        .then((r) => r.rows[0]!.last_number);
    // seedOrg already took 1001 in both; clear the counters to start fresh.
    await owner.query('delete from ticket_counters');
    expect([await next(a.orgId), await next(a.orgId)]).toEqual([1001, 1002]);
    expect(await next(b.orgId)).toBe(1001);
  });

  it("a ticket cannot point at another workspace's category", async () => {
    await expect(
      db.forOrg(a.orgId).query(
        `insert into tickets (number, requester_id, category_id, priority, subject, description, due_at)
         values (2000, $1, $2, 'low', 'Smuggled', 'x', now())`,
        [a.userId, b.ticketCategoryId],
      ),
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('a folder name is unique per parent, including at the root', async () => {
    const scoped = db.forOrg(a.orgId);
    await scoped.query(`insert into document_folders (name) values ('Guides')`);
    await expect(
      scoped.query(`insert into document_folders (name) values ('guides')`),
    ).rejects.toMatchObject({ code: '23505', constraint: 'document_folders_name_key' });
    const other = await scoped.query<{ id: string }>(
      `insert into document_folders (name) values ('Forms') returning id`,
    );
    await scoped.query(`insert into document_folders (name, parent_id) values ('Guides', $1)`, [
      other.rows[0]!.id,
    ]);
    await scoped.query(`insert into document_folders (name, parent_id) values ('Guides', $1)`, [
      a.folderId,
    ]);
  });

  it('deleting a manager nulls manager_id but keeps org_id', async () => {
    const scoped = db.forOrg(a.orgId);
    const manager = await scoped.query<{ id: string }>(
      `insert into users (email, password_hash, full_name) values ('boss@org-a.test', 'h', 'Boss')
       returning id`,
    );
    await scoped.query('update users set manager_id = $1 where id = $2', [
      manager.rows[0]!.id,
      a.userId,
    ]);
    await scoped.query('delete from users where id = $1', [manager.rows[0]!.id]);
    const { rows } = await scoped.query<{ manager_id: string | null; org_id: string }>(
      'select manager_id, org_id from users where id = $1',
      [a.userId],
    );
    expect(rows).toEqual([{ manager_id: null, org_id: a.orgId }]);
  });

  it('the same email may exist once per organisation, and twice in one fails with 23505', async () => {
    const insert = (orgId: string, email: string) =>
      db
        .forOrg(orgId)
        .query(`insert into users (email, password_hash, full_name) values ($1, 'h', 'Alice')`, [
          email,
        ]);
    await insert(a.orgId, 'alice@x.test');
    await insert(b.orgId, 'alice@x.test');
    await expect(insert(a.orgId, 'ALICE@x.test')).rejects.toMatchObject({ code: '23505' });
  });

  it('deleting an organisation through the platform role removes its rows from every tenant table and leaves B intact', async () => {
    const platform = getPlatformTestDb();
    await platform.query('delete from organizations where id = $1', [a.orgId]);
    for (const table of TENANT_TABLES) {
      const { rows } = await platform.query<{ org_id: string }>(`select org_id from ${table}`);
      expect({ table, orgIds: rows.map((row) => row.org_id) }).toEqual({
        table,
        orgIds: [b.orgId],
      });
    }
  });
});
