import { z } from 'zod';
import { ORG_TEMPLATES } from '../../lib/organization-types';

export const organizationSchema = z
  .object({
    id: z.uuid(),
    slug: z.string().meta({ description: 'The workspace name used to sign in' }),
    name: z.string(),
    template: z.enum(ORG_TEMPLATES),
    isSandbox: z.boolean().meta({ description: 'True for a 24-hour demo workspace' }),
    expiresAt: z.iso
      .datetime()
      .nullable()
      .meta({ description: 'When a demo workspace closes; null for a real workspace' }),
  })
  .meta({ id: 'Organization' });

export const transferOwnershipBody = z
  .object({ userId: z.uuid() })
  .meta({ id: 'TransferOwnershipRequest' });

export type TransferOwnershipBody = z.infer<typeof transferOwnershipBody>;
