import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { resetClientForTests } from '@/api/client';
import { server } from './server';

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
