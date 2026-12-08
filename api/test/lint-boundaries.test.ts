import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';

const ESLINT_BIN = join(dirname(require.resolve('eslint/package.json')), 'bin', 'eslint.js');

/** Lints code as if it lived at filePath and returns the ids of the rules that raised errors. */
function lint(code: string, filePath: string): string[] {
  const run = spawnSync(
    process.execPath,
    [ESLINT_BIN, '--stdin', '--stdin-filename', filePath, '--format', 'json'],
    { cwd: process.cwd(), input: code, encoding: 'utf8', timeout: 60_000 },
  );
  if (run.error || run.status === null || run.status > 1) {
    throw new Error(
      `ESLint did not run cleanly (status ${String(run.status)}): ${run.error?.message ?? ''}
${run.stderr}`,
    );
  }
  const [result] = JSON.parse(run.stdout) as { messages: { ruleId: string; severity: number }[] }[];
  return (result?.messages ?? []).filter((m) => m.severity === 2).map((m) => m.ruleId);
}

describe('import boundaries', () => {
  it('forbids request code from importing the platform database', () => {
    const errors = lint(
      `import { createPlatformDb } from '../platform/platform-db';\nexport const x = createPlatformDb;\n`,
      'src/modules/x.ts',
    );
    expect(errors).toEqual(['no-restricted-imports']);
  });

  it.each([
    ['../platform/lifecycle/purge', 'purgeDueWorkspaces'],
    ['../platform/operator/operator-auth', 'createRequireOperator'],
  ])('forbids request code from importing %s', (path, name) => {
    const errors = lint(
      `import { ${name} } from '${path}';
export const x = ${name};
`,
      'src/modules/x.ts',
    );
    expect(errors).toEqual(['no-restricted-imports']);
  });

  it('forbids request code from importing pg', () => {
    const errors = lint(`import { Pool } from 'pg';\nexport const x = Pool;\n`, 'src/modules/x.ts');
    expect(errors).toEqual(['no-restricted-imports']);
  });

  it('forbids a bare platform directory import from request code', () => {
    const errors = lint(
      `import '../platform';
`,
      'src/modules/x.ts',
    );
    expect(errors).toEqual(['no-restricted-imports']);
  });

  it('forbids pg outside the database layers', () => {
    const errors = lint(
      `import { Pool } from 'pg';
export const x = Pool;
`,
      'src/lib/x.ts',
    );
    expect(errors).toEqual(['no-restricted-imports']);
  });

  it('allows pg in src/db', () => {
    const errors = lint(
      `import { Pool } from 'pg';
export const x = Pool;
`,
      'src/db/x.ts',
    );
    expect(errors).toEqual([]);
  });
});
