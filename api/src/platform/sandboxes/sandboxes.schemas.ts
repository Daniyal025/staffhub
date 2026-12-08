import { z } from 'zod';
import { sessionResponse } from '../../modules/auth/auth.schemas';

export const sandboxBody = z
  .object({
    turnstileToken: z.string().min(1).max(2048).meta({ description: 'Cloudflare Turnstile token' }),
  })
  .meta({ id: 'SandboxRequest' });

export const sandboxSession = sessionResponse
  .omit({ refreshToken: true, refreshTokenExpiresAt: true })
  .extend({
    workspace: z.object({
      slug: z.string().meta({ description: 'demo- and 8 random characters' }),
      name: z.string(),
      expiresAt: z.iso.datetime().meta({ description: 'When the sandbox closes' }),
    }),
  })
  .meta({ id: 'SandboxSession' });
