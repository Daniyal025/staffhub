import { setupServer } from 'msw/node';
import { defaultHandlers } from './contracts';

/**
 * The mock API for every test. It answers the committed API contract fixtures by default;
 * tests add or override handlers with server.use(...). Unmatched requests fail the test.
 */
export const server = setupServer(...defaultHandlers);
