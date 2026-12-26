import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { api, unwrap } from '@/api/client';
import { messageFor } from '@/api/messages';
import { useSession } from '@/app/session';
import { PageTitle, PublicLayout, panelClasses } from '@/components/layout/public-layout';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { productName } from '@/lib/product';

export const WORKSPACE_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const WORKSPACE_RULE = 'Use 3–32 lowercase letters, digits and single hyphens.';

/** A workspace name as people type it: trimmed and lower-cased, then checked. */
export const workspaceName = z
  .string()
  .transform((value) => value.trim().toLowerCase())
  .pipe(
    z
      .string()
      .min(3, WORKSPACE_RULE)
      .max(32, WORKSPACE_RULE)
      .regex(WORKSPACE_PATTERN, WORKSPACE_RULE),
  );

const schema = z.object({ workspace: workspaceName });
type FormInput = z.input<typeof schema>;
type FormOutput = z.output<typeof schema>;

export function StartPage() {
  const navigate = useNavigate();
  const session = useSession();
  const form = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(schema),
    defaultValues: { workspace: '' },
  });
  const lookup = useMutation({
    mutationFn: async (slug: string) =>
      unwrap(await api.GET('/api/v1/workspaces/{slug}', { params: { path: { slug } } })),
    onSuccess: (workspace) => {
      void navigate(`/w/${workspace.slug}/login`);
    },
  });
  const error =
    form.formState.errors.workspace?.message ??
    (lookup.error ? messageFor(lookup.error) : undefined);

  return (
    <PublicLayout>
      <PageTitle
        title="Sign in to your workspace"
        intro="Enter the workspace name your organisation uses, for example acme-health."
      />
      {session.status === 'signedIn' && session.organization ? (
        <p className={panelClasses}>
          You're signed in to {session.organization.name}.{' '}
          <Link
            to={`/w/${session.organization.slug}/home`}
            className="font-semibold text-primary underline"
          >
            Continue to {session.organization.name}
          </Link>
        </p>
      ) : null}
      <form
        noValidate
        className={`flex flex-col gap-4 ${panelClasses}`}
        onSubmit={(event) =>
          void form.handleSubmit((values) => {
            lookup.mutate(values.workspace);
          })(event)
        }
      >
        <Field id="workspace" label="Workspace name" error={error}>
          <Input
            id="workspace"
            autoComplete="organization"
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'workspace-error' : undefined}
            {...form.register('workspace')}
          />
        </Field>
        <Button type="submit" disabled={lookup.isPending}>
          Continue
        </Button>
        <p className="text-sm text-ink-muted">
          Don't know it?{' '}
          <Link to="/find-workspace" className="font-semibold text-primary underline">
            Find my workspace
          </Link>
        </p>
      </form>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg">New to {productName}?</h2>
        <div className="flex flex-wrap gap-3">
          <Link to="/signup" className={buttonVariants({ variant: 'secondary' })}>
            Create a workspace
          </Link>
          <Link to="/try" className={buttonVariants({ variant: 'secondary' })}>
            Try a demo
          </Link>
        </div>
      </section>
    </PublicLayout>
  );
}
