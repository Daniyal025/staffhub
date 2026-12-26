/**
 * Runs an image that is already in the API host's registry, and waits until it answers.
 *
 *   HEROKU_APP=… HEROKU_API_KEY=… API_ORIGIN=https://… node scripts/release-api.mjs sha256:…
 *
 * The argument is the image's id: the digest of its config, not of its manifest. Give an earlier
 * image's id to roll back.
 */
import { setTimeout as sleep } from 'node:timers/promises';

const [image = ''] = process.argv.slice(2);
const { HEROKU_APP, HEROKU_API_KEY, API_ORIGIN } = process.env;
const HOST = process.env.HEROKU_API ?? 'https://api.heroku.com';
const WAIT_MS = Number(process.env.WAIT_MS ?? 120_000);
const POLL_MS = Number(process.env.POLL_MS ?? 5_000);

function fail(message) {
  console.error(`::error::${message}`);
  process.exit(1);
}

async function heroku(path, options = {}) {
  const response = await fetch(`${HOST}/apps/${encodeURIComponent(HEROKU_APP)}/${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${HEROKU_API_KEY}`,
      Accept: 'application/vnd.heroku+json; version=3.docker-releases',
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return response.json();
}

/** The newest release that has a running web process, or 0. */
async function newestUp() {
  const dynos = await heroku('dynos');
  const up = dynos.filter((dyno) => dyno.type === 'web' && dyno.state === 'up');
  return Math.max(0, ...up.map((dyno) => dyno.release.version));
}

async function healthy() {
  const response = await fetch(new URL('/health', API_ORIGIN), {
    signal: AbortSignal.timeout(10_000),
  });
  return response.ok;
}

if (!/^sha256:[0-9a-f]{64}$/.test(image)) fail(`Not an image id: "${image}"`);
if (!HEROKU_APP || !HEROKU_API_KEY || !API_ORIGIN) {
  fail('HEROKU_APP, HEROKU_API_KEY and API_ORIGIN must be set');
}

try {
  const before = await newestUp();
  await heroku('formation', {
    method: 'PATCH',
    body: JSON.stringify({ updates: [{ type: 'web', quantity: 1, docker_image: image }] }),
  });
  console.log(`Released ${image}`);
  const deadline = Date.now() + WAIT_MS;
  while (Date.now() < deadline) {
    await sleep(POLL_MS);
    // The process it replaces may still answer, so a healthy answer alone proves nothing.
    const now = await newestUp().catch(() => 0);
    if (now > before && (await healthy().catch(() => false))) {
      console.log(`Release v${now} is up`);
      process.exit(0);
    }
  }
  fail('The new API did not answer in time: read its log, then roll back');
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
