/// Where to open an attachment from. A `/files/` link is served by the API
/// itself, so it takes the host the app talks to ([apiUrl]): an emulator
/// reaches the API on another host than the one the API names. Any other
/// link (a storage provider's signed URL) is kept as it is.
Uri attachmentUri(Uri downloadUrl, Uri apiUrl) {
  if (!downloadUrl.path.startsWith('/files/')) return downloadUrl;
  return downloadUrl.replace(
    scheme: apiUrl.scheme,
    host: apiUrl.host,
    port: apiUrl.port,
  );
}
