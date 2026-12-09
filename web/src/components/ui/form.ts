import type { FieldError } from 'react-hook-form';

/** aria props that tie an input to its error message, rendered by Field. */
export function invalidProps(id: string, error: FieldError | string | undefined) {
  return error ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-error` } : {};
}

