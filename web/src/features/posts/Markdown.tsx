import ReactMarkdown, { type Components } from 'react-markdown';

const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/** Keeps http, https, mailto and in-site links; anything else (javascript:, data:…) becomes no link. */
export function safeUrl(url: string): string {
  const trimmed = url.trim();
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(trimmed);
  if (!scheme) return trimmed;
  return SAFE_PROTOCOLS.has(`${(scheme[1] ?? '').toLowerCase()}:`) ? trimmed : '';
}

const isExternal = (href: string) => {
  if (!/^https?:/i.test(href)) return false;
  try {
    return new URL(href).origin !== window.location.origin;
  } catch {
    return true;
  }
};

const components: Components = {
  a: ({ href, children }) => {
    if (!href) return <span>{children}</span>;
    const external = isExternal(href);
    return (
      <a
        href={href}
        className="font-semibold text-primary underline"
        {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      >
        {children}
        {external ? <span className="sr-only"> (opens in a new tab)</span> : null}
      </a>
    );
  },
  h1: ({ children }) => <h2 className="mt-6 text-2xl">{children}</h2>,
  h2: ({ children }) => <h2 className="mt-6 text-2xl">{children}</h2>,
  h3: ({ children }) => <h3 className="mt-5 text-xl">{children}</h3>,
  h4: ({ children }) => <h4 className="mt-4 text-lg">{children}</h4>,
  p: ({ children }) => <p className="leading-relaxed">{children}</p>,
  ul: ({ children }) => <ul className="flex list-disc flex-col gap-1 pl-6">{children}</ul>,
  ol: ({ children }) => <ol className="flex list-decimal flex-col gap-1 pl-6">{children}</ol>,
  blockquote: ({ children }) => (
    <blockquote className="border-l-4 border-line pl-4 text-ink-muted">{children}</blockquote>
  ),
  code: ({ children }) => (
    <code className="rounded bg-ink/5 px-1 py-0.5 font-mono text-[0.9em]">{children}</code>
  ),
  pre: ({ children }) => (
    <pre className="overflow-x-auto rounded-control bg-ink/5 p-3 text-sm">{children}</pre>
  ),
  hr: () => <hr className="border-line" />,
};

/**
 * A post body. Raw HTML is dropped, images are not loaded, and only safe link
 * protocols survive, so nothing an author writes can run in a reader's browser.
 */
export function Markdown({ source }: { source: string }) {
  return (
    <div className="flex max-w-prose flex-col gap-4">
      <ReactMarkdown
        skipHtml
        urlTransform={safeUrl}
        disallowedElements={['img']}
        components={components}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
