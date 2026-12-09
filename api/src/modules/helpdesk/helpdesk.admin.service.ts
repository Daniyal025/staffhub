import type { Logger } from '../../lib/logger';
import type { Db } from '../../db/db';
import type { Actor } from '../../lib/actor';
import { diffFields, recordAudit } from '../../lib/audit';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import type { FileStorage } from '../../lib/storage';
import { pgErrorOf } from '../leave/leave.admin.service';
import { presentCategory, type TicketCategoryView } from './helpdesk.presenter';
import * as repo from './helpdesk.repository';
import type { CreateCategoryBody, UpdateCategoryBody } from './helpdesk.schemas';

interface Deps {
  db: Db;
  clock: Clock;
  storage: FileStorage;
  logger: Logger;
}

const CATEGORY_FIELDS = ['name', 'position', 'isActive'] as const;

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
export function createHelpdeskAdminService({ db, clock }: Deps) {
  return {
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
