import { z } from 'zod';
import { pageQuery, pageSchema } from '../../lib/pagination';
import { userSummarySchema } from '../departments/departments.schemas';

export const auditLogQuery = pageQuery
  .extend({
    entityType: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .optional()
      .meta({ description: 'For example user, department, post' }),
    actorId: z.uuid().optional(),
    from: z.iso.date().optional().meta({ description: 'First UTC day to include (YYYY-MM-DD)' }),
    to: z.iso.date().optional().meta({ description: 'Last UTC day to include (YYYY-MM-DD)' }),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    path: ['from'],
    error: 'Must be on or before the to date',
  });

export type AuditLogQuery = z.infer<typeof auditLogQuery>;

export const auditLogEntrySchema = z
  .object({
    id: z.uuid(),
    action: z.string().meta({ description: 'For example user.invited' }),
    entityType: z.string(),
    entityId: z.uuid().nullable(),
    actor: userSummarySchema
      .nullable()
      .meta({ description: 'Who did it; null for scheduled jobs and the system' }),
    changes: z.record(z.string(), z.unknown()),
    ip: z.string().nullable(),
    at: z.iso.datetime(),
  })
  .meta({ id: 'AuditLogEntry' });

export const auditLogPageSchema = pageSchema(auditLogEntrySchema).meta({ id: 'AuditLogPage' });
