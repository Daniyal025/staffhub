import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'coverage/**',
      'eslint.config.mjs',
      'jest.config.js',
      'test/global-setup.js',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      globals: { ...globals.node },
      parserOptions: {
        // src/<dir>/x.ts is the stand-in file test/lint-boundaries.test.ts lints from stdin.
        projectService: { allowDefaultProject: ['src/*/x.ts'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // pg is only for the database layers; scripts/, db/seed/ and test/ sit outside src/.
    files: ['src/**/*.ts'],
    ignores: ['src/db/**', 'src/platform/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: [{ name: 'pg', message: 'Use Db.forOrg(orgId) instead of pg directly.' }] },
      ],
    },
  },
  {
    // Request code also must not reach the platform pool (this block replaces the one above for these files).
    files: ['src/modules/**/*.ts', 'src/middleware/**/*.ts', 'src/app.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'pg', message: 'Use Db.forOrg(orgId) instead of pg directly.' }],
          patterns: [
            {
              group: ['**/platform', '**/platform/**'],
              message: 'Request code must not use the platform database.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['test/**/*.ts'],
    languageOptions: { globals: { ...globals.jest } },
    rules: {
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
);
