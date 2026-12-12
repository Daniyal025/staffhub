import { LogOut, MonitorSmartphone, UserRound } from 'lucide-react';
import { useNavigate } from 'react-router';
import { messageFor } from '@/api/messages';
import { SIGN_OUT_FAILED, useSession, useUser, useWorkspace } from '@/app/session';
import { Avatar } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from '@/components/ui/toast';

export function AccountMenu() {
  const user = useUser();
  const { slug } = useWorkspace();
  const session = useSession();
  const navigate = useNavigate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Account: ${user.fullName}`}
        className="flex items-center gap-2 rounded-full p-0.5 hover:bg-ink/5"
      >
        <Avatar name={user.fullName} src={user.avatarUrl} size="sm" />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>
          <span className="block font-semibold text-ink">{user.fullName}</span>
          <span className="block">{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            void navigate(`/w/${slug}/profile`);
          }}
        >
          <UserRound aria-hidden="true" />
          Profile
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            session.signOut().catch(() => {
              toast(SIGN_OUT_FAILED, 'danger');
            });
          }}
        >
          <LogOut aria-hidden="true" />
          Sign out
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            session.signOutEverywhere().catch((error: unknown) => {
              toast(messageFor(error), 'danger');
            });
          }}
        >
          <MonitorSmartphone aria-hidden="true" />
          Sign out everywhere
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
