import { z } from 'zod';
import { enteredPassword } from '../../modules/auth/auth.schemas';

export const operatorLoginBody = z
  .object({
    email: z.string().trim().pipe(z.email().max(254)),
    password: enteredPassword,
    totp: z
      .string()
      .trim()
      .max(16)
      .meta({ description: 'The 6-digit code from the authenticator app' }),
  })
  .meta({ id: 'OperatorLoginRequest' });

export type OperatorLoginBody = z.infer<typeof operatorLoginBody>;

export const operatorSession = z
  .object({
    accessToken: z.string(),
    expiresIn: z.number().int().meta({ description: 'Seconds until the token expires' }),
  })
  .meta({ id: 'OperatorSession' });

export const operatorProfile = z
  .object({ id: z.uuid(), email: z.string() })
  .meta({ id: 'OperatorProfile' });
