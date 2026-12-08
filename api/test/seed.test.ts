import jwt from 'jsonwebtoken';
import request from 'supertest';
import {
  DEMO_ADMIN_EMAIL,
  DEMO_EMPLOYEE_EMAIL,
  generatePeople,
  SEED_DEPARTMENTS,
  type SeedPerson,
} from '../src/platform/demo-data/people';
import { SEED_ORGANIZATIONS, seedOrganization, type SeedOrganizationResult } from '../db/seed/seed';
import { buildTestApp } from './helpers/app';
import { getPlatformTestDb, getTestDb, truncateAll } from './helpers/db';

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

describe('seedOrganization', () => {
  const platform = getPlatformTestDb();
  const db = getTestDb();
  const demoPassword = 'Seed-Demo-Pass-1!';
  let first: SeedOrganizationResult[];

  const seedAll = async (): Promise<SeedOrganizationResult[]> => {
    const results: SeedOrganizationResult[] = [];
    for (const org of SEED_ORGANIZATIONS) {
      results.push(await seedOrganization(platform, db, { ...org, demoPassword }));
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
      })),
    );
    expect(await counts()).toEqual(before);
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
