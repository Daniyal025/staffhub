import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyProductName, buildArguments, oversizedFiles } from './build-phone-demo.mjs';

const env = { VITE_PRODUCT_NAME: ' Rosterly ', PORTAL_ORIGIN: 'https://app.example.com' };

describe('build-phone-demo', () => {
  let directory: string;
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'phone-demo-'));
  });
  afterEach(() => {
    rmSync(directory, { recursive: true });
  });

  it('builds a demo-only app that talks to the portal it is served from', () => {
    const args = buildArguments(env);
    expect(args.slice(0, 6)).toEqual([
      'build',
      'web',
      '--release',
      '--base-href',
      '/m/app/',
      '--no-web-resources-cdn',
    ]);
    expect(args.slice(6)).toEqual([
      '--dart-define=API_URL=https://app.example.com',
      '--dart-define=PORTAL_URL=https://app.example.com',
      '--dart-define=PRODUCT_NAME=Rosterly',
      '--dart-define=DEMO_ONLY=true',
    ]);
  });

  it('refuses a missing setting, or an origin with a path', () => {
    expect(() => buildArguments({ ...env, VITE_PRODUCT_NAME: ' ' })).toThrow('VITE_PRODUCT_NAME');
    expect(() => buildArguments({ ...env, PORTAL_ORIGIN: undefined })).toThrow('PORTAL_ORIGIN');
    expect(() => buildArguments({ ...env, PORTAL_ORIGIN: 'https://a.example/m' })).toThrow(
      'origin only',
    );
  });

  it('puts the product name into the page and the manifest, whatever characters it has', () => {
    writeFileSync(join(directory, 'index.html'), '<title>StaffHub</title>');
    writeFileSync(join(directory, 'manifest.json'), '{"name":"StaffHub","short_name":"StaffHub"}');
    applyProductName(directory, 'A&B "$&" <C>');
    expect(readFileSync(join(directory, 'index.html'), 'utf8')).toBe(
      '<title>A&amp;B &quot;$&amp;&quot; &lt;C&gt;</title>',
    );
    expect(JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8'))).toEqual({
      name: 'A&B "$&" <C>',
      short_name: 'A&B "$&" <C>',
    });
  });

  it('names the files that are too large for the host', () => {
    writeFileSync(join(directory, 'small.js'), 'x');
    writeFileSync(join(directory, 'large.wasm'), 'x'.repeat(11));
    expect(oversizedFiles(directory, 10)).toEqual(['large.wasm']);
  });
});
