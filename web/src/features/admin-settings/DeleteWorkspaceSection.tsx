import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useWorkspace } from '@/app/session';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { invalidProps } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { useRequestDeletion } from './api';

const schema = z.object({
  password: z.string().min(1, 'Enter your password.'),
  confirmSlug: z.string().trim().min(1, 'Type the workspace name.'),
});
type Values = z.infer<typeof schema>;

/** Schedules the workspace for deletion, seven days out, behind the password and its name. */
export function DeleteWorkspaceSection() {
  const organization = useWorkspace();
  const request = useRequestDeletion();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { password: '', confirmSlug: '' },
  });
  const errors = form.formState.errors;

  if (organization.isSandbox) {
    return (
      <section className="flex flex-col gap-1 rounded-panel border border-line bg-surface p-panel">
        <h2 className="text-lg">Deleting the workspace</h2>
        <p className="text-ink-muted">Demo workspaces close on their own.</p>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="settings-delete"
      className="flex flex-col gap-4 rounded-panel border border-danger/40 bg-surface p-panel"
    >
      <div className="flex flex-col gap-1">
        <h2 id="settings-delete" className="text-lg">
          Delete this workspace
        </h2>
        <p className="max-w-prose text-sm text-ink-muted">
          Everyone loses access at once. Everything is deleted for good after seven days; until then
          you can sign in and cancel.
        </p>
      </div>
      <form
        noValidate
        className="flex max-w-md flex-col gap-4"
        onSubmit={(event) =>
          void form.handleSubmit((values) => {
            if (!request.isPending) request.mutate(values);
          })(event)
        }
      >
        <FormError error={request.error} />
        <Field id="delete-password" label="Your password" error={errors.password?.message}>
          <PasswordInput
            id="delete-password"
            autoComplete="current-password"
            {...invalidProps('delete-password', errors.password)}
            {...form.register('password')}
          />
        </Field>
        <Field
          id="delete-confirm"
          label={`Type ${organization.slug} to confirm`}
          error={errors.confirmSlug?.message}
        >
          <Input
            id="delete-confirm"
            autoComplete="off"
            spellCheck={false}
            {...invalidProps('delete-confirm', errors.confirmSlug)}
            {...form.register('confirmSlug')}
          />
        </Field>
        <Button type="submit" variant="danger" className="self-start" disabled={request.isPending}>
          Delete workspace
        </Button>
      </form>
    </section>
  );
}
