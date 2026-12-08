/**
 * Deterministic demo organisation: eight departments and about sixty fictional people.
 * Pure (no I/O, no clock): the same seed always yields the same people, so the dev seed
 * can insert idempotently, each sandbox gets its own people from a random seed, and tests
 * can assert on the output.
 */

import { DEMO_ADMIN_EMAIL, DEMO_EMPLOYEE_EMAIL } from '../../lib/sandbox';

export { DEMO_ADMIN_EMAIL, DEMO_EMPLOYEE_EMAIL };

export interface SeedDepartment {
  name: string;
  slug: string;
  description: string;
}

export interface SeedPerson {
  email: string;
  fullName: string;
  jobTitle: string;
  departmentSlug: string;
  /** Email of the person they report to; null for a department head. */
  managerEmail: string | null;
  /** The department's head. People & Culture is headed by the demo admin, so nobody here is. */
  isHead: boolean;
  isManager: boolean;
  phone: string;
  extension: string;
  location: string;
  /** ISO date (YYYY-MM-DD). */
  hiredOn: string;
}

interface DepartmentPlan extends SeedDepartment {
  headTitle: string;
  managerTitles: [string, string];
  staffTitles: string[];
  locations: string[];
  /** Generated people, heads and managers included. */
  headcount: number;
}

const PLANS: DepartmentPlan[] = [
  {
    name: 'People & Culture',
    slug: 'people-culture',
    description: 'HR, recruitment and staff wellbeing.',
    headTitle: 'Intranet Administrator',
    managerTitles: ['Recruitment Manager', 'Employee Relations Manager'],
    staffTitles: ['HR Advisor', 'Recruiter', 'Learning Coordinator', 'Payroll Officer'],
    locations: ['Admin Building, Floor 2', 'Admin Building, Floor 3'],
    headcount: 6,
  },
  {
    name: 'IT Services',
    slug: 'it-services',
    description: 'Devices, accounts, network and the service desk.',
    headTitle: 'Head of IT Services',
    managerTitles: ['Service Desk Manager', 'Infrastructure Manager'],
    staffTitles: [
      'Service Desk Analyst',
      'Systems Engineer',
      'Network Engineer',
      'Support Technician',
      'Software Developer',
    ],
    locations: ['Admin Building, Floor 1', 'Technology Annex'],
    headcount: 9,
  },
  {
    name: 'Facilities',
    slug: 'facilities',
    description: 'Buildings, maintenance, security and parking.',
    headTitle: 'Head of Facilities',
    managerTitles: ['Maintenance Manager', 'Security Manager'],
    staffTitles: ['Maintenance Technician', 'Security Officer', 'Groundskeeper', 'Porter'],
    locations: ['Estates Office', 'Main Site, Ground Floor'],
    headcount: 7,
  },
  {
    name: 'Finance',
    slug: 'finance',
    description: 'Budgets, payroll, procurement and reporting.',
    headTitle: 'Finance Director',
    managerTitles: ['Financial Controller', 'Procurement Manager'],
    staffTitles: ['Accountant', 'Accounts Assistant', 'Procurement Officer', 'Financial Analyst'],
    locations: ['Admin Building, Floor 4'],
    headcount: 7,
  },
  {
    name: 'Nursing',
    slug: 'nursing',
    description: 'Ward nursing, rosters and clinical practice.',
    headTitle: 'Chief Nursing Officer',
    managerTitles: ['Ward Manager', 'Nurse Educator'],
    staffTitles: ['Registered Nurse', 'Senior Nurse', 'Healthcare Assistant', 'Clinical Nurse'],
    locations: ['Ward Block A', 'Ward Block B', 'Ward Block C'],
    headcount: 12,
  },
  {
    name: 'Pharmacy',
    slug: 'pharmacy',
    description: 'Medicines supply, dispensing and clinical pharmacy advice.',
    headTitle: 'Chief Pharmacist',
    managerTitles: ['Dispensary Manager', 'Clinical Pharmacy Lead'],
    staffTitles: ['Pharmacist', 'Pharmacy Technician', 'Dispensing Assistant'],
    locations: ['Pharmacy, Ground Floor', 'Main Site, Level 1'],
    headcount: 7,
  },
  {
    name: 'Radiology',
    slug: 'radiology',
    description: 'Imaging services, scheduling and reporting.',
    headTitle: 'Head of Radiology',
    managerTitles: ['Imaging Manager', 'Radiology Operations Manager'],
    staffTitles: ['Radiographer', 'Sonographer', 'Imaging Assistant', 'Radiology Receptionist'],
    locations: ['Imaging Centre', 'Main Site, Level 2'],
    headcount: 7,
  },
  {
    name: 'Patient Services',
    slug: 'patient-services',
    description: 'Reception, appointments, referrals and patient feedback.',
    headTitle: 'Head of Patient Services',
    managerTitles: ['Reception Manager', 'Patient Liaison Manager'],
    staffTitles: ['Receptionist', 'Appointments Coordinator', 'Patient Liaison Officer', 'Clerk'],
    locations: ['Main Reception', 'Outpatients Wing'],
    headcount: 8,
  },
];

export const SEED_DEPARTMENTS: SeedDepartment[] = PLANS.map(({ name, slug, description }) => ({
  name,
  slug,
  description,
}));

// ASCII only: the names double as email local parts.
const FIRST_NAMES = [
  'Amara',
  'Anders',
  'Aiko',
  'Bashir',
  'Beatriz',
  'Callum',
  'Chiara',
  'Dmitri',
  'Elena',
  'Emeka',
  'Farah',
  'Felix',
  'Gabriela',
  'Hamid',
  'Ingrid',
  'Isaac',
  'Jasmine',
  'Joaquin',
  'Kavya',
  'Kofi',
  'Lena',
  'Mateo',
  'Meera',
  'Naomi',
  'Nikolai',
  'Olamide',
  'Paloma',
  'Priya',
  'Rafael',
  'Rania',
  'Saoirse',
  'Sven',
  'Tariq',
  'Thandi',
  'Tomasz',
  'Uma',
  'Valentina',
  'Wei',
  'Yara',
  'Zoran',
];

const LAST_NAMES = [
  'Abara',
  'Bergstrom',
  'Castellanos',
  'Dlamini',
  'Eriksen',
  'Fontaine',
  'Gunawardena',
  'Haddad',
  'Iversen',
  'Jankowski',
  'Kamara',
  'Lindqvist',
  'Mbeki',
  'Nakamura',
  'Okafor',
  'Petrovic',
  'Quintero',
  'Rahimi',
  'Sandoval',
  'Tanaka',
  'Umarov',
  'Vasquez',
  'Whitlock',
  'Xavier',
  'Yilmaz',
  'Zielinski',
  'Achterberg',
  'Balogun',
  'Carvalho',
  'Delacroix',
  'Espinoza',
  'Farouk',
  'Gronlund',
  'Hosseini',
  'Ibarra',
  'Joshi',
  'Kowalczyk',
  'Lamberti',
  'Moreau',
  'Nwosu',
];

/** mulberry32: small, fast, deterministic 32-bit PRNG. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HIRE_START = Date.UTC(2015, 0, 1);
const HIRE_DAYS = Math.round((Date.UTC(2026, 10, 30) - HIRE_START) / 86_400_000);

export function generatePeople(seed: number): SeedPerson[] {
  const rand = mulberry32(seed);
  const int = (n: number): number => Math.floor(rand() * n);
  const pick = <T>(items: readonly T[]): T => items[int(items.length)] as T;

  const taken = new Set<string>([DEMO_ADMIN_EMAIL, DEMO_EMPLOYEE_EMAIL]);
  const people: SeedPerson[] = [];

  function identity(): { fullName: string; email: string } {
    let first = pick(FIRST_NAMES);
    let last = pick(LAST_NAMES);
    // Prefer an unused name pair; fall back to a numbered email if the pool is crowded.
    for (let attempt = 0; attempt < 25; attempt += 1) {
      if (!taken.has(`${first}.${last}@staffhub.test`.toLowerCase())) break;
      first = pick(FIRST_NAMES);
      last = pick(LAST_NAMES);
    }
    const base = `${first}.${last}`.toLowerCase();
    let email = `${base}@staffhub.test`;
    for (let n = 2; taken.has(email); n += 1) email = `${base}${String(n)}@staffhub.test`;
    taken.add(email);
    return { fullName: `${first} ${last}`, email };
  }

  function person(
    plan: DepartmentPlan,
    jobTitle: string,
    managerEmail: string | null,
    flags: { isHead: boolean; isManager: boolean },
  ): SeedPerson {
    const { fullName, email } = identity();
    const hired = new Date(HIRE_START + int(HIRE_DAYS + 1) * 86_400_000);
    return {
      email,
      fullName,
      jobTitle,
      departmentSlug: plan.slug,
      managerEmail,
      ...flags,
      phone: `+1 555 01${String(int(100)).padStart(2, '0')}`,
      extension: String(4000 + int(6000)),
      location: pick(plan.locations),
      hiredOn: hired.toISOString().slice(0, 10),
    };
  }

  for (const plan of PLANS) {
    let headEmail = DEMO_ADMIN_EMAIL;
    let remaining = plan.headcount;
    if (plan.slug !== 'people-culture') {
      const head = person(plan, plan.headTitle, null, { isHead: true, isManager: false });
      people.push(head);
      headEmail = head.email;
      remaining -= 1;
    }
    const managers = plan.managerTitles.map((title) => {
      const manager = person(plan, title, headEmail, { isHead: false, isManager: true });
      people.push(manager);
      return manager;
    });
    remaining -= managers.length;
    for (let i = 0; i < remaining; i += 1) {
      const manager = pick(managers);
      people.push(
        person(plan, pick(plan.staffTitles), manager.email, { isHead: false, isManager: false }),
      );
    }
  }
  return people;
}
