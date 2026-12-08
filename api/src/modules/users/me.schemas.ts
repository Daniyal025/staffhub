import { z } from 'zod';
import { extensionField, locationField, phoneField } from './contact-fields';

export const updateProfileBody = z
  .object({
    phone: phoneField.optional(),
    extension: extensionField.optional(),
    location: locationField.optional(),
  })
  .meta({ id: 'UpdateProfileRequest' });

export const avatarUploadBody = z
  .object({
    avatar: z.string().meta({
      format: 'binary',
      description: 'PNG, JPEG or WebP image, at most 2 MB. The type is checked from the bytes.',
    }),
  })
  .meta({ id: 'AvatarUploadRequest' });

export const avatarResponseSchema = z
  .object({ avatarUrl: z.string().meta({ description: 'Signed, expiring URL' }) })
  .meta({ id: 'AvatarResponse' });

export type UpdateProfileBody = z.infer<typeof updateProfileBody>;

export const deleteAccountBody = z
  .object({ password: z.string().min(1).max(200) })
  .meta({ id: 'DeleteAccountRequest' });

export type DeleteAccountBody = z.infer<typeof deleteAccountBody>;
