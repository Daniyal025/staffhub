import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useParams } from 'react-router';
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

export function ForgotPasswordPage() {
  const { slug = '' } = useParams();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: '' } });
  const send = useMutation({
    mutationFn: async ({ email }: Values) => {
      unwrap(await api.POST('/api/v1/auth/forgot-password', { body: { workspace: slug, email } }));
    },
  });
  const back = (
    <Link to={`/w/${slug}/login`} className="font-semibold text-primary underline">
      Back to sign in
    </Link>
  );

  return (
    <PublicLayout>
      <PageTitle
        title="Reset your password"
        intro="Enter the email you sign in with. We'll send a link to choose a new password."
      />
      {send.isSuccess ? (
        <div className={`flex flex-col gap-3 ${panelClasses}`}>
          <p role="status">If that email has an account here, a reset link is on its way.</p>
          <p className="text-sm text-ink-muted">The link works for one hour. {back}</p>
        </div>
      ) : (
        <form
          noValidate
          className={`flex flex-col gap-4 ${panelClasses}`}
          onSubmit={(event) =>
            void form.handleSubmit((values) => {
              send.mutate(values);
            })(event)
          }
        >
          <FormError error={send.error} />
          <Field id="email" label="Email" error={form.formState.errors.email?.message}>
            <Input
              id="email"
              type="email"
              autoComplete="username"
              {...invalidProps('email', form.formState.errors.email)}
              {...form.register('email')}
            />
          </Field>
          <Button type="submit" disabled={send.isPending}>
            Send reset link
          </Button>
          <p className="text-sm">{back}</p>
        </form>
      )}
    </PublicLayout>
  );
}
