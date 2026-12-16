import { z } from 'zod';
import { withoutLinks } from '../../lib/names';
import { pageQuery, pageSchema } from '../../lib/pagination';
import { extensionField, locationField, phoneField } from './contact-fields';
import { publicUserSchema } from './users.schemas';

const uuid = z.uuid();
const email = z.string().trim().pipe(z.email().max(254));
/** A person's full name, as an admin or a signing-up owner types it. */
/** A person's name. It goes into invitation mail, so it may not carry a link. */
export const fullName = withoutLinks(z.string().trim().min(1).max(100));
const jobTitle = z.string().trim().max(100);
const hiredOn = z.iso.date();
// Roles an admin can assign. 'owner' is only ever given by an ownership transfer.
const role = z.enum(['employee', 'admin']);

export const adminUserSchema = publicUserSchema
  .extend({
    phone: z.string().nullable(),
    extension: z.string().nullable(),
    location: z.string().nullable(),
    managerId: z.uuid().nullable(),
    isActive: z.boolean(),
    isDeleted: z
      .boolean()
      .meta({ description: 'The person deleted their own account; it can no longer be changed' }),
    hiredOn: z.string().nullable().meta({ description: 'YYYY-MM-DD' }),
    createdAt: z.iso.datetime(),
    departmentName: z.string().nullable(),
  })
  .meta({ id: 'AdminUser' });

export const adminUserPageSchema = pageSchema(adminUserSchema).meta({ id: 'AdminUserPage' });

export const listAdminUsersQuery = pageQuery.extend({
  search: z.string().trim().max(100).optional(),
  departmentId: uuid.optional(),
  role: role.optional(),
  status: z.enum(['active', 'inactive', 'all']).default('all'),
});

export const exportAdminUsersQuery = listAdminUsersQuery.omit({ page: true, pageSize: true });

export const adminUserIdParams = z.object({ id: uuid });

export const createAdminUserBody = z
  .object({
    email,
    fullName,
    jobTitle: jobTitle.optional(),
    role: role.optional(),
    departmentId: uuid.optional(),
    managerId: uuid.optional(),
    hiredOn: hiredOn.optional(),
  })
  .meta({ id: 'CreateAdminUserRequest' });

export const updateAdminUserBody = z
  .object({
    email: email.optional(),
    fullName: fullName.optional(),
    jobTitle: jobTitle.optional(),
    phone: phoneField.optional(),
    extension: extensionField.optional(),
    location: locationField.optional(),
    departmentId: uuid.nullable().optional(),
    managerId: uuid.nullable().optional(),
    role: role.optional(),
    hiredOn: hiredOn.nullable().optional(),
  })
  .meta({ id: 'UpdateAdminUserRequest' });

export type ListAdminUsersQuery = z.infer<typeof listAdminUsersQuery>;
export type ExportAdminUsersQuery = z.infer<typeof exportAdminUsersQuery>;
/** One invite import: 1 to 100 rows, each like a single invitation, with no email twice. */
export const importAdminUsersBody = z
  .object({ users: z.array(createAdminUserBody).min(1).max(100) })
  .superRefine((body, ctx) => {
    const seen = new Set<string>();
    body.users.forEach((user, index) => {
      const key = user.email.trim().toLowerCase();
      if (seen.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['users', index, 'email'],
          message: 'This email is already in the list',
        });
      }
      seen.add(key);
    });
  })
  .meta({ id: 'ImportAdminUsersRequest' });

export type ImportAdminUsersBody = z.infer<typeof importAdminUsersBody>;

export const importAdminUsersResultSchema = z
  .object({
    created: z.array(adminUserSchema).meta({ description: 'The invited people, in input order' }),
  })
  .meta({ id: 'ImportAdminUsersResult' });

export type CreateAdminUserBody = z.infer<typeof createAdminUserBody>;
export type UpdateAdminUserBody = z.infer<typeof updateAdminUserBody>;
