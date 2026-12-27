import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(import.meta.dirname, '..');
const SKIP = [/\.test\.tsx?$/, /^api[\\/]schema\.d\.ts$/, /^lib[\\/]product\.ts$/, /^test[\\/]/];

function sources(): string[] {
  return readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter(
    (file) => /\.tsx?$/.test(file) && !SKIP.some((skip) => skip.test(file)),
  );
}

describe('the product name', () => {
  it('no source file shows a hard-coded product name', () => {
    const files = sources();
    expect(files.length).toBeGreaterThan(50);
    const offenders = files.filter((file) =>
      readFileSync(join(SRC, file), 'utf8').replaceAll('StaffHubBotCheck', '').includes('StaffHub'),
    );
    expect(offenders.map((file) => relative('.', file))).toEqual([]);
  });

  it('comes from the build, with an internal default', async () => {
    vi.stubEnv('VITE_PRODUCT_NAME', ' Rosterly ');
    vi.stubEnv('VITE_CONTACT_EMAIL', 'hi@example.com');
    vi.resetModules();
    const named = await import('./product');
    expect(named.productName).toBe('Rosterly');
    expect(named.contactEmail).toBe('hi@example.com');

    vi.stubEnv('VITE_PRODUCT_NAME', '');
    vi.stubEnv('VITE_CONTACT_EMAIL', '');
    vi.resetModules();
    const unnamed = await import('./product');
    expect(unnamed.productName).toBe('StaffHub');
    expect(unnamed.contactEmail).toBeNull();
    vi.unstubAllEnvs();
  });

  it('index.html takes its title from the build', () => {
    const html = readFileSync(join(SRC, '../index.html'), 'utf8');
    expect(html).toContain('<title>%VITE_PRODUCT_NAME%</title>');
  });
});
