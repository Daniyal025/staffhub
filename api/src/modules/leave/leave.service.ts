import type { Db, Queryable } from '../../db/db';
import { recordAudit } from '../../lib/audit';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import type { Page } from '../../lib/pagination';
import type { FileStorage } from '../../lib/storage';
import type { Role } from '../../lib/tokens';
import { addDays, countWorkingDays, utcToday, yearOf } from '../../lib/working-days';
import { findUserById, lockUser } from '../users/users.repository';
import { notifyApprovers, notifyDecision } from './leave-notifications';
import {
  leaveTypeRef,
  presentBalance,
  presentCalendarEntry,
  presentHoliday,
  presentRequest,
  type CalendarEntry,
  type HolidayView,
  type PresenterDeps,
  type LeaveBalanceView,
  type LeaveRequestView,
  type LeaveTypeRef,
} from './leave.presenter';
import * as repo from './leave.repository';
import type {
  ApprovalsQuery,
  BalancesQuery,
  CalendarQuery,
  HolidaysQuery,
  OwnRequestsQuery,
  SubmitLeaveBody,
  WorkingDaysQuery,
} from './leave.schemas';

interface Deps {
  db: Db;
  clock: Clock;
  storage: FileStorage;
}

/** How far back a request may start, and how far ahead it may end, in days from today. */
export const LEAVE_BACKDATE_DAYS = 30;
export const LEAVE_AHEAD_DAYS = 365;

/** The signed-in person acting on leave. */
export interface Viewer {
  orgId: string;
  userId: string;
  role: Role;
}

type AuthorityRow = Pick<repo.LeaveRequestRow, 'userId' | 'managerId'>;

const isAdmin = (role: Role): boolean => role === 'admin' || role === 'owner';

/** Who may see a request (spec §6.2): the requester, their current manager, admins and the owner. */
export function canSee(viewer: Pick<Viewer, 'userId' | 'role'>, row: AuthorityRow): boolean {
  return isAdmin(viewer.role) || row.userId === viewer.userId || row.managerId === viewer.userId;
}

/** Who may decide a request: anyone who may see it, except the requester. */
export function canDecide(viewer: Pick<Viewer, 'userId' | 'role'>, row: AuthorityRow): boolean {
  return row.userId !== viewer.userId && canSee(viewer, row);
}

/** The note on a request approved at submit because nobody else could decide it. */
export const AUTO_APPROVAL_NOTE = 'Approved automatically: nobody else can decide this request';

export const requestNotFound = (): AppError =>
  new AppError(404, 'NOT_FOUND', 'Leave request not found');

const invalid = (path: string, message: string): AppError =>
  new AppError(422, 'VALIDATION_FAILED', 'The request is invalid', [{ path, message }]);

export const insufficientBalance = (): AppError =>
  new AppError(422, 'LEAVE_INSUFFICIENT_BALANCE', 'Not enough leave left for these dates');

export const invalidTransition = (status: string, action: string): AppError =>
  new AppError(409, 'LEAVE_INVALID_TRANSITION', `A ${status} request cannot be ${action}`);

/**
 * Checks a date range against the request rules and counts its working days. Everything but the
 * leave type, balance and overlap: the preview and a submit share it.
 */
export async function checkRange(
  q: Queryable,
  range: { startDate: string; endDate: string; halfDay: boolean },
  now: Date,
): Promise<number> {
  const { startDate, endDate, halfDay } = range;
  const today = utcToday(now);
  if (endDate < startDate) throw invalid('endDate', 'Must be on or after the start date');
  if (yearOf(startDate) !== yearOf(endDate)) {
    throw invalid('endDate', 'Split a request that crosses the new year into two');
  }
  if (startDate < addDays(today, -LEAVE_BACKDATE_DAYS)) {
    throw invalid('startDate', `Must be at most ${LEAVE_BACKDATE_DAYS} days ago`);
  }
  if (endDate > addDays(today, LEAVE_AHEAD_DAYS)) {
    throw invalid('endDate', `Must be at most ${LEAVE_AHEAD_DAYS} days ahead`);
  }
  if (halfDay && startDate !== endDate) {
    throw invalid('halfDay', 'A half day must start and end on the same date');
  }
  const holidays = await repo.holidayDates(q, startDate, endDate);
  const days = countWorkingDays(startDate, endDate, holidays, halfDay);
  if (days === 0) throw invalid('endDate', 'These dates have no working days');
  return days;
}

/** Available days of a tracked type for the year the request starts in, counting pending. */
export async function availableDays(
  q: Queryable,
  userId: string,
  leaveTypeId: string,
  year: number,
): Promise<{ entitled: number; approved: number; available: number }> {
  const row = (await repo.balancesFor(q, userId, year)).find((b) => b.leaveType.id === leaveTypeId);
  return row
    ? { entitled: row.entitled, approved: row.approved, available: row.available }
    : { entitled: 0, approved: 0, available: 0 };
}

/** Who is deciding a request, for the audit row. */
export interface Decider extends Viewer {
  ip: string | null;
}

/** A request as the viewer sees it, with what they may do to it now. */
export function viewRequest(
  deps: PresenterDeps,
  viewer: Pick<Viewer, 'userId' | 'role'>,
  row: repo.LeaveRequestRow,
): LeaveRequestView {
  const today = utcToday(deps.clock.now());
  const own = row.userId === viewer.userId;
  return presentRequest(deps, row, {
    canDecide: row.status === 'pending' && canDecide(viewer, row),
    canCancel:
      own && (row.status === 'pending' || (row.status === 'approved' && row.startDate > today)),
  });
}

/** The longest team calendar range, in days including both ends. */
export const CALENDAR_MAX_DAYS = 62;
const CALENDAR_DEFAULT_DAYS = 14;

/** Employee leave: requests, balances, the preview, approvals and the calendar (spec §7.4, §6.2). */
export function createLeaveService({ db, clock, storage }: Deps) {
  const presenter = { storage, clock };

  const view = (viewer: Viewer, row: repo.LeaveRequestRow): LeaveRequestView =>
    viewRequest(presenter, viewer, row);

  async function reload(q: Queryable, viewer: Viewer, id: string): Promise<LeaveRequestView> {
    const row = await repo.findRequest(q, id);
    if (!row) throw requestNotFound();
    return view(viewer, row);
  }

  /**
   * Approves or rejects a pending request. Locks the requester, then the request (the order every
   * leave write uses), and re-reads both, so a manager change or a second decision is seen.
   */
  async function decide(
    decider: Decider,
    id: string,
    decision: { status: 'approved' | 'rejected'; note: string },
  ): Promise<LeaveRequestView> {
    return db.forOrg(decider.orgId).withTransaction(async (tx) => {
      const found = await repo.findRequest(tx, id);
      if (!found || !canSee(decider, found)) throw requestNotFound();
      await lockUser(tx, found.userId, 'update');
      await repo.lockRequest(tx, id);
      const row = await repo.findRequest(tx, id);
      if (!row || !canSee(decider, row)) throw requestNotFound();
      if (!canDecide(decider, row)) {
        throw new AppError(403, 'FORBIDDEN', 'You cannot decide your own request');
      }
      const verb = decision.status === 'approved' ? 'approved' : 'rejected';
      if (row.status !== 'pending') throw invalidTransition(row.status, verb);
      if (decision.status === 'approved' && row.leaveType.tracksBalance) {
        const { entitled, approved } = await availableDays(
          tx,
          row.userId,
          row.leaveType.id,
          yearOf(row.startDate),
        );
        // Other pending requests do not block an approval; each is checked when it is approved.
        if (entitled - approved - row.workingDays < 0) throw insufficientBalance();
      }
      const now = clock.now();
      await repo.setRequestStatus(tx, id, {
        status: decision.status,
        decidedBy: decider.userId,
        note: decision.note,
        at: now,
      });
      await recordAudit(tx, {
        actorId: decider.userId,
        action: `leave_request.${decision.status}`,
        entityType: 'leave_request',
        entityId: id,
        changes: {
          before: { status: 'pending' },
          after: { status: decision.status, note: decision.note },
        },
        ip: decider.ip,
        at: now,
      });
      const decided = await repo.findRequest(tx, id);
      if (!decided) throw requestNotFound();
      await notifyDecision(tx, decided, now);
      return view(decider, decided);
    });
  }

  return {
    view,

    async calendar(
      viewer: Viewer,
      query: CalendarQuery,
    ): Promise<{ from: string; to: string; items: CalendarEntry[]; holidays: HolidayView[] }> {
      const from = query.from ?? utcToday(clock.now());
      const to = query.to ?? addDays(from, CALENDAR_DEFAULT_DAYS - 1);
      if (to < from) throw invalid('to', 'Must be on or after from');
      if (to > addDays(from, CALENDAR_MAX_DAYS - 1)) {
        throw invalid('to', `The range is at most ${CALENDAR_MAX_DAYS} days`);
      }
      return db.forOrg(viewer.orgId).withTransaction(async (tx) => {
        const rows = await repo.calendarEntries(tx, { from, to, departmentId: query.departmentId });
        const holidays = await repo.listHolidays(tx, from, to);
        return {
          from,
          to,
          items: rows.map((row) => presentCalendarEntry(presenter, row)),
          holidays: holidays.map(presentHoliday),
        };
      });
    },

    async holidays(viewer: Viewer, query: HolidaysQuery): Promise<{ items: HolidayView[] }> {
      const year = query.year ?? yearOf(utcToday(clock.now()));
      const rows = await repo.listHolidays(
        db.forOrg(viewer.orgId),
        `${year}-01-01`,
        `${year}-12-31`,
      );
      return { items: rows.map(presentHoliday) };
    },

    async listApprovals(viewer: Viewer, query: ApprovalsQuery): Promise<Page<LeaveRequestView>> {
      const { rows, total } = await repo.listApprovals(
        db.forOrg(viewer.orgId),
        { userId: viewer.userId, isAdmin: isAdmin(viewer.role) },
        { page: query.page, pageSize: query.pageSize },
      );
      return {
        items: rows.map((row) => view(viewer, row)),
        page: query.page,
        pageSize: query.pageSize,
        total,
      };
    },

    async approve(
      decider: Decider,
      id: string,
      note: string | undefined,
    ): Promise<LeaveRequestView> {
      return decide(decider, id, { status: 'approved', note: note ?? '' });
    },

    async reject(decider: Decider, id: string, note: string): Promise<LeaveRequestView> {
      return decide(decider, id, { status: 'rejected', note });
    },

    async listTypes(orgId: string): Promise<{ items: LeaveTypeRef[] }> {
      const rows = await repo.listLeaveTypes(db.forOrg(orgId), { activeOnly: true });
      return { items: rows.map(leaveTypeRef) };
    },

    async workingDays(orgId: string, query: WorkingDaysQuery): Promise<{ workingDays: number }> {
      const workingDays = await checkRange(
        db.forOrg(orgId),
        { startDate: query.startDate, endDate: query.endDate, halfDay: query.halfDay === 'true' },
        clock.now(),
      );
      return { workingDays };
    },

    async balances(
      viewer: Viewer,
      query: BalancesQuery,
    ): Promise<{ year: number; items: LeaveBalanceView[] }> {
      const year = query.year ?? yearOf(utcToday(clock.now()));
      const rows = await repo.balancesFor(db.forOrg(viewer.orgId), viewer.userId, year);
      return { year, items: rows.map(presentBalance) };
    },

    async listOwn(viewer: Viewer, query: OwnRequestsQuery): Promise<Page<LeaveRequestView>> {
      const { rows, total } = await repo.listOwnRequests(
        db.forOrg(viewer.orgId),
        { userId: viewer.userId, status: query.status, year: query.year },
        { page: query.page, pageSize: query.pageSize },
      );
      return {
        items: rows.map((row) => view(viewer, row)),
        page: query.page,
        pageSize: query.pageSize,
        total,
      };
    },

    /**
     * Submits a request. An admin or owner with no active manager and no other active admin has
     * nobody who could ever decide it (spec §6.2: admins always decide, never their own), so the
     * request is approved at once, audited with them as the actor.
     */
    async submit(viewer: Decider, input: SubmitLeaveBody): Promise<LeaveRequestView> {
      return db.forOrg(viewer.orgId).withTransaction(async (tx) => {
        // One person's leave writes run one at a time, so no two can overdraw a balance.
        await lockUser(tx, viewer.userId, 'update');
        // Deactivation takes the same lock, so this read sees one that landed after sign-in.
        if (!(await findUserById(tx, viewer.userId))?.isActive) {
          throw new AppError(401, 'ACCOUNT_DISABLED', 'This account has been deactivated');
        }
        const type = await repo.findLeaveType(tx, input.leaveTypeId);
        if (!type?.isActive) {
          throw invalid('leaveTypeId', 'Must be an active leave type in this workspace');
        }
        const now = clock.now();
        const halfDay = input.halfDay ?? false;
        const workingDays = await checkRange(
          tx,
          { startDate: input.startDate, endDate: input.endDate, halfDay },
          now,
        );
        if (await repo.hasOverlap(tx, viewer.userId, input.startDate, input.endDate)) {
          throw new AppError(409, 'LEAVE_OVERLAP', 'You already have leave booked on these dates');
        }
        if (type.tracksBalance) {
          const { available } = await availableDays(
            tx,
            viewer.userId,
            type.id,
            yearOf(input.startDate),
          );
          if (available - workingDays < 0) throw insufficientBalance();
        }
        const id = await repo.insertRequest(tx, {
          userId: viewer.userId,
          leaveTypeId: type.id,
          startDate: input.startDate,
          endDate: input.endDate,
          halfDay,
          workingDays,
          reason: input.reason ?? '',
          createdAt: now,
        });
        const row = await repo.findRequest(tx, id);
        if (!row) throw requestNotFound();
        const approvers = await repo.approverIdsFor(tx, row.userId, row.managerId);
        if (approvers.length > 0 || !isAdmin(viewer.role)) {
          await notifyApprovers(tx, row, now);
          return view(viewer, row);
        }
        await repo.setRequestStatus(tx, id, {
          status: 'approved',
          decidedBy: viewer.userId,
          note: AUTO_APPROVAL_NOTE,
          at: now,
        });
        await recordAudit(tx, {
          actorId: viewer.userId,
          action: 'leave_request.approved',
          entityType: 'leave_request',
          entityId: id,
          changes: {
            before: { status: 'pending' },
            after: { status: 'approved', note: AUTO_APPROVAL_NOTE },
          },
          ip: viewer.ip,
          at: now,
        });
        return reload(tx, viewer, id);
      });
    },

    async get(viewer: Viewer, id: string): Promise<LeaveRequestView> {
      const row = await repo.findRequest(db.forOrg(viewer.orgId), id);
      if (!row || !canSee(viewer, row)) throw requestNotFound();
      return view(viewer, row);
    },

    async cancel(viewer: Viewer, id: string): Promise<LeaveRequestView> {
      return db.forOrg(viewer.orgId).withTransaction(async (tx) => {
        const found = await repo.findRequest(tx, id);
        if (found?.userId !== viewer.userId) throw requestNotFound();
        // Locks in the same order as submit and approve: the person, then the request.
        await lockUser(tx, viewer.userId, 'update');
        await repo.lockRequest(tx, id);
        const row = await repo.findRequest(tx, id);
        if (!row) throw requestNotFound();
        const today = utcToday(clock.now());
        const cancellable =
          row.status === 'pending' || (row.status === 'approved' && row.startDate > today);
        if (!cancellable) {
          throw invalidTransition(row.status === 'approved' ? 'started' : row.status, 'cancelled');
        }
        await repo.setRequestStatus(tx, id, { status: 'cancelled', at: clock.now() });
        return reload(tx, viewer, id);
      });
    },
  };
}

export type LeaveService = ReturnType<typeof createLeaveService>;
