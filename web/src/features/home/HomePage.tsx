import { format, parseISO } from 'date-fns';
import { Pin } from 'lucide-react';
import { Link } from 'react-router';
import { useUser, useWorkspace } from '@/app/session';
import { ErrorState } from '@/components/error-state';
import { LoadingRows } from '@/components/ui/skeleton';
import { clock } from '@/lib/clock';
import { useDashboard } from './api';
import { NeedsYou } from './NeedsYou';

function greeting(now: Date): string {
  const hour = now.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function Panel({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-panel border border-line bg-surface p-panel">
      <h2 id={id} className="mb-4 text-lg">
        {title}
      </h2>
      {children}
    </section>
  );
}

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

export function HomePage() {
  const user = useUser();
  const { slug } = useWorkspace();
  const dashboard = useDashboard();
  const firstName = user.fullName.split(' ')[0] ?? user.fullName;
  const base = `/w/${slug}`;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl">
        {greeting(clock.now())}, {firstName}
      </h1>
      {dashboard.isError ? (
        <ErrorState error={dashboard.error} onRetry={() => void dashboard.refetch()} />
      ) : !dashboard.data ? (
        <LoadingRows label="Loading your home page" />
      ) : (
        <>
          <NeedsYou pendingApprovals={dashboard.data.pendingApprovals} />
          <div className="grid gap-6 md:grid-cols-2">
            <Panel id="home-leave" title="Your leave">
              {dashboard.data.leaveBalances.length === 0 ? (
                <p className="text-ink-muted">No leave types are set up yet.</p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {dashboard.data.leaveBalances.map((b) => (
                    <li key={b.leaveType.id} className="flex items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="size-3 shrink-0 rounded-full"
                        style={{ backgroundColor: b.leaveType.colour }}
                      />
                      <span className="flex-1 font-semibold">{b.leaveType.name}</span>
                      <span className="tabular text-ink-muted">
                        {b.leaveType.tracksBalance
                          ? `${b.available} of ${days(b.entitled)} left`
                          : `${days(b.approved)} taken`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <Link
                to={`${base}/leave/new`}
                className="mt-4 inline-block font-semibold text-primary underline"
              >
                Request leave
              </Link>
            </Panel>
            <Panel id="home-tickets" title="Your tickets">
              <dl className="grid grid-cols-3 gap-3">
                {(
                  [
                    ['Open', dashboard.data.tickets.open],
                    ['In progress', dashboard.data.tickets.inProgress],
                    ['Resolved', dashboard.data.tickets.resolved],
                  ] as const
                ).map(([label, count]) => (
                  <div key={label} className="flex flex-col-reverse">
                    <dt className="text-sm text-ink-muted">{label}</dt>
                    <dd className="tabular text-2xl font-semibold">{count}</dd>
                  </div>
                ))}
              </dl>
              {dashboard.data.tickets.overdue > 0 ? (
                <p className="mt-3 text-sm text-warning">
                  {dashboard.data.tickets.overdue === 1
                    ? '1 past its due time'
                    : `${dashboard.data.tickets.overdue} past their due time`}
                </p>
              ) : null}
              <Link
                to={`${base}/helpdesk`}
                className="mt-4 inline-block font-semibold text-primary underline"
              >
                Go to Helpdesk
              </Link>
            </Panel>
            <Panel id="home-pinned" title="Pinned">
              {dashboard.data.pinnedPosts.length === 0 ? (
                <p className="text-ink-muted">Nothing is pinned right now.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {dashboard.data.pinnedPosts.map((p) => (
                    <li key={p.id}>
                      <Link
                        to={`${base}/posts/${p.id}`}
                        className="flex items-start gap-2 hover:underline"
                      >
                        <Pin aria-hidden="true" className="mt-1 size-4 shrink-0 text-primary" />
                        <span className="flex flex-col">
                          <span className="font-semibold">{p.title}</span>
                          <span className="text-sm text-ink-muted">
                            {format(new Date(p.publishedAt), 'd MMM yyyy')}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel id="home-holidays" title="Coming up">
              {dashboard.data.upcomingHolidays.length === 0 ? (
                <p className="text-ink-muted">No public holidays in the next few months.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {dashboard.data.upcomingHolidays.map((h) => (
                    <li key={h.id} className="flex items-baseline justify-between gap-3">
                      <span className="font-semibold">{h.name}</span>
                      <span className="tabular text-ink-muted">
                        {format(parseISO(h.date), 'EEE d MMM')}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
