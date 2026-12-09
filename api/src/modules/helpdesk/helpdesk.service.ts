import type { Db, Queryable } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import type { Logger } from '../../lib/logger';
import type { Page } from '../../lib/pagination';
import { dueAtFor } from '../../lib/sla';
import type { FileStorage } from '../../lib/storage';
import { notifyCommented, notifyStatusChanged } from './helpdesk-notifications';
import {
  canSeeTicket,
  isAdminRole,
  presentCategoryRef,
  presentComment,
  presentEvent,
  presentTicket,
  presentTicketListItem,
  type HelpdeskViewer,
  type TicketCategoryRef,
  type TicketComment,
  type TicketEvent,
  type TicketListItem,
  type TicketView,
} from './helpdesk.presenter';
import * as repo from './helpdesk.repository';
import type {
  CreateCommentBody,
  CreateTicketBody,
  OwnTicketsQuery,
  RatingBody,
} from './helpdesk.schemas';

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

const requesterOnly = (): AppError =>
  new AppError(403, 'FORBIDDEN', 'Only the person who raised the ticket can do this');

export const ticketClosed = (): AppError =>
  new AppError(409, 'TICKET_CLOSED', 'This ticket is closed');

/** Locks the ticket and returns it if the viewer may see it; 404 otherwise. */
export async function lockVisibleTicket(
  tx: Queryable,
  viewer: HelpdeskViewer,
  id: string,
): Promise<repo.TicketRow> {
  if (!(await repo.lockTicket(tx, id))) throw ticketNotFound();
  const row = await repo.findTicket(tx, id);
  if (!row || !canSeeTicket(viewer, row)) throw ticketNotFound();
  return row;
}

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

    async listComments(viewer: HelpdeskViewer, id: string): Promise<{ items: TicketComment[] }> {
      const q = db.forOrg(viewer.orgId);
      const row = await repo.findTicket(q, id);
      if (!row || !canSeeTicket(viewer, row)) throw ticketNotFound();
      const rows = await repo.listComments(q, id, { includeInternal: isAdminRole(viewer.role) });
      return { items: rows.map((c) => presentComment(deps, c)) };
    },

    async addComment(
      viewer: HelpdeskViewer,
      id: string,
      input: CreateCommentBody,
    ): Promise<TicketComment> {
      const now = clock.now();
      const isInternal = input.isInternal ?? false;
      return db.forOrg(viewer.orgId).withTransaction(async (tx) => {
        const row = await lockVisibleTicket(tx, viewer, id);
        if (isInternal && !isAdminRole(viewer.role)) {
          throw new AppError(403, 'FORBIDDEN', 'Only admins can add internal notes');
        }
        if (row.status === 'closed') throw ticketClosed();
        const commentId = await repo.insertComment(tx, {
          ticketId: id,
          authorId: viewer.userId,
          body: input.body,
          isInternal,
          at: now,
        });
        await notifyCommented(
          tx,
          row,
          { authorId: viewer.userId, body: input.body, isInternal },
          now,
        );
        const [comment] = await repo.listComments(tx, id, { includeInternal: true, id: commentId });
        if (!comment) throw ticketNotFound();
        return presentComment(deps, comment);
      });
    },

    async listEvents(viewer: HelpdeskViewer, id: string): Promise<{ items: TicketEvent[] }> {
      const q = db.forOrg(viewer.orgId);
      const row = await repo.findTicket(q, id);
      if (!row || !canSeeTicket(viewer, row)) throw ticketNotFound();
      const rows = await repo.listEvents(q, id);
      return { items: rows.map((e) => presentEvent(deps, e)) };
    },

    /** The requester takes a resolved ticket back to open, or closes it for good. */
    async changeOwnStatus(
      viewer: HelpdeskViewer,
      id: string,
      to: 'open' | 'closed',
    ): Promise<TicketView> {
      const now = clock.now();
      return db.forOrg(viewer.orgId).withTransaction(async (tx) => {
        const before = await lockVisibleTicket(tx, viewer, id);
        if (before.requesterId !== viewer.userId) throw requesterOnly();
        if (before.status !== 'resolved') {
          throw new AppError(
            409,
            'TICKET_INVALID_TRANSITION',
            `Only a resolved ticket can be ${to === 'open' ? 'reopened' : 'closed'}`,
          );
        }
        await repo.setTicketStatus(tx, id, to, to === 'open' ? null : before.resolvedAt);
        await repo.insertTicketEvent(tx, {
          ticketId: id,
          actorId: viewer.userId,
          type: 'status_changed',
          fromValue: before.status,
          toValue: to,
          at: now,
        });
        const row = await repo.findTicket(tx, id);
        if (!row) throw ticketNotFound();
        await notifyStatusChanged(tx, row, viewer.userId, now);
        return presentTicket(deps, row, viewer);
      });
    },

    async rate(viewer: HelpdeskViewer, id: string, input: RatingBody): Promise<TicketView> {
      const now = clock.now();
      return db.forOrg(viewer.orgId).withTransaction(async (tx) => {
        const before = await lockVisibleTicket(tx, viewer, id);
        if (before.requesterId !== viewer.userId) throw requesterOnly();
        if (before.status !== 'resolved' && before.status !== 'closed') {
          throw new AppError(
            409,
            'TICKET_INVALID_TRANSITION',
            'Only a resolved or closed ticket can be rated',
          );
        }
        if (before.satisfaction !== null) {
          throw new AppError(409, 'TICKET_ALREADY_RATED', 'This ticket has already been rated');
        }
        await repo.setTicketRating(tx, id, input.rating, now);
        await repo.insertTicketEvent(tx, {
          ticketId: id,
          actorId: viewer.userId,
          type: 'rated',
          fromValue: null,
          toValue: String(input.rating),
          at: now,
        });
        const row = await repo.findTicket(tx, id);
        if (!row) throw ticketNotFound();
        return presentTicket(deps, row, viewer);
      });
    },
  };
}

export type HelpdeskService = ReturnType<typeof createHelpdeskService>;
