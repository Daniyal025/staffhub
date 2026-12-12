import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { invalidProps } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { emailField } from '@/lib/validation';
import { useInvite } from './api';

const schema = z.object({
  fullName: z.string().trim().min(1, 'Enter their name.').max(100, 'Use at most 100 characters.'),
  email: emailField,
  role: z.enum(['employee', 'admin']),
});
type Values = z.infer<typeof schema>;

/** Invite one person by name and email; they get a link to choose a password. */
export function InviteForm() {
  const invite = useInvite();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { fullName: '', email: '', role: 'employee' },
  });
  const errors = form.formState.errors;

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) =>
        void form.handleSubmit((values) => {
          invite.mutate(values, {
            onSuccess: () => {
              form.reset();
            },
          });
        })(event)
      }
    >
      <FormError error={invite.error} />
      {invite.isSuccess ? (
        <p role="status" className="rounded-control bg-success/10 px-3 py-2">
          Invitation sent to {invite.variables.email}.
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="invite-name" label="Full name" error={errors.fullName?.message}>
          <Input
            id="invite-name"
            autoComplete="off"
            {...invalidProps('invite-name', errors.fullName)}
            {...form.register('fullName')}
          />
        </Field>
        <Field id="invite-email" label="Email" error={errors.email?.message}>
          <Input
            id="invite-email"
            type="email"
            autoComplete="off"
            {...invalidProps('invite-email', errors.email)}
            {...form.register('email')}
          />
        </Field>
      </div>
      <Field id="invite-role" label="Role" hint="Admins can manage people, posts and settings.">
        <Select id="invite-role" className="sm:max-w-60" {...form.register('role')}>
          <option value="employee">Employee</option>
          <option value="admin">Admin</option>
        </Select>
      </Field>
      <Button type="submit" className="self-start" disabled={invite.isPending}>
        Send invitation
      </Button>
    </form>
  );
}
