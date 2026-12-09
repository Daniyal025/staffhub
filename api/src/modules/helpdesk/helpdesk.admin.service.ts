import type { Logger } from '../../lib/logger';
import type { Db } from '../../db/db';
import type { Actor } from '../../lib/actor';
import { diffFields, recordAudit } from '../../lib/audit';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import type { Page } from '../../lib/pagination';
import { toPrefixTsQuery } from '../../lib/search';
import { dueAtFor } from '../../lib/sla';
import type { FileStorage } from '../../lib/storage';
import { pgErrorOf } from '../leave/leave.admin.service';
import { notifyAssigned, notifyStatusChanged } from './helpdesk-notifications';
import {
  presentCategory,
  presentTicket,
  presentTicketListItem,
  type HelpdeskViewer,
  type TicketCategoryView,
  type TicketListItem,
  type TicketView,
} from './helpdesk.presenter';
import * as repo from './helpdesk.repository';
import type {
  CreateCategoryBody,
  QueueQuery,
  UpdateCategoryBody,
  UpdateTicketBody,
} from './helpdesk.schemas';
import { assertTransition, invalid, ticketNotFound } from './helpdesk.service';

interface Deps {
  db: Db;
  clock: Clock;
  storage: FileStorage;
  logger: Logger;
}

const CATEGORY_FIELDS = ['name', 'position', 'isActive'] as const;
const TICKET_FIELDS = ['status', 'priority', 'categoryId', 'assigneeId'] as const;

/** An admin acting on the queue. */
export interface HelpdeskAdmin extends HelpdeskViewer {
  ip: string | null;
}

const categoryNotFound = (): AppError =>
  new AppError(404, 'NOT_FOUND', 'Helpdesk category not found');
const categoryInUse = (): AppError =>
  new AppError(
    409,
    'TICKET_CATEGORY_IN_USE',
    'This category has tickets; deactivate it instead of deleting it',
  );

/** Runs a write, turning the category name unique violation into its 409 code. */
async function guardUnique<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    const { code, constraint } = pgErrorOf(error);
    if (code === '23505' && constraint === 'ticket_categories_name_key') {
      throw new AppError(
        409,
        'TICKET_CATEGORY_EXISTS',
        'A helpdesk category with this name already exists',
      );
    }
    throw error;
  }
}

/** Helpdesk setup and the ticket queue for admins. */
export function createHelpdeskAdminService({ db, clock, storage }: Deps) {
  const deps = { storage, clock };

  return {
    async listQueue(viewer: HelpdeskViewer, query: QueueQuery): Promise<Page<TicketListItem>> {
      const { page, pageSize, ...filter } = query;
      const { rows, total } = await repo.listQueue(db.forOrg(viewer.orgId), {
        ...filter,
        now: clock.now(),
        tsQuery: filter.q ? toPrefixTsQuery(filter.q) : null,
        page,
        pageSize,
      });
      return {
        items: rows.map((row) => presentTicketListItem(deps, row, viewer)),
        page,
        pageSize,
        total,
      };
    },

    async updateTicket(
      admin: HelpdeskAdmin,
      id: string,
      input: UpdateTicketBody,
    ): Promise<TicketView> {
      const now = clock.now();
      return db.forOrg(admin.orgId).withTransaction(async (tx) => {
        if (!(await repo.lockTicket(tx, id))) throw ticketNotFound();
        const before = await repo.findTicket(tx, id);
        if (!before) throw ticketNotFound();

        const status = input.status ?? before.status;
        const priority = input.priority ?? before.priority;
        const categoryId = input.categoryId ?? before.categoryId;
        const assigneeId = input.assigneeId === undefined ? before.assigneeId : input.assigneeId;

        if (status !== before.status) assertTransition(before.status, status);
        if (categoryId !== before.categoryId) {
          const category = await repo.findTicketCategory(tx, categoryId);
          if (!category?.isActive) {
            throw invalid('categoryId', 'Must be an active helpdesk category');
          }
        }
        if (assigneeId !== before.assigneeId && assigneeId !== null) {
          if (!(await repo.isAssignable(tx, assigneeId))) {
            throw invalid('assigneeId', 'Must be an active admin of this workspace');
          }
        }

        const after = { status, priority, categoryId, assigneeId };
        const diff = diffFields(
          {
            status: before.status,
            priority: before.priority,
            categoryId: before.categoryId,
            assigneeId: before.assigneeId,
          },
          after,
          [...TICKET_FIELDS],
        );
        if (!diff) return presentTicket(deps, before, admin);

        const resolvedAt =
          status === before.status
            ? before.resolvedAt
            : status === 'resolved'
              ? now
              : before.status === 'resolved'
                ? null
                : before.resolvedAt;
        await repo.updateTicketFields(tx, id, {
          ...after,
          dueAt: priority === before.priority ? before.dueAt : dueAtFor(before.createdAt, priority),
          resolvedAt,
        });

        const event = (
          type: repo.TicketEventType,
          fromValue: string | null,
          toValue: string | null,
        ) =>
          repo.insertTicketEvent(tx, {
            ticketId: id,
            actorId: admin.userId,
            type,
            fromValue,
            toValue,
            at: now,
          });
        if (status !== before.status) await event('status_changed', before.status, status);
        if (priority !== before.priority)
          await event('priority_changed', before.priority, priority);
        if (categoryId !== before.categoryId) {
          await event('category_changed', before.categoryId, categoryId);
        }
        if (assigneeId !== before.assigneeId)
          await event('assigned', before.assigneeId, assigneeId);

        await recordAudit(tx, {
          actorId: admin.userId,
          action: 'ticket.updated',
          entityType: 'ticket',
          entityId: id,
          changes: diff,
          ip: admin.ip,
          at: now,
        });

        const row = await repo.findTicket(tx, id);
        if (!row) throw ticketNotFound();
        if (status !== before.status) await notifyStatusChanged(tx, row, admin.userId, now);
        if (assigneeId !== before.assigneeId) await notifyAssigned(tx, row, admin.userId, now);
        return presentTicket(deps, row, admin);
      });
    },

    async listCategories(orgId: string): Promise<{ items: TicketCategoryView[] }> {
      const rows = await repo.listTicketCategories(db.forOrg(orgId), { activeOnly: false });
      return { items: rows.map(presentCategory) };
    },

    async createCategory(actor: Actor, input: CreateCategoryBody): Promise<TicketCategoryView> {
      return guardUnique(() =>
        db.forOrg(actor.orgId).withTransaction(async (tx) => {
          const position = input.position ?? (await repo.nextCategoryPosition(tx));
          const id = await repo.insertTicketCategory(tx, {
            name: input.name,
            position,
            at: clock.now(),
          });
          const row = await repo.findTicketCategory(tx, id);
          if (!row) throw categoryNotFound();
          await recordAudit(tx, {
            actorId: actor.id,
            action: 'ticket_category.created',
            entityType: 'ticket_category',
            entityId: id,
            changes: { name: row.name, position: row.position },
            ip: actor.ip,
            at: clock.now(),
          });
          return presentCategory(row);
        }),
      );
    },

    async updateCategory(
      actor: Actor,
      id: string,
      input: UpdateCategoryBody,
    ): Promise<TicketCategoryView> {
      return guardUnique(() =>
        db.forOrg(actor.orgId).withTransaction(async (tx) => {
          const before = await repo.lockTicketCategory(tx, id);
          if (!before) throw categoryNotFound();
          const after: repo.TicketCategoryRow = {
            ...before,
            name: input.name ?? before.name,
            position: input.position ?? before.position,
            isActive: input.isActive ?? before.isActive,
          };
          const diff = diffFields(before, after, [...CATEGORY_FIELDS]);
          if (!diff) return presentCategory(before);
          await repo.updateTicketCategory(tx, id, after);
          await recordAudit(tx, {
            actorId: actor.id,
            action: 'ticket_category.updated',
            entityType: 'ticket_category',
            entityId: id,
            changes: diff,
            ip: actor.ip,
            at: clock.now(),
          });
          return presentCategory(after);
        }),
      );
    },

    async removeCategory(actor: Actor, id: string): Promise<void> {
      try {
        await db.forOrg(actor.orgId).withTransaction(async (tx) => {
          const row = await repo.lockTicketCategory(tx, id);
          if (!row) throw categoryNotFound();
          if (await repo.categoryHasTickets(tx, id)) throw categoryInUse();
          await repo.deleteTicketCategory(tx, id);
          await recordAudit(tx, {
            actorId: actor.id,
            action: 'ticket_category.deleted',
            entityType: 'ticket_category',
            entityId: id,
            changes: { name: row.name },
            ip: actor.ip,
            at: clock.now(),
          });
        });
      } catch (error) {
        // A ticket inserted after the check still holds the category: the foreign key refuses.
        if (pgErrorOf(error).code === '23503') throw categoryInUse();
        throw error;
      }
    },
  };
}

export type HelpdeskAdminService = ReturnType<typeof createHelpdeskAdminService>;
