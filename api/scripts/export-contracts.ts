/**
 * Writes test/fixtures/contracts/<name>.json: the responses the mobile app reads, captured from a
 * freshly seeded test database (see test/contracts/fixtures.ts). Uses the test database settings,
 * and empties that database first.
 */
import 'dotenv/config';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildContractFixtures } from '../test/contracts/fixtures';
import { closeTestDb } from '../test/helpers/db';

async function main(): Promise<void> {
  const dir = path.join(__dirname, '..', 'test', 'fixtures', 'contracts');
  mkdirSync(dir, { recursive: true });
  try {
    const bodies = await buildContractFixtures();
    for (const file of readdirSync(dir)) {
      if (file.endsWith('.json')) rmSync(path.join(dir, file));
    }
    for (const [name, body] of Object.entries(bodies)) {
      writeFileSync(path.join(dir, `${name}.json`), `${JSON.stringify(body, null, 2)}\n`);
    }
    console.log(`Wrote ${String(Object.keys(bodies).length)} fixtures to ${dir}`);
  } finally {
    await closeTestDb();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
