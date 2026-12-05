import { z } from 'zod';

export const organizationSchema = z
  .object({
    id: z.uuid(),
    slug: z.string().meta({ description: 'The workspace name used to sign in' }),
    name: z.string(),
    template: z.enum(['company', 'healthcare', 'education', 'other']),
  })
  .meta({ id: 'Organization' });

export const transferOwnershipBody = z
  .object({ userId: z.uuid() })
  .meta({ id: 'TransferOwnershipRequest' });

export type TransferOwnershipBody = z.infer<typeof transferOwnershipBody>;
