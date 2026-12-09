import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import type { Logger } from '../../lib/logger';
import type { Page } from '../../lib/pagination';
import { dueAtFor } from '../../lib/sla';
import type { FileStorage } from '../../lib/storage';
import {
  canSeeTicket,
  presentCategoryRef,
  presentTicket,
  presentTicketListItem,
  type HelpdeskViewer,
  type TicketCategoryRef,
  type TicketListItem,
  type TicketView,
} from './helpdesk.presenter';
import * as repo from './helpdesk.repository';
import type { CreateTicketBody, OwnTicketsQuery } from './helpdesk.schemas';

interface Deps {
  db: Db;
  clock: Clock;
  storage: FileStorage;
  logger: Logger;
}

/** The status changes a ticket allows; closed is final. */
export const ALLOWED_TRANSITIONS: Record<repo.TicketStatus, repo.TicketStatus[]> = {
  open: ['in_progress', 'resolved'],
  in_progress: ['open', 'resolved'],
  resolved: ['open', 'closed'],
  closed: [],
};

const statusLabel = (status: string): string => status.replace(/_/g, ' ');

export function assertTransition(from: repo.TicketStatus, to: repo.TicketStatus): void {
  if (!ALLOWED_TRANSITIONS[from].includes(to)) {
    throw new AppError(
      409,
      'TICKET_INVALID_TRANSITION',
      `A ${statusLabel(from)} ticket cannot become ${statusLabel(to)}`,
    );
  }
}

export const ticketNotFound = (): AppError => new AppError(404, 'NOT_FOUND', 'Ticket not found');

export const invalid = (path: string, message: string): AppError =>
  new AppError(422, 'VALIDATION_FAILED', 'The request is invalid', [{ path, message }]);

/** The helpdesk for every signed-in person: their own tickets, and any ticket for admins. */
export function createHelpdeskService({ db, clock, storage }: Deps) {
  const deps = { storage, clock };

  return {
    async listCategories(orgId: string): Promise<{ items: TicketCategoryRef[] }> {
      const rows = await repo.listTicketCategories(db.forOrg(orgId), { activeOnly: true });
      return { items: rows.map(presentCategoryRef) };
    },

    async listOwn(viewer: HelpdeskViewer, query: OwnTicketsQuery): Promise<Page<TicketListItem>> {
      const { rows, total } = await repo.listOwnTickets(db.forOrg(viewer.orgId), viewer.userId, {
        status: query.status,
        page: query.page,
        pageSize: query.pageSize,
      });
      return {
        items: rows.map((row) => presentTicketListItem(deps, row, viewer)),
        page: query.page,
        pageSize: query.pageSize,
        total,
      };
    },

    async create(viewer: HelpdeskViewer, input: CreateTicketBody): Promise<TicketView> {
      const now = clock.now();
      const priority = input.priority ?? 'medium';
      return db.forOrg(viewer.orgId).withTransaction(async (tx) => {
        const category = await repo.findTicketCategory(tx, input.categoryId);
        if (!category?.isActive) {
          throw invalid('categoryId', 'Must be an active helpdesk category');
        }
        const number = await repo.nextTicketNumber(tx);
        const id = await repo.insertTicket(tx, {
          number,
          requesterId: viewer.userId,
          categoryId: category.id,
          priority,
          subject: input.subject,
          description: input.description,
          dueAt: dueAtFor(now, priority),
          at: now,
        });
        await repo.insertTicketEvent(tx, {
          ticketId: id,
          actorId: viewer.userId,
          type: 'created',
          fromValue: null,
          toValue: priority,
          at: now,
        });
        const row = await repo.findTicket(tx, id);
        if (!row) throw ticketNotFound();
        return presentTicket(deps, row, viewer);
      });
    },

    async get(viewer: HelpdeskViewer, id: string): Promise<TicketView> {
      const row = await repo.findTicket(db.forOrg(viewer.orgId), id);
      if (!row || !canSeeTicket(viewer, row)) throw ticketNotFound();
      return presentTicket(deps, row, viewer);
    },
  };
}

export type HelpdeskService = ReturnType<typeof createHelpdeskService>;
