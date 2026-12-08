import { z } from 'zod';

export const SANDBOX_PERSONAS = ['admin', 'employee'] as const;
export type SandboxPersona = (typeof SANDBOX_PERSONAS)[number];

export const sandboxPersonaBody = z
  .object({
    persona: z.enum(SANDBOX_PERSONAS).meta({
      description: 'admin: the demo owner (admin@staffhub.test); employee: employee@staffhub.test',
    }),
  })
  .meta({ id: 'SandboxPersonaRequest' });

export type SandboxPersonaBody = z.infer<typeof sandboxPersonaBody>;
