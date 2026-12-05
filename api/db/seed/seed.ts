/**
 * Idempotent demo seed: eight departments, the two demo accounts and about sixty
 * generated people. Run with `npm run db:seed -w api`. Safe to run repeatedly:
 * rows that already exist are left alone, and reporting lines and department heads
 * are only filled in where they are still empty.
 */
import 'dotenv/config';
import { createDb, type Queryable } from '../../src/db/db';
import { createPlatformDb } from '../../src/platform/platform-db';
import { hashPassword } from '../../src/lib/password';
import {
  DEMO_ADMIN_EMAIL,
  DEMO_EMPLOYEE_EMAIL,
  generatePeople,
  SEED_DEPARTMENTS,
  type SeedPerson,
} from './people';

const SEED = 20261202;
const ORG_SLUG = 'sample-hospital';
const ORG_NAME = 'Sample Hospital';

/** Not a valid argon2 hash, so verification fails and generated people cannot log in. */
const UNUSABLE_PASSWORD_HASH = '!seeded';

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

async function seedDemoUsers(q: Queryable, password: string): Promise<number> {
  const passwordHash = await hashPassword(password);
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
      `insert into users (email, password_hash, full_name, job_title, role, department_id, is_demo_protected)
       values ($1, $2, $3, $4, $5, (select id from departments where slug = $6), true)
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

/** Creates the sample organisation if it is missing and returns its id. */
async function upsertOrganization(platformUrl: string): Promise<string> {
  const platform = createPlatformDb(platformUrl);
  try {
    await platform.query(
      'insert into organizations (slug, name) values ($1, $2) on conflict (slug) do nothing',
      [ORG_SLUG, ORG_NAME],
    );
    const { rows } = await platform.query<{ id: string }>(
      'select id from organizations where slug = $1',
      [ORG_SLUG],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error(`Organisation ${ORG_SLUG} was not created`);
    return id;
  } finally {
    await platform.close();
  }
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  const platformUrl = process.env.PLATFORM_DATABASE_URL;
  const password = process.env.SEED_DEMO_PASSWORD;
  if (!url) throw new Error('DATABASE_URL is not set');
  if (!platformUrl) throw new Error('PLATFORM_DATABASE_URL is not set');
  if (!password || password.length < 10) {
    throw new Error('SEED_DEMO_PASSWORD must be set and at least 10 characters');
  }
  const people = generatePeople(SEED);
  const orgId = await upsertOrganization(platformUrl);
  const db = createDb(url);
  try {
    const result = await db.forOrg(orgId).withTransaction(async (tx) => {
      const departments = await seedDepartments(tx);
      const demoUsers = await seedDemoUsers(tx, password);
      const inserted = await seedPeople(tx, people);
      const links = await linkPeople(tx, people, inserted);
      return { departments, users: demoUsers + inserted.size, ...links };
    });
    console.log(
      `Seed complete: ${result.departments} new departments, ${result.users} new users, ` +
        `${result.managers} reporting lines and ${result.heads} department heads set`,
    );
  } finally {
    await db.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
