import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { isApiError } from '@/api/errors';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { invalidProps } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { toast } from '@/components/ui/toast';
import { useDepartments } from '@/features/departments/api';
import { useInviteUser, type CreateAdminUserRequest } from './api';

const schema = z.object({
  fullName: z.string().trim().min(1, 'Add a name.').max(100, 'Use at most 100 characters.'),
  email: z.string().trim().pipe(z.email('Enter an email address like name@example.com.')),
  jobTitle: z.string().trim().max(100, 'Use at most 100 characters.'),
  departmentId: z.string(),
  role: z.enum(['employee', 'admin']),
  hiredOn: z.string(),
});
type Values = z.infer<typeof schema>;

const EMPTY: Values = {
  fullName: '',
  email: '',
  jobTitle: '',
  departmentId: '',
  role: 'employee',
  hiredOn: '',
};

/** The request a filled-in invite form sends: blank optional fields are left out. */
function toRequest(values: Values): CreateAdminUserRequest {
  return {
    fullName: values.fullName,
    email: values.email,
    role: values.role,
    ...(values.jobTitle && { jobTitle: values.jobTitle }),
    ...(values.departmentId && { departmentId: values.departmentId }),
    ...(values.hiredOn && { hiredOn: values.hiredOn }),
  };
}

/** "Invite person": a dialog that creates the account and emails a set-password link. */
export function InviteDialog() {
  const [open, setOpen] = useState(false);
  const departments = useDepartments();
  const invite = useInviteUser();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: EMPTY });
  const errors = form.formState.errors;
  const apiField = (path: keyof Values) =>
    isApiError(invite.error) ? invite.error.fieldError(path) : undefined;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          form.reset(EMPTY);
          invite.reset();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button>Invite person</Button>
      </DialogTrigger>
      <DialogContent
        title="Invite a person"
        description="They get an email with a link to set their password. The link lasts 72 hours."
      >
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) =>
            void form.handleSubmit((values) => {
              if (invite.isPending) return;
              invite.mutate(toRequest(values), {
                onSuccess: (person) => {
                  toast(`Invitation sent to ${person.email}.`);
                  setOpen(false);
                  form.reset(EMPTY);
                  invite.reset();
                },
              });
            })(event)
          }
        >
          <FormError error={invite.error} />
          <Field
            id="invite-name"
            label="Full name"
            error={errors.fullName?.message ?? apiField('fullName')}
          >
            <Input
              id="invite-name"
              autoComplete="off"
              {...invalidProps('invite-name', errors.fullName ?? apiField('fullName'))}
              {...form.register('fullName')}
            />
          </Field>
          <Field id="invite-email" label="Email" error={errors.email?.message ?? apiField('email')}>
            <Input
              id="invite-email"
              type="email"
              autoComplete="off"
              {...invalidProps('invite-email', errors.email ?? apiField('email'))}
              {...form.register('email')}
            />
          </Field>
          <Field id="invite-title" label="Job title" error={errors.jobTitle?.message}>
            <Input
              id="invite-title"
              {...invalidProps('invite-title', errors.jobTitle)}
              {...form.register('jobTitle')}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="invite-department" label="Department">
              <Select id="invite-department" {...form.register('departmentId')}>
                <option value="">No department</option>
                {departments.data?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="invite-role" label="Role" hint="Admins can manage people and content.">
              <Select id="invite-role" {...form.register('role')}>
                <option value="employee">Employee</option>
                <option value="admin">Admin</option>
              </Select>
            </Field>
          </div>
          <Field id="invite-hired" label="Hired on">
            <Input id="invite-hired" type="date" {...form.register('hiredOn')} />
          </Field>
          <Button type="submit" className="self-start" disabled={invite.isPending}>
            Send invitation
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
