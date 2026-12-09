import type { Clock } from '../../lib/clock';
import type { FileStorage } from '../../lib/storage';
import { presentUserSummary, type UserSummary } from '../users/user-presenter';
import type {
  BalanceRow,
  CalendarRow,
  EntitlementRow,
  HolidayRow,
  LeaveRequestRow,
  LeaveStatus,
  LeaveTypeRow,
} from './leave.repository';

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

export interface LeaveRequestView {
  id: string;
  user: UserSummary;
  leaveType: LeaveTypeRef;
  startDate: string;
  endDate: string;
  halfDay: boolean;
  workingDays: number;
  reason: string;
  status: LeaveStatus;
  decidedBy: UserSummary | null;
  decidedAt: string | null;
  decisionNote: string;
  createdAt: string;
  canDecide: boolean;
  canCancel: boolean;
}

export interface LeaveBalanceView {
  leaveType: LeaveTypeRef & { tracksBalance: boolean };
  year: number;
  entitled: number;
  approved: number;
  pending: number;
  available: number | null;
}

export function presentRequest(
  deps: PresenterDeps,
  row: LeaveRequestRow,
  can: { canDecide: boolean; canCancel: boolean },
): LeaveRequestView {
  return {
    id: row.id,
    user: presentUserSummary(deps, row.user),
    leaveType: leaveTypeRef(row.leaveType),
    startDate: row.startDate,
    endDate: row.endDate,
    halfDay: row.halfDay,
    workingDays: row.workingDays,
    reason: row.reason,
    status: row.status,
    decidedBy: row.decidedBy ? presentUserSummary(deps, row.decidedBy) : null,
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
    decisionNote: row.decisionNote,
    createdAt: row.createdAt.toISOString(),
    canDecide: can.canDecide,
    canCancel: can.canCancel,
  };
}

export function presentBalance(row: BalanceRow): LeaveBalanceView {
  return {
    leaveType: { ...leaveTypeRef(row.leaveType), tracksBalance: row.leaveType.tracksBalance },
    year: row.year,
    entitled: row.entitled,
    approved: row.approved,
    pending: row.pending,
    available: row.leaveType.tracksBalance ? row.available : null,
  };
}

export interface CalendarEntry {
  user: UserSummary;
  department: { id: string; name: string; slug: string } | null;
  startDate: string;
  endDate: string;
  halfDay: boolean;
}

/** A calendar entry: who is away and when, never the leave type or reason. */
export function presentCalendarEntry(deps: PresenterDeps, row: CalendarRow): CalendarEntry {
  return {
    user: presentUserSummary(deps, row.user),
    department: row.department,
    startDate: row.startDate,
    endDate: row.endDate,
    halfDay: row.halfDay,
  };
}
