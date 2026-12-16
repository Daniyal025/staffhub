import { render, screen } from '@testing-library/react';
import { Markdown } from './Markdown';

describe('Markdown', () => {
  it('renders headings, lists, emphasis and links', () => {
    render(
      <Markdown
        source={'## Shift swaps\n\n- **Ask** your lead\n- See [the rota](https://rota.example.org)'}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Shift swaps' })).toBeVisible();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('Ask').tagName).toBe('STRONG');
    expect(screen.getByRole('link', { name: /^the rota/ })).toHaveAttribute(
      'href',
      'https://rota.example.org',
    );
  });

  it('drops raw HTML and refuses javascript: links, so nothing in a body runs', () => {
    render(
      <Markdown
        source={
          '<img src=x onerror="window.pwned=1">\n\n<script>window.pwned=1</script>\n\n[x](javascript:alert(1))'
        }
      />,
    );
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('script')).toBeNull();
    expect(screen.getByText('x').closest('a')).toBeNull();
    expect((window as { pwned?: number }).pwned).toBeUndefined();
  });

  it('refuses data: and vbscript: links but keeps mailto:', () => {
    render(<Markdown source={'[a](data:text/html,hi) [b](vbscript:x) [c](mailto:hr@acme.test)'} />);
    expect(screen.getByText('a').closest('a')).toBeNull();
    expect(screen.getByText('b').closest('a')).toBeNull();
    expect(screen.getByRole('link', { name: 'c' })).toHaveAttribute('href', 'mailto:hr@acme.test');
    expect(screen.getByRole('link', { name: 'c' })).not.toHaveAttribute('target');
  });

  it('external links open in a new tab with rel="noopener noreferrer"', () => {
    render(<Markdown source={'[site](https://example.org/page)'} />);
    const link = screen.getByRole('link', { name: /site/ });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('markdown images are not loaded', () => {
    render(<Markdown source={'![tracker](https://evil.example/pixel.png)'} />);
    expect(document.querySelector('img')).toBeNull();
  });

  it('shows raw HTML as text: "<Enter>" stays readable and a script tag is inert text', () => {
    render(<Markdown source={'Press <Enter> to send.\n\n<script>alert(1)</script>'} />);
    expect(screen.getByText(/Press <Enter> to send\./)).toBeVisible();
    expect(screen.getByText('<script>alert(1)</script>')).toBeVisible();
    expect(document.querySelector('script')).toBeNull();
  });
});
