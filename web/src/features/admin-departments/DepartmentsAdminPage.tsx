import { zodResolver } from '@hookform/resolvers/zod';
import { createColumnHelper } from '@tanstack/react-table';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { z } from 'zod';
import { useWorkspace } from '@/app/session';
import { DataTable } from '@/components/data-table';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { invalidProps } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { LoadingRows } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { useAdminDepartments, useCreateDepartment, type Department } from './api';

export const departmentSchema = z.object({
  name: z.string().trim().min(1, 'Add a name.').max(100, 'Use at most 100 characters.'),
  description: z.string().trim().max(1000, 'Use at most 1,000 characters.'),
});

const column = createColumnHelper<Department>();

export function DepartmentsAdminPage() {
  const { slug } = useWorkspace();
  const departments = useAdminDepartments();
  const columns = [
    column.accessor('name', {
      header: 'Name',
      cell: (info) => (
        <Link
          to={`/w/${slug}/admin/departments/${info.row.original.slug}`}
          className="font-semibold text-primary hover:underline"
        >
          {info.getValue()}
        </Link>
      ),
    }),
    column.accessor('memberCount', {
      header: 'Members',
      cell: (info) => <span className="tabular">{info.getValue()}</span>,
    }),
    column.accessor('head', {
      header: 'Head',
      cell: (info) => info.getValue()?.fullName ?? <span className="text-ink-muted">None</span>,
    }),
  ];

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl">Departments</h1>
        <NewDepartmentDialog />
      </div>
      {departments.isError ? (
        <ErrorState error={departments.error} onRetry={() => departments.refetch()} />
      ) : !departments.data ? (
        <LoadingRows label="Loading departments" />
      ) : (
        <DataTable
          caption="Departments"
          columns={columns}
          data={departments.data}
          empty={<EmptyState title="No departments yet. Create the first one." />}
        />
      )}
    </>
  );
}

function NewDepartmentDialog() {
  const [open, setOpen] = useState(false);
  const create = useCreateDepartment();
  const form = useForm<z.infer<typeof departmentSchema>>({
    resolver: zodResolver(departmentSchema),
    defaultValues: { name: '', description: '' },
  });
  const errors = form.formState.errors;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          form.reset();
          create.reset();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button>New department</Button>
      </DialogTrigger>
      <DialogContent title="New department">
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) =>
            void form.handleSubmit((values) => {
              if (create.isPending) return;
              create.mutate(
                {
                  name: values.name,
                  ...(values.description && { description: values.description }),
                },
                {
                  onSuccess: (department) => {
                    toast(`${department.name} created.`);
                    setOpen(false);
                    form.reset();
                    create.reset();
                  },
                },
              );
            })(event)
          }
        >
          <FormError error={create.error} />
          <Field id="new-dept-name" label="Name" error={errors.name?.message}>
            <Input
              id="new-dept-name"
              {...invalidProps('new-dept-name', errors.name)}
              {...form.register('name')}
            />
          </Field>
          <Field id="new-dept-description" label="Description" error={errors.description?.message}>
            <Textarea
              id="new-dept-description"
              rows={3}
              {...invalidProps('new-dept-description', errors.description)}
              {...form.register('description')}
            />
          </Field>
          <Button type="submit" className="self-start" disabled={create.isPending}>
            Create department
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
