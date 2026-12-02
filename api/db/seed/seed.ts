/**
 * Minimal, idempotent demo seed: three departments and the two demo accounts.
 * Run with `npm run db:seed -w api`. Safe to run repeatedly.
 */
import 'dotenv/config';
import { createDb, type Queryable } from '../../src/db/db';
import { hashPassword } from '../../src/lib/password';

const departments = [
  {
    name: 'People & Culture',
    slug: 'people-culture',
    description: 'HR, recruitment and staff wellbeing.',
  },
  {
    name: 'IT Services',
    slug: 'it-services',
    description: 'Devices, accounts, network and the service desk.',
  },
  {
    name: 'Facilities',
    slug: 'facilities',
    description: 'Buildings, maintenance, security and parking.',
  },
];

async function seedDepartments(q: Queryable): Promise<number> {
  let created = 0;
  for (const d of departments) {
    const res = await q.query(
      `insert into departments (name, slug, description) values ($1, $2, $3)
       on conflict (slug) do nothing`,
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
      email: 'admin@staffhub.test',
      fullName: 'Alex Morgan',
      jobTitle: 'Intranet Administrator',
      role: 'admin',
      dept: 'people-culture',
    },
    {
      email: 'employee@staffhub.test',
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
       on conflict (email) do nothing`,
      [u.email, passwordHash, u.fullName, u.jobTitle, u.role, u.dept],
    );
    created += res.rowCount ?? 0;
  }
  return created;
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  const password = process.env.SEED_DEMO_PASSWORD;
  if (!url) throw new Error('DATABASE_URL is not set');
  if (!password || password.length < 10) {
    throw new Error('SEED_DEMO_PASSWORD must be set and at least 10 characters');
  }
  const db = createDb(url);
  try {
    const result = await db.withTransaction(async (tx) => ({
      departments: await seedDepartments(tx),
      users: await seedDemoUsers(tx, password),
    }));
    console.log(`Seed complete: ${result.departments} new departments, ${result.users} new users`);
  } finally {
    await db.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
