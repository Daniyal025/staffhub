import { NavLink } from 'react-router';
import { useWorkspace } from '@/app/session';
import { cn } from '@/lib/cn';

const TABS = [
  { to: '', label: 'Requests' },
  { to: '/types', label: 'Types' },
  { to: '/holidays', label: 'Holidays' },
  { to: '/entitlements', label: 'Entitlements' },
];

/** The leave admin sections as links: each has its own URL, so this is navigation, not tabs. */
export function LeaveAdminNav() {
  const { slug } = useWorkspace();
  return (
    <nav
      aria-label="Leave admin"
      className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line"
    >
      {TABS.map((tab) => (
        <NavLink
          key={tab.label}
          to={`/w/${slug}/admin/leave${tab.to}`}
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

/** A leave type's colour as a small dot beside its name; the name carries the meaning. */
export function ColourDot({ colour }: { colour: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block size-3 shrink-0 rounded-full"
      style={{ backgroundColor: colour }}
    />
  );
}
