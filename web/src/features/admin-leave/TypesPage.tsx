import { zodResolver } from '@hookform/resolvers/zod';
import { createColumnHelper } from '@tanstack/react-table';
import { CircleCheck, CircleMinus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DataTable } from '@/components/data-table';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { FormError } from '@/components/form-error';
import { StatusChip } from '@/components/status-chip';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { invalidProps } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Field, Label } from '@/components/ui/label';
import { LoadingRows } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { ColourDot, LeaveAdminNav } from './LeaveAdminNav';
import {
  LEAVE_COLOURS,
  useAdminLeaveTypes,
  useLeaveTypeMutations,
  type LeaveType,
  type UpdateLeaveTypeRequest,
} from './api';

const schema = z.object({
  name: z.string().trim().min(1, 'Add a name.').max(60, 'Use at most 60 characters.'),
  defaultDays: z
    .number({ error: 'Enter a number of days.' })
    .min(0, 'Use 0 or more days.')
    .max(365, 'Use at most 365 days.'),
  tracksBalance: z.boolean(),
  isPaid: z.boolean(),
  colour: z.string(),
});
type Values = z.infer<typeof schema>;

const NEW_TYPE: Values = {
  name: '',
  defaultDays: 0,
  tracksBalance: true,
  isPaid: true,
  colour: LEAVE_COLOURS[0].value,
};

const valuesOf = (type: LeaveType): Values => ({
  name: type.name,
  defaultDays: type.defaultDays,
  tracksBalance: type.tracksBalance,
  isPaid: type.isPaid,
  colour: type.colour,
});

const column = createColumnHelper<LeaveType>();

export function TypesPage() {
  const types = useAdminLeaveTypes();
  const { update, remove } = useLeaveTypeMutations();

  const columns = [
    column.accessor('name', {
      header: 'Name',
      cell: (info) => (
        <span className="inline-flex items-center gap-2 font-semibold">
          <ColourDot colour={info.row.original.colour} />
          {info.getValue()}
        </span>
      ),
    }),
    column.accessor('defaultDays', {
      header: 'Days a year',
      cell: (info) => <span className="tabular">{info.getValue()}</span>,
    }),
    column.accessor('tracksBalance', {
      header: 'Balance',
      cell: (info) => (info.getValue() ? 'Tracked' : 'Not tracked'),
    }),
    column.accessor('isPaid', {
      header: 'Pay',
      cell: (info) => (info.getValue() ? 'Paid' : 'Not paid'),
    }),
    column.accessor('isActive', {
      header: 'Status',
      cell: (info) =>
        info.getValue() ? (
          <StatusChip tone="success" icon={CircleCheck} label="Active" />
        ) : (
          <StatusChip tone="neutral" icon={CircleMinus} label="Inactive" />
        ),
    }),
    column.display({
      id: 'actions',
      header: 'Actions',
      cell: (info) => {
        const type = info.row.original;
        return (
          <div className="flex flex-wrap gap-2">
            <TypeDialog type={type} />
            <Button
              variant="secondary"
              size="sm"
              aria-label={`${type.isActive ? 'Deactivate' : 'Reactivate'} ${type.name}`}
              disabled={update.isPending}
              onClick={() => {
                update.mutate({ id: type.id, body: { isActive: !type.isActive } });
              }}
            >
              {type.isActive ? 'Deactivate' : 'Reactivate'}
            </Button>
            <ConfirmDialog
              trigger={
                <Button variant="ghost" size="sm" aria-label={`Delete ${type.name}`}>
                  Delete
                </Button>
              }
              title={`Delete ${type.name}?`}
              description="Its entitlements are deleted with it. A type that has requests can only be deactivated."
              confirmLabel="Delete leave type"
              tone="danger"
              onConfirm={() => remove.mutateAsync(type.id)}
            />
          </div>
        );
      },
    }),
  ];

  return (
    <>
      <LeaveAdminNav />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl">Leave types</h1>
        <TypeDialog type={null} />
      </div>
      <FormError error={update.error} />
      {types.isError ? (
        <ErrorState error={types.error} onRetry={() => types.refetch()} />
      ) : !types.data ? (
        <LoadingRows label="Loading leave types" />
      ) : (
        <DataTable
          caption="Leave types"
          columns={columns}
          data={types.data}
          empty={<EmptyState title="No leave types yet. Add the first one." />}
        />
      )}
    </>
  );
}

/** Creates a leave type, or edits one: name, yearly days, balance, pay and colour. */
function TypeDialog({ type }: { type: LeaveType | null }) {
  const [open, setOpen] = useState(false);
  const { create, update } = useLeaveTypeMutations();
  const mutation = type ? update : create;
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: type ? valuesOf(type) : NEW_TYPE,
  });
  const errors = form.formState.errors;
  const id = type ? `type-${type.id}` : 'type-new';
  const swatches =
    type && !LEAVE_COLOURS.some((c) => c.value === type.colour)
      ? [...LEAVE_COLOURS, { name: 'Current colour', value: type.colour }]
      : LEAVE_COLOURS;

  const submit = form.handleSubmit((values) => {
    if (mutation.isPending) return;
    const done = () => {
      toast(type ? 'Changes saved.' : `${values.name} added.`);
      setOpen(false);
    };
    if (!type) {
      create.mutate(values, { onSuccess: done });
      return;
    }
    const before = valuesOf(type);
    const body: UpdateLeaveTypeRequest = {};
    if (values.name !== before.name) body.name = values.name;
    if (values.defaultDays !== before.defaultDays) body.defaultDays = values.defaultDays;
    if (values.tracksBalance !== before.tracksBalance) body.tracksBalance = values.tracksBalance;
    if (values.isPaid !== before.isPaid) body.isPaid = values.isPaid;
    if (values.colour !== before.colour) body.colour = values.colour;
    if (Object.keys(body).length === 0) {
      setOpen(false);
      return;
    }
    update.mutate({ id: type.id, body }, { onSuccess: done });
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        form.reset(type ? valuesOf(type) : NEW_TYPE);
        mutation.reset();
      }}
    >
      <DialogTrigger asChild>
        {type ? (
          <Button variant="secondary" size="sm" aria-label={`Edit ${type.name}`}>
            Edit
          </Button>
        ) : (
          <Button>New leave type</Button>
        )}
      </DialogTrigger>
      <DialogContent title={type ? `Edit ${type.name}` : 'New leave type'}>
        <form noValidate className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
          <FormError error={mutation.error} />
          <Field id={`${id}-name`} label="Name" error={errors.name?.message}>
            <Input
              id={`${id}-name`}
              {...invalidProps(`${id}-name`, errors.name)}
              {...form.register('name')}
            />
          </Field>
          <Field
            id={`${id}-days`}
            label="Days a year"
            hint="What each person gets unless you set their own entitlement."
            error={errors.defaultDays?.message}
          >
            <Input
              id={`${id}-days`}
              type="number"
              min={0}
              max={365}
              step={0.5}
              {...invalidProps(`${id}-days`, errors.defaultDays)}
              {...form.register('defaultDays', { valueAsNumber: true })}
            />
          </Field>
          <div className="flex items-center gap-2">
            <Checkbox id={`${id}-tracks`} {...form.register('tracksBalance')} />
            <Label htmlFor={`${id}-tracks`}>Count requests against a yearly balance</Label>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id={`${id}-paid`} {...form.register('isPaid')} />
            <Label htmlFor={`${id}-paid`}>Paid leave</Label>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 font-semibold">Colour</legend>
            <div className="flex flex-wrap gap-3">
              {swatches.map((swatch) => (
                <label
                  key={swatch.value}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-control border border-line px-2 py-1 has-[:checked]:border-primary has-[:checked]:bg-primary-soft"
                >
                  <input
                    type="radio"
                    value={swatch.value}
                    className="accent-primary"
                    {...form.register('colour')}
                  />
                  <ColourDot colour={swatch.value} />
                  {swatch.name}
                </label>
              ))}
            </div>
          </fieldset>
          <Button type="submit" className="self-start" disabled={mutation.isPending}>
            {type ? 'Save changes' : 'Create leave type'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
