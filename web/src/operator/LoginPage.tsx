import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { isApiError } from '@/api/errors';
import { useMutation } from '@tanstack/react-query';
import { FormError } from '@/components/form-error';
import { PageTitle, PublicLayout } from '@/components/layout/public-layout';
import { Button } from '@/components/ui/button';
import { invalidProps } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { useOperatorSession, type OperatorLogin } from './session';

const schema = z.object({
  email: z.email({ error: 'Enter your email address.' }),
  password: z.string().min(1, 'Enter your password.'),
  totp: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app.'),
});

/** Only console paths are followed after signing in. */
const safeNext = (next: string | null) =>
  next?.startsWith('/operator') && !next.startsWith('//') ? next : '/operator';

export function OperatorLoginPage() {
  const session = useOperatorSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const form = useForm<OperatorLogin>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '', totp: '' },
  });
  const errors = form.formState.errors;
  const login = useMutation({
    mutationFn: (body: OperatorLogin) => session.signIn(body),
    onSuccess: () => {
      void navigate(next, { replace: true });
    },
  });

  if (session.status === 'signedIn' && !login.isPending && !login.isSuccess) {
    return <Navigate to={next} replace />;
  }
  const wrong = isApiError(login.error) && login.error.code === 'INVALID_CREDENTIALS';

  return (
    <PublicLayout>
      <PageTitle title="Operator sign-in" intro="Reloading this page signs you out." />
      {session.endedNotice && !login.error ? (
        <p role="status" className="rounded-control border border-line bg-surface px-3 py-2">
          {session.endedNotice}
        </p>
      ) : null}
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) =>
          void form.handleSubmit((values) => {
            if (!login.isPending) login.mutate(values);
          })(event)
        }
      >
        <FormError
          error={login.error}
          message={wrong ? 'That email, password or code is wrong.' : undefined}
        />
        <Field id="operator-email" label="Email" error={errors.email?.message}>
          <Input
            id="operator-email"
            type="email"
            autoComplete="username"
            {...invalidProps('operator-email', errors.email)}
            {...form.register('email')}
          />
        </Field>
        <Field id="operator-password" label="Password" error={errors.password?.message}>
          <PasswordInput
            id="operator-password"
            autoComplete="current-password"
            {...invalidProps('operator-password', errors.password)}
            {...form.register('password')}
          />
        </Field>
        <Field id="operator-totp" label="6-digit code" error={errors.totp?.message}>
          <Input
            id="operator-totp"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            className="tabular w-32"
            {...invalidProps('operator-totp', errors.totp)}
            {...form.register('totp')}
          />
        </Field>
        <Button type="submit" className="self-start" disabled={login.isPending}>
          Sign in
        </Button>
      </form>
    </PublicLayout>
  );
}
