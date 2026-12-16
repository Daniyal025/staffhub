import { format, parseISO } from 'date-fns';
import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useWorkspace } from '@/app/session';
import { ErrorState } from '@/components/error-state';
import { fileSize } from '@/components/file-upload';
import { Meter } from '@/components/meter';
import { LoadingRows } from '@/components/ui/skeleton';
import { useAdminDashboard } from './api';

function Count({ to, value, label }: { to: string; value: number; label: string }) {
  return (
    <Link
      to={to}
      className="flex flex-col rounded-control px-3 py-2 hover:bg-ink/5 focus-visible:bg-ink/5"
    >
      <span className="tabular text-2xl font-semibold text-ink">{value}</span>{' '}
      <span className="text-sm text-ink-muted">{label}</span>
    </Link>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-panel"
    >
      <h2 id={id} className="text-lg">
        {title}
      </h2>
      {children}
    </section>
  );
}

interface Datum {
  label: string;
  value: number;
}

/**
 * One series as bars, with the same numbers in a table for screen readers. The chart itself is
 * hidden from assistive technology so the numbers are read once.
 */
function BarFigure({
  title,
  unit,
  data,
  horizontal = false,
}: {
  title: string;
  unit: string;
  data: Datum[];
  horizontal?: boolean;
}) {
  const id = useId();
  const height = horizontal ? Math.max(160, data.length * 32 + 24) : 220;
  const tick = { fill: 'var(--color-ink-muted)', fontSize: 12 };
  return (
    <figure aria-labelledby={id} className="flex flex-col gap-3">
      <figcaption id={id} className="text-lg font-semibold">
        {title}
      </figcaption>
      <div aria-hidden="true" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            layout={horizontal ? 'vertical' : 'horizontal'}
            margin={{ top: 4, right: 16, bottom: 4, left: 4 }}
            barCategoryGap={horizontal ? 8 : 12}
          >
            <CartesianGrid
              stroke="var(--color-line)"
              strokeDasharray="0"
              horizontal={!horizontal}
              vertical={horizontal}
            />
            {horizontal ? (
              <>
                <XAxis
                  type="number"
                  allowDecimals={false}
                  tick={tick}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={128}
                  tick={tick}
                  axisLine={false}
                  tickLine={false}
                />
              </>
            ) : (
              <>
                <XAxis dataKey="label" tick={tick} axisLine={false} tickLine={false} />
                <YAxis
                  allowDecimals={false}
                  width={32}
                  tick={tick}
                  axisLine={false}
                  tickLine={false}
                />
              </>
            )}
            <Tooltip
              cursor={{ fill: 'var(--color-ink)', fillOpacity: 0.05 }}
              formatter={(value) => [`${String(value)} ${unit}`, '']}
              separator=""
              contentStyle={{
                background: 'var(--color-surface)',
                border: '1px solid var(--color-line)',
                borderRadius: 8,
                color: 'var(--color-ink)',
              }}
            />
            <Bar
              dataKey="value"
              fill="var(--color-primary)"
              radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]}
              maxBarSize={28}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">{horizontal ? 'Department' : 'Month'}</th>
            <th scope="col">{unit.charAt(0).toUpperCase() + unit.slice(1)}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.label}>
              <th scope="row">{d.label}</th>
              <td>{d.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** The admin overview: what needs attention, who is here, and what is used. */
export function AdminDashboardPage() {
  const { slug } = useWorkspace();
  const dashboard = useAdminDashboard();
  const queue = `/w/${slug}/admin/helpdesk`;

  if (dashboard.isError) {
    return (
      <>
        <h1 className="text-3xl">Admin overview</h1>
        <ErrorState error={dashboard.error} onRetry={() => dashboard.refetch()} />
      </>
    );
  }
  const d = dashboard.data;
  return (
    <>
      <h1 className="text-3xl">Admin overview</h1>
      {!d ? (
        <LoadingRows label="Loading the overview" />
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <Panel title="Needs attention">
              <div className="flex flex-col">
                <Count
                  to={`/w/${slug}/admin/leave?status=pending`}
                  value={d.pendingLeave}
                  label={d.pendingLeave === 1 ? 'pending leave request' : 'pending leave requests'}
                />
                <Count
                  to={`${queue}?overdue=true`}
                  value={d.overdueTickets}
                  label={d.overdueTickets === 1 ? 'overdue ticket' : 'overdue tickets'}
                />
                <Count
                  to={`${queue}?unassigned=true`}
                  value={d.unassignedTickets}
                  label={d.unassignedTickets === 1 ? 'unassigned ticket' : 'unassigned tickets'}
                />
              </div>
            </Panel>
            <Panel title="Tickets">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <h3 className="text-sm font-semibold text-ink-muted">By status</h3>
                  <div className="grid grid-cols-2">
                    <Count
                      to={`${queue}?status=open`}
                      value={d.ticketsByStatus.open}
                      label="open"
                    />
                    <Count
                      to={`${queue}?status=in_progress`}
                      value={d.ticketsByStatus.inProgress}
                      label="in progress"
                    />
                    <Count
                      to={`${queue}?status=resolved`}
                      value={d.ticketsByStatus.resolved}
                      label="resolved"
                    />
                    <Count
                      to={`${queue}?status=closed`}
                      value={d.ticketsByStatus.closed}
                      label="closed"
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <h3 className="text-sm font-semibold text-ink-muted">
                    Open and in progress, by priority
                  </h3>
                  <div className="grid grid-cols-2">
                    {(['urgent', 'high', 'medium', 'low'] as const).map((p) => (
                      <Count
                        key={p}
                        to={`${queue}?priority=${p}`}
                        value={d.openTicketsByPriority[p]}
                        label={p}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </Panel>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-panel border border-line bg-surface p-panel">
              <BarFigure
                title="Headcount by department"
                unit="people"
                horizontal
                data={d.headcountByDepartment.map((h) => ({
                  label: h.department?.name ?? 'No department',
                  value: h.count,
                }))}
              />
            </section>
            <section className="rounded-panel border border-line bg-surface p-panel">
              <BarFigure
                title="Approved leave days by month"
                unit="working days"
                data={d.leaveTrend.map((m) => ({
                  label: format(parseISO(`${m.month}-01`), 'MMM yyyy'),
                  value: m.workingDays,
                }))}
              />
            </section>
          </div>
          <Panel title="Usage">
            <div className="grid gap-6 sm:grid-cols-2">
              <Meter
                label="Storage"
                value={d.storage.usedBytes}
                max={d.storage.quotaBytes}
                text={`${fileSize(d.storage.usedBytes)} of ${fileSize(d.storage.quotaBytes)}`}
              />
              <Meter
                label="People"
                value={d.users.active}
                max={d.users.max}
                text={`${String(d.users.active)} of ${String(d.users.max)} people`}
              />
            </div>
          </Panel>
        </>
      )}
    </>
  );
}
