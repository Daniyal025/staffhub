import { Menu } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { NotificationBell } from '@/features/notifications/NotificationBell';
import { SearchBox } from '@/features/search/SearchBox';
import { AccountMenu } from './AccountMenu';
import { Sidebar } from './Sidebar';
import { ThemeMenu } from './ThemeMenu';

export function TopBar() {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-surface px-gutter-narrow sm:px-gutter">
      <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
        <DialogTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Open menu" className="lg:hidden">
            <Menu aria-hidden="true" />
          </Button>
        </DialogTrigger>
        <DialogContent
          title="Menu"
          className="top-0 left-0 h-dvh max-h-dvh w-72 max-w-[85vw] translate-x-0 translate-y-0 rounded-none p-0"
        >
          <Sidebar
            onNavigate={() => {
              setMenuOpen(false);
            }}
          />
        </DialogContent>
      </Dialog>
      <SearchBox />
      <div className="ml-auto flex items-center gap-1">
        <NotificationBell />
        <ThemeMenu />
        <AccountMenu />
      </div>
    </header>
  );
}
