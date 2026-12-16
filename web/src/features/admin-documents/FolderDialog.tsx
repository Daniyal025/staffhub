import { zodResolver } from '@hookform/resolvers/zod';
import { useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { invalidProps } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useDepartments } from '@/features/departments/api';
import type { DocumentFolder } from '@/features/documents/api';
import { useFolderMutations } from './api';

const schema = z.object({
  name: z.string().trim().min(1, 'Add a name.').max(100, 'Use at most 100 characters.'),
  departmentId: z.string(),
});
type Values = z.infer<typeof schema>;

/**
 * Creates a folder inside `parent` (null: the top level), or edits `folder`. Only a top-level
 * folder chooses who can see it; folders below inherit that.
 */
export function FolderDialog({
  folder,
  parent,
  trigger,
}: {
  folder?: DocumentFolder;
  parent?: DocumentFolder | null;
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { create, update } = useFolderMutations();
  const mutation = folder ? update : create;
  const departments = useDepartments();
  const topLevel = folder ? folder.parentId === null : !parent;
  const initial: Values = {
    name: folder?.name ?? '',
    departmentId: folder?.department?.id ?? '',
  };
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: initial });
  const errors = form.formState.errors;
  const id = folder ? `folder-${folder.id}` : 'folder-new';

  const submit = form.handleSubmit((values) => {
    if (mutation.isPending) return;
    const done = () => {
      setOpen(false);
    };
    if (!folder) {
      create.mutate(
        {
          name: values.name,
          ...(parent ? { parentId: parent.id } : {}),
          ...(topLevel && values.departmentId ? { departmentId: values.departmentId } : {}),
        },
        { onSuccess: done },
      );
      return;
    }
    const body: { name?: string; departmentId?: string | null } = {};
    if (values.name !== initial.name) body.name = values.name;
    if (topLevel && values.departmentId !== initial.departmentId) {
      body.departmentId = values.departmentId || null;
    }
    if (Object.keys(body).length === 0) {
      done();
      return;
    }
    update.mutate({ id: folder.id, body }, { onSuccess: done });
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        form.reset(initial);
        mutation.reset();
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent title={folder ? `Edit ${folder.name}` : 'New folder'}>
        <form noValidate className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
          {folder ? null : (
            <p className="text-ink-muted">
              {parent ? `It goes inside ${parent.name}.` : 'It goes at the top level.'}
            </p>
          )}
          <FormError error={mutation.error} />
          <Field id={`${id}-name`} label="Name" error={errors.name?.message}>
            <Input
              id={`${id}-name`}
              {...invalidProps(`${id}-name`, errors.name)}
              {...form.register('name')}
            />
          </Field>
          {topLevel ? (
            <Field
              id={`${id}-department`}
              label="Who can see it"
              hint="Choose a department to keep it to that department and admins. Everything inside follows."
            >
              <Select id={`${id}-department`} {...form.register('departmentId')}>
                <option value="">Everyone</option>
                {departments.data?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <p className="text-sm text-ink-muted">
              It is seen by whoever can see the folder it sits in.
            </p>
          )}
          <Button type="submit" className="self-start" disabled={mutation.isPending}>
            {folder ? 'Save changes' : 'Create folder'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
