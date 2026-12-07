import { ORG_TEMPLATES } from '../src/lib/organization-types';
import {
  isReservedWorkspaceName,
  RESERVED_WORKSPACE_NAMES,
} from '../src/lib/reserved-workspace-names';
import { departmentSlug, TEMPLATES } from '../src/lib/templates';
import { slugify } from '../src/modules/departments/departments.service';

describe('TEMPLATES', () => {
  it('has the four templates with the spec departments', () => {
    expect(Object.keys(TEMPLATES).sort()).toEqual([...ORG_TEMPLATES].sort());
    expect(TEMPLATES.company.departments).toEqual([
      'Engineering',
      'Sales',
      'Marketing',
      'Finance',
      'HR',
      'Operations',
    ]);
    expect(TEMPLATES.healthcare.departments).toHaveLength(8);
    expect(TEMPLATES.education.departments).toHaveLength(8);
    expect(TEMPLATES.other.departments).toEqual(['General']);
    expect(TEMPLATES.other.helpdeskCategories).toEqual(['IT', 'HR', 'Facilities']);
    expect(TEMPLATES.healthcare.helpdeskCategories).toContain('Biomedical equipment');
    expect(TEMPLATES.education.helpdeskCategories).toContain('Academic support');
  });

  it('gives each leave type its default days', () => {
    const days = (t: keyof typeof TEMPLATES) =>
      Object.fromEntries(TEMPLATES[t].leaveTypes.map((l) => [l.name, l.defaultDays]));
    expect(days('company')).toEqual({ Annual: 20, Sick: 10, Casual: 5, Unpaid: 0 });
    expect(days('healthcare')).toEqual({ Annual: 20, Sick: 10, Casual: 5, Study: 5, Unpaid: 0 });
    expect(days('other')).toEqual({ Annual: 20, Sick: 10, Unpaid: 0 });
  });

  it('departmentSlug agrees with the departments service for every template department', () => {
    expect(departmentSlug('Human Resources')).toBe('human-resources');
    for (const template of Object.values(TEMPLATES)) {
      for (const name of template.departments) expect(departmentSlug(name)).toBe(slugify(name));
    }
  });
});

describe('reserved workspace names', () => {
  it('contains the required names and the demo- prefix', () => {
    for (const name of 'www app api admin demo try help support status docs blog mail static assets staffhub signup login'.split(
      ' ',
    )) {
      expect(RESERVED_WORKSPACE_NAMES.has(name)).toBe(true);
      expect(isReservedWorkspaceName(name)).toBe(true);
    }
    expect(isReservedWorkspaceName('demo-xyz')).toBe(true);
    expect(isReservedWorkspaceName('acme')).toBe(false);
    expect(isReservedWorkspaceName('demonstrate')).toBe(false);
  });
});
