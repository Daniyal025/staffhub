import { safeUrl } from './safe-url';

describe('safeUrl', () => {
  it.each([
    'https://example.com/a',
    'http://example.com',
    'mailto:a@b.test',
    'tel:+441234',
    '/w/acme/home',
  ])('keeps %j', (url) => {
    expect(safeUrl(url)).toBe(url);
  });

  it.each([
    'javascript:alert(1)',
    'java\tscript:alert(1)',
    'java\nscript:alert(1)',
    ' javascript:alert(1)',
    '\u0000javascript:x',
    'data:text/html,hi',
  ])('refuses %j', (url) => {
    expect(safeUrl(url)).toBe('');
  });

  it.each(['//evil.example/x', '\\\\evil.example/x', '/\\evil.example', '\\/evil.example'])(
    'refuses the protocol-relative %j',
    (url) => {
      expect(safeUrl(url)).toBe('');
    },
  );
});
