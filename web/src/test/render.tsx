import { QueryClient } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import type { RequestHandler } from 'msw';
import { createMemoryRouter, type RouteObject } from 'react-router';
import { tokenStore } from '@/api/client';
import type { Organization, PublicUser } from '@/api/types';
import { AppProviders } from '@/app/providers';
import { routes } from '@/app/router';
import { server } from './server';

/**
 * The app loads each page on first visit; tests resolve every page once, up front, so a test can
 * query the page as soon as it renders.
 */
async function resolvePages(tree: RouteObject[]): Promise<RouteObject[]> {
  return Promise.all(
    tree.map(async (route) => {
      const { lazy, children, ...rest } = route;
      const loaded = typeof lazy === 'function' ? await lazy() : {};
      const resolved = { ...rest, ...loaded } as RouteObject;
      if (children) resolved.children = await resolvePages(children);
      return resolved;
    }),
  );
}
/** The route tree with every page loaded, for tests that build their own router. */
export const pages = await resolvePages(routes);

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
  const router = createMemoryRouter(pages, { initialEntries: [path] });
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
