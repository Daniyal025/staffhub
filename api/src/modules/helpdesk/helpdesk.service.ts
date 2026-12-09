import { randomUUID } from 'node:crypto';
import type { Db, Queryable } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import { detectFileType, FILE_TYPES, safeFileName } from '../../lib/file-type';
import type { Logger } from '../../lib/logger';
import type { Page } from '../../lib/pagination';
import { dueAtFor } from '../../lib/sla';
import type { FileStorage } from '../../lib/storage';
import { checkUploadSize, reserveStorage } from '../files/storage-quota';
import { notifyAttachment, notifyCommented, notifyStatusChanged } from './helpdesk-notifications';
import {
  canSeeTicket,
  isAdminRole,
  presentAttachment,
  presentCategoryRef,
  presentComment,
  presentEvent,
  presentTicket,
  presentTicketListItem,
  type HelpdeskViewer,
  type TicketAttachment,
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

/** The most files one ticket holds. */
export const MAX_ATTACHMENTS_PER_TICKET = 10;

export interface UploadedFile {
  buffer: Buffer;
  originalname?: string;
}

export const invalid = (path: string, message: string): AppError =>
  new AppError(422, 'VALIDATION_FAILED', 'The request is invalid', [{ path, message }]);

/** The helpdesk for every signed-in person: their own tickets, and any ticket for admins. */
export function createHelpdeskService({ db, clock, storage, logger }: Deps) {
  const deps = { storage, clock };

  async function deleteQuietly(key: string): Promise<void> {
    try {
      await storage.delete(key);
    } catch (error) {
      logger.warn({ err: error, key }, 'Could not delete a stored attachment');
    }
  }

  const attachmentLimit = (): AppError =>
    new AppError(
      409,
      'TICKET_ATTACHMENT_LIMIT',
      `A ticket holds at most ${String(MAX_ATTACHMENTS_PER_TICKET)} attachments`,
    );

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

    async listAttachments(
      viewer: HelpdeskViewer,
      id: string,
    ): Promise<{ items: TicketAttachment[] }> {
      const q = db.forOrg(viewer.orgId);
      const row = await repo.findTicket(q, id);
      if (!row || !canSeeTicket(viewer, row)) throw ticketNotFound();
      const rows = await repo.listAttachments(q, id);
      return { items: rows.map((a) => presentAttachment(deps, a)) };
    },

    /**
     * Checks the file, stores it, then records it in one transaction that re-checks the ticket,
     * the per-ticket limit and the workspace quota. A failure after the file is stored deletes it.
     */
    async addAttachment(
      viewer: HelpdeskViewer,
      id: string,
      file: UploadedFile | null,
    ): Promise<TicketAttachment> {
      const scoped = db.forOrg(viewer.orgId);
      // An unknown or hidden ticket answers 404 whatever was sent.
      const ticket = await repo.findTicket(scoped, id);
      if (!ticket || !canSeeTicket(viewer, ticket)) throw ticketNotFound();
      if (!file) {
        throw new AppError(400, 'VALIDATION_FAILED', 'The request is invalid', [
          { path: 'file', message: 'Send one file in the "file" form field' },
        ]);
      }
      if (ticket.status === 'closed') throw ticketClosed();
      if ((await repo.countAttachments(scoped, id)) >= MAX_ATTACHMENTS_PER_TICKET) {
        throw attachmentLimit();
      }
      await checkUploadSize(scoped, viewer.orgId, file.buffer.length);
      const type = detectFileType(file.buffer);
      if (!type) {
        throw new AppError(
          415,
          'UNSUPPORTED_FILE_TYPE',
          'Attach a PDF, Word, Excel, PowerPoint, PNG, JPEG or WebP file',
        );
      }
      const { extension, contentType } = FILE_TYPES[type];
      const fileName = safeFileName(file.originalname, type);
      const key = `orgs/${viewer.orgId}/tickets/${id}/${randomUUID()}.${extension}`;
      await storage.put(key, file.buffer, contentType);

      const now = clock.now();
      try {
        return await scoped.withTransaction(async (tx) => {
          const row = await lockVisibleTicket(tx, viewer, id);
          if (row.status === 'closed') throw ticketClosed();
          if ((await repo.countAttachments(tx, id)) >= MAX_ATTACHMENTS_PER_TICKET) {
            throw attachmentLimit();
          }
          await reserveStorage(tx, viewer.orgId, file.buffer.length);
          const attachmentId = await repo.insertAttachment(tx, {
            ticketId: id,
            storageKey: key,
            fileName,
            mime: contentType,
            sizeBytes: file.buffer.length,
            uploadedBy: viewer.userId,
            at: now,
          });
          await repo.insertTicketEvent(tx, {
            ticketId: id,
            actorId: viewer.userId,
            type: 'attachment_added',
            fromValue: null,
            toValue: fileName,
            at: now,
          });
          await notifyAttachment(tx, row, { uploaderId: viewer.userId, fileName }, now);
          const [created] = await repo.listAttachments(tx, id, attachmentId);
          if (!created) throw ticketNotFound();
          return presentAttachment(deps, created);
        });
      } catch (error) {
        await deleteQuietly(key);
        throw error;
      }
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
