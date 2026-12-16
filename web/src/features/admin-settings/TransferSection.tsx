import { useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useActiveAdmins, useTransferOwnership } from './api';

export function TransferSection() {
  const admins = useActiveAdmins();
  const transfer = useTransferOwnership();
  const [userId, setUserId] = useState('');
  const chosen = admins.data?.find((p) => p.id === userId);
  return (
    <section
      aria-labelledby="settings-transfer"
      className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-panel"
    >
      <div className="flex flex-col gap-1">
        <h2 id="settings-transfer" className="text-lg">
          Transfer ownership
        </h2>
        <p className="text-sm text-ink-muted">
          The owner manages these settings and can delete the workspace. Hand it to an active admin;
          you stay on as an admin.
        </p>
      </div>
      {admins.data?.length === 0 ? (
        <p className="text-ink-muted">
          Make someone an admin first, then hand the workspace to them.
        </p>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex min-w-60 flex-col gap-1.5">
            <Label htmlFor="settings-new-owner">New owner</Label>
            <Select
              id="settings-new-owner"
              value={userId}
              onChange={(event) => {
                setUserId(event.target.value);
              }}
            >
              <option value="">Choose an admin</option>
              {admins.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName}
                </option>
              ))}
            </Select>
          </div>
          {chosen ? (
            <ConfirmDialog
              trigger={<Button variant="secondary">Transfer ownership</Button>}
              title={`Make ${chosen.fullName} the owner?`}
              description="You will become an admin."
              confirmLabel="Make owner"
              onConfirm={() => transfer.mutateAsync(chosen.id)}
            />
          ) : (
            <Button variant="secondary" disabled>
              Transfer ownership
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
