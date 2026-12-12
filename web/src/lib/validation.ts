import { z } from 'zod';

export const emailField = z
  .string()
  .trim()
  .min(1, 'Enter your email address.')
  .pipe(z.email('Enter an email address like name@example.com.'));

/** A new password, as the API requires: 10 to 128 characters. */
export const newPasswordField = z
  .string()
  .min(10, 'Use at least 10 characters.')
  .max(128, 'Use at most 128 characters.');

export const enteredPasswordField = z.string().min(1, 'Enter your password.').max(128);

/** Only same-workspace pages are followed after sign-in, never another workspace or site. */
export function safeNext(next: string | null, slug: string): string | null {
  if (!next) return null;
  return next.startsWith(`/w/${slug}/`) && !next.includes('\\') && !next.includes('//')
    ? next
    : null;
}
