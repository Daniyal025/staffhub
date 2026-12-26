import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { z } from 'zod';
import { checkBuildEnv } from '../build-env';

const web = join(import.meta.dirname, '..');
const read = (file: string) => readFileSync(join(web, file), 'utf8');

interface Rule {
  pattern: string;
  remove: string[];
  set: [name: string, value: string][];
}

/** The rules in public/_headers, in the byte order of their patterns, as the host applies them. */
function headerRules(): Rule[] {
  const rules: Rule[] = [];
  for (const line of read('public/_headers').split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const rule = rules.at(-1);
    if (/^\S/.test(line)) rules.push({ pattern: line.trim(), remove: [], set: [] });
    else if (line.trim().startsWith('! ')) rule?.remove.push(line.trim().slice(2).toLowerCase());
    else {
      const [name = '', ...value] = line.trim().split(':');
      rule?.set.push([name.toLowerCase(), value.join(':').trim()]);
    }
  }
  return rules.sort((a, b) => (a.pattern < b.pattern ? -1 : 1));
}

/**
 * The headers the host sends for path: every matching rule applies in turn, dropping what it says
 * to drop, and two values for one header are joined with a comma.
 */
function headersFor(path: string): Map<string, string> {
  const headers = new Map<string, string>();
  for (const { pattern, remove, set } of headerRules()) {
    const matches = pattern.endsWith('*')
      ? path.startsWith(pattern.slice(0, -1))
      : path === pattern;
    if (!matches) continue;
    for (const name of remove) headers.delete(name);
    for (const [name, value] of set) {
      const before = headers.get(name);
      headers.set(name, before === undefined ? value : `${before}, ${value}`);
    }
  }
  return headers;
}

/** The policy for path, by directive. A comma means two policies were joined, which is a mistake. */
function policyFor(path: string): Record<string, string> {
  const policy = headersFor(path).get('content-security-policy') ?? '';
  expect(policy).not.toContain(',');
  return Object.fromEntries(
    policy.split(';').map((directive) => {
      const [name = '', ...sources] = directive.trim().split(' ');
      return [name, sources.join(' ')];
    }),
  );
}

const PORTAL = {
  'default-src': "'self'",
  'script-src': "'self' https://challenges.cloudflare.com",
  'frame-src': 'https://challenges.cloudflare.com',
  'img-src': "'self' data: blob:",
  'style-src': "'self' 'unsafe-inline'",
  'font-src': "'self'",
  'connect-src': "'self'",
  'frame-ancestors': "'none'",
  'base-uri': "'self'",
  'form-action': "'self'",
};

describe('deployment settings', () => {
  it.each(['/', '/w/acme/login', '/m/', '/m/app/', '/mobile/bot-check', '/assets/index.js'])(
    'sends HSTS, nosniff, Referrer-Policy, Permissions-Policy and noindex on %s',
    (path) => {
      expect(Object.fromEntries(headersFor(path))).toMatchObject({
        'strict-transport-security': 'max-age=63072000; includeSubDomains',
        'x-content-type-options': 'nosniff',
        // Emailed links carry a token in the page's address, so no request may repeat that address.
        'referrer-policy': 'strict-origin',
        'permissions-policy': 'camera=(), microphone=(), geolocation=()',
        'x-robots-tag': 'noindex',
      });
    },
  );

  it('the Worker keeps no log of the headers and addresses of visits', () => {
    const { config } = ts.parseConfigFileTextToJson('wrangler.jsonc', read('wrangler.jsonc')) as {
      config: unknown;
    };
    expect(config).toMatchObject({ observability: { logs: { invocation_logs: false } } });
  });

  it('the portal allows only itself and the bot check for scripts and frames', () => {
    expect(policyFor('/')).toEqual(PORTAL);
    expect(policyFor('/w/acme/people')).toEqual(PORTAL);
  });

  it('the phone page frames only this site and runs no bot check of its own', () => {
    for (const path of ['/m/', '/m/phone.css']) {
      expect(policyFor(path)).toEqual({
        ...PORTAL,
        'script-src': "'self'",
        'frame-src': "'self'",
      });
    }
  });

  it('the phone app may run WebAssembly, load fallback fonts and sit in the phone frame', () => {
    for (const path of ['/m/app/', '/m/app/main.dart.js']) {
      expect(policyFor(path)).toEqual({
        ...PORTAL,
        'script-src': "'self' 'wasm-unsafe-eval'",
        'connect-src': "'self' https://fonts.gstatic.com",
        'font-src': "'self' https://fonts.gstatic.com",
        'frame-src': "'self'",
        'frame-ancestors': "'self'",
      });
    }
  });

  it('the phone page frames the app and says what it is', () => {
    const page = new DOMParser().parseFromString(read('m/index.html'), 'text/html');
    expect(page.querySelector('iframe')?.getAttribute('src')).toBe('/m/app/');
    expect(page.querySelector('iframe')?.title).toBe('The %VITE_PRODUCT_NAME% app');
    expect(page.title).toBe('%VITE_PRODUCT_NAME% on your phone');
    expect(page.querySelector('a')?.getAttribute('href')).toBe('/');
    // Styles stay in the stylesheet, and nothing on the page starts a script of its own.
    expect(page.querySelectorAll('script')).toHaveLength(1);
  });

  it('the bot check page may be framed by this site only', () => {
    expect(policyFor('/mobile/bot-check')).toEqual({ ...PORTAL, 'frame-ancestors': "'self'" });
  });

  it.each(['index.html', 'm/index.html'])(
    '%s has no inline script, which the policy would block',
    (page) => {
      const html = read(page);
      expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
      // Before the page's own code, and blocking, so a dark-theme visit never flashes light.
      expect(html.slice(0, html.indexOf('</head>'))).toContain('<script src="/theme.js"></script>');
    },
  );

  it('validation never tries to compile code, which the policy would block and report', async () => {
    // Schemas are built as their modules load, so the setting must load before all of them.
    expect(read('src/main.tsx')).toMatch(/^import '\.\/lib\/validation-setup';/);
    await import('./lib/validation-setup');
    const compile = vi.fn(() => () => undefined);
    vi.stubGlobal('Function', compile);
    const parsed = z.object({ a: z.string() }).safeParse({ a: 'x' });
    vi.unstubAllGlobals();
    expect(parsed.success).toBe(true);
    expect(compile).not.toHaveBeenCalled();
  });

  it.each([
    ['dark', false, 'dark'],
    ['light', true, 'light'],
    [null, true, 'dark'],
    [null, false, 'light'],
  ])('theme.js: saved %s with a dark system %s shows %s', (saved, systemDark, shown) => {
    if (saved) localStorage.setItem('staffhub.theme', saved);
    vi.stubGlobal('matchMedia', () => ({ matches: systemDark }));
    // Run as the browser runs it: a classic script.
    window.eval(read('public/theme.js'));
    expect(document.documentElement.dataset.theme).toBe(shown);
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('the Worker runs for the API, files and health, and pages come from the build', () => {
    // The file may hold comments and trailing commas, which JSON.parse does not take.
    const plain = read('wrangler.jsonc')
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/,(\s*[}\]])/g, '$1');
    const config = JSON.parse(plain) as {
      main: string;
      assets: Record<string, unknown>;
    };
    expect(existsSync(join(web, config.main))).toBe(true);
    expect(config.assets).toEqual({
      directory: './dist',
      not_found_handling: 'single-page-application',
      run_worker_first: ['/api/*', '/files/*', '/health'],
    });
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
