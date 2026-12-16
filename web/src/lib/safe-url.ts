const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);

/** Keeps http, https, mailto, tel and in-site links; anything else (javascript:, data:…) becomes ''. */
export function safeUrl(url: string): string {
  // Browsers drop control characters (tabs, newlines, NUL) inside a URL before reading its scheme,
  // so "java\tscript:" is javascript:. Remove them the same way before checking.
  // eslint-disable-next-line no-control-regex
  const trimmed = url.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  // "//host" and backslash variants are links to another site that look like in-site paths.
  if (/^[\\/][\\/]/.test(trimmed)) return '';
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(trimmed);
  if (!scheme) return trimmed;
  return SAFE_PROTOCOLS.has(`${(scheme[1] ?? '').toLowerCase()}:`) ? trimmed : '';
}

/** Whether a link leaves this site, so it should open in a new tab. */
export function isExternal(href: string): boolean {
  if (!/^https?:/i.test(href)) return false;
  try {
    return new URL(href).origin !== window.location.origin;
  } catch {
    return true;
  }
}
