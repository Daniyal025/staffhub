import { readFileSync } from 'node:fs';
import tokens from '../../design/tokens.json';
import { buildTokensCss } from './build-tokens';

describe('design tokens', () => {
  it('writes every light and dark colour token as a CSS variable', () => {
    const css = buildTokensCss(tokens);
    expect(css).toContain('--color-primary: #2F3FA0;');
    expect(css).toMatch(/\[data-theme="dark"\][^}]*--color-primary: #9AA5F5;/s);
    for (const name of Object.keys(tokens.color.light)) {
      expect(css).toMatch(new RegExp(`@theme static[^}]*--color-${name}: `, 's'));
      expect(css).toMatch(new RegExp(`\\[data-theme="dark"\\][^}]*--color-${name}: `, 's'));
    }
  });

  it('light and dark define the same colour names', () => {
    expect(Object.keys(tokens.color.dark).sort()).toEqual(Object.keys(tokens.color.light).sort());
  });

  it('the committed tokens.css is up to date', () => {
    expect(readFileSync('src/styles/tokens.css', 'utf8')).toBe(buildTokensCss(tokens));
  });
});
