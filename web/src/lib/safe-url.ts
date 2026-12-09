const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);

/** Keeps http, https, mailto, tel and in-site links; anything else (javascript:, data:…) becomes ''. */
export function safeUrl(url: string): string {
  const trimmed = url.trim();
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
