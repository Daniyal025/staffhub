import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { z } from 'zod';
import { api, unwrap } from '@/api/client';
import { FormError } from '@/components/form-error';
import { PageTitle, PublicLayout, panelClasses } from '@/components/layout/public-layout';
import { Button } from '@/components/ui/button';
import { invalidProps } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { emailField } from '@/lib/validation';

const schema = z.object({ email: emailField });
type Values = z.infer<typeof schema>;

export function FindWorkspacePage() {
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: '' } });
  const find = useMutation({
    mutationFn: async ({ email }: Values) => {
      unwrap(await api.POST('/api/v1/workspaces/find', { body: { email } }));
    },
  });

  return (
    <PublicLayout>
      <PageTitle
        title="Find your workspace"
        intro="Enter your work email. We'll email you the workspaces it belongs to."
      />
      {find.isSuccess ? (
        <div className={`flex flex-col gap-3 ${panelClasses}`}>
          <p role="status">If that email has accounts, we've sent it a list.</p>
          <Link to="/" className="text-sm font-semibold text-primary underline">
            Back to the start page
          </Link>
        </div>
      ) : (
        <form
          noValidate
          className={`flex flex-col gap-4 ${panelClasses}`}
          onSubmit={(event) =>
            void form.handleSubmit((values) => {
              find.mutate(values);
            })(event)
          }
        >
          <FormError error={find.error} />
          <Field id="email" label="Email" error={form.formState.errors.email?.message}>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              {...invalidProps('email', form.formState.errors.email)}
              {...form.register('email')}
            />
          </Field>
          <Button type="submit" disabled={find.isPending}>
            Email me my workspaces
          </Button>
        </form>
      )}
    </PublicLayout>
  );
}
