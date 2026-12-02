import { z, type ZodString } from 'zod';

/** An empty string means "clear it", stored as null. */
function nullableBlank(field: ZodString) {
  return field.transform((value) => (value === '' ? null : value)).nullable();
}

/** Contact details a person may keep on their profile. Admin and self-service forms share them. */
export const phoneField = nullableBlank(
  z
    .string()
    .trim()
    .max(30)
    .regex(/^[0-9+()\-\s]*$/, 'Use digits, spaces and + ( ) - only'),
);
export const extensionField = nullableBlank(
  z.string().trim().max(10).regex(/^\d*$/, 'Use digits only'),
);
export const locationField = nullableBlank(z.string().trim().max(80));
