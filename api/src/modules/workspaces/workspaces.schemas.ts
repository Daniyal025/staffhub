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
