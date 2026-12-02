// Applies migrations to the test database once before the suite runs.
require('dotenv/config');
const { execSync } = require('node:child_process');
const path = require('node:path');

module.exports = function globalSetup() {
  if (!process.env.TEST_DATABASE_URL) {
    throw new Error('TEST_DATABASE_URL is not set (see api/.env.example)');
  }
  execSync(
    'npx dbmate --env TEST_DATABASE_URL --migrations-dir db/migrations --no-dump-schema up',
    {
      stdio: 'inherit',
      cwd: path.join(__dirname, '..'),
    },
  );
};
