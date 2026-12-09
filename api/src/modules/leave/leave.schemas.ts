import { z } from 'zod';
import { pageQuery, pageSchema } from '../../lib/pagination';
import { userSummarySchema } from '../departments/departments.schemas';

/** Whole or half days, 0 to 365. */
const halfDays = z
  .number()
  .min(0)
  .max(365)
  .refine((value) => Number.isInteger(value * 2), { error: 'Must be whole or half days' });

const leaveTypeName = z.string().trim().min(1).max(60);
const colour = z
  .string()
  .toUpperCase()
  .regex(/^#[0-9A-F]{6}$/, 'Must be a colour like #2563EB')
  .meta({ description: '#RRGGBB; stored in upper case' });
const year = z.coerce.number().int().min(2000).max(2100);
const holidayName = z.string().trim().min(1).max(100);

export const idParams = z.object({ id: z.uuid() });

export const createLeaveTypeBody = z.object({
  name: leaveTypeName,
  defaultDays: halfDays
    .optional()
    .meta({ description: 'Days a year when a person has no entitlement row' }),
  tracksBalance: z.boolean().optional().meta({
    description: 'False (for example Unpaid) means requests are never refused for balance',
  }),
  isPaid: z.boolean().optional(),
  colour: colour.optional(),
});

export const updateLeaveTypeBody = z.object({
  name: leaveTypeName.optional(),
  defaultDays: halfDays.optional(),
  tracksBalance: z.boolean().optional(),
  isPaid: z.boolean().optional(),
  colour: colour.optional(),
  isActive: z.boolean().optional().meta({
    description: 'An inactive type keeps its history and balances but takes no new requests',
  }),
});

export const holidaysQuery = z.object({
  year: year.optional().meta({ description: 'Defaults to the current year' }),
});

export const createHolidayBody = z.object({ date: z.iso.date(), name: holidayName });
export const updateHolidayBody = z.object({
  date: z.iso.date().optional(),
  name: holidayName.optional(),
});

export const entitlementsQuery = pageQuery.extend({
  year: year.optional(),
  userId: z.uuid().optional(),
  leaveTypeId: z.uuid().optional(),
});

export const putEntitlementBody = z.object({
  userId: z.uuid(),
  leaveTypeId: z.uuid(),
  year: z.number().int().min(2000).max(2100),
  days: halfDays,
});

export const leaveTypeSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    defaultDays: z.number(),
    tracksBalance: z.boolean(),
    isPaid: z.boolean(),
    colour: z.string(),
    isActive: z.boolean(),
  })
  .meta({ id: 'LeaveType' });

export const leaveTypeRefSchema = z
  .object({ id: z.uuid(), name: z.string(), colour: z.string(), isPaid: z.boolean() })
  .meta({ id: 'LeaveTypeRef' });

export const holidaySchema = z
  .object({ id: z.uuid(), date: z.iso.date(), name: z.string() })
  .meta({ id: 'PublicHoliday' });

export const entitlementSchema = z
  .object({
    id: z.uuid(),
    user: userSummarySchema,
    leaveType: leaveTypeRefSchema,
    year: z.number().int(),
    days: z.number(),
  })
  .meta({ id: 'LeaveEntitlement' });

export const leaveTypeListSchema = z
  .object({ items: z.array(leaveTypeSchema) })
  .meta({ id: 'LeaveTypeList' });
export const holidayListSchema = z
  .object({ items: z.array(holidaySchema) })
  .meta({ id: 'PublicHolidayList' });
export const entitlementPageSchema = pageSchema(entitlementSchema).meta({
  id: 'LeaveEntitlementPage',
});

export type CreateLeaveTypeBody = z.infer<typeof createLeaveTypeBody>;
export type UpdateLeaveTypeBody = z.infer<typeof updateLeaveTypeBody>;
export type HolidaysQuery = z.infer<typeof holidaysQuery>;
export type CreateHolidayBody = z.infer<typeof createHolidayBody>;
export type UpdateHolidayBody = z.infer<typeof updateHolidayBody>;
export type EntitlementsQuery = z.infer<typeof entitlementsQuery>;
export type PutEntitlementBody = z.infer<typeof putEntitlementBody>;

export const LEAVE_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const;

const halfDayQuery = z
  .enum(['true', 'false'])
  .optional()
  .meta({ description: 'A half day: startDate and endDate must be the same date' });

export const submitLeaveBody = z.object({
  leaveTypeId: z.uuid(),
  startDate: z.iso.date(),
  endDate: z.iso.date(),
  halfDay: z.boolean().optional(),
  reason: z.string().trim().max(500).optional(),
});

export const workingDaysQuery = z.object({
  startDate: z.iso.date(),
  endDate: z.iso.date(),
  halfDay: halfDayQuery,
});

export const balancesQuery = z.object({
  year: year.optional().meta({ description: 'Defaults to the current year' }),
});

export const ownRequestsQuery = pageQuery.extend({
  status: z.enum(LEAVE_STATUSES).optional(),
  year: year.optional().meta({ description: 'The year the request starts in' }),
});

export const leaveRequestSchema = z
  .object({
    id: z.uuid(),
    user: userSummarySchema,
    leaveType: leaveTypeRefSchema,
    startDate: z.iso.date(),
    endDate: z.iso.date(),
    halfDay: z.boolean(),
    workingDays: z.number().meta({
      description: 'Counted when submitted: Monday to Friday, less public holidays',
    }),
    reason: z.string(),
    status: z.enum(LEAVE_STATUSES),
    decidedBy: z.union([userSummarySchema, z.null()]),
    decidedAt: z.iso.datetime().nullable(),
    decisionNote: z.string(),
    createdAt: z.iso.datetime(),
    canDecide: z.boolean().meta({ description: 'Whether the caller may approve or reject it now' }),
    canCancel: z.boolean().meta({ description: 'Whether the caller may cancel it now' }),
  })
  .meta({ id: 'LeaveRequest' });

export const leaveRequestPageSchema = pageSchema(leaveRequestSchema).meta({
  id: 'LeaveRequestPage',
});

export const leaveBalanceSchema = z
  .object({
    leaveType: leaveTypeRefSchema.extend({ tracksBalance: z.boolean() }),
    year: z.number().int(),
    entitled: z.number(),
    approved: z.number(),
    pending: z.number(),
    available: z
      .number()
      .nullable()
      .meta({ description: 'entitled − approved − pending; null when the type is not tracked' }),
  })
  .meta({ id: 'LeaveBalance' });

export const leaveBalancesSchema = z
  .object({ year: z.number().int(), items: z.array(leaveBalanceSchema) })
  .meta({ id: 'LeaveBalances' });

export const leaveTypeRefListSchema = z
  .object({ items: z.array(leaveTypeRefSchema) })
  .meta({ id: 'LeaveTypeRefList' });

export const workingDaysSchema = z.object({ workingDays: z.number() }).meta({ id: 'WorkingDays' });

export type SubmitLeaveBody = z.infer<typeof submitLeaveBody>;
export type WorkingDaysQuery = z.infer<typeof workingDaysQuery>;
export type BalancesQuery = z.infer<typeof balancesQuery>;
export type OwnRequestsQuery = z.infer<typeof ownRequestsQuery>;

export const approvalsQuery = pageQuery;

export const approveLeaveBody = z
  .object({ note: z.string().trim().max(500).optional() })
  .optional();

export const rejectLeaveBody = z.object({
  note: z.string().trim().min(1).max(500).meta({ description: 'Why: the requester sees it' }),
});

export type ApprovalsQuery = z.infer<typeof approvalsQuery>;
export type ApproveLeaveBody = z.infer<typeof approveLeaveBody>;
export type RejectLeaveBody = z.infer<typeof rejectLeaveBody>;

export const calendarQuery = z.object({
  from: z.iso.date().optional().meta({ description: 'Defaults to today' }),
  to: z.iso
    .date()
    .optional()
    .meta({ description: 'Defaults to from + 13 days; at most 62 days including both ends' }),
  departmentId: z.uuid().optional().meta({ description: "The person's current department" }),
});

export const adminRequestsQuery = pageQuery.extend({
  status: z.enum(LEAVE_STATUSES).optional(),
  userId: z.uuid().optional(),
  departmentId: z.uuid().optional().meta({ description: "The requester's current department" }),
  leaveTypeId: z.uuid().optional(),
  from: z.iso.date().optional().meta({ description: 'Keep requests ending on or after this date' }),
  to: z.iso
    .date()
    .optional()
    .meta({ description: 'Keep requests starting on or before this date' }),
});

export const exportAdminRequestsQuery = adminRequestsQuery.omit({ page: true, pageSize: true });

export const adminBalancesQuery = z.object({
  userId: z.uuid(),
  year: year.optional().meta({ description: 'Defaults to the current year' }),
});

export const calendarEntrySchema = z
  .object({
    user: userSummarySchema,
    department: z.union([z.object({ id: z.uuid(), name: z.string(), slug: z.string() }), z.null()]),
    startDate: z.iso.date(),
    endDate: z.iso.date(),
    halfDay: z.boolean(),
  })
  .meta({ id: 'CalendarEntry' });

export const calendarSchema = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
    items: z.array(calendarEntrySchema),
    holidays: z.array(holidaySchema),
  })
  .meta({ id: 'LeaveCalendar' });

export type CalendarQuery = z.infer<typeof calendarQuery>;
export type AdminRequestsQuery = z.infer<typeof adminRequestsQuery>;
export type ExportAdminRequestsQuery = z.infer<typeof exportAdminRequestsQuery>;
export type AdminBalancesQuery = z.infer<typeof adminBalancesQuery>;
