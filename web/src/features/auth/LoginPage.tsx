import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { z } from 'zod';
import { api, unwrap } from '@/api/client';
import { messageFor } from '@/api/messages';
import { useSession } from '@/app/session';
import { FormError } from '@/components/form-error';
import { PageTitle, PublicLayout, panelClasses } from '@/components/layout/public-layout';
import { Button } from '@/components/ui/button';
import { invalidProps } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { emailField, enteredPasswordField, safeNext } from '@/lib/validation';
import { useWorkspaceInfo } from './api';

const schema = z.object({ email: emailField, password: enteredPasswordField });
type Values = z.infer<typeof schema>;

/** What another page can pass when it sends someone here. */
export interface LoginState {
  notice?: string;
  email?: string;
}

export function LoginPage() {
  const { slug = '' } = useParams();
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const session = useSession();
  const info = useWorkspaceInfo(slug);
  const state = (location.state ?? {}) as LoginState;
  const next = safeNext(params.get('next'), slug);

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { email: state.email ?? '', password: '' },
  });
  const login = useMutation({
    mutationFn: async (values: Values) => {
      // One workspace per browser: end the other workspace's session on the server too, so its
      // refresh token can't outlive the cookie this login replaces.
      if (session.status === 'signedIn' && session.organization?.slug !== slug) {
        await session.signOut();
      }
      const signedIn = unwrap(
        await api.POST('/api/v1/auth/login', { body: { workspace: slug, ...values } }),
      );
      return session.signIn(signedIn);
    },
    onSuccess: () => {
      void navigate(next ?? `/w/${slug}/home`, { replace: true });
    },
  });

  if (session.status === 'signedIn' && session.organization?.slug === slug && !login.isPending) {
    return <Navigate to={next ?? `/w/${slug}/home`} replace />;
  }

  if (info.isError) {
    return (
      <PublicLayout>
        <PageTitle title="Sign in" />
        <div className={`flex flex-col gap-3 ${panelClasses}`}>
          <p>{messageFor(info.error)}</p>
          <p className="text-sm text-ink-muted">
            Check the spelling, or{' '}
            <Link to="/find-workspace" className="font-semibold text-primary underline">
              Find my workspace
            </Link>
          </p>
        </div>
      </PublicLayout>
    );
  }

  const errors = form.formState.errors;
  return (
    <PublicLayout>
      <PageTitle title={info.data ? `Sign in to ${info.data.name}` : 'Sign in'} />
      {state.notice ? (
        <p
          role="status"
          className="rounded-control border border-success/30 bg-success/10 px-3 py-2"
        >
          {state.notice}
        </p>
      ) : null}
      <form
        noValidate
        className={`flex flex-col gap-4 ${panelClasses}`}
        onSubmit={(event) =>
          void form.handleSubmit((values) => {
            login.mutate(values);
          })(event)
        }
      >
        <FormError error={login.error} />
        <Field id="email" label="Email" error={errors.email?.message}>
          <Input
            id="email"
            type="email"
            autoComplete="username"
            {...invalidProps('email', errors.email)}
            {...form.register('email')}
          />
        </Field>
        <Field id="password" label="Password" error={errors.password?.message}>
          <PasswordInput
            id="password"
            autoComplete="current-password"
            {...invalidProps('password', errors.password)}
            {...form.register('password')}
          />
        </Field>
        <Button type="submit" disabled={login.isPending}>
          Sign in
        </Button>
        <div className="flex flex-wrap justify-between gap-2 text-sm">
          <Link to={`/w/${slug}/forgot-password`} className="font-semibold text-primary underline">
            Forgot your password?
          </Link>
          <Link to="/" className="text-ink-muted underline">
            Not your workspace?
          </Link>
        </div>
      </form>
    </PublicLayout>
  );
}
