import { zodResolver } from '@hookform/resolvers/zod';
import { useRef } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { invalidProps } from '@/components/ui/form';
import { Field } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { enteredPasswordField, newPasswordField } from '@/lib/validation';
import { useChangePassword } from './api';

const schema = z.object({ currentPassword: enteredPasswordField, newPassword: newPasswordField });
type Values = z.infer<typeof schema>;

export function ChangePasswordForm() {
  const change = useChangePassword();
  const sending = useRef(false);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { currentPassword: '', newPassword: '' },
  });
  const errors = form.formState.errors;

  return (
    <form
      aria-labelledby="change-password"
      noValidate
      className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-panel"
      onSubmit={(event) =>
        void form.handleSubmit((values) => {
          if (sending.current) return;
          sending.current = true;
          change.mutate(values, {
            onSuccess: () => {
              form.reset();
            },
            onSettled: () => {
              sending.current = false;
            },
          });
        })(event)
      }
    >
      <h2 id="change-password" className="text-lg">
        Change password
      </h2>
      <FormError error={change.error} />
      {change.isSuccess ? (
        <p role="status" className="text-success">
          Password changed. Other devices are signed out.
        </p>
      ) : null}
      <Field id="current-password" label="Current password" error={errors.currentPassword?.message}>
        <PasswordInput
          id="current-password"
          autoComplete="current-password"
          {...invalidProps('current-password', errors.currentPassword)}
          {...form.register('currentPassword')}
        />
      </Field>
      <Field
        id="new-password"
        label="New password"
        hint="At least 10 characters."
        error={errors.newPassword?.message}
      >
        <PasswordInput
          id="new-password"
          autoComplete="new-password"
          {...invalidProps('new-password', errors.newPassword)}
          {...form.register('newPassword')}
        />
      </Field>
      <Button type="submit" className="self-start" disabled={change.isPending}>
        Change password
      </Button>
    </form>
  );
}
