// Creates the app and platform roles, then applies migrations to the test database once before the suite runs.
require('dotenv/config');
const { execSync } = require('node:child_process');
const path = require('node:path');

module.exports = function globalSetup() {
  for (const name of [
    'TEST_MIGRATION_DATABASE_URL',
    'TEST_DATABASE_URL',
    'TEST_PLATFORM_DATABASE_URL',
  ]) {
    if (!process.env[name]) throw new Error(`${name} is not set (see api/.env.example)`);
  }
  const options = { stdio: 'inherit', cwd: path.join(__dirname, '..') };
  execSync('npx tsx scripts/db-roles.ts --test', options);
  execSync(
    'npx dbmate --env TEST_MIGRATION_DATABASE_URL --migrations-dir db/migrations --no-dump-schema up',
    options,
  );
};
