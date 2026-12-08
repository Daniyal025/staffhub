import { z } from 'zod';
import { ORG_STATUSES, ORG_TEMPLATES } from '../../lib/organization-types';
import { pageQuery, pageSchema } from '../../lib/pagination';
import { enteredPassword } from '../../modules/auth/auth.schemas';

export const operatorLoginBody = z
  .object({
    email: z.string().trim().pipe(z.email().max(254)),
    password: enteredPassword,
    totp: z
      .string()
      .trim()
      .max(16)
      .meta({ description: 'The 6-digit code from the authenticator app' }),
  })
  .meta({ id: 'OperatorLoginRequest' });

export type OperatorLoginBody = z.infer<typeof operatorLoginBody>;

export const operatorSession = z
  .object({
    accessToken: z.string(),
    expiresIn: z.number().int().meta({ description: 'Seconds until the token expires' }),
  })
  .meta({ id: 'OperatorSession' });

export const operatorProfile = z
  .object({ id: z.uuid(), email: z.string() })
  .meta({ id: 'OperatorProfile' });

const booleanQuery = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true')
  .default(false);

export const workspaceListQuery = pageQuery
  .extend({
    status: z.enum(ORG_STATUSES).optional(),
    q: z.string().trim().min(1).max(100).optional(),
    includeSandboxes: booleanQuery,
  })
  .meta({ id: 'OperatorWorkspaceListQuery' });

export type WorkspaceListQuery = z.infer<typeof workspaceListQuery>;

export const workspaceIdParams = z.object({ id: z.uuid() });

export const suspendBody = z
  .object({ reason: z.string().trim().min(1).max(500) })
  .meta({ id: 'SuspendWorkspaceRequest' });

export type SuspendBody = z.infer<typeof suspendBody>;

export const operatorWorkspace = z
  .object({
    id: z.uuid(),
    slug: z.string(),
    name: z.string(),
    template: z.enum(ORG_TEMPLATES),
    status: z.enum(ORG_STATUSES),
    isSandbox: z.boolean(),
    userCount: z.number().int().meta({ description: 'Active users' }),
    maxUsers: z.number().int(),
    createdAt: z.iso.datetime(),
    lastActiveAt: z.iso.datetime().nullable(),
    deletionRequestedAt: z.iso.datetime().nullable(),
    inactivityWarnedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'OperatorWorkspace' });

export const operatorWorkspaceDetail = operatorWorkspace
  .extend({
    storageUsedBytes: z.number().int(),
    storageQuotaBytes: z.number().int(),
  })
  .meta({ id: 'OperatorWorkspaceDetail' });

export const operatorWorkspacePage = pageSchema(operatorWorkspace).meta({
  id: 'OperatorWorkspacePage',
});

export const operatorOverview = z
  .object({
    workspaces: z.object({
      active: z.number().int(),
      pendingVerification: z.number().int(),
      suspended: z.number().int(),
      pendingDeletion: z.number().int(),
    }),
    sandboxes: z.object({ live: z.number().int(), cap: z.number().int() }),
    mail: z.object({
      sentToday: z.number().int().meta({ description: 'Sent since UTC midnight' }),
      globalCap: z.number().int(),
      queued: z.number().int(),
    }),
    abuseReports: z.object({ open: z.number().int() }),
  })
  .meta({ id: 'OperatorOverview' });

export const auditEntry = z
  .object({
    id: z.uuid(),
    operatorId: z.uuid().nullable().meta({ description: 'Null for the clean-up jobs' }),
    action: z.string(),
    targetType: z.string().nullable(),
    targetId: z.uuid().nullable(),
    details: z.record(z.string(), z.unknown()),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'PlatformAuditEntry' });

export const auditLogPage = pageSchema(auditEntry).meta({ id: 'PlatformAuditLogPage' });
