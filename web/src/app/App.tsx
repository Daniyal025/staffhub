import { QueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { createBrowserRouter } from 'react-router';
import { isApiError } from '@/api/errors';
import { AppProviders } from './providers';
import { routes } from './router';

const router = createBrowserRouter(routes);

/** Retries a failed load twice, except when the API said no (4xx): asking again won't help. */
const retry = (failures: number, error: unknown) =>
  failures < 2 && !(isApiError(error) && error.status >= 400 && error.status < 500);

export function App() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, retry }, mutations: { retry: false } },
      }),
  );
  return <AppProviders router={router} queryClient={queryClient} />;
}
