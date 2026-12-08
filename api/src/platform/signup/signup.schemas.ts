import { z } from 'zod';
import { withoutLinks } from '../../lib/names';
import { ORG_TEMPLATES } from '../../lib/organization-types';
import { enteredPassword } from '../../modules/auth/auth.schemas';
import { fullName } from '../../modules/users/admin-users.schemas';
import { workspaceSlug } from '../../modules/workspaces/workspaces.schemas';

const email = z.string().trim().pipe(z.email().max(254));
const turnstileToken = z
  .string()
  .min(1)
  .max(2048)
  .meta({ description: 'Cloudflare Turnstile token' });

export const signupBody = z
  .object({
    organizationName: withoutLinks(z.string().trim().min(2).max(100)),
    workspace: workspaceSlug.meta({
      description:
        'The workspace name to claim. Reserved names and the demo- prefix answer 422 WORKSPACE_RESERVED.',
    }),
    template: z.enum(ORG_TEMPLATES).meta({ description: 'Seeds the starting departments' }),
    fullName,
    email,
    password: z.string().min(10).max(128),
    turnstileToken,
  })
  .meta({ id: 'SignupRequest' });

export const signupAccepted = z
  .object({ workspace: z.string().meta({ description: 'The workspace created, lower-cased' }) })
  .meta({ id: 'SignupAccepted' });

export const verifyEmailBody = z
  .object({
    token: z.string().min(1).max(200).meta({ description: 'Token from the emailed link' }),
    password: enteredPassword.meta({
      description:
        'The password chosen at sign-up. The link alone is not enough, so a mailbox owner cannot open a workspace someone else signed up with their address.',
    }),
  })
  .meta({ id: 'VerifyEmailRequest' });

export const resendVerificationBody = z
  .object({ workspace: workspaceSlug, email, turnstileToken })
  .meta({ id: 'ResendVerificationRequest' });

export type SignupBody = z.infer<typeof signupBody>;
export type VerifyEmailBody = z.infer<typeof verifyEmailBody>;
export type ResendVerificationBody = z.infer<typeof resendVerificationBody>;
