import { Outlet } from 'react-router';
import { SandboxBanner } from '@/features/demo/SandboxBanner';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

/** The signed-in frame: sidebar, top bar and the page. */
export function AppShell() {
  return (
    <div className="min-h-dvh bg-canvas lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <a
        href="#main"
        className="sr-only z-50 rounded-control bg-surface px-3 py-2 font-semibold focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-dvh overflow-y-auto border-r border-line bg-surface lg:block">
        <Sidebar />
      </aside>
      <div className="flex min-w-0 flex-col">
        <SandboxBanner />
        <TopBar />
        <main
          id="main"
          tabIndex={-1}
          className="w-full max-w-[1120px] px-gutter-narrow py-8 outline-none sm:px-gutter"
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
}
