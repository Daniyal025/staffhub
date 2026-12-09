import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { api, unwrap } from '@/api/client';
import { ApiError } from '@/api/errors';
import { messageFor } from '@/api/messages';
import { FormError } from '@/components/form-error';
import { LoadingRows } from '@/components/ui/skeleton';
import { PageTitle, PublicLayout, panelClasses } from '@/components/layout/public-layout';
import { Button } from '@/components/ui/button';
import { invalidProps } from '@/components/ui/form';
import { Field } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { newPasswordField } from '@/lib/validation';
import type { LoginState } from './LoginPage';

const schema = z.object({ newPassword: newPasswordField });
type Values = z.infer<typeof schema>;

/** Both emailed links land here: an invitation sets a first password, a reset chooses a new one. */
export function SetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get('token') ?? '';
  const info = useQuery({
    queryKey: ['password-token', token],
    enabled: token !== '',
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/auth/password-tokens/{token}', { params: { path: { token } } }),
      ),
    staleTime: Infinity,
  });
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { newPassword: '' },
  });
  const save = useMutation({
    mutationFn: async ({ newPassword }: Values) => {
      unwrap(await api.POST('/api/v1/auth/reset-password', { body: { token, newPassword } }));
    },
    onSuccess: () => {
      if (!info.data) return;
      const state: LoginState = {
        notice: 'Your password is set. Sign in to continue.',
        email: info.data.email,
      };
      void navigate(`/w/${info.data.workspace.slug}/login`, { replace: true, state });
    },
  });

  const invalid = token === '' || info.isError;
  if (invalid) {
    const error = info.error ?? new ApiError({ status: 400, code: 'PASSWORD_TOKEN_INVALID' });
    return (
      <PublicLayout>
        <PageTitle title="Set your password" />
        <div className={`flex flex-col gap-3 ${panelClasses}`}>
          <p>{messageFor(error)}</p>
          <p className="text-sm text-ink-muted">
            Ask your workspace admin for a new invitation, or reset your password from your
            workspace's sign-in page.{' '}
            <Link to="/" className="font-semibold text-primary underline">
              Go to the start page
            </Link>
          </p>
        </div>
      </PublicLayout>
    );
  }
  if (!info.data) {
    return (
      <PublicLayout>
        <LoadingRows rows={2} />
      </PublicLayout>
    );
  }

  const { purpose, fullName, email, workspace } = info.data;
  return (
    <PublicLayout>
      <PageTitle
        title={purpose === 'invite' ? 'Set your password' : 'Choose a new password'}
        intro={`Hi ${fullName}. Choose a password for ${email} in ${workspace.name}.`}
      />
      <form
        noValidate
        className={`flex flex-col gap-4 ${panelClasses}`}
        onSubmit={(event) =>
          void form.handleSubmit((values) => {
            save.mutate(values);
          })(event)
        }
      >
        <FormError error={save.error} />
        <Field
          id="newPassword"
          label="New password"
          hint="At least 10 characters. A short phrase is easy to remember."
          error={form.formState.errors.newPassword?.message}
        >
          <PasswordInput
            id="newPassword"
            autoComplete="new-password"
            {...invalidProps('newPassword', form.formState.errors.newPassword)}
            {...form.register('newPassword')}
          />
        </Field>
        <Button type="submit" disabled={save.isPending}>
          Set password
        </Button>
      </form>
    </PublicLayout>
  );
}
