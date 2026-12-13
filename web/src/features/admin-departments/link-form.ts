import { z } from 'zod';

/** An absolute http(s) address the browser can open; javascript:, data: and the like are not. */
function isWebAddress(value: string): boolean {
  if (!/^https?:\/\/\S/i.test(value)) return false;
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

/** A quick link as an admin types it: a label and a web address. */
export const linkSchema = z.object({
  label: z.string().trim().min(1, 'Add a label.').max(80, 'Use at most 80 characters.'),
  url: z
    .string()
    .trim()
    .min(1, 'Add the link.')
    .max(2000, 'Use at most 2,000 characters.')
    .refine(isWebAddress, { error: 'Use a link that starts with https:// or http://.' }),
});
export type LinkValues = z.infer<typeof linkSchema>;
