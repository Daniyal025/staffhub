import { z } from 'zod';

export const loginBody = z.object({
  email: z.string().trim().pipe(z.email().max(254)),
  password: z.string().min(1).max(128),
});

/** Web clients send no body (the token is in the cookie); mobile clients send it here. */
export const refreshBody = z.preprocess(
  (value) => value ?? {},
  z.object({ refreshToken: z.string().min(1).max(200).optional() }),
);

export const changePasswordBody = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(10).max(128),
});

export type LoginBody = z.infer<typeof loginBody>;
export type RefreshBody = z.infer<typeof refreshBody>;
export type ChangePasswordBody = z.infer<typeof changePasswordBody>;
