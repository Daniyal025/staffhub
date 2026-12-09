import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { api, unwrap } from '@/api/client';
import { isApiError } from '@/api/errors';
import { useSession } from '@/app/session';
import { FormError } from '@/components/form-error';
import { PageTitle, PublicLayout, panelClasses } from '@/components/layout/public-layout';
import { Button } from '@/components/ui/button';
import { invalidProps } from '@/components/ui/form';
import { Field } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { enteredPasswordField } from '@/lib/validation';

const schema = z.object({ password: enteredPasswordField });
type Values = z.infer<typeof schema>;

/** Confirms a sign-up. The emailed link alone is not enough: the sign-up password is asked too. */
export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const navigate = useNavigate();
  const session = useSession();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { password: '' } });
  const verify = useMutation({
    mutationFn: async ({ password }: Values) => {
      const signedIn = unwrap(
        await api.POST('/api/v1/signup/verify', { body: { token, password } }),
      );
      return session.signIn(signedIn);
    },
    onSuccess: (organization) => {
      void navigate(`/w/${organization.slug}/get-started`, { replace: true });
    },
  });

  if (!token) {
    return (
      <PublicLayout>
        <PageTitle title="Confirm your email" />
        <div className={`flex flex-col gap-3 ${panelClasses}`}>
          <p>This link has expired or was already used.</p>
          <Link to="/signup" className="text-sm font-semibold text-primary underline">
            Sign up again
          </Link>
        </div>
      </PublicLayout>
    );
  }

  const tokenRefused =
    isApiError(verify.error) && verify.error.code === 'VERIFICATION_TOKEN_INVALID';
  return (
    <PublicLayout>
      <PageTitle
        title="Confirm your email"
        intro="Enter the password you chose when you signed up. This proves the sign-up was yours."
      />
      <form
        noValidate
        className={`flex flex-col gap-4 ${panelClasses}`}
        onSubmit={(event) =>
          void form.handleSubmit((values) => {
            verify.mutate(values);
          })(event)
        }
      >
        {tokenRefused ? (
          <p
            role="alert"
            className="rounded-control border border-danger/30 bg-danger/10 px-3 py-2"
          >
            That password doesn't match this sign-up, or the link has expired. Check the password
            and try again, or{' '}
            <Link to="/signup" className="font-semibold text-primary underline">
              sign up again
            </Link>
            .
          </p>
        ) : (
          <FormError error={verify.error} />
        )}
        <Field id="password" label="Password" error={form.formState.errors.password?.message}>
          <PasswordInput
            id="password"
            autoComplete="current-password"
            {...invalidProps('password', form.formState.errors.password)}
            {...form.register('password')}
          />
        </Field>
        <Button type="submit" disabled={verify.isPending}>
          Confirm and continue
        </Button>
      </form>
    </PublicLayout>
  );
}
