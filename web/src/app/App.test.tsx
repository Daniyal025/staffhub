import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { App } from './App';

describe('App', () => {
  it('renders the start page at /', async () => {
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Sign in to your workspace' })).toBeVisible();
  });

  it('index.html and robots.txt keep the portal out of search engines', () => {
    expect(readFileSync('index.html', 'utf8')).toMatch(
      /<meta name="robots" content="noindex"\s*\/?>/,
    );
    expect(readFileSync('public/robots.txt', 'utf8')).toMatch(/User-agent: \*\s+Disallow: \//);
  });
});
