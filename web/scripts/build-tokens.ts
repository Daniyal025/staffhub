import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export interface Tokens {
  color: { light: Record<string, string>; dark: Record<string, string> };
  font: { family: string; scale: number[] };
  radius: Record<string, number>;
  space: Record<string, number>;
  shadow: Record<string, string>;
}

const TEXT_NAMES = ['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl'];

const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * Turns design/tokens.json into Tailwind 4 CSS: the light theme as the @theme (so classes such as
 * bg-canvas, text-ink and rounded-panel exist) and the dark theme as overrides on
 * [data-theme="dark"]. Tailwind's own colour palette is dropped so only these colours exist.
 */
export function buildTokensCss(tokens: Tokens): string {
  const colours = (set: Record<string, string>) =>
    Object.entries(set).map(([name, value]) => `  --color-${name}: ${value};`);
  const theme = [
    '  --color-*: initial;',
    ...colours(tokens.color.light),
    `  --font-sans: ${tokens.font.family};`,
    ...tokens.font.scale.map((px, i) => `  --text-${TEXT_NAMES[i] ?? String(i)}: ${px / 16}rem;`),
    ...Object.entries(tokens.radius).map(([name, px]) => `  --radius-${kebab(name)}: ${px}px;`),
    ...Object.entries(tokens.space).map(([name, px]) => `  --spacing-${kebab(name)}: ${px}px;`),
    ...Object.entries(tokens.shadow).map(([name, value]) => `  --shadow-${kebab(name)}: ${value};`),
  ];
  return [
    '/* Generated from design/tokens.json by `npm run tokens -w web`. Do not edit. */',
    '@theme static {',
    ...theme,
    '}',
    '',
    ':root {',
    '  color-scheme: light;',
    '}',
    '',
    '[data-theme="dark"] {',
    '  color-scheme: dark;',
    ...colours(tokens.color.dark),
    '}',
    '',
  ].join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { default: tokens } = (await import('../../design/tokens.json', {
    with: { type: 'json' },
  })) as { default: Tokens };
  writeFileSync(new URL('../src/styles/tokens.css', import.meta.url), buildTokensCss(tokens));
  console.log('Wrote src/styles/tokens.css');
}
