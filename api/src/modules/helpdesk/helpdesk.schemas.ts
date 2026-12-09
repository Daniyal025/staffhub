import { z } from 'zod';
import { pageQuery, pageSchema } from '../../lib/pagination';
import { userSummarySchema } from '../departments/departments.schemas';
import { TICKET_PRIORITIES, TICKET_STATUSES } from './helpdesk.repository';

const categoryName = z.string().trim().min(1).max(60);
const position = z
  .number()
  .int()
  .min(-10_000)
  .max(10_000)
  .meta({ description: 'Lower comes first; ties are ordered by name' });

export const idParams = z.object({ id: z.uuid() });

export const createCategoryBody = z.object({
  name: categoryName,
  position: position.optional().meta({ description: 'Defaults to after the last category' }),
});

export const updateCategoryBody = z.object({
  name: categoryName.optional(),
  position: position.optional(),
  isActive: z.boolean().optional().meta({
    description: 'An inactive category keeps its tickets but takes no new ones',
  }),
});

export const ticketCategorySchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    position: z.number().int(),
    isActive: z.boolean(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'TicketCategory' });

export const ticketCategoryRefSchema = z
  .object({ id: z.uuid(), name: z.string() })
  .meta({ id: 'TicketCategoryRef' });

export const ticketCategoryListSchema = z.object({ items: z.array(ticketCategorySchema) });
export const ticketCategoryRefListSchema = z.object({ items: z.array(ticketCategoryRefSchema) });

export type CreateCategoryBody = z.infer<typeof createCategoryBody>;
export type UpdateCategoryBody = z.infer<typeof updateCategoryBody>;

export const ticketStatus = z.enum(TICKET_STATUSES);
export const ticketPriority = z.enum(TICKET_PRIORITIES).meta({
  description: 'Sets the due time: urgent 4 hours, high 1 day, medium 3 days, low 5 days',
});

export const createTicketBody = z.object({
  categoryId: z.uuid().meta({ description: 'An active helpdesk category' }),
  priority: ticketPriority.optional().meta({ description: 'Defaults to medium' }),
  subject: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(5000),
});

export const ownTicketsQuery = pageQuery.extend({ status: ticketStatus.optional() });

const ticketFields = {
  id: z.uuid(),
  reference: z.string().meta({ description: 'HD-1042' }),
  subject: z.string(),
  category: ticketCategoryRefSchema,
  priority: ticketPriority,
  status: ticketStatus,
  requester: userSummarySchema,
  assignee: userSummarySchema.nullable(),
  dueAt: z.iso.datetime(),
  isOverdue: z.boolean().meta({ description: 'Open or in progress and past its due time' }),
  resolvedAt: z.iso.datetime().nullable(),
  satisfaction: z.number().int().min(1).max(5).nullable(),
  ratedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  canComment: z.boolean().meta({ description: 'The ticket is not closed' }),
  canReopen: z.boolean().meta({ description: 'The caller raised it and it is resolved' }),
  canClose: z.boolean().meta({ description: 'The caller raised it and it is resolved' }),
  canRate: z
    .boolean()
    .meta({ description: 'The caller raised it, it is resolved or closed, and it is unrated' }),
  canManage: z.boolean().meta({ description: 'The caller is an admin' }),
};

export const ticketListItemSchema = z.object(ticketFields).meta({ id: 'TicketListItem' });
export const ticketSchema = z
  .object({ ...ticketFields, description: z.string() })
  .meta({ id: 'Ticket' });
export const ticketPageSchema = pageSchema(ticketListItemSchema).meta({ id: 'TicketPage' });

export type CreateTicketBody = z.infer<typeof createTicketBody>;
export type OwnTicketsQuery = z.infer<typeof ownTicketsQuery>;

const booleanQuery = z.enum(['true', 'false']).transform((value) => value === 'true');

export const queueQuery = pageQuery.extend({
  status: ticketStatus.optional(),
  priority: ticketPriority.optional(),
  categoryId: z.uuid().optional(),
  assigneeId: z.uuid().optional(),
  unassigned: booleanQuery.optional().meta({ description: 'true: no assignee; false: assigned' }),
  overdue: booleanQuery
    .optional()
    .meta({ description: 'true: open or in progress and past due; false: the rest' }),
  q: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .meta({ description: 'Words in the subject or description, or a reference like HD-1042' }),
});

export const updateTicketBody = z.object({
  status: ticketStatus.optional(),
  priority: ticketPriority
    .optional()
    .meta({ description: 'Recomputes the due time from when the ticket was raised' }),
  categoryId: z.uuid().optional().meta({ description: 'An active helpdesk category' }),
  assigneeId: z
    .uuid()
    .nullable()
    .optional()
    .meta({ description: 'An active admin; null unassigns' }),
});

export type QueueQuery = z.infer<typeof queueQuery>;
export type UpdateTicketBody = z.infer<typeof updateTicketBody>;

export const createCommentBody = z.object({
  body: z.string().trim().min(1).max(5000),
  isInternal: z
    .boolean()
    .optional()
    .meta({ description: 'An internal note, seen only by admins; only admins may send one' }),
});

export const ratingBody = z.object({
  rating: z.number().int().min(1).max(5).meta({ description: '1 (poor) to 5 (excellent)' }),
});

export const ticketCommentSchema = z
  .object({
    id: z.uuid(),
    author: userSummarySchema.nullable().meta({ description: 'Null once the author is deleted' }),
    body: z.string(),
    isInternal: z.boolean(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'TicketComment' });

export const ticketEventSchema = z
  .object({
    id: z.uuid(),
    type: z.enum([
      'created',
      'status_changed',
      'priority_changed',
      'category_changed',
      'assigned',
      'attachment_added',
      'rated',
    ]),
    actor: userSummarySchema.nullable(),
    from: z
      .string()
      .nullable()
      .meta({ description: 'Category or person names for category and assignment changes' }),
    to: z.string().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'TicketEvent' });

export const ticketCommentListSchema = z.object({ items: z.array(ticketCommentSchema) });
export const ticketEventListSchema = z.object({ items: z.array(ticketEventSchema) });

export type CreateCommentBody = z.infer<typeof createCommentBody>;
export type RatingBody = z.infer<typeof ratingBody>;

export const attachmentUploadBody = z.object({
  file: z.string().meta({
    format: 'binary',
    description:
      'PDF, Word, Excel, PowerPoint, PNG, JPEG or WebP, at most 20 MB (1 MB in a demo ' +
      'workspace). The type is checked from the bytes.',
  }),
});

export const ticketAttachmentSchema = z
  .object({
    id: z.uuid(),
    fileName: z.string(),
    mime: z.string(),
    sizeBytes: z.number().int(),
    uploadedBy: userSummarySchema.nullable(),
    createdAt: z.iso.datetime(),
    downloadUrl: z.url().meta({ description: 'Downloads the file; valid for 5 minutes' }),
  })
  .meta({ id: 'TicketAttachment' });

export const ticketAttachmentListSchema = z.object({ items: z.array(ticketAttachmentSchema) });
