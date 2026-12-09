import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { resetClientForTests } from '@/api/client';
import { server } from './server';

// Pages render real routes and query a mock API; under a parallel run the first render can
// take more than the default second.
configure({ asyncUtilTimeout: 3000 });

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  resetClientForTests();
  localStorage.clear();
});
afterAll(() => {
  server.close();
});
