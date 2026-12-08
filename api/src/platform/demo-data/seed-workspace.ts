import type { Queryable } from '../../db/db';
import {
  DEMO_ADMIN_EMAIL,
  DEMO_EMPLOYEE_EMAIL,
  generatePeople,
  SEED_DEPARTMENTS,
  type SeedPerson,
} from './people';

/** What one run added to the workspace. Zero everywhere when it was already seeded. */
export interface SeedResult {
  departments: number;
  users: number;
  managers: number;
  heads: number;
  owners: number;
}

export interface SeedWorkspaceInput {
  /** Picks the generated people: the same seed always gives the same people. */
  seed: number;
  /** The password hash both demo accounts get. Sandboxes pass UNUSABLE_PASSWORD_HASH. */
  demoPasswordHash: string;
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

/**
 * Fills a workspace with eight departments, the two demo accounts (the demo admin becomes the
 * owner) and about sixty generated people with reporting lines and department heads. Run it on a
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
  return { departments, users: demoUsers + inserted.size, ...links, owners };
}
