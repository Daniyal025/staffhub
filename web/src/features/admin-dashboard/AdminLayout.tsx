import { Outlet } from 'react-router';

/** Every /admin page renders inside the shell's main area through this layout. */
export function AdminLayout() {
  return (
    <div className="flex flex-col gap-6">
      <Outlet />
    </div>
  );
}
