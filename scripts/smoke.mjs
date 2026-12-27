/**
 * Checks a running deployment from the outside. Everything it does is harmless to a live service.
 *
 *   node scripts/smoke.mjs https://app.example.com [--api-origin https://api-host.example.net]
 *
 * Prints one line per check and exits 1 if any fails.
 */
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'api-origin': { type: 'string' } },
});
const [site] = positionals;
if (!site) {
  console.error('Usage: node scripts/smoke.mjs <public-origin> [--api-origin <url>]');
  process.exit(1);
}
const api = values['api-origin'];

const get = (origin, path) =>
  fetch(new URL(path, origin), { redirect: 'manual', signal: AbortSignal.timeout(20_000) });

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

async function expectStatus(response, status) {
  expect(response.status === status, `status ${response.status}, expected ${status}`);
}

async function expectHealthy(origin) {
  const response = await get(origin, '/health');
  await expectStatus(response, 200);
  const body = await response.json();
  expect(body.db === 'up', `the database is ${body.db}`);
}

async function expectPage(path, framedBy) {
  const response = await get(site, path);
  await expectStatus(response, 200);
  const header = (name) => response.headers.get(name) ?? '';
  expect(header('content-type').startsWith('text/html'), `content type ${header('content-type')}`);
  // Two policies for one page arrive joined by a comma.
  const policy = header('content-security-policy');
  expect(policy !== '' && !policy.includes(','), `not exactly one policy: ${policy || 'none'}`);
  expect(policy.includes(`frame-ancestors ${framedBy}`), `wrong policy: ${policy}`);
  expect(header('strict-transport-security').includes('max-age='), 'no HSTS');
  expect(header('x-robots-tag') === 'noindex', 'no noindex');
  return response.text();
}

async function expectProblem(origin, path, status) {
  const response = await get(origin, path);
  await expectStatus(response, status);
  const type = response.headers.get('content-type') ?? '';
  expect(type.startsWith('application/problem+json'), `content type ${type}`);
}

const checks = [
  ['the API and its database answer through the site', () => expectHealthy(site)],
  ['the portal is served', () => expectPage('/', "'none'")],
  ['a deep link into the portal is served', () => expectPage('/w/any/login', "'none'")],
  [
    'the phone page is served',
    async () => {
      const html = await expectPage('/m/', "'none'");
      expect(html.includes('src="/m/app/"'), 'this is not the phone page');
    },
  ],
  [
    'the phone app is served',
    async () => {
      const html = await expectPage('/m/app/', "'self'");
      expect(html.includes('flutter_bootstrap.js'), 'this is not the phone app');
    },
  ],
  [
    'robots.txt keeps crawlers out',
    async () => {
      const response = await get(site, '/robots.txt');
      await expectStatus(response, 200);
      expect(/^Disallow: \/\s*$/m.test(await response.text()), 'it does not disallow /');
    },
  ],
  ['the API asks for a sign-in', () => expectProblem(site, '/api/v1/organization', 401)],
  [
    'a made-up file link is refused',
    () => expectProblem(site, '/files/orgs/none.png?exp=9999999999&sig=none', 403),
  ],
];
if (api) {
  checks.push(
    [
      "the API's own host refuses direct calls",
      () => expectProblem(api, '/api/v1/organization', 403),
    ],
    ["the API's own host answers health checks", () => expectHealthy(api)],
  );
}

let failed = 0;
for (const [name, check] of checks) {
  try {
    await check();
    console.log(`ok    ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL  ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
console.log(
  failed === 0
    ? `All ${checks.length} checks passed`
    : `${failed} of ${checks.length} checks failed`,
);
process.exit(failed === 0 ? 0 : 1);
