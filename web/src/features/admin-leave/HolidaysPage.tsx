import { zodResolver } from '@hookform/resolvers/zod';
import { createColumnHelper } from '@tanstack/react-table';
import { format, parseISO } from 'date-fns';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router';
import { z } from 'zod';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DataTable } from '@/components/data-table';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { invalidProps } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Field, Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { LoadingRows } from '@/components/ui/skeleton';
import { LeaveAdminNav } from './LeaveAdminNav';
import { useAdminHolidays, useHolidayMutations, type PublicHoliday } from './api';

const schema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date.'),
  name: z.string().trim().min(1, 'Add a name.').max(100, 'Use at most 100 characters.'),
});
type Values = z.infer<typeof schema>;

/** The year in ?year=, or this year; and the years worth offering around it. */
export function useYearParam() {
  const [params, setParams] = useSearchParams();
  const thisYear = new Date().getFullYear();
  const asked = Number(params.get('year'));
  const year = Number.isInteger(asked) && asked >= 2000 && asked <= 2100 ? asked : thisYear;
  const years = [...new Set([thisYear - 1, thisYear, thisYear + 1, thisYear + 2, year])].sort();
  const setYear = (next: number) => {
    setParams(
      (current) => {
        const copy = new URLSearchParams(current);
        copy.set('year', String(next));
        return copy;
      },
      { replace: true },
    );
  };
  return { year, years, setYear };
}

const column = createColumnHelper<PublicHoliday>();

export function HolidaysPage() {
  const { year, years, setYear } = useYearParam();
  const holidays = useAdminHolidays(year);
  const { create, remove } = useHolidayMutations();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { date: '', name: '' },
  });
  const errors = form.formState.errors;

  const columns = [
    column.accessor('date', {
      header: 'Date',
      cell: (info) => format(parseISO(info.getValue()), 'EEE d MMM yyyy'),
    }),
    column.accessor('name', { header: 'Name' }),
    column.display({
      id: 'actions',
      header: 'Actions',
      cell: (info) => {
        const holiday = info.row.original;
        return (
          <div className="flex flex-wrap gap-2">
            <EditHoliday holiday={holiday} />
            <ConfirmDialog
              trigger={
                <Button variant="ghost" size="sm" aria-label={`Delete ${holiday.name}`}>
                  Delete
                </Button>
              }
              title={`Delete ${holiday.name}?`}
              description="Leave already booked keeps the working days it was counted with."
              confirmLabel="Delete holiday"
              tone="danger"
              onConfirm={() => remove.mutateAsync(holiday.id)}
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
        <h1 className="text-3xl">Public holidays</h1>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="holidays-year">Year</Label>
          <Select
            id="holidays-year"
            value={String(year)}
            onChange={(event) => {
              setYear(Number(event.target.value));
            }}
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <p className="max-w-prose text-ink-muted">
        Public holidays are not counted as working days when people request leave.
      </p>
      <form
        aria-label="Add a holiday"
        noValidate
        className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-panel"
        onSubmit={(event) =>
          void form.handleSubmit((values) => {
            if (create.isPending) return;
            create.mutate(values, {
              onSuccess: () => {
                form.reset();
              },
            });
          })(event)
        }
      >
        <FormError error={create.error} />
        <div className="grid gap-3 sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:items-end">
          <Field id="holiday-date" label="Date" error={errors.date?.message}>
            <Input
              id="holiday-date"
              type="date"
              {...invalidProps('holiday-date', errors.date)}
              {...form.register('date')}
            />
          </Field>
          <Field id="holiday-name" label="Name" error={errors.name?.message}>
            <Input
              id="holiday-name"
              {...invalidProps('holiday-name', errors.name)}
              {...form.register('name')}
            />
          </Field>
          <Button type="submit" variant="secondary" disabled={create.isPending}>
            Add holiday
          </Button>
        </div>
      </form>
      <FormError error={remove.error} />
      {holidays.isError ? (
        <ErrorState error={holidays.error} onRetry={() => holidays.refetch()} />
      ) : !holidays.data ? (
        <LoadingRows label="Loading public holidays" />
      ) : (
        <DataTable
          caption={`Public holidays in ${String(year)}`}
          columns={columns}
          data={[...holidays.data].sort((a, b) => a.date.localeCompare(b.date))}
          empty={<EmptyState title={`No public holidays in ${String(year)} yet.`} />}
        />
      )}
    </>
  );
}

function EditHoliday({ holiday }: { holiday: PublicHoliday }) {
  const [open, setOpen] = useState(false);
  const { update } = useHolidayMutations();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { date: holiday.date, name: holiday.name },
  });
  const errors = form.formState.errors;
  const id = `holiday-${holiday.id}`;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        form.reset({ date: holiday.date, name: holiday.name });
        update.reset();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm" aria-label={`Edit ${holiday.name}`}>
          Edit
        </Button>
      </DialogTrigger>
      <DialogContent title={`Edit ${holiday.name}`}>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) =>
            void form.handleSubmit((values) => {
              if (update.isPending) return;
              const body: { date?: string; name?: string } = {};
              if (values.date !== holiday.date) body.date = values.date;
              if (values.name !== holiday.name) body.name = values.name;
              if (Object.keys(body).length === 0) {
                setOpen(false);
                return;
              }
              update.mutate(
                { id: holiday.id, body },
                {
                  onSuccess: () => {
                    setOpen(false);
                  },
                },
              );
            })(event)
          }
        >
          <FormError error={update.error} />
          <Field id={`${id}-date`} label="Date" error={errors.date?.message}>
            <Input
              id={`${id}-date`}
              type="date"
              {...invalidProps(`${id}-date`, errors.date)}
              {...form.register('date')}
            />
          </Field>
          <Field id={`${id}-name`} label="Name" error={errors.name?.message}>
            <Input
              id={`${id}-name`}
              {...invalidProps(`${id}-name`, errors.name)}
              {...form.register('name')}
            />
          </Field>
          <Button type="submit" className="self-start" disabled={update.isPending}>
            Save changes
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
