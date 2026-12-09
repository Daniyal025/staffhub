import type { Clock } from '../../lib/clock';
import type { FileStorage } from '../../lib/storage';
import { presentUserSummary, type UserSummary } from '../users/user-presenter';
import type { EntitlementRow, HolidayRow, LeaveTypeRow } from './leave.repository';

export interface PresenterDeps {
  storage: FileStorage;
  clock: Clock;
}

export type LeaveTypeView = LeaveTypeRow;

export interface LeaveTypeRef {
  id: string;
  name: string;
  colour: string;
  isPaid: boolean;
}

export type HolidayView = HolidayRow;

export interface EntitlementView {
  id: string;
  user: UserSummary;
  leaveType: LeaveTypeRef;
  year: number;
  days: number;
}

export function presentLeaveType(row: LeaveTypeRow): LeaveTypeView {
  return {
    id: row.id,
    name: row.name,
    defaultDays: row.defaultDays,
    tracksBalance: row.tracksBalance,
    isPaid: row.isPaid,
    colour: row.colour,
    isActive: row.isActive,
  };
}

export function leaveTypeRef(
  row: Pick<LeaveTypeRow, 'id' | 'name' | 'colour' | 'isPaid'>,
): LeaveTypeRef {
  return { id: row.id, name: row.name, colour: row.colour, isPaid: row.isPaid };
}

export function presentHoliday(row: HolidayRow): HolidayView {
  return { id: row.id, date: row.date, name: row.name };
}

export function presentEntitlement(deps: PresenterDeps, row: EntitlementRow): EntitlementView {
  return {
    id: row.id,
    user: presentUserSummary(deps, row.user),
    leaveType: leaveTypeRef(row.leaveType),
    year: row.year,
    days: row.days,
  };
}
