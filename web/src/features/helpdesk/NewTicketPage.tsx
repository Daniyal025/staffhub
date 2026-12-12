import { zodResolver } from '@hookform/resolvers/zod';
import { useRef } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { useWorkspace } from '@/app/session';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { invalidProps } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useRaiseTicket, useTicketCategories } from './api';

const schema = z.object({
  categoryId: z.string().min(1, 'Choose a category.'),
  priority: z.enum(['low', 'medium', 'high', 'urgent']),
  subject: z.string().trim().min(1, 'Add a subject.').max(200, 'Use at most 200 characters.'),
  description: z
    .string()
    .trim()
    .min(1, 'Describe what happened.')
    .max(5000, 'Use at most 5,000 characters.'),
});
type Values = z.infer<typeof schema>;

export function NewTicketPage() {
  const { slug } = useWorkspace();
  const navigate = useNavigate();
  const categories = useTicketCategories();
  const raise = useRaiseTicket();
  const sending = useRef(false);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { categoryId: '', priority: 'medium', subject: '', description: '' },
  });
  const errors = form.formState.errors;

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          to={`/w/${slug}/helpdesk`}
          className="self-start text-sm font-semibold text-primary underline"
        >
          Back to Helpdesk
        </Link>
        <h1 id="new-ticket" className="text-3xl">
          Raise a ticket
        </h1>
      </div>
      <form
        aria-labelledby="new-ticket"
        noValidate
        className="flex flex-col gap-5 rounded-panel border border-line bg-surface p-panel"
        onSubmit={(event) =>
          void form.handleSubmit((values) => {
            if (sending.current) return;
            sending.current = true;
            raise.mutate(values, {
              onSuccess: (ticket) => {
                void navigate(`/w/${slug}/helpdesk/tickets/${ticket.id}`);
              },
              onSettled: () => {
                sending.current = false;
              },
            });
          })(event)
        }
      >
        <FormError error={raise.error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="ticket-category" label="Category" error={errors.categoryId?.message}>
            <Select
              id="ticket-category"
              {...invalidProps('ticket-category', errors.categoryId)}
              {...form.register('categoryId')}
            >
              <option value="">Choose a category</option>
              {categories.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            id="ticket-priority"
            label="Priority"
            hint="Urgent is answered within 4 hours, high within a day, medium within 3 days, low within 5."
          >
            <Select id="ticket-priority" {...form.register('priority')}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </Select>
          </Field>
        </div>
        <Field id="ticket-subject" label="Subject" error={errors.subject?.message}>
          <Input
            id="ticket-subject"
            {...invalidProps('ticket-subject', errors.subject)}
            {...form.register('subject')}
          />
        </Field>
        <Field id="ticket-description" label="What happened?" error={errors.description?.message}>
          <Textarea
            id="ticket-description"
            rows={6}
            {...invalidProps('ticket-description', errors.description)}
            {...form.register('description')}
          />
        </Field>
        <Button type="submit" className="self-start" disabled={raise.isPending}>
          Raise ticket
        </Button>
      </form>
    </div>
  );
}
