import { setupServer } from 'msw/node';

/** The mock API for every test. Tests add handlers with server.use(...); unmatched requests fail. */
export const server = setupServer();
