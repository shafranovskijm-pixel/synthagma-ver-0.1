const storageProxy = "https://api.xn--80aaiswd0ak.xn--p1ai";

export function publicHostname(host: string) {
  return /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(host)
    && !/\.(?:\d+|local|localhost|localdomain|internal|intranet|lan|home|corp|arpa|onion|invalid|test|example)$/i.test(host);
}

/** Validate a saved public link only. Never fetch a remote resource or sign a private object. */
export function materialLink(raw: unknown, organizationId: string, storageOrigin?: string): URL | null {
  if (typeof raw !== "string" || raw.length > 4096 || /[\u0000-\u001f\u007f<>]/.test(raw) || !/^https:\/\/[^/@\\\s?#]+(?:[/?#]|$)/i.test(raw) || /[\\"]/.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (url.username || url.password || url.port || !publicHostname(url.hostname)) return null;
    const path = decodeURIComponent(url.pathname);
    if (/[\\\u0000-\u001f\u007f]/.test(path)) return null;
    const ownOrigin = storageOrigin ? new URL(storageOrigin).origin : null;
    const direct = url.origin === ownOrigin;
    const proxy = url.origin === storageProxy;
    if (direct || proxy) {
      // These are the only paths produced by LeadMagnetUploader for this centre.
      const prefix = (direct ? "/storage/v1" : "/sb-storage") + "/object/public/course-files/lead-magnets/" + organizationId + "/";
      if (url.href !== raw || url.hash || url.search || !url.pathname.startsWith(prefix)
        || !/^[\w.-]+\.(?:pdf|docx?|zip)$/i.test(url.pathname.slice(prefix.length))) return null;
      return direct ? new URL(storageProxy + "/sb-storage" + url.pathname.slice("/storage/v1".length)) : url;
    }
    // External HTTPS links are supported, but another storage tenant, an account
    // action or a signed storage URL must never masquerade as a public download.
    if (/(?:^|\.)(?:supabase\.co|supabase\.in|xn--80aaiswd0ak\.xn--p1ai|sintagma\.com\.ru)$/i.test(url.hostname)
      || /\/(?:storage\/v1|sb-storage|lead-magnets)(?:\/|$)/i.test(path)
      || /(?:[?&#]|^)(?:access_token|refresh_token|password|api_key)=/i.test(decodeURIComponent(url.search + url.hash))) return null;
    return url;
  } catch { return null; }
}
