// Workbox serializes each callback verbatim. Keep it self-contained and use
// the request path even when a missing hash returns index.html with HTTP 200.
async function checkStaticMime({ request, response, cachedResponse }: {
  request: Request; response?: Response; cachedResponse?: Response;
}) {
  const asset = response ?? cachedResponse;
  if (!asset) return null;
  const path = new URL(request.url).pathname;
  if (!/\.(?:js|css)$/.test(path)) return asset;
  const mime = asset.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() ?? '';
  const valid = path.endsWith('.css')
    ? mime === 'text/css'
    : /^(?:application|text)\/(?:x-)?(?:java|ecma)script$/.test(mime);
  return valid && asset.status === 200 ? asset : null;
}

export const staticMimePlugin = {
  cacheWillUpdate: checkStaticMime,
  cachedResponseWillBeUsed: checkStaticMime,
};
