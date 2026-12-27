/**
 * Builds the mobile app for the web, demo workspaces only, into dist/m/app, where the phone page
 * frames it. Run it after `npm run build -w web`, which empties dist.
 *
 *   PORTAL_ORIGIN=https://app.example.com VITE_PRODUCT_NAME=Rosterly node web/scripts/build-phone-demo.mjs
 */
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

/** The host refuses a single file over this size. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** What `flutter build web` is run with. Throws when a setting is missing or wrong. */
export function buildArguments(env) {
  const product = env.VITE_PRODUCT_NAME?.trim();
  if (!product) throw new Error('VITE_PRODUCT_NAME must be set');
  if (!env.PORTAL_ORIGIN)
    throw new Error('PORTAL_ORIGIN must be set, such as https://app.example.com');
  const portal = new URL(env.PORTAL_ORIGIN);
  if (portal.href !== `${portal.origin}/`) throw new Error('PORTAL_ORIGIN must be an origin only');
  return [
    'build',
    'web',
    '--release',
    '--base-href',
    '/m/app/',
    '--no-web-resources-cdn',
    `--dart-define=API_URL=${portal.origin}`,
    `--dart-define=PORTAL_URL=${portal.origin}`,
    `--dart-define=PRODUCT_NAME=${product}`,
    '--dart-define=DEMO_ONLY=true',
  ];
}

const escapeHtml = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Puts the product's name into the copied app's page and manifest. */
export function applyProductName(directory, product) {
  const page = join(directory, 'index.html');
  writeFileSync(
    page,
    readFileSync(page, 'utf8').replaceAll('StaffHub', () => escapeHtml(product)),
  );
  const manifest = join(directory, 'manifest.json');
  writeFileSync(
    manifest,
    readFileSync(manifest, 'utf8').replaceAll('StaffHub', () =>
      JSON.stringify(product).slice(1, -1),
    ),
  );
}

/** The files under directory that are over limit bytes, as relative paths. */
export function oversizedFiles(directory, limit = MAX_FILE_BYTES) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => statSync(file).size > limit)
    .map((file) => relative(directory, file));
}

function main() {
  const root = join(import.meta.dirname, '../..');
  const dist = join(root, 'web/dist');
  const target = join(dist, 'm/app');
  const args = buildArguments(process.env);
  if (!existsSync(join(dist, 'm/index.html'))) {
    throw new Error('Build the portal first: npm run build -w web');
  }
  const options = { cwd: join(root, 'mobile'), stdio: 'inherit' };
  // On Windows flutter is a .bat file, which only cmd can start. It gets the arguments as they are.
  if (process.platform === 'win32') execFileSync('cmd', ['/c', 'flutter', ...args], options);
  else execFileSync('flutter', args, options);

  rmSync(target, { recursive: true, force: true });
  cpSync(join(root, 'mobile/build/web'), target, { recursive: true });
  applyProductName(target, process.env.VITE_PRODUCT_NAME.trim());
  const tooBig = oversizedFiles(target);
  if (tooBig.length > 0) throw new Error(`Too large for the host (25 MiB): ${tooBig.join(', ')}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
