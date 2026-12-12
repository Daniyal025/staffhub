import { zodResolver } from '@hookform/resolvers/zod';
import { TriangleAlert } from 'lucide-react';
import { useRef } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { isApiError } from '@/api/errors';
import { useWorkspace } from '@/app/session';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { invalidProps } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { clock } from '@/lib/clock';
import { ISO_DATE, useBalances, useLeaveTypes, useRequestLeave, useWorkingDays } from './api';
import { daysLabel, workingDaysLabel } from './dates';

const schema = z
  .object({
    leaveTypeId: z.string().min(1, 'Choose a leave type.'),
    startDate: z.string().regex(ISO_DATE, 'Choose the first day.'),
    endDate: z.string().regex(ISO_DATE, 'Choose the last day.'),
    halfDay: z.boolean(),
    reason: z.string().max(500, 'Use at most 500 characters.'),
  })
  .refine((v) => v.endDate >= v.startDate, {
    path: ['endDate'],
    error: 'The last day is before the first day.',
  });
type Values = z.infer<typeof schema>;

export function RequestLeavePage() {
  const { slug } = useWorkspace();
  const navigate = useNavigate();
  const types = useLeaveTypes();
  const requestLeave = useRequestLeave();
  const sending = useRef(false);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { leaveTypeId: '', startDate: '', endDate: '', halfDay: false, reason: '' },
  });
  const [leaveTypeId, startDate, endDate, halfDayChecked] = useWatch({
    control: form.control,
    name: ['leaveTypeId', 'startDate', 'endDate', 'halfDay'],
  });
  const sameDay = ISO_DATE.test(startDate) && startDate === endDate;
  const halfDay = sameDay && halfDayChecked;
  const year = ISO_DATE.test(startDate) ? Number(startDate.slice(0, 4)) : clock.now().getFullYear();
  const balances = useBalances(year);
  const workingDays = useWorkingDays(startDate, endDate, halfDay);
  const chosen = balances.data?.find((b) => b.leaveType.id === leaveTypeId);
  const available = chosen?.available ?? null;
  const errors = form.formState.errors;

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link to={`/w/${slug}/leave`} className="text-sm font-semibold text-primary underline">
          Back to Leave
        </Link>
        <h1 id="request-leave" className="text-3xl">
          Request leave
        </h1>
      </div>
      <form
        aria-labelledby="request-leave"
        noValidate
        className="flex flex-col gap-5 rounded-panel border border-line bg-surface p-panel"
        onSubmit={(event) =>
          void form.handleSubmit((values) => {
            if (sending.current) return;
            sending.current = true;
            requestLeave.mutate(
              { ...values, halfDay: values.startDate === values.endDate && values.halfDay },
              {
                onSuccess: (request) => {
                  void navigate(`/w/${slug}/leave/requests/${request.id}`);
                },
                onSettled: () => {
                  sending.current = false;
                },
              },
            );
          })(event)
        }
      >
        <FormError error={requestLeave.error} />
        <Field id="leave-type" label="Leave type" error={errors.leaveTypeId?.message}>
          <Select
            id="leave-type"
            {...invalidProps('leave-type', errors.leaveTypeId)}
            {...form.register('leaveTypeId')}
          >
            <option value="">Choose a type</option>
            {types.data?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>
        {chosen && available !== null ? (
          <p className="text-ink-muted">
            You have {daysLabel(available)} of {chosen.leaveType.name} left.
          </p>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="leave-start" label="First day" error={errors.startDate?.message}>
            <Input
              id="leave-start"
              type="date"
              {...invalidProps('leave-start', errors.startDate)}
              {...form.register('startDate')}
            />
          </Field>
          <Field id="leave-end" label="Last day" error={errors.endDate?.message}>
            <Input
              id="leave-end"
              type="date"
              min={startDate || undefined}
              {...invalidProps('leave-end', errors.endDate)}
              {...form.register('endDate')}
            />
          </Field>
        </div>
        {sameDay ? (
          <label className="flex items-center gap-2 self-start">
            <Checkbox {...form.register('halfDay')} />
            Half day
          </label>
        ) : null}
        <div role="status" className="flex flex-col gap-1">
          {workingDays.data !== undefined ? (
            <p className="tabular font-semibold">{workingDaysLabel(workingDays.data)}</p>
          ) : null}
          {workingDays.isError &&
          isApiError(workingDays.error) &&
          workingDays.error.status === 422 ? (
            <p className="text-warning">
              {workingDays.error.detail ?? 'There are no working days in these dates.'}
            </p>
          ) : null}
          {workingDays.data !== undefined && available !== null && workingDays.data > available ? (
            <p className="flex items-start gap-2 text-warning">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              {`This is more than the ${daysLabel(available)} you have left, so it can't be approved.`}
            </p>
          ) : null}
        </div>
        <Field id="leave-reason" label="Reason (optional)" error={errors.reason?.message}>
          <Textarea
            id="leave-reason"
            rows={3}
            {...invalidProps('leave-reason', errors.reason)}
            {...form.register('reason')}
          />
        </Field>
        <Button type="submit" className="self-start" disabled={requestLeave.isPending}>
          Request leave
        </Button>
      </form>
    </div>
  );
}
