import { QueryClient } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import type { RequestHandler } from 'msw';
import { createMemoryRouter } from 'react-router';
import { tokenStore } from '@/api/client';
import type { Organization, PublicUser } from '@/api/types';
import { AppProviders } from '@/app/providers';
import { routes } from '@/app/router';
import { server } from './server';

export interface RenderRouteOptions {
  /** undefined: boot as the app does (refresh). null: signed out. Otherwise signed in. */
  session?: { user: PublicUser; organization: Organization } | null;
  handlers?: RequestHandler[];
}

export type RenderRouteResult = RenderResult & {
  router: ReturnType<typeof createMemoryRouter>;
  queryClient: QueryClient;
};

/** Renders the real route tree at a path, with a fresh query cache and the session seeded. */
export function renderRoute(path: string, options: RenderRouteOptions = {}): RenderRouteResult {
  if (options.handlers) server.use(...options.handlers);
  if (options.session) tokenStore.set('test-token');
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const initial =
    options.session === undefined
      ? undefined
      : options.session === null
        ? { status: 'signedOut' as const }
        : { status: 'signedIn' as const, ...options.session };
  const result = render(
    <AppProviders router={router} queryClient={queryClient} initialSession={initial} />,
  );
  return { ...result, router, queryClient };
}
