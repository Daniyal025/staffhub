import { z } from 'zod';
import { publicUserSchema } from '../users/users.schemas';
import { workspaceSlug } from '../workspaces/workspaces.schemas';

/** A password typed to prove who someone is. It is only compared with a hash, so only its length is checked. */
export const enteredPassword = z.string().min(1).max(128);

export const loginBody = z
  .object({
    workspace: workspaceSlug,
    email: z.string().trim().pipe(z.email().max(254)),
    password: enteredPassword,
  })
  .meta({ id: 'LoginRequest' });

export const refreshRequest = z
  .object({
    refreshToken: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .meta({ description: 'Mobile clients only. Web clients rely on the staffhub_rt cookie.' }),
  })
  .meta({ id: 'RefreshRequest' });

/** Web clients send no body (the token is in the cookie); mobile clients send it here. */
export const refreshBody = z.preprocess((value) => value ?? {}, refreshRequest);

export const changePasswordBody = z
  .object({
    currentPassword: enteredPassword,
    newPassword: z.string().min(10).max(128),
  })
  .meta({ id: 'ChangePasswordRequest' });

export const sessionResponse = z
  .object({
    user: publicUserSchema,
    accessToken: z.string(),
    accessTokenExpiresAt: z.iso.datetime(),
    refreshToken: z
      .string()
      .optional()
      .meta({ description: 'Present only when the request sends X-Client-Type: mobile' }),
    refreshTokenExpiresAt: z.iso.datetime().optional(),
  })
  .meta({ id: 'Session' });

export const meResponse = z.object({ user: publicUserSchema }).meta({ id: 'MeResponse' });

export type LoginBody = z.infer<typeof loginBody>;
export type RefreshBody = z.infer<typeof refreshRequest>;
export type ChangePasswordBody = z.infer<typeof changePasswordBody>;
