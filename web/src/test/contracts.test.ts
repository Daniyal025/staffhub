import { readdirSync } from 'node:fs';
import { CONTRACT_PATHS, contractFixture, FIXTURES_DIR } from './contracts';

describe('contract fixtures', () => {
  it('every committed API fixture has a mock path, and every mock path a fixture', () => {
    const files = readdirSync(FIXTURES_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.replace(/\.json$/, ''))
      .sort();
    expect(Object.keys(CONTRACT_PATHS).sort()).toEqual(files);
  });

  it('the mock API answers with the committed fixture', async () => {
    const response = await fetch(new URL('/api/v1/auth/me', location.origin));
    expect(await response.json()).toEqual(contractFixture('auth-me'));
  });
});
