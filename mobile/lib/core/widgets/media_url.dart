/// Where to load an avatar, logo or cover from: API paths resolve against the
/// API; absolute http(s) URLs stay; anything else is dropped.
Uri? resolveMediaUrl(String? url, Uri apiUrl) {
  if (url == null || url.isEmpty) return null;
  final parsed = Uri.tryParse(url);
  if (parsed == null) return null;
  if (parsed.hasScheme) {
    return parsed.isScheme('http') || parsed.isScheme('https') ? parsed : null;
  }
  return url.startsWith('/') ? apiUrl.resolveUri(parsed) : null;
}
