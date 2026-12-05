import { z } from 'zod';

const uuidSchema = z.uuid();

/** The one uuid check shared by org-scoped DB access and org-prefixed token parsing. */
export function isUuid(value: string): boolean {
  return uuidSchema.safeParse(value).success;
}
