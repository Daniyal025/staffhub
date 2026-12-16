import { OwnerOnlyNotice } from '@/app/admin-guards';
import { useUser } from '@/app/session';
import { DeleteWorkspaceSection } from './DeleteWorkspaceSection';
import { LogoSection } from './LogoSection';
import { TransferSection } from './TransferSection';

/** Workspace settings: the owner's logo, ownership transfer and deletion. */
export function SettingsPage() {
  const user = useUser();
  return (
    <>
      <h1 className="text-3xl">Workspace settings</h1>
      {user.role === 'owner' ? (
        <>
          <LogoSection />
          <TransferSection />
          <DeleteWorkspaceSection />
        </>
      ) : (
        <OwnerOnlyNotice />
      )}
    </>
  );
}
