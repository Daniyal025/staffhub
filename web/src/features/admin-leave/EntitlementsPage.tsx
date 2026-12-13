import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { ErrorState } from '@/components/error-state';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { LoadingRows } from '@/components/ui/skeleton';
import { useManagerOptions } from '@/features/admin-users/api';
import type { components } from '@/api/schema';
import { useYearParam } from './HolidaysPage';
import { ColourDot, LeaveAdminNav } from './LeaveAdminNav';
import {
  useAdminLeaveTypes,
  useEntitlementMutations,
  usePersonBalances,
  usePersonEntitlements,
  type LeaveEntitlement,
} from './api';

type Balance = components['schemas']['LeaveBalance'];

/** One person's balances for a year, with their own entitlement per leave type. */
export function EntitlementsPage() {
  const [params, setParams] = useSearchParams();
  const userId = params.get('userId') ?? '';
  const { year, years, setYear } = useYearParam();
  const people = useManagerOptions();
  const person = people.data?.find((p) => p.id === userId);

  return (
    <>
      <LeaveAdminNav />
      <h1 className="text-3xl">Entitlements</h1>
      <p className="max-w-prose text-ink-muted">
        Each leave type gives everyone its days a year. Set a different number for one person and
        year here.
      </p>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,20rem)_10rem]">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="entitlements-person">Person</Label>
          <Select
            id="entitlements-person"
            value={userId}
            onChange={(event) => {
              setParams(
                (current) => {
                  const next = new URLSearchParams(current);
                  if (event.target.value) next.set('userId', event.target.value);
                  else next.delete('userId');
                  return next;
                },
                { replace: true },
              );
            }}
          >
            <option value="">Choose a person</option>
            {people.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="entitlements-year">Year</Label>
          <Select
            id="entitlements-year"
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
      {userId ? (
        <PersonBalances userId={userId} name={person?.fullName ?? 'this person'} year={year} />
      ) : (
        <p className="text-ink-muted">Choose a person to see their balances.</p>
      )}
    </>
  );
}

function PersonBalances({ userId, name, year }: { userId: string; name: string; year: number }) {
  const balances = usePersonBalances(userId, year);
  const entitlements = usePersonEntitlements(userId, year);
  const types = useAdminLeaveTypes();
  const { set, remove } = useEntitlementMutations();
  const failed = balances.error ?? entitlements.error;

  if (failed) {
    return (
      <ErrorState
        error={failed}
        onRetry={() => Promise.all([balances.refetch(), entitlements.refetch()])}
      />
    );
  }
  if (!balances.data || !entitlements.data) return <LoadingRows label="Loading balances" />;
  const overrideFor = (typeId: string) => entitlements.data.find((e) => e.leaveType.id === typeId);

  return (
    <div className="flex flex-col gap-3">
      <FormError error={set.error ?? remove.error} />
      <div className="overflow-x-auto rounded-panel border border-line bg-surface">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{`Balances for ${name} in ${String(year)}`}</caption>
          <thead className="border-b border-line text-ink-muted">
            <tr>
              {['Type', 'Entitled', 'Approved', 'Pending', 'Available', 'Days this year'].map(
                (heading) => (
                  <th key={heading} scope="col" className="px-4 py-3 font-semibold">
                    {heading}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {balances.data.map((balance) => (
              <BalanceRow
                key={balance.leaveType.id}
                balance={balance}
                override={overrideFor(balance.leaveType.id)}
                defaultDays={types.data?.find((t) => t.id === balance.leaveType.id)?.defaultDays}
                busy={set.isPending || remove.isPending}
                onSet={(days) => {
                  set.mutate({ userId, leaveTypeId: balance.leaveType.id, year, days });
                }}
                onReset={(entitlement) => {
                  remove.mutate(entitlement.id);
                }}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function BalanceRow({
  balance,
  override,
  defaultDays,
  busy,
  onSet,
  onReset,
}: {
  balance: Balance;
  override: LeaveEntitlement | undefined;
  defaultDays: number | undefined;
  busy: boolean;
  onSet: (days: number) => void;
  onReset: (entitlement: LeaveEntitlement) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const { leaveType, year } = balance;
  // A saved or removed entitlement comes back as a new balance: show it in the box.
  useEffect(() => {
    if (input.current) input.current.value = String(balance.entitled);
  }, [balance.entitled]);
  const id = `days-${leaveType.id}`;
  return (
    <tr className="border-b border-line last:border-0">
      <th scope="row" className="px-4 py-3 font-semibold">
        <span className="inline-flex items-center gap-2">
          <ColourDot colour={leaveType.colour} />
          {leaveType.name}
        </span>
      </th>
      <td className="tabular px-4 py-3">{balance.entitled}</td>
      <td className="tabular px-4 py-3">{balance.approved}</td>
      <td className="tabular px-4 py-3">{balance.pending}</td>
      <td className="tabular px-4 py-3">{balance.available ?? 'Not tracked'}</td>
      <td className="px-4 py-3">
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const days = Number(input.current?.value);
            if (Number.isFinite(days) && days >= 0 && days <= 365) onSet(days);
          }}
        >
          <label htmlFor={id} className="sr-only">
            {`Days of ${leaveType.name} leave in ${String(year)}`}
          </label>
          <Input
            ref={input}
            id={id}
            type="number"
            min={0}
            max={365}
            step={0.5}
            defaultValue={balance.entitled}
            className="w-24"
          />
          <Button
            type="submit"
            variant="secondary"
            size="sm"
            disabled={busy}
            aria-label={`Set ${leaveType.name}`}
          >
            Set
          </Button>
          {override ? (
            <>
              <span className="text-sm text-ink-muted">Set for this person</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                aria-label={`Use the default for ${leaveType.name}`}
                onClick={() => {
                  onReset(override);
                }}
              >
                Use the default
              </Button>
            </>
          ) : defaultDays !== undefined ? (
            <span className="text-sm text-ink-muted">{`The type's default of ${String(defaultDays)}`}</span>
          ) : null}
        </form>
      </td>
    </tr>
  );
}
