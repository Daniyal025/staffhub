import { RequireOwner } from '@/app/admin-guards';

/** Workspace settings: the owner's logo, ownership transfer and deletion. */
export function SettingsPage() {
  return (
    <>
      <h1 className="text-3xl">Workspace settings</h1>
      <RequireOwner />
    </>
  );
}
