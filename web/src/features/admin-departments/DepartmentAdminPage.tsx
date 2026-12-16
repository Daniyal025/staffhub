import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowDown, ArrowUp, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { isApiError } from '@/api/errors';
import { useWorkspace } from '@/app/session';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { ErrorState } from '@/components/error-state';
import { FormError } from '@/components/form-error';
import { NotFoundHere } from '@/components/not-found-here';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { invalidProps } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { LoadingRows } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { useDepartment } from '@/features/departments/api';
import { departmentSchema } from './DepartmentsAdminPage';
import {
  useDeleteDepartment,
  useLinkMutations,
  useUpdateDepartment,
  type DepartmentDetail,
  type DepartmentLink,
  type UpdateDepartmentRequest,
} from './api';
import { linkSchema, type LinkValues } from './link-form';

const detailsSchema = departmentSchema.extend({ headUserId: z.string() });
type DetailValues = z.infer<typeof detailsSchema>;

const valuesOf = (d: DepartmentDetail): DetailValues => ({
  name: d.name,
  description: d.description,
  headUserId: d.head?.id ?? '',
});

export function DepartmentAdminPage() {
  const { deptSlug = '' } = useParams();
  const { slug } = useWorkspace();
  const department = useDepartment(deptSlug);

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Link
        to={`/w/${slug}/admin/departments`}
        className="self-start text-sm font-semibold text-primary underline"
      >
        Back to Departments
      </Link>
      {department.isError ? (
        isApiError(department.error) && department.error.status === 404 ? (
          <NotFoundHere
            message="We couldn't find that department."
            back={`/w/${slug}/admin/departments`}
            backLabel="Back to Departments"
          />
        ) : (
          <ErrorState error={department.error} onRetry={() => department.refetch()} />
        )
      ) : !department.data ? (
        <LoadingRows label="Loading the department" />
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h1 className="text-3xl">{department.data.name}</h1>
            <Link
              to={`/w/${slug}/departments/${department.data.slug}`}
              className="text-sm font-semibold text-primary underline"
            >
              See the department page
            </Link>
          </div>
          <EditDepartment department={department.data} />
          <QuickLinks department={department.data} />
          <DeleteDepartment department={department.data} />
        </>
      )}
    </div>
  );
}

function EditDepartment({ department }: { department: DepartmentDetail }) {
  const update = useUpdateDepartment(department.id);
  const form = useForm<DetailValues>({
    resolver: zodResolver(detailsSchema),
    defaultValues: valuesOf(department),
  });
  const errors = form.formState.errors;

  useEffect(() => {
    form.reset(valuesOf(department));
  }, [department, form]);

  return (
    <form
      aria-label="Details"
      noValidate
      className="flex flex-col gap-5 rounded-panel border border-line bg-surface p-panel"
      onSubmit={(event) =>
        void form.handleSubmit((values) => {
          if (update.isPending) return;
          const before = valuesOf(department);
          const body: UpdateDepartmentRequest = {};
          if (values.name !== before.name) body.name = values.name;
          if (values.description !== before.description) body.description = values.description;
          if (values.headUserId !== before.headUserId) body.headUserId = values.headUserId || null;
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
      <Field id="dept-name" label="Name" error={errors.name?.message}>
        <Input
          id="dept-name"
          {...invalidProps('dept-name', errors.name)}
          {...form.register('name')}
        />
      </Field>
      <Field id="dept-description" label="Description" error={errors.description?.message}>
        <Textarea
          id="dept-description"
          rows={3}
          {...invalidProps('dept-description', errors.description)}
          {...form.register('description')}
        />
      </Field>
      <Field
        id="dept-head"
        label="Head of department"
        hint={
          department.members.length === 0
            ? 'Add people to the department to choose its head.'
            : 'Chosen from the people in this department.'
        }
      >
        <Select id="dept-head" {...form.register('headUserId')}>
          <option value="">No head</option>
          {department.members.map((member) => (
            <option key={member.id} value={member.id}>
              {member.fullName}
            </option>
          ))}
        </Select>
      </Field>
      <Button type="submit" className="self-start" disabled={update.isPending}>
        Save changes
      </Button>
    </form>
  );
}

function QuickLinks({ department }: { department: DepartmentDetail }) {
  const links = [...department.links].sort((a, b) => a.position - b.position);
  const { create, update, remove, swap } = useLinkMutations(department.id);
  const [editing, setEditing] = useState<DepartmentLink | null>(null);
  const form = useForm<LinkValues>({
    resolver: zodResolver(linkSchema),
    defaultValues: { label: '', url: '' },
  });
  const errors = form.formState.errors;
  const nextPosition = links.reduce((max, link) => Math.max(max, link.position + 1), 0);

  const move = (index: number, by: -1 | 1) => {
    const moved = links[index];
    const neighbour = links[index + by];
    if (!moved || !neighbour || swap.isPending) return;
    swap.mutate({ moved, neighbour });
  };

  return (
    <section
      aria-labelledby="links-heading"
      className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-panel"
    >
      <h2 id="links-heading" className="text-xl">
        Quick links
      </h2>
      <FormError error={swap.error ?? remove.error} />
      {links.length === 0 ? (
        <p className="text-ink-muted">No links yet. Add the pages this department uses most.</p>
      ) : (
        <ul aria-label="Links in order" className="flex flex-col divide-y divide-line">
          {links.map((link, index) => (
            <li key={link.id} className="flex flex-wrap items-center gap-3 py-2">
              <div className="flex min-w-0 flex-1 flex-col">
                <strong>{link.label}</strong>
                <span className="truncate text-sm text-ink-muted">{link.url}</span>
              </div>
              <div className="flex gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Move ${link.label} up`}
                  disabled={index === 0 || swap.isPending}
                  onClick={() => {
                    move(index, -1);
                  }}
                >
                  <ArrowUp aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Move ${link.label} down`}
                  disabled={index === links.length - 1 || swap.isPending}
                  onClick={() => {
                    move(index, 1);
                  }}
                >
                  <ArrowDown aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Edit ${link.label}`}
                  onClick={() => {
                    update.reset();
                    setEditing(link);
                  }}
                >
                  <Pencil aria-hidden="true" />
                </Button>
                <ConfirmDialog
                  trigger={
                    <Button variant="ghost" size="sm" aria-label={`Delete ${link.label}`}>
                      <Trash2 aria-hidden="true" />
                    </Button>
                  }
                  title={`Delete the link "${link.label}"?`}
                  description="It disappears from the department page."
                  confirmLabel="Delete link"
                  tone="danger"
                  onConfirm={() => remove.mutateAsync(link.id)}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      <form
        aria-label="Add a link"
        noValidate
        className="flex flex-col gap-3 border-t border-line pt-4"
        onSubmit={(event) =>
          void form.handleSubmit((values) => {
            if (create.isPending) return;
            create.mutate(
              { label: values.label, url: values.url, position: nextPosition },
              {
                onSuccess: () => {
                  form.reset();
                },
              },
            );
          })(event)
        }
      >
        <h3 className="font-semibold">Add a link</h3>
        <FormError error={create.error} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="link-label" label="Label" error={errors.label?.message}>
            <Input
              id="link-label"
              {...invalidProps('link-label', errors.label)}
              {...form.register('label')}
            />
          </Field>
          <Field id="link-url" label="URL" error={errors.url?.message}>
            <Input
              id="link-url"
              type="url"
              placeholder="https://"
              {...invalidProps('link-url', errors.url)}
              {...form.register('url')}
            />
          </Field>
        </div>
        <Button
          type="submit"
          variant="secondary"
          className="self-start"
          disabled={create.isPending}
        >
          Add link
        </Button>
      </form>
      <EditLinkDialog
        link={editing}
        error={update.error}
        pending={update.isPending}
        onClose={() => {
          setEditing(null);
        }}
        onSave={(values) => {
          if (!editing) return;
          update.mutate(
            { linkId: editing.id, body: { label: values.label, url: values.url } },
            {
              onSuccess: () => {
                setEditing(null);
              },
            },
          );
        }}
      />
    </section>
  );
}

function EditLinkDialog({
  link,
  error,
  pending,
  onClose,
  onSave,
}: {
  link: DepartmentLink | null;
  error: unknown;
  pending: boolean;
  onClose: () => void;
  onSave: (values: LinkValues) => void;
}) {
  const form = useForm<LinkValues>({
    resolver: zodResolver(linkSchema),
    defaultValues: { label: '', url: '' },
  });
  const errors = form.formState.errors;

  useEffect(() => {
    if (link) form.reset({ label: link.label, url: link.url });
  }, [link, form]);

  return (
    <Dialog
      open={link !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent title="Edit link">
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) =>
            void form.handleSubmit((values) => {
              if (!pending) onSave(values);
            })(event)
          }
        >
          <FormError error={error} />
          <Field id="edit-link-label" label="Label" error={errors.label?.message}>
            <Input
              id="edit-link-label"
              {...invalidProps('edit-link-label', errors.label)}
              {...form.register('label')}
            />
          </Field>
          <Field id="edit-link-url" label="URL" error={errors.url?.message}>
            <Input
              id="edit-link-url"
              type="url"
              {...invalidProps('edit-link-url', errors.url)}
              {...form.register('url')}
            />
          </Field>
          <Button type="submit" className="self-start" disabled={pending}>
            Save link
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDepartment({ department }: { department: DepartmentDetail }) {
  const { slug } = useWorkspace();
  const navigate = useNavigate();
  const remove = useDeleteDepartment(department.id);

  return (
    <section
      aria-labelledby="delete-dept-heading"
      className="flex flex-col items-start gap-3 rounded-panel border border-line bg-surface p-panel"
    >
      <h2 id="delete-dept-heading" className="text-xl">
        Delete this department
      </h2>
      <p className="text-ink-muted">
        A department can be deleted once no one is in it and no posts or folders belong to it.
      </p>
      <ConfirmDialog
        trigger={<Button variant="danger">Delete department</Button>}
        title={`Delete ${department.name}?`}
        description="This can't be undone. Its quick links are deleted with it."
        confirmLabel="Delete department"
        tone="danger"
        onConfirm={async () => {
          await remove.mutateAsync();
          toast(`${department.name} deleted.`);
          await navigate(`/w/${slug}/admin/departments`);
        }}
      />
    </section>
  );
}
