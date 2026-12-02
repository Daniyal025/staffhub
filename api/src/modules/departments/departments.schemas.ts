import { z } from 'zod';

const name = z.string().trim().min(1).max(100);
const description = z.string().trim().max(1000);
const label = z.string().trim().min(1).max(80);
function normaliseUrl(value: string): string {
  try {
    return new URL(value).href;
  } catch {
    return value; // the url check reports it
  }
}

// Stored as the parsed href so the scheme is lowercase, which the database check requires.
const url = z
  .url({ protocol: /^https?$/ })
  .overwrite(normaliseUrl)
  .max(2000);
const position = z.number().int().min(0).max(10_000);
const uuid = z.uuid();

export const userSummarySchema = z
  .object({
    id: z.uuid(),
    fullName: z.string(),
    jobTitle: z.string(),
    avatarUrl: z.string().nullable().meta({ description: 'Signed, expiring URL' }),
  })
  .meta({ id: 'UserSummary' });

export const departmentListItemSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    slug: z.string(),
    description: z.string(),
    memberCount: z.number().int().meta({ description: 'Active members only' }),
    head: z.union([userSummarySchema, z.null()]),
  })
  .meta({ id: 'Department' });

export const departmentLinkSchema = z
  .object({
    id: z.uuid(),
    label: z.string(),
    url: z.string(),
    position: z.number().int(),
  })
  .meta({ id: 'DepartmentLink' });

export const departmentPageSchema = departmentListItemSchema
  .extend({
    members: z.array(userSummarySchema).meta({ description: 'Active members, sorted by name' }),
    links: z.array(departmentLinkSchema),
  })
  .meta({ id: 'DepartmentPage' });

export const departmentListSchema = z
  .object({ items: z.array(departmentListItemSchema) })
  .meta({ id: 'DepartmentList' });

export const createDepartmentBody = z
  .object({ name, description: description.optional(), headUserId: uuid.optional() })
  .meta({ id: 'CreateDepartmentRequest' });

export const updateDepartmentBody = z
  .object({
    name: name.optional(),
    description: description.optional(),
    headUserId: uuid.nullable().optional(),
  })
  .meta({ id: 'UpdateDepartmentRequest' });

export const createLinkBody = z
  .object({ label, url, position: position.optional() })
  .meta({ id: 'CreateDepartmentLinkRequest' });

export const updateLinkBody = z
  .object({ label: label.optional(), url: url.optional(), position: position.optional() })
  .meta({ id: 'UpdateDepartmentLinkRequest' });

export const slugParams = z.object({ slug: z.string().min(1).max(100) });
export const departmentIdParams = z.object({ id: uuid });
export const linkParams = z.object({ id: uuid, linkId: uuid });

export type CreateDepartmentBody = z.infer<typeof createDepartmentBody>;
export type UpdateDepartmentBody = z.infer<typeof updateDepartmentBody>;
export type CreateLinkBody = z.infer<typeof createLinkBody>;
export type UpdateLinkBody = z.infer<typeof updateLinkBody>;
