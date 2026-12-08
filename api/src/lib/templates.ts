import type { OrgTemplate } from './organization-types';
import { slugify } from './slug';

export interface TemplateData {
  departments: string[];
  leaveTypes: { name: string; defaultDays: number }[];
  helpdeskCategories: string[];
}

const DAYS: Record<string, number> = { Annual: 20, Sick: 10, Casual: 5, Study: 5, Unpaid: 0 };

const leaveTypes = (...names: string[]): TemplateData['leaveTypes'] =>
  names.map((name) => ({ name, defaultDays: DAYS[name] ?? 0 }));

/** Starting data for a new workspace. Owners edit everything afterwards. Only departments are seeded so far. */
export const TEMPLATES: Record<OrgTemplate, TemplateData> = {
  company: {
    departments: ['Engineering', 'Sales', 'Marketing', 'Finance', 'HR', 'Operations'],
    leaveTypes: leaveTypes('Annual', 'Sick', 'Casual', 'Unpaid'),
    helpdeskCategories: ['IT', 'HR', 'Facilities', 'Finance'],
  },
  healthcare: {
    departments: [
      'Emergency',
      'Nursing',
      'Radiology',
      'Pharmacy',
      'Laboratory',
      'Administration',
      'HR',
      'IT',
    ],
    leaveTypes: leaveTypes('Annual', 'Sick', 'Casual', 'Study', 'Unpaid'),
    helpdeskCategories: ['IT', 'HR', 'Facilities', 'Biomedical equipment', 'Finance'],
  },
  education: {
    departments: [
      'Academics',
      'Administration',
      'Admissions',
      'Library',
      'Sports',
      'IT',
      'HR',
      'Finance',
    ],
    leaveTypes: leaveTypes('Annual', 'Sick', 'Casual', 'Study', 'Unpaid'),
    helpdeskCategories: ['IT', 'HR', 'Facilities', 'Academic support', 'Finance'],
  },
  other: {
    departments: ['General'],
    leaveTypes: leaveTypes('Annual', 'Sick', 'Unpaid'),
    helpdeskCategories: ['IT', 'HR', 'Facilities'],
  },
};

/** The slug a department gets; the same rule the departments service applies to a typed name. */
export function departmentSlug(name: string): string {
  return slugify(name);
}
