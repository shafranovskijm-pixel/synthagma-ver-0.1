import type { VerifiedPdfBytesLease } from "@/lib/selectedPdfCanvas";
import { STORAGE_PROXY_BASE_URL } from "@/utils/storageProxyUrl";

// Same ceiling as the existing memory-only renderer; the original upload limit stays 50 MiB.
export const PUBLIC_COURSE_PDF_MAX_BYTES = 8 * 1024 * 1024;
export const PUBLIC_COURSE_PDF_LOAD_MS = 20_000;
export class PublicCoursePdfUnavailable extends Error {
  constructor(readonly reason: "source" | "size" | "load" = "load") { super("Предпросмотр PDF недоступен"); this.name = "PublicCoursePdfUnavailable"; }
}
function unavailable(reason: "source" | "size" | "load" = "load"): never { throw new PublicCoursePdfUnavailable(reason); }

/** Public course storage only. An extension or a native-PDF classification is not authority to fetch. */
export function publicCoursePdfUrl(input: string, platformBases: readonly string[], pageOrigin: string): string | null {
  if (!input || input.length > 8192 || /[\u0000-\u0020\u007f\\%]/.test(input)) return null;
  let url: URL; try { url = new URL(input); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.href !== input) return null;
  const origins = new Set([...platformBases, pageOrigin, STORAGE_PROXY_BASE_URL].flatMap(base => {
    try { const value = new URL(base); return value.protocol === "https:" && !value.username && !value.password ? [value.origin] : []; } catch { return []; }
  }));
  if (!origins.has(url.origin)) return null;
  const match = url.pathname.match(/^\/(?:storage\/v1|sb-storage)\/object\/public\/course-files\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(.+\.pdf)$/i);
  if (!match || match[2].split("/").some(part => !/^[A-Za-z0-9_.-]+$/.test(part) || part === "." || part === "..")) return null;
  return url.href;
}
function storageObject(url: string): string { return new URL(url).pathname.replace(/^\/(?:storage\/v1|sb-storage)\/object\/public\//, ""); }
export interface PublicCoursePdfMemory extends VerifiedPdfBytesLease { dispose(): void; }

/** Bounded bytes in memory. No cookies/auth headers, redirects, private locators, external viewers or URL transport to PDF.js. */
export async function loadPublicCoursePdf(input: string, platformBases: readonly string[], pageOrigin: string, signal: AbortSignal): Promise<PublicCoursePdfMemory> {
  const url = publicCoursePdfUrl(input, platformBases, pageOrigin); if (!url) unavailable("source");
  signal.throwIfAborted();
  const abort = new AbortController(); const cancel = () => abort.abort();
  signal.addEventListener("abort", cancel, { once: true });
  let rejectAbort!: (reason: unknown) => void;
  const interrupted = new Promise<never>((_resolve, reject) => { rejectAbort = reject; });
  const onAbort = () => rejectAbort(new PublicCoursePdfUnavailable());
  abort.signal.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(cancel, PUBLIC_COURSE_PDF_LOAD_MS);
  const chunks: Uint8Array[] = []; let reader: ReadableStreamDefaultReader<Uint8Array> | null = null; let body: ReadableStream<Uint8Array> | null = null; let completed = false;
  const bounded = async <T,>(pending: Promise<T>): Promise<T> => {
    if (signal.aborted || abort.signal.aborted) unavailable();
    const value = await Promise.race([pending, interrupted]);
    if (signal.aborted || abort.signal.aborted) unavailable(); return value;
  };
  try {
    const pending = fetch(url, { method: "GET", credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", mode: "cors", cache: "no-store", signal: abort.signal });
    // A transport that ignores abort must not retain a late response body.
    void pending.then(response => { if (abort.signal.aborted) void response.body?.cancel().catch(() => {}); }, () => {});
    const response = await bounded(pending); body = response.body;
    // The existing same-origin storage transport may rewrite /storage/v1 to /sb-storage.
    // Both must still identify exactly the same public object; this is not a new proxy or fallback.
    const finalUrl = publicCoursePdfUrl(response.url, platformBases, pageOrigin);
    if (!response.ok || response.redirected || !finalUrl || storageObject(finalUrl) !== storageObject(url)
      || response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/pdf" || !response.body) unavailable();
    const size = response.headers.get("content-length");
    if (size !== null && (!/^\d+$/.test(size) || Number(size) > PUBLIC_COURSE_PDF_MAX_BYTES)) unavailable("size");
    reader = response.body.getReader(); let total = 0;
    while (true) {
      const result = await bounded(reader.read()); if (result.done) break;
      if (!(result.value instanceof Uint8Array)) unavailable();
      total += result.value.byteLength; if (total > PUBLIC_COURSE_PDF_MAX_BYTES) unavailable("size"); chunks.push(result.value);
    }
    if (total < 5 || size !== null && Number(size) !== total) unavailable();
    const bytes = new Uint8Array(total); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    if (String.fromCharCode(...bytes.subarray(0, 5)) !== "%PDF-") { bytes.fill(0); unavailable(); }
    let disposed = false; completed = true;
    return Object.freeze({ mime: "application/pdf", previewKind: "pdf" as const,
      copyVerifiedPdfBytes() { signal.throwIfAborted(); if (disposed) unavailable(); return bytes.slice(); },
      dispose() { if (!disposed) { disposed = true; bytes.fill(0); } },
    });
  } catch (error) { if (error instanceof PublicCoursePdfUnavailable) throw error; throw new PublicCoursePdfUnavailable(); }
  finally {
    clearTimeout(timer); signal.removeEventListener("abort", cancel); abort.signal.removeEventListener("abort", onAbort);
    if (!completed) { abort.abort(); if (reader) void reader.cancel().catch(() => {}); else void body?.cancel().catch(() => {}); }
    try { reader?.releaseLock(); } catch { /* A cancelled reader may still be settling. */ }
    for (const chunk of chunks) chunk.fill(0);
  }
}
