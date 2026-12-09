import { CircleCheck, Circle } from 'lucide-react';
import { Link, Navigate } from 'react-router';
import { useUser, useWorkspace } from '@/app/session';
import { Button, buttonVariants } from '@/components/ui/button';
import { useDepartments } from '@/features/departments/api';
import { useTicketCategories } from '@/features/helpdesk/api';
import { useHolidays, useLeaveTypes } from '@/features/leave/api';
import { clock } from '@/lib/clock';
import { usePeopleCount } from './api';
import { markReviewed, setChecklistDismissed, useChecklist, type ReviewItem } from './checklist';
import { InviteForm } from './InviteForm';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function Step({
  title,
  done,
  children,
}: {
  title: string;
  done: boolean;
  children: React.ReactNode;
}) {
  const Icon = done ? CircleCheck : Circle;
  return (
    <li className="flex gap-4 rounded-panel border border-line bg-surface p-panel">
      <Icon
        role="img"
        aria-label={done ? 'Done' : 'Not done'}
        className={done ? 'size-6 shrink-0 text-success' : 'size-6 shrink-0 text-ink-muted'}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <h2 className="text-lg">{title}</h2>
        {children}
      </div>
    </li>
  );
}

function Review({
  orgId,
  item,
  done,
  summary,
  link,
  linkLabel,
}: {
  orgId: string;
  item: ReviewItem;
  done: boolean;
  summary: string | null;
  link: string;
  linkLabel: string;
}) {
  return (
    <>
      <p className="text-ink-muted">{summary ?? 'Loading…'}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Link to={link} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
          {linkLabel}
        </Link>
        {done ? null : (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              markReviewed(orgId, item);
            }}
          >
            Looks right
          </Button>
        )}
      </div>
    </>
  );
}

/** The owner's and admins' first steps in a new workspace; employees go home. */
export function GetStartedPage() {
  const organization = useWorkspace();
  const user = useUser();
  if (user.role === 'employee') return <Navigate to={`/w/${organization.slug}/home`} replace />;
  return <Checklist />;
}

function Checklist() {
  const organization = useWorkspace();
  const checklist = useChecklist(organization.id);
  const people = usePeopleCount();
  const departments = useDepartments();
  const leaveTypes = useLeaveTypes();
  const holidays = useHolidays(clock.now().getFullYear());
  const categories = useTicketCategories();

  const base = `/w/${organization.slug}`;
  const reviewed = (item: ReviewItem) => checklist.reviewed.includes(item);
  const invited = (people.data ?? 0) > 1;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl">Get started</h1>
        <p className="text-ink-muted">
          {organization.name} was set up from a template. Invite someone and check that the template
          fits how you work.
        </p>
      </div>
      <ul className="flex flex-col gap-4">
        <Step title="Invite your first colleague" done={invited}>
          <p className="text-ink-muted">They'll get an email with a link to choose a password.</p>
          <InviteForm />
        </Step>
        <Step title="Check your departments" done={reviewed('departments')}>
          <Review
            orgId={organization.id}
            item="departments"
            done={reviewed('departments')}
            summary={
              departments.data ? plural(departments.data.length, 'department', 'departments') : null
            }
            link={`${base}/departments`}
            linkLabel="See departments"
          />
        </Step>
        <Step title="Check leave types and public holidays" done={reviewed('leave')}>
          <Review
            orgId={organization.id}
            item="leave"
            done={reviewed('leave')}
            summary={
              leaveTypes.data && holidays.data
                ? `${plural(leaveTypes.data.length, 'leave type', 'leave types')} and ${plural(holidays.data.length, 'public holiday', 'public holidays')} this year`
                : null
            }
            link={`${base}/leave/calendar`}
            linkLabel="See the leave calendar"
          />
        </Step>
        <Step title="Check helpdesk categories" done={reviewed('helpdesk')}>
          <Review
            orgId={organization.id}
            item="helpdesk"
            done={reviewed('helpdesk')}
            summary={
              categories.data ? plural(categories.data.length, 'category', 'categories') : null
            }
            link={`${base}/helpdesk/new`}
            linkLabel="See them on a new ticket"
          />
        </Step>
      </ul>
      {checklist.dismissed ? (
        <p className="flex flex-wrap items-center gap-2 text-ink-muted">
          This checklist is hidden from the sidebar.
          <Button
            variant="link"
            size="sm"
            onClick={() => {
              setChecklistDismissed(organization.id, false);
            }}
          >
            Show it in the sidebar
          </Button>
        </p>
      ) : (
        <Button
          variant="ghost"
          className="self-start"
          onClick={() => {
            setChecklistDismissed(organization.id, true);
          }}
        >
          Hide this checklist
        </Button>
      )}
    </div>
  );
}
