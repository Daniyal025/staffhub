import { z } from 'zod';

// A scheme, "www." or a hostname shape such as acme.com. "St. Mary's" (a dot then a space) passes.
const LINK_LIKE = /(:\/\/|www\.|[a-z0-9-]\.[a-z]{2,}\b)/i;

/**
 * Names that go into mail (sign-up, invitations) may not carry links, so nobody can use the
 * deployment's mail to deliver one.
 */
export const withoutLinks = <T extends z.ZodString>(schema: T) =>
  schema.refine((value) => !LINK_LIKE.test(value), {
    error: 'must not contain a link or web address',
  });
