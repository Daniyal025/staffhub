import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { resetClientForTests } from '@/api/client';
import { resetOperatorClientForTests } from '@/operator/client';
import { server } from './server';

// jsdom lacks a few browser APIs that Radix menus, popovers and dialogs call.
class ResizeObserverStub {
  observe() {
    return undefined;
  }
  unobserve() {
    return undefined;
  }
  disconnect() {
    return undefined;
  }
}
globalThis.ResizeObserver = ResizeObserverStub;
Element.prototype.scrollIntoView = () => undefined;
Element.prototype.hasPointerCapture = () => false;
Element.prototype.releasePointerCapture = () => undefined;

// Pages render real routes and query a mock API; under a parallel run the first render can
// take more than the default second.
configure({ asyncUtilTimeout: 5000 });

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  resetClientForTests();
  resetOperatorClientForTests();
  localStorage.clear();
});
afterAll(() => {
  server.close();
});
