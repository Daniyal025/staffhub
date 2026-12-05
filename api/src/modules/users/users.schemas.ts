import { z } from 'zod';

export const publicUserSchema = z
  .object({
    id: z.uuid(),
    email: z.email(),
    fullName: z.string(),
    role: z.enum(['employee', 'admin', 'owner']),
    departmentId: z.uuid().nullable(),
    jobTitle: z.string(),
    avatarUrl: z.url().nullable(),
  })
  .meta({ id: 'PublicUser' });
