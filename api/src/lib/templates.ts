import type { OrgTemplate } from './organization-types';
import { slugify } from './slug';

export interface TemplateData {
  departments: string[];
  leaveTypes: TemplateLeaveType[];
  helpdeskCategories: string[];
}

export interface TemplateLeaveType {
  name: string;
  defaultDays: number;
  /** False for Unpaid: its requests are never refused for balance. */
  tracksBalance: boolean;
  isPaid: boolean;
  colour: string;
}

type LeaveTypeName = 'Annual' | 'Sick' | 'Casual' | 'Study' | 'Unpaid';

const LEAVE_TYPES: Record<LeaveTypeName, Omit<TemplateLeaveType, 'name'>> = {
  Annual: { defaultDays: 20, tracksBalance: true, isPaid: true, colour: '#2563EB' },
  Sick: { defaultDays: 10, tracksBalance: true, isPaid: true, colour: '#DC2626' },
  Casual: { defaultDays: 5, tracksBalance: true, isPaid: true, colour: '#16A34A' },
  Study: { defaultDays: 5, tracksBalance: true, isPaid: true, colour: '#9333EA' },
  Unpaid: { defaultDays: 0, tracksBalance: false, isPaid: false, colour: '#6B7280' },
};

const leaveTypes = (...names: LeaveTypeName[]): TemplateLeaveType[] =>
  names.map((name) => ({ name, ...LEAVE_TYPES[name] }));

/** Starting data for a new workspace. Owners edit everything afterwards. Departments and leave types are seeded. */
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
