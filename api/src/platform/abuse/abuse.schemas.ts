import { z } from 'zod';
import { pageQuery, pageSchema } from '../../lib/pagination';

export const ABUSE_CATEGORIES = [
  'spam',
  'phishing',
  'harassment',
  'illegal_content',
  'other',
] as const;
export type AbuseCategory = (typeof ABUSE_CATEGORIES)[number];

export const ABUSE_STATUSES = ['open', 'resolved', 'dismissed'] as const;
export type AbuseStatus = (typeof ABUSE_STATUSES)[number];

export const abuseReportBody = z
  .object({
    workspace: z
      .string()
      .trim()
      .max(64)
      .optional()
      .meta({ description: 'The workspace name as the reporter knows it' }),
    reporterEmail: z
      .string()
      .trim()
      .pipe(z.email().max(254))
      .optional()
      .meta({ description: 'Optional, for follow-up questions' }),
    category: z.enum(ABUSE_CATEGORIES),
    details: z.string().trim().min(1).max(2000),
    turnstileToken: z.string().min(1).max(2048).meta({ description: 'Cloudflare Turnstile token' }),
  })
  .meta({ id: 'AbuseReportRequest' });

export type AbuseReportBody = z.infer<typeof abuseReportBody>;

export const abuseReportReceived = z
  .object({ received: z.literal(true) })
  .meta({ id: 'AbuseReportReceived' });

export const abuseReportListQuery = pageQuery
  .extend({ status: z.enum(ABUSE_STATUSES).optional() })
  .meta({ id: 'AbuseReportListQuery' });

export type AbuseReportListQuery = z.infer<typeof abuseReportListQuery>;

export const abuseReportIdParams = z.object({ id: z.uuid() });

export const resolveAbuseReportBody = z
  .object({
    status: z.enum(['resolved', 'dismissed']),
    note: z.string().trim().max(1000).optional(),
  })
  .meta({ id: 'ResolveAbuseReportRequest' });

export type ResolveAbuseReportBody = z.infer<typeof resolveAbuseReportBody>;

export const abuseReport = z
  .object({
    id: z.uuid(),
    orgId: z
      .uuid()
      .nullable()
      .meta({ description: 'Null if no workspace matched or it was purged' }),
    workspaceSlug: z.string().nullable(),
    reporterEmail: z.string().nullable(),
    category: z.enum(ABUSE_CATEGORIES),
    details: z.string(),
    status: z.enum(ABUSE_STATUSES),
    resolutionNote: z.string().nullable(),
    resolvedBy: z.uuid().nullable(),
    resolvedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'AbuseReport' });

export const abuseReportPage = pageSchema(abuseReport).meta({ id: 'AbuseReportPage' });
