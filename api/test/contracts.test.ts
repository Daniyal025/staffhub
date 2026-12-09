import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildContractFixtures, CONTRACTS } from './contracts/fixtures';

const FIXTURE_DIR = join(__dirname, 'fixtures', 'contracts');

describe('contract fixtures for the mobile app', () => {
  it('every contract answers 200 and its body parses with its response schema', async () => {
    const bodies = await buildContractFixtures();
    expect(Object.keys(bodies).sort()).toEqual(CONTRACTS.map((c) => c.name).sort());
    for (const contract of CONTRACTS) {
      const result = contract.schema.safeParse(bodies[contract.name]);
      expect({ name: contract.name, issues: result.error?.issues ?? [] }).toEqual({
        name: contract.name,
        issues: [],
      });
    }
  });

  it('every contract has a committed fixture that parses with its schema, and there are no extra fixture files', () => {
    const files = readdirSync(FIXTURE_DIR).sort();
    expect(files).toEqual(CONTRACTS.map((c) => `${c.name}.json`).sort());
    for (const contract of CONTRACTS) {
      const raw = readFileSync(join(FIXTURE_DIR, `${contract.name}.json`), 'utf8');
      expect(raw.endsWith('}\n')).toBe(true);
      const result = contract.schema.safeParse(JSON.parse(raw));
      expect({ name: contract.name, issues: result.error?.issues ?? [] }).toEqual({
        name: contract.name,
        issues: [],
      });
    }
  });
});
