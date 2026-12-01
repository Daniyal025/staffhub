/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/test/**/*.test.ts'],
  transform: { '^.+\.ts$': ['@swc/jest', {}] },
  setupFiles: ['dotenv/config'],
  clearMocks: true,
};
