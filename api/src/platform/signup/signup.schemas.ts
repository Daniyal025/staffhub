import { z } from 'zod';
import { ORG_TEMPLATES } from '../../lib/organization-types';
import { fullName } from '../../modules/users/admin-users.schemas';
import { workspaceSlug } from '../../modules/workspaces/workspaces.schemas';

const email = z.string().trim().pipe(z.email().max(254));

export const signupBody = z
  .object({
    organizationName: z.string().trim().min(2).max(100),
    workspace: workspaceSlug.meta({
      description:
        'The workspace name to claim. Reserved names and the demo- prefix answer 422 WORKSPACE_RESERVED.',
    }),
    template: z.enum(ORG_TEMPLATES).meta({ description: 'Seeds the starting departments' }),
    fullName,
    email,
    password: z.string().min(10).max(128),
    turnstileToken: z.string().min(1).max(2048).meta({ description: 'Cloudflare Turnstile token' }),
  })
  .meta({ id: 'SignupRequest' });

export const signupAccepted = z
  .object({ workspace: z.string().meta({ description: 'The workspace created, lower-cased' }) })
  .meta({ id: 'SignupAccepted' });

export const verifyEmailBody = z
  .object({
    token: z.string().min(1).max(200).meta({ description: 'Token from the emailed link' }),
  })
  .meta({ id: 'VerifyEmailRequest' });

export const resendVerificationBody = z
  .object({ workspace: workspaceSlug, email })
  .meta({ id: 'ResendVerificationRequest' });

export type SignupBody = z.infer<typeof signupBody>;
export type VerifyEmailBody = z.infer<typeof verifyEmailBody>;
export type ResendVerificationBody = z.infer<typeof resendVerificationBody>;
