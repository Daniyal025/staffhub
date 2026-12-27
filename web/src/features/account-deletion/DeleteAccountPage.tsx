import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { api, unwrap } from '@/api/client';
import { useSession } from '@/app/session';
import { ContactLink } from '@/components/contact-link';
import { FormError } from '@/components/form-error';
import { PageTitle, PublicLayout, panelClasses } from '@/components/layout/public-layout';
import { Button } from '@/components/ui/button';
import { invalidProps } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { ACCOUNT_DELETED } from '@/features/profile/api';
import { emailField, enteredPasswordField } from '@/lib/validation';
import { contactEmail, productName } from '@/lib/product';

const schema = z.object({
  workspace: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Enter your workspace name, for example acme.')
    .min(3, 'Enter your workspace name, for example acme.')
    .max(32, 'Enter your workspace name, for example acme.'),
  email: emailField,
  password: enteredPasswordField,
});
type Values = z.infer<typeof schema>;

type Stage =
  | { name: 'signIn' }
  | { name: 'confirm'; fullName: string; workspace: string; password: string }
  | { name: 'done' };

/**
 * Account deletion without the app, linked from the app stores' listings: sign in, confirm,
 * delete. The session it opens is closed again whatever the outcome.
 */
export function DeleteAccountPage() {
  const session = useSession();
  const [stage, setStage] = useState<Stage>({ name: 'signIn' });
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { workspace: '', email: '', password: '' },
  });
  const errors = form.formState.errors;

  const login = useMutation({
    mutationFn: async (values: Values) => {
      const signedIn = unwrap(await api.POST('/api/v1/auth/login', { body: values }));
      await session.signIn(signedIn);
      return { values, fullName: signedIn.user.fullName };
    },
    onSuccess: ({ values, fullName }) => {
      setStage({
        name: 'confirm',
        fullName,
        workspace: values.workspace,
        password: values.password,
      });
      form.reset();
    },
  });
  const remove = useMutation({
    mutationFn: async (password: string) => {
      unwrap(await api.DELETE('/api/v1/me', { body: { password } }));
      await session.signOut({ force: true });
    },
    onSuccess: () => {
      setStage({ name: 'done' });
    },
  });
  const keep = useMutation({
    mutationFn: () => session.signOut({ force: true }),
    onSettled: () => {
      setStage({ name: 'signIn' });
    },
  });

  return (
    <PublicLayout>
      <PageTitle
        title={`Delete your ${productName} account`}
        intro="This removes your name, email, contact details and photo, and you can no longer sign in. Your organisation keeps its own records, such as tickets and leave, under “Deleted user”."
      />
      {stage.name === 'done' ? (
        <p
          role="status"
          className="rounded-control border border-success/30 bg-success/10 px-3 py-2"
        >
          {ACCOUNT_DELETED}
        </p>
      ) : stage.name === 'confirm' ? (
        <div className={`flex flex-col gap-4 ${panelClasses}`}>
          <p>
            Signed in as {stage.fullName} in the {stage.workspace} workspace. Deleting can't be
            undone.
          </p>
          <FormError error={remove.error} />
          <div className="flex flex-wrap gap-2">
            <Button
              variant="danger"
              disabled={remove.isPending || keep.isPending}
              onClick={() => {
                remove.mutate(stage.password);
              }}
            >
              Delete my account permanently
            </Button>
            <Button
              variant="ghost"
              disabled={remove.isPending || keep.isPending}
              onClick={() => {
                keep.mutate();
              }}
            >
              Keep my account
            </Button>
          </div>
        </div>
      ) : (
        <form
          noValidate
          className={`flex flex-col gap-4 ${panelClasses}`}
          onSubmit={(event) =>
            void form.handleSubmit((values) => {
              if (!login.isPending) login.mutate(values);
            })(event)
          }
        >
          <FormError error={login.error} />
          <Field
            id="delete-workspace"
            label="Workspace"
            hint={`The name in your ${productName} address, as in /w/acme.`}
            error={errors.workspace?.message}
          >
            <Input
              id="delete-workspace"
              autoCapitalize="none"
              spellCheck={false}
              {...invalidProps('delete-workspace', errors.workspace)}
              {...form.register('workspace')}
            />
          </Field>
          <Field id="delete-email" label="Email" error={errors.email?.message}>
            <Input
              id="delete-email"
              type="email"
              autoComplete="username"
              {...invalidProps('delete-email', errors.email)}
              {...form.register('email')}
            />
          </Field>
          <Field id="delete-password" label="Password" error={errors.password?.message}>
            <PasswordInput
              id="delete-password"
              autoComplete="current-password"
              {...invalidProps('delete-password', errors.password)}
              {...form.register('password')}
            />
          </Field>
          <Button type="submit" className="self-start" disabled={login.isPending}>
            Continue
          </Button>
        </form>
      )}
      {stage.name === 'signIn' && contactEmail ? (
        <p className="text-sm text-ink-muted">
          Can't sign in? Write to <ContactLink /> from your work email, and name your workspace.
        </p>
      ) : null}
    </PublicLayout>
  );
}
