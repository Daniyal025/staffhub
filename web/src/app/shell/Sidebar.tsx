import {
  ChartColumn,
  FolderCog,
  Headset,
  ScrollText,
  Settings,
  UserCog,
  Megaphone,
  CalendarCog,
  Network,
  Building2,
  CalendarDays,
  FileText,
  House,
  LifeBuoy,
  ListChecks,
  Newspaper,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { NavLink } from 'react-router';
import { useUser, useWorkspace } from '@/app/session';
import { initials } from '@/components/ui/avatar';
import { useChecklist } from '@/features/get-started/checklist';
import { useDashboard } from '@/features/home/api';
import { cn } from '@/lib/cn';

const ITEMS: { to: string; label: string; icon: LucideIcon }[] = [
  { to: 'home', label: 'Home', icon: House },
  { to: 'posts', label: 'News', icon: Newspaper },
  { to: 'directory', label: 'Directory', icon: Users },
  { to: 'departments', label: 'Departments', icon: Building2 },
  { to: 'leave', label: 'Leave', icon: CalendarDays },
  { to: 'helpdesk', label: 'Helpdesk', icon: LifeBuoy },
  { to: 'documents', label: 'Documents', icon: FileText },
];

const ADMIN_ITEMS: { to: string; label: string; icon: LucideIcon; end?: boolean }[] = [
  { to: 'admin', label: 'Overview', icon: ChartColumn, end: true },
  { to: 'admin/users', label: 'Users', icon: UserCog },
  { to: 'admin/departments', label: 'Departments', icon: Network },
  { to: 'admin/posts', label: 'Posts', icon: Megaphone },
  { to: 'admin/leave', label: 'Leave', icon: CalendarCog },
  { to: 'admin/helpdesk', label: 'Helpdesk', icon: Headset },
  { to: 'admin/documents', label: 'Documents', icon: FolderCog },
  { to: 'admin/audit-log', label: 'Audit log', icon: ScrollText },
  { to: 'admin/settings', label: 'Settings', icon: Settings },
];

const linkClasses = ({ isActive }: { isActive: boolean }) =>
  cn(
    'flex items-center gap-3 rounded-control px-3 py-2 font-semibold text-ink-muted hover:bg-ink/5 hover:text-ink',
    isActive && 'bg-primary-soft text-primary hover:bg-primary-soft hover:text-primary',
  );

/** The workspace's main navigation, used in the sidebar and in the narrow-screen menu. */
export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const organization = useWorkspace();
  const user = useUser();
  const dashboard = useDashboard();
  const checklist = useChecklist(organization.id);
  const base = `/w/${organization.slug}`;
  const isAdmin = user.role !== 'employee';
  const pending = dashboard.data?.pendingApprovals ?? 0;
  const showApprovals = pending > 0 || isAdmin;
  const showGetStarted = isAdmin && !checklist.dismissed;

  return (
    <div className="flex h-full flex-col gap-6 px-3 py-5">
      <div className="flex items-center gap-3 px-3">
        {organization.logoUrl ? (
          <img
            src={organization.logoUrl}
            alt=""
            className="size-10 shrink-0 rounded-control object-contain"
          />
        ) : (
          <span
            aria-hidden="true"
            className="flex size-10 shrink-0 items-center justify-center rounded-control bg-primary-soft font-semibold text-primary"
          >
            {initials(organization.name)}
          </span>
        )}
        <p className="min-w-0 text-lg leading-tight font-semibold">{organization.name}</p>
      </div>
      <nav aria-label="Main" className="flex flex-col gap-1">
        {ITEMS.map(({ to, label, icon: Icon }) => (
          <div key={to} className="flex flex-col gap-1">
            <NavLink to={`${base}/${to}`} className={linkClasses} onClick={onNavigate}>
              <Icon aria-hidden="true" className="size-5 shrink-0" />
              {label}
            </NavLink>
            {to === 'leave' && showApprovals ? (
              <NavLink
                to={`${base}/leave/approvals`}
                className={(state) => cn(linkClasses(state), 'ml-8 py-1.5 text-sm')}
                aria-label={pending > 0 ? `Approvals, ${pending} waiting` : undefined}
                onClick={onNavigate}
              >
                Approvals
                {pending > 0 ? (
                  <span className="tabular ml-auto rounded-full bg-primary px-2 text-xs leading-5 font-bold text-on-primary">
                    {pending}
                  </span>
                ) : null}
              </NavLink>
            ) : null}
          </div>
        ))}
        {showGetStarted ? (
          <NavLink
            to={`${base}/get-started`}
            className={(s) => cn(linkClasses(s), 'mt-4')}
            onClick={onNavigate}
          >
            <ListChecks aria-hidden="true" className="size-5 shrink-0" />
            Get started
          </NavLink>
        ) : null}
      </nav>
      {isAdmin ? (
        <nav aria-labelledby="admin-nav" className="flex flex-col gap-1">
          <h2 id="admin-nav" className="px-3 text-sm font-semibold text-ink-muted">
            Admin
          </h2>
          {ADMIN_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={`${base}/${to}`}
              end={end}
              className={linkClasses}
              onClick={onNavigate}
            >
              <Icon aria-hidden="true" className="size-5 shrink-0" />
              {label}
            </NavLink>
          ))}
        </nav>
      ) : null}
    </div>
  );
}
