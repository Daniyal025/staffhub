function setting(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  return trimmed;
}

/** What people see the product called. Set at build time; "StaffHub" is only the internal name. */
export const productName =
  setting(import.meta.env.VITE_PRODUCT_NAME as string | undefined) ?? 'StaffHub';

/** The address people can write to, or null in a build that has none (development and tests). */
export const contactEmail = setting(import.meta.env.VITE_CONTACT_EMAIL as string | undefined);
