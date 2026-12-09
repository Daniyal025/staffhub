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
