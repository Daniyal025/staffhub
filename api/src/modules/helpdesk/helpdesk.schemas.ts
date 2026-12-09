import { z } from 'zod';

const categoryName = z.string().trim().min(1).max(60);
const position = z
  .number()
  .int()
  .min(-10_000)
  .max(10_000)
  .meta({ description: 'Lower comes first; ties are ordered by name' });

export const idParams = z.object({ id: z.uuid() });

export const createCategoryBody = z.object({
  name: categoryName,
  position: position.optional().meta({ description: 'Defaults to after the last category' }),
});

export const updateCategoryBody = z.object({
  name: categoryName.optional(),
  position: position.optional(),
  isActive: z.boolean().optional().meta({
    description: 'An inactive category keeps its tickets but takes no new ones',
  }),
});

export const ticketCategorySchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    position: z.number().int(),
    isActive: z.boolean(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'TicketCategory' });

export const ticketCategoryRefSchema = z
  .object({ id: z.uuid(), name: z.string() })
  .meta({ id: 'TicketCategoryRef' });

export const ticketCategoryListSchema = z.object({ items: z.array(ticketCategorySchema) });
export const ticketCategoryRefListSchema = z.object({ items: z.array(ticketCategoryRefSchema) });

export type CreateCategoryBody = z.infer<typeof createCategoryBody>;
export type UpdateCategoryBody = z.infer<typeof updateCategoryBody>;
