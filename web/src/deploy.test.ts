import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkBuildEnv } from '../build-env';

interface VercelConfig {
  headers?: { source: string; headers: { key: string; value: string }[] }[];
}

const vercel = JSON.parse(
  readFileSync(join(import.meta.dirname, '../vercel.json'), 'utf8'),
) as VercelConfig;

function header(name: string): string | undefined {
  const all = vercel.headers?.find((h) => h.source === '/(.*)')?.headers ?? [];
  return all.find((h) => h.key.toLowerCase() === name.toLowerCase())?.value;
}

describe('deployment settings', () => {
  it('vercel.json sends CSP, HSTS, nosniff, Referrer-Policy and Permissions-Policy on every path', () => {
    expect(header('Content-Security-Policy')).toContain("frame-ancestors 'none'");
    expect(header('Strict-Transport-Security')).toBe('max-age=63072000; includeSubDomains');
    expect(header('X-Content-Type-Options')).toBe('nosniff');
    expect(header('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(header('Permissions-Policy')).toBe('camera=(), microphone=(), geolocation=()');
  });

  it('the CSP allows only self and Cloudflare Turnstile for scripts and frames', () => {
    const csp = header('Content-Security-Policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self' https://challenges.cloudflare.com");
    expect(csp).toContain('frame-src https://challenges.cloudflare.com');
    expect(csp).toContain("img-src 'self' data: blob:");
    expect(csp).toContain("connect-src 'self'");
  });

  it.each(['VITE_TURNSTILE_SITE_KEY', 'VITE_PRODUCT_NAME', 'VITE_CONTACT_EMAIL'])(
    'a production build without %s is refused',
    (name) => {
      const complete = {
        VITE_TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
        VITE_PRODUCT_NAME: 'Rosterly',
        VITE_CONTACT_EMAIL: 'hi@example.com',
      };
      expect(() => {
        checkBuildEnv('production', complete);
      }).not.toThrow();
      for (const missing of [undefined, '  ']) {
        expect(() => {
          checkBuildEnv('production', { ...complete, [name]: missing });
        }).toThrow(`${name} must be set for a production build`);
      }
      expect(() => {
        checkBuildEnv('development', {});
      }).not.toThrow();
    },
  );
});
