/**
 * True for this machine, or a name without a dot: another container on a private network. An IPv6
 * address may be in brackets, as in a URL.
 */
export function isLocalHost(hostname: string): boolean {
  return /^(127\.0\.0\.1|::1|\[::1\]|[a-z0-9][a-z0-9_-]*)$/i.test(hostname);
}
