import type { Db, Queryable } from '../../db/db';
import type { Actor } from '../../lib/actor';
import { diffFields, recordAudit } from '../../lib/audit';
import type { Clock } from '../../lib/clock';
import { toCsv } from '../../lib/csv';
import { AppError } from '../../lib/errors';
import type { Page } from '../../lib/pagination';
import type { FileStorage } from '../../lib/storage';
import { utcToday, yearOf } from '../../lib/working-days';
import { lockUser } from '../users/users.repository';
import { viewRequest } from './leave.service';
import {
  presentBalance,
  presentEntitlement,
  type LeaveBalanceView,
  type LeaveRequestView,
  presentHoliday,
  presentLeaveType,
  type EntitlementView,
  type HolidayView,
  type LeaveTypeView,
} from './leave.presenter';
import * as repo from './leave.repository';
import type {
  AdminBalancesQuery,
  AdminRequestsQuery,
  ExportAdminRequestsQuery,
  CreateHolidayBody,
  CreateLeaveTypeBody,
  EntitlementsQuery,
  HolidaysQuery,
  PutEntitlementBody,
  UpdateHolidayBody,
  UpdateLeaveTypeBody,
} from './leave.schemas';

interface Deps {
  db: Db;
  clock: Clock;
  storage: FileStorage;
}

const DEFAULT_COLOUR = '#2563EB';
/** The most rows one CSV export holds, as for the people export. */
export const LEAVE_EXPORT_MAX_ROWS = 5_000;
const CSV_HEADER = [
  'Employee',
  'Email',
  'Department',
  'Leave type',
  'Start',
  'End',
  'Half day',
  'Working days',
  'Status',
  'Decided by',
  'Decided at',
  'Decision note',
  'Reason',
  'Requested at',
];
const TYPE_FIELDS = [
  'name',
  'defaultDays',
  'tracksBalance',
  'isPaid',
  'colour',
  'isActive',
] as const;
const HOLIDAY_FIELDS = ['date', 'name'] as const;

export function pgErrorOf(error: unknown): { code?: string; constraint?: string } {
  return typeof error === 'object' && error !== null ? error : {};
}

const typeNotFound = (): AppError => new AppError(404, 'NOT_FOUND', 'Leave type not found');
const holidayNotFound = (): AppError => new AppError(404, 'NOT_FOUND', 'Holiday not found');
const entitlementNotFound = (): AppError => new AppError(404, 'NOT_FOUND', 'Entitlement not found');

const invalid = (path: string, message: string): AppError =>
  new AppError(422, 'VALIDATION_FAILED', 'The request is invalid', [{ path, message }]);

/** Runs a write, turning the name and date unique violations into their 409 codes. */
async function guardUnique<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    const { code, constraint } = pgErrorOf(error);
    if (code === '23505' && constraint === 'leave_types_name_key') {
      throw new AppError(409, 'LEAVE_TYPE_EXISTS', 'A leave type with this name already exists');
    }
    if (code === '23505' && constraint === 'public_holidays_date_key') {
      throw new AppError(409, 'HOLIDAY_EXISTS', 'There is already a holiday on this date');
    }
    throw error;
  }
}

/** Leave setup for admins: types, public holidays and entitlements (spec §7.4). */
export function createLeaveAdminService({ db, clock, storage }: Deps) {
  const presenter = { storage, clock };

  async function entitlementOrThrow(q: Queryable, id: string): Promise<EntitlementView> {
    const row = await repo.findEntitlement(q, id);
    if (!row) throw entitlementNotFound();
    return presentEntitlement(presenter, row);
  }

  return {
    async listRequests(actor: Actor, query: AdminRequestsQuery): Promise<Page<LeaveRequestView>> {
      const { page, pageSize, ...filter } = query;
      const { rows, total } = await repo.listAdminRequests(db.forOrg(actor.orgId), filter, {
        page,
        pageSize,
      });
      // Admins see requests as admins: they may decide any but their own.
      const viewer = { userId: actor.id, role: 'admin' as const };
      return {
        items: rows.map((row) => viewRequest(presenter, viewer, row)),
        page,
        pageSize,
        total,
      };
    },

    async exportRequestsCsv(
      actor: Actor,
      filter: ExportAdminRequestsQuery,
    ): Promise<{ csv: string; filename: string }> {
      const now = clock.now();
      const rows = await db.forOrg(actor.orgId).withTransaction(async (tx) => {
        const found = await repo.listAdminRequestsForExport(tx, filter, LEAVE_EXPORT_MAX_ROWS);
        await recordAudit(tx, {
          actorId: actor.id,
          action: 'leave_request.exported',
          entityType: 'leave_request',
          entityId: null,
          changes: { count: found.length },
          ip: actor.ip,
          at: now,
        });
        return found;
      });
      const body = rows.map((r) => [
        r.user.fullName,
        r.email,
        r.department?.name ?? '',
        r.leaveType.name,
        r.startDate,
        r.endDate,
        r.halfDay ? 'Yes' : 'No',
        String(r.workingDays),
        r.status,
        r.decidedBy?.fullName ?? '',
        r.decidedAt ? r.decidedAt.toISOString() : '',
        r.decisionNote,
        r.reason,
        r.createdAt.toISOString(),
      ]);
      return {
        csv: `\uFEFF${toCsv([CSV_HEADER, ...body])}`,
        filename: `leave-requests-${utcToday(now)}.csv`,
      };
    },

    async balances(
      orgId: string,
      query: AdminBalancesQuery,
    ): Promise<{ year: number; items: LeaveBalanceView[] }> {
      const year = query.year ?? yearOf(utcToday(clock.now()));
      return db.forOrg(orgId).withTransaction(async (tx) => {
        if (!(await repo.userExists(tx, query.userId))) {
          throw new AppError(404, 'NOT_FOUND', 'Person not found');
        }
        const rows = await repo.balancesFor(tx, query.userId, year);
        return { year, items: rows.map(presentBalance) };
      });
    },

    async listTypes(orgId: string): Promise<{ items: LeaveTypeView[] }> {
      const rows = await repo.listLeaveTypes(db.forOrg(orgId), { activeOnly: false });
      return { items: rows.map(presentLeaveType) };
    },

    async createType(actor: Actor, input: CreateLeaveTypeBody): Promise<LeaveTypeView> {
      return guardUnique(() =>
        db.forOrg(actor.orgId).withTransaction(async (tx) => {
          const row = await repo.insertLeaveType(tx, {
            name: input.name,
            defaultDays: input.defaultDays ?? 0,
            tracksBalance: input.tracksBalance ?? true,
            isPaid: input.isPaid ?? true,
            colour: input.colour ?? DEFAULT_COLOUR,
          });
          const view = presentLeaveType(row);
          await recordAudit(tx, {
            actorId: actor.id,
            action: 'leave_type.created',
            entityType: 'leave_type',
            entityId: row.id,
            changes: {
              name: view.name,
              defaultDays: view.defaultDays,
              tracksBalance: view.tracksBalance,
              isPaid: view.isPaid,
              colour: view.colour,
            },
            ip: actor.ip,
            at: clock.now(),
          });
          return view;
        }),
      );
    },

    async updateType(actor: Actor, id: string, input: UpdateLeaveTypeBody): Promise<LeaveTypeView> {
      return guardUnique(() =>
        db.forOrg(actor.orgId).withTransaction(async (tx) => {
          const before = await repo.lockLeaveType(tx, id);
          if (!before) throw typeNotFound();
          const after: repo.LeaveTypeRow = {
            ...before,
            name: input.name ?? before.name,
            defaultDays: input.defaultDays ?? before.defaultDays,
            tracksBalance: input.tracksBalance ?? before.tracksBalance,
            isPaid: input.isPaid ?? before.isPaid,
            colour: input.colour ?? before.colour,
            isActive: input.isActive ?? before.isActive,
          };
          const diff = diffFields(before, after, [...TYPE_FIELDS]);
          if (!diff) return presentLeaveType(before);
          await repo.updateLeaveType(tx, id, after);
          await recordAudit(tx, {
            actorId: actor.id,
            action: 'leave_type.updated',
            entityType: 'leave_type',
            entityId: id,
            changes: diff,
            ip: actor.ip,
            at: clock.now(),
          });
          return presentLeaveType(after);
        }),
      );
    },

    async removeType(actor: Actor, id: string): Promise<void> {
      const inUse = (): AppError =>
        new AppError(
          409,
          'LEAVE_TYPE_IN_USE',
          'This leave type has requests; deactivate it instead of deleting it',
        );
      try {
        await db.forOrg(actor.orgId).withTransaction(async (tx) => {
          const row = await repo.lockLeaveType(tx, id);
          if (!row) throw typeNotFound();
          if (await repo.leaveTypeHasRequests(tx, id)) throw inUse();
          await repo.deleteLeaveType(tx, id);
          await recordAudit(tx, {
            actorId: actor.id,
            action: 'leave_type.deleted',
            entityType: 'leave_type',
            entityId: id,
            changes: { name: row.name },
            ip: actor.ip,
            at: clock.now(),
          });
        });
      } catch (error) {
        // A request inserted after the check still holds the type: the foreign key refuses.
        if (pgErrorOf(error).code === '23503') throw inUse();
        throw error;
      }
    },

    async listHolidays(orgId: string, query: HolidaysQuery): Promise<{ items: HolidayView[] }> {
      const year = query.year ?? yearOf(utcToday(clock.now()));
      const rows = await repo.listHolidays(db.forOrg(orgId), `${year}-01-01`, `${year}-12-31`);
      return { items: rows.map(presentHoliday) };
    },

    async createHoliday(actor: Actor, input: CreateHolidayBody): Promise<HolidayView> {
      return guardUnique(() =>
        db.forOrg(actor.orgId).withTransaction(async (tx) => {
          const row = await repo.insertHoliday(tx, input);
          await recordAudit(tx, {
            actorId: actor.id,
            action: 'public_holiday.created',
            entityType: 'public_holiday',
            entityId: row.id,
            changes: { date: row.date, name: row.name },
            ip: actor.ip,
            at: clock.now(),
          });
          return presentHoliday(row);
        }),
      );
    },

    async updateHoliday(actor: Actor, id: string, input: UpdateHolidayBody): Promise<HolidayView> {
      return guardUnique(() =>
        db.forOrg(actor.orgId).withTransaction(async (tx) => {
          const before = await repo.findHoliday(tx, id);
          if (!before) throw holidayNotFound();
          const after = {
            ...before,
            date: input.date ?? before.date,
            name: input.name ?? before.name,
          };
          const diff = diffFields(before, after, [...HOLIDAY_FIELDS]);
          if (!diff) return presentHoliday(before);
          await repo.updateHoliday(tx, id, after);
          await recordAudit(tx, {
            actorId: actor.id,
            action: 'public_holiday.updated',
            entityType: 'public_holiday',
            entityId: id,
            changes: diff,
            ip: actor.ip,
            at: clock.now(),
          });
          return presentHoliday(after);
        }),
      );
    },

    async removeHoliday(actor: Actor, id: string): Promise<void> {
      await db.forOrg(actor.orgId).withTransaction(async (tx) => {
        const row = await repo.findHoliday(tx, id);
        if (!row) throw holidayNotFound();
        await repo.deleteHoliday(tx, id);
        await recordAudit(tx, {
          actorId: actor.id,
          action: 'public_holiday.deleted',
          entityType: 'public_holiday',
          entityId: id,
          changes: { date: row.date, name: row.name },
          ip: actor.ip,
          at: clock.now(),
        });
      });
    },

    async listEntitlements(
      orgId: string,
      query: EntitlementsQuery,
    ): Promise<Page<EntitlementView>> {
      const { rows, total } = await repo.listEntitlements(
        db.forOrg(orgId),
        { year: query.year, userId: query.userId, leaveTypeId: query.leaveTypeId },
        { page: query.page, pageSize: query.pageSize },
      );
      return {
        items: rows.map((row) => presentEntitlement(presenter, row)),
        page: query.page,
        pageSize: query.pageSize,
        total,
      };
    },

    async putEntitlement(actor: Actor, input: PutEntitlementBody): Promise<EntitlementView> {
      return db.forOrg(actor.orgId).withTransaction(async (tx) => {
        if (!(await repo.userExists(tx, input.userId))) {
          throw invalid('userId', 'Must be a person in this workspace');
        }
        if (!(await repo.findLeaveType(tx, input.leaveTypeId))) {
          throw invalid('leaveTypeId', 'Must be a leave type in this workspace');
        }
        // Serialises with leave submits and approvals, which check the balance under this lock.
        await lockUser(tx, input.userId, 'update');
        const before = await repo.findEntitlementFor(tx, input);
        const id = await repo.upsertEntitlement(tx, input);
        if (before?.days !== input.days) {
          await recordAudit(tx, {
            actorId: actor.id,
            action: 'leave_entitlement.set',
            entityType: 'leave_entitlement',
            entityId: id,
            changes: {
              userId: input.userId,
              leaveTypeId: input.leaveTypeId,
              year: input.year,
              days: { from: before?.days ?? null, to: input.days },
            },
            ip: actor.ip,
            at: clock.now(),
          });
        }
        return entitlementOrThrow(tx, id);
      });
    },

    async removeEntitlement(actor: Actor, id: string): Promise<void> {
      await db.forOrg(actor.orgId).withTransaction(async (tx) => {
        const row = await repo.findEntitlement(tx, id);
        if (!row) throw entitlementNotFound();
        await lockUser(tx, row.userId, 'update');
        await repo.deleteEntitlement(tx, id);
        await recordAudit(tx, {
          actorId: actor.id,
          action: 'leave_entitlement.removed',
          entityType: 'leave_entitlement',
          entityId: id,
          changes: {
            userId: row.userId,
            leaveTypeId: row.leaveTypeId,
            year: row.year,
            days: row.days,
          },
          ip: actor.ip,
          at: clock.now(),
        });
      });
    },
  };
}

export type LeaveAdminService = ReturnType<typeof createLeaveAdminService>;
