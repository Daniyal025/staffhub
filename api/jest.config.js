/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/test/**/*.test.ts'],
  transform: { '^.+\\.ts$': ['@swc/jest', {}] },
  setupFiles: ['dotenv/config'],
  setupFilesAfterEnv: ['<rootDir>/test/helpers/setup-after-env.ts'],
  globalSetup: '<rootDir>/test/global-setup.js',
  clearMocks: true,
  // Database hooks under full-suite load have taken longer than the 5 s default.
  testTimeout: 15000,
};
