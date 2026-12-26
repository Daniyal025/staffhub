import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useForm, useWatch, type Path } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { api, unwrap } from '@/api/client';
import { isApiError } from '@/api/errors';
import { messageFor } from '@/api/messages';
import { BotCheck } from '@/components/bot-check';
import { FormError } from '@/components/form-error';
import { PageTitle, PublicLayout, panelClasses } from '@/components/layout/public-layout';
import { Button } from '@/components/ui/button';
import { invalidProps } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { useBotCheck } from '@/lib/use-bot-check';
import { emailField, newPasswordField } from '@/lib/validation';
import { WORKSPACE_RULE, workspaceName } from '@/features/start/StartPage';
import { useWorkspaceAvailability } from './api';
import { productName } from '@/lib/product';

export const TEMPLATES = [
  { value: 'company', label: 'Company', hint: 'Offices and businesses' },
  { value: 'healthcare', label: 'Healthcare', hint: 'Hospitals, clinics and care homes' },
  { value: 'education', label: 'Education', hint: 'Schools, colleges and universities' },
  { value: 'other', label: 'Other', hint: 'Start with a general set of departments' },
] as const;

const schema = z.object({
  organizationName: z
    .string()
    .trim()
    .min(2, 'Enter the name of your organisation.')
    .max(100, 'Use at most 100 characters.'),
  workspace: workspaceName,
  template: z.enum(['company', 'healthcare', 'education', 'other']),
  fullName: z.string().trim().min(1, 'Enter your name.').max(100, 'Use at most 100 characters.'),
  email: emailField,
  password: newPasswordField,
});
type FormInput = z.input<typeof schema>;
type Values = z.output<typeof schema>;

export interface CheckEmailState {
  workspace: string;
  email: string;
}

const AVAILABILITY: Record<'invalid' | 'reserved' | 'taken', string> = {
  invalid: WORKSPACE_RULE,
  reserved: 'That name is reserved. Try another.',
  taken: 'That name is taken. Try another.',
};

function WorkspaceAvailability({ name }: { name: string }) {
  const check = useWorkspaceAvailability(name);
  const data = check.data;
  if (data?.workspace !== name.trim().toLowerCase()) return null;
  const { available, reason, workspace } = data;
  return (
    <p aria-live="polite" className={`text-sm ${available ? 'text-success' : 'text-danger'}`}>
      {available ? `${workspace} is free.` : AVAILABILITY[reason ?? 'invalid']}
    </p>
  );
}

export function SignupPage() {
  const navigate = useNavigate();
  const bot = useBotCheck();
  const form = useForm<FormInput, unknown, Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      organizationName: '',
      workspace: '',
      template: 'company',
      fullName: '',
      email: '',
      password: '',
    },
  });
  const typedWorkspace = useWatch({ control: form.control, name: 'workspace' });
  const signup = useMutation({
    mutationFn: async (body: Values & { turnstileToken: string }) => {
      unwrap(await api.POST('/api/v1/signup', { body }));
    },
    onSuccess: (_, { workspace, email }) => {
      const state: CheckEmailState = { workspace, email };
      void navigate('/signup/check-email', { state });
    },
    onError: (error) => {
      if (!isApiError(error)) return;
      if (error.code === 'WORKSPACE_TAKEN' || error.code === 'WORKSPACE_RESERVED') {
        form.setError('workspace', { message: messageFor(error) }, { shouldFocus: true });
      }
      for (const field of error.errors) {
        if (field.path in schema.shape) {
          form.setError(field.path as Path<FormInput>, { message: field.message });
        }
      }
    },
    onSettled: bot.spend,
  });
  const apiFields = isApiError(signup.error) ? signup.error.errors : [];
  const unplaced = apiFields.filter((field) => !(field.path in schema.shape));
  const fieldError =
    isApiError(signup.error) &&
    (signup.error.code === 'WORKSPACE_TAKEN' ||
      signup.error.code === 'WORKSPACE_RESERVED' ||
      (apiFields.length > 0 && unplaced.length === 0));
  const errors = form.formState.errors;

  return (
    <PublicLayout>
      <PageTitle
        title="Create a workspace"
        intro={`Set up ${productName} for your organisation. You'll confirm your email, then invite colleagues.`}
      />
      <form
        noValidate
        className={`flex flex-col gap-5 ${panelClasses}`}
        onSubmit={(event) =>
          void form.handleSubmit((values) => {
            const turnstileToken = bot.take();
            if (turnstileToken) signup.mutate({ ...values, turnstileToken });
          })(event)
        }
      >
        {fieldError ? null : unplaced.length > 0 ? (
          <FormError
            error={signup.error}
            message={unplaced.map((field) => field.message).join(' ')}
          />
        ) : (
          <FormError error={signup.error} />
        )}
        <Field
          id="organizationName"
          label="Organisation name"
          error={errors.organizationName?.message}
        >
          <Input
            id="organizationName"
            autoComplete="organization"
            {...invalidProps('organizationName', errors.organizationName)}
            {...form.register('organizationName')}
          />
        </Field>
        <div className="flex flex-col gap-1.5">
          <Field
            id="workspace"
            label="Workspace name"
            hint="Your colleagues type this to sign in. Lowercase letters, digits and hyphens."
            error={errors.workspace?.message}
          >
            <Input
              id="workspace"
              autoCapitalize="none"
              spellCheck={false}
              {...invalidProps('workspace', errors.workspace)}
              {...form.register('workspace')}
            />
          </Field>
          {errors.workspace ? null : <WorkspaceAvailability name={typedWorkspace} />}
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-semibold">Type of organisation</legend>
          {TEMPLATES.map((template) => (
            <label
              key={template.value}
              className="flex cursor-pointer items-start gap-3 rounded-control border border-line px-3 py-2 has-[:checked]:border-primary has-[:checked]:bg-primary-soft"
            >
              <input
                type="radio"
                value={template.value}
                className="mt-1 accent-primary"
                aria-labelledby={`template-${template.value}-label`}
                aria-describedby={`template-${template.value}-hint`}
                {...form.register('template')}
              />
              <span className="flex flex-col">
                <span id={`template-${template.value}-label`} className="font-semibold">
                  {template.label}
                </span>
                <span id={`template-${template.value}-hint`} className="text-sm text-ink-muted">
                  {template.hint}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
        <Field id="fullName" label="Your name" error={errors.fullName?.message}>
          <Input
            id="fullName"
            autoComplete="name"
            {...invalidProps('fullName', errors.fullName)}
            {...form.register('fullName')}
          />
        </Field>
        <Field id="email" label="Work email" error={errors.email?.message}>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            {...invalidProps('email', errors.email)}
            {...form.register('email')}
          />
        </Field>
        <Field
          id="password"
          label="Password"
          hint="At least 10 characters. You'll need it again to confirm your email."
          error={errors.password?.message}
        >
          <PasswordInput
            id="password"
            autoComplete="new-password"
            {...invalidProps('password', errors.password)}
            {...form.register('password')}
          />
        </Field>
        <div className="flex flex-col gap-1.5">
          <BotCheck key={bot.key} onToken={bot.onToken} />
          {bot.error ? <p className="text-sm text-danger">{bot.error}</p> : null}
        </div>
        <p className="text-sm text-ink-muted">
          Read{' '}
          <Link to="/privacy" className="font-semibold text-primary underline">
            how your data is handled
          </Link>
          .
        </p>
        <Button type="submit" disabled={signup.isPending}>
          Create workspace
        </Button>
        <p className="text-sm text-ink-muted">
          Just looking?{' '}
          <Link to="/try" className="font-semibold text-primary underline">
            Try a demo
          </Link>{' '}
          instead.
        </p>
      </form>
    </PublicLayout>
  );
}
