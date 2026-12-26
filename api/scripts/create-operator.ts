// Creates a platform operator and prints their one-time password and TOTP secret.
// Usage: npm run operator:create -- --email ops@example.com
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { createOperator } from '../src/platform/operator/create-operator';
import { createPlatformDb } from '../src/platform/platform-db';

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { email: { type: 'string' } } });
  const email = values.email?.trim();
  if (!email?.includes('@')) throw new Error('Pass the operator email: --email ops@example.com');
  const url = process.env.PLATFORM_DATABASE_URL;
  if (!url) throw new Error('PLATFORM_DATABASE_URL is not set (see api/.env.example)');

  const platform = createPlatformDb(url);
  try {
    const created = await createOperator(platform, email, process.env.PRODUCT_NAME ?? 'StaffHub');
    console.log(`Operator ${email} created. This is shown once; store it now.`);
    console.log(`Password:    ${created.password}`);
    console.log(`TOTP secret: ${created.secret}`);
    console.log(`TOTP URI:    ${created.uri}`);
  } finally {
    await platform.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
