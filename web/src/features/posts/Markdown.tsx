import ReactMarkdown, { type Components } from 'react-markdown';
import { SafeLink } from '@/components/safe-link';
import { safeUrl } from '@/lib/safe-url';

interface MarkdownNode {
  type: string;
  children?: MarkdownNode[];
}

/** Turns raw HTML in a body into plain text, so "<Enter>" reads as written and nothing runs. */
function htmlAsText(node: MarkdownNode): void {
  if (node.type === 'html') node.type = 'text';
  node.children?.forEach(htmlAsText);
}
const remarkHtmlAsText = () => htmlAsText;

const components: Components = {
  a: ({ href, children }) =>
    href ? <SafeLink href={href}>{children}</SafeLink> : <span>{children}</span>,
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
 * A post body. Raw HTML is shown as text, images are not loaded, and only safe link
 * protocols survive, so nothing an author writes can run in a reader's browser.
 */
export function Markdown({ source }: { source: string }) {
  return (
    <div className="flex max-w-prose flex-col gap-4">
      <ReactMarkdown
        remarkPlugins={[remarkHtmlAsText]}
        urlTransform={safeUrl}
        disallowedElements={['img']}
        components={components}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
