import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useParams } from 'react-router';
import { z } from 'zod';
import { useUser, useWorkspace } from '@/app/session';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { ErrorState } from '@/components/error-state';
import { FormError } from '@/components/form-error';
import { NotFoundHere } from '@/components/not-found-here';
import { Button } from '@/components/ui/button';
import { invalidProps } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { LoadingRows } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { isApiError } from '@/api/errors';
import { useDepartments } from '@/features/departments/api';
import { UserStatus } from './UsersPage';
import {
  useAdminUser,
  useManagerOptions,
  useSendResetLink,
  useSetUserActive,
  useUpdateUser,
  type AdminUser,
  type UpdateAdminUserRequest,
} from './api';

const schema = z.object({
  fullName: z.string().trim().min(1, 'Add a name.').max(100, 'Use at most 100 characters.'),
  jobTitle: z.string().trim().max(100, 'Use at most 100 characters.'),
  departmentId: z.string(),
  managerId: z.string(),
  role: z.enum(['employee', 'admin', 'owner']),
  hiredOn: z.string(),
});
type Values = z.infer<typeof schema>;

const valuesOf = (user: AdminUser): Values => ({
  fullName: user.fullName,
  jobTitle: user.jobTitle,
  departmentId: user.departmentId ?? '',
  managerId: user.managerId ?? '',
  role: user.role,
  hiredOn: user.hiredOn ?? '',
});

/** Only the fields the admin changed, so an untouched role is never sent (and never refused). */
function changes(before: Values, after: Values): UpdateAdminUserRequest {
  const body: UpdateAdminUserRequest = {};
  if (after.fullName !== before.fullName) body.fullName = after.fullName;
  if (after.jobTitle !== before.jobTitle) body.jobTitle = after.jobTitle;
  if (after.departmentId !== before.departmentId) body.departmentId = after.departmentId || null;
  if (after.managerId !== before.managerId) body.managerId = after.managerId || null;
  if (after.role !== before.role && after.role !== 'owner') body.role = after.role;
  if (after.hiredOn !== before.hiredOn) body.hiredOn = after.hiredOn || null;
  return body;
}

export function UserPage() {
  const { userId = '' } = useParams();
  const { slug } = useWorkspace();
  const person = useAdminUser(userId);

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Link
        to={`/w/${slug}/admin/users`}
        className="self-start text-sm font-semibold text-primary underline"
      >
        Back to Users
      </Link>
      {person.isError ? (
        isApiError(person.error) && person.error.status === 404 ? (
          <NotFoundHere
            message="This person isn't in your workspace."
            back={`/w/${slug}/admin/users`}
            backLabel="Back to Users"
          />
        ) : (
          <ErrorState error={person.error} onRetry={() => person.refetch()} />
        )
      ) : !person.data ? (
        <LoadingRows label="Loading this person" />
      ) : (
        <PersonDetails person={person.data} />
      )}
    </div>
  );
}

function PersonDetails({ person }: { person: AdminUser }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl">{person.fullName}</h1>
        <UserStatus user={person} />
      </div>
      <p className="text-ink-muted">{person.email}</p>
      {person.isDeleted ? (
        <p className="rounded-panel border border-line bg-surface p-panel">
          This person deleted their account; it cannot be changed.
        </p>
      ) : (
        <>
          <EditPerson person={person} />
          <AccountActions person={person} />
        </>
      )}
    </>
  );
}

function EditPerson({ person }: { person: AdminUser }) {
  const departments = useDepartments();
  const managers = useManagerOptions();
  const update = useUpdateUser(person.id);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: valuesOf(person) });
  const errors = form.formState.errors;
  const isOwner = person.role === 'owner';

  useEffect(() => {
    form.reset(valuesOf(person));
  }, [person, form]);

  const managerOptions = (managers.data ?? []).filter((m) => m.id !== person.id);
  const currentManagerMissing =
    person.managerId !== null && !managerOptions.some((m) => m.id === person.managerId);

  return (
    <form
      aria-label="Details"
      noValidate
      className="flex flex-col gap-5 rounded-panel border border-line bg-surface p-panel"
      onSubmit={(event) =>
        void form.handleSubmit((values) => {
          if (update.isPending) return;
          const body = changes(valuesOf(person), values);
          if (Object.keys(body).length === 0) {
            toast('No changes to save.');
            return;
          }
          update.mutate(body, {
            onSuccess: () => {
              toast('Changes saved.');
            },
          });
        })(event)
      }
    >
      <h2 className="text-xl">Details</h2>
      <FormError error={update.error} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="user-name" label="Full name" error={errors.fullName?.message}>
          <Input
            id="user-name"
            {...invalidProps('user-name', errors.fullName)}
            {...form.register('fullName')}
          />
        </Field>
        <Field id="user-title" label="Job title" error={errors.jobTitle?.message}>
          <Input
            id="user-title"
            {...invalidProps('user-title', errors.jobTitle)}
            {...form.register('jobTitle')}
          />
        </Field>
        <Field id="user-department" label="Department">
          <Select id="user-department" {...form.register('departmentId')}>
            <option value="">No department</option>
            {departments.data?.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="user-manager" label="Manager">
          <Select id="user-manager" {...form.register('managerId')}>
            <option value="">No manager</option>
            {currentManagerMissing ? (
              <option value={person.managerId ?? ''}>Current manager</option>
            ) : null}
            {managerOptions.map((m) => (
              <option key={m.id} value={m.id}>
                {m.fullName}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          id="user-role"
          label="Role"
          hint={
            isOwner
              ? 'The owner stays the owner until they transfer ownership in Settings.'
              : 'Admins can manage people and content.'
          }
        >
          <Select id="user-role" disabled={isOwner} {...form.register('role')}>
            {isOwner ? <option value="owner">Owner</option> : null}
            <option value="employee">Employee</option>
            <option value="admin">Admin</option>
          </Select>
        </Field>
        <Field id="user-hired" label="Hired on">
          <Input id="user-hired" type="date" {...form.register('hiredOn')} />
        </Field>
      </div>
      <Button type="submit" className="self-start" disabled={update.isPending}>
        Save changes
      </Button>
    </form>
  );
}

function AccountActions({ person }: { person: AdminUser }) {
  const me = useUser();
  const setActive = useSetUserActive(person.id);
  const reset = useSendResetLink(person.id);
  const isSelf = me.id === person.id;
  const isOwner = person.role === 'owner';

  return (
    <section
      aria-labelledby="account-heading"
      className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-panel"
    >
      <h2 id="account-heading" className="text-xl">
        Account
      </h2>
      <FormError error={setActive.error} />
      <div className="flex flex-wrap gap-3">
        {person.isActive ? (
          <ConfirmDialog
            trigger={<Button variant="secondary">Send reset link</Button>}
            title="Send a reset link?"
            description={`${person.email} gets an email with a link to set a new password. The link lasts one hour.`}
            confirmLabel="Send link"
            onConfirm={async () => {
              await reset.mutateAsync();
              toast(`Reset link sent to ${person.email}.`);
            }}
          />
        ) : null}
        {isSelf || isOwner ? null : person.isActive ? (
          <ConfirmDialog
            trigger={<Button variant="danger">Deactivate</Button>}
            title={`Deactivate ${person.fullName}?`}
            description="They are signed out everywhere and can't sign in until an admin reactivates them. Their posts, leave and tickets stay."
            confirmLabel="Deactivate"
            tone="danger"
            onConfirm={() => setActive.mutateAsync(false)}
          />
        ) : (
          <Button
            variant="secondary"
            disabled={setActive.isPending}
            onClick={() => {
              setActive.mutate(true);
            }}
          >
            Reactivate
          </Button>
        )}
      </div>
    </section>
  );
}
