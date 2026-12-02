import {
  DEMO_ADMIN_EMAIL,
  generatePeople,
  SEED_DEPARTMENTS,
  type SeedPerson,
} from '../db/seed/people';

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
