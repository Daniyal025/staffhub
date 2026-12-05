import { z } from 'zod';

/** A workspace slug as typed by a user: lower-cased, 3 to 32 characters, hyphen-separated words. */
export const workspaceSlug = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(32)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .meta({ description: 'The organisation workspace name, for example "acme"' });

export const workspaceParams = z.object({ slug: workspaceSlug });

export const workspaceSchema = z
  .object({
    slug: z.string().meta({ description: 'The workspace name, lower-cased' }),
    name: z.string().meta({ description: 'The organisation display name' }),
  })
  .meta({ id: 'Workspace' });

export const findWorkspacesBody = z
  .object({ email: z.string().trim().pipe(z.email().max(254)) })
  .meta({ id: 'FindWorkspacesRequest' });

export type WorkspaceParams = z.infer<typeof workspaceParams>;
export type FindWorkspacesBody = z.infer<typeof findWorkspacesBody>;
