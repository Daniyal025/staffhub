import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { RouterProvider, type createBrowserRouter } from 'react-router';
import { Toaster } from '@/components/ui/toast';
import { InitialSessionContext, type SessionState } from './session';

/** Everything around the router: the query cache, an optional starting session and toasts. */
export function AppProviders({
  router,
  queryClient,
  initialSession,
}: {
  router: ReturnType<typeof createBrowserRouter>;
  queryClient: QueryClient;
  initialSession?: SessionState;
}) {
  return (
    <QueryClientProvider client={queryClient}>
      <InitialSessionContext.Provider value={initialSession}>
        <RouterProvider router={router} />
        <Toaster />
      </InitialSessionContext.Provider>
    </QueryClientProvider>
  );
}
