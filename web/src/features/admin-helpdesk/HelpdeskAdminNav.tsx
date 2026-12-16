import { NavLink } from 'react-router';
import { useWorkspace } from '@/app/session';
import { cn } from '@/lib/cn';

/** The helpdesk admin sections as links, like the leave admin strip. */
export function HelpdeskAdminNav() {
  const { slug } = useWorkspace();
  return (
    <nav
      aria-label="Helpdesk admin"
      className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line"
    >
      {[
        { to: '', label: 'Queue' },
        { to: '/categories', label: 'Categories' },
      ].map((tab) => (
        <NavLink
          key={tab.label}
          to={`/w/${slug}/admin/helpdesk${tab.to}`}
          end
          className={({ isActive }) =>
            cn(
              '-mb-px border-b-2 px-3 py-2 font-semibold whitespace-nowrap',
              isActive
                ? 'border-primary text-ink'
                : 'border-transparent text-ink-muted hover:text-ink',
            )
          }
        >
          {tab.label}
        </NavLink>
      ))}
    </nav>
  );
}
