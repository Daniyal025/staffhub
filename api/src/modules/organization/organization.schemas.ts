import { z } from 'zod';
import { ORG_STATUSES, ORG_TEMPLATES } from '../../lib/organization-types';

export const organizationSchema = z
  .object({
    id: z.uuid(),
    slug: z.string().meta({ description: 'The workspace name used to sign in' }),
    name: z.string(),
    template: z.enum(ORG_TEMPLATES),
    status: z.enum(ORG_STATUSES).meta({
      description: 'pending_deletion while the owner may still cancel a scheduled deletion',
    }),
    isSandbox: z.boolean().meta({ description: 'True for a 24-hour demo workspace' }),
    expiresAt: z.iso
      .datetime()
      .nullable()
      .meta({ description: 'When a demo workspace closes; null for a real workspace' }),
    logoUrl: z
      .string()
      .nullable()
      .meta({ description: 'Signed, expiring link to the workspace logo; null when none is set' }),
    deletionRequestedAt: z.iso.datetime().nullable(),
    deletionScheduledFor: z.iso
      .datetime()
      .nullable()
      .meta({ description: 'When the workspace and its files will be deleted, unless cancelled' }),
  })
  .meta({ id: 'Organization' });

export const logoUploadBody = z
  .object({
    logo: z.string().meta({
      format: 'binary',
      description: 'PNG, JPEG or WebP image, at most 2 MB. The type is checked from the bytes.',
    }),
  })
  .meta({ id: 'LogoUpload' });

export const deletionRequestBody = z
  .object({
    password: z.string().min(1).max(200),
    confirmSlug: z.string().min(1).max(64).meta({ description: 'The workspace name, typed again' }),
  })
  .meta({ id: 'WorkspaceDeletionRequest' });

export type DeletionRequestBody = z.infer<typeof deletionRequestBody>;

export const deletionScheduleSchema = z
  .object({
    status: z.literal('pending_deletion'),
    deletionRequestedAt: z.iso.datetime(),
    deletionScheduledFor: z.iso.datetime(),
  })
  .meta({ id: 'WorkspaceDeletionSchedule' });

export const deletionCancelledSchema = z
  .object({ status: z.literal('active') })
  .meta({ id: 'WorkspaceDeletionCancelled' });

export const transferOwnershipBody = z
  .object({ userId: z.uuid() })
  .meta({ id: 'TransferOwnershipRequest' });

export type TransferOwnershipBody = z.infer<typeof transferOwnershipBody>;
