import { z } from 'zod';
import { workspaceSlug } from '../workspaces/workspaces.schemas';

export const forgotPasswordBody = z
  .object({ workspace: workspaceSlug, email: z.string().trim().pipe(z.email().max(254)) })
  .meta({ id: 'ForgotPasswordRequest' });

export const resetPasswordBody = z
  .object({
    token: z.string().min(1).max(200).meta({ description: 'Token from the emailed link' }),
    newPassword: z.string().min(10).max(128),
  })
  .meta({ id: 'ResetPasswordRequest' });

export const passwordTokenInfo = z
  .object({
    purpose: z.enum(['invite', 'reset']),
    email: z.string(),
    fullName: z.string(),
    workspace: z
      .object({ slug: z.string(), name: z.string() })
      .meta({ description: 'The workspace the user signs in to once the password is set' }),
  })
  .meta({ id: 'PasswordTokenInfo' });

export type ForgotPasswordBody = z.infer<typeof forgotPasswordBody>;
export type ResetPasswordBody = z.infer<typeof resetPasswordBody>;
