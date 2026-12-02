import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPublicCoursePdf, publicCoursePdfUrl, PUBLIC_COURSE_PDF_MAX_BYTES, PUBLIC_COURSE_PDF_LOAD_MS } from "../publicCoursePdfPreview";
const api = "https://storage.example.test", app = "https://app.example.test";
const path = "/storage/v1/object/public/course-files/11111111-1111-4111-8111-111111111111/documents/doc_22222222-2222-4222-8222-222222222222.pdf";
const source = api + path;
const ownProxy = "https://api.xn--80aaiswd0ak.xn--p1ai";
const bytes = () => new Uint8Array(new TextEncoder().encode("%PDF-1.7 SYNTHETIC_PUBLIC_MEMORY_ONLY"));
const fetchMock = vi.fn();
function response(options: { url?: string; mime?: string; status?: number; redirected?: boolean; length?: string; chunks?: Uint8Array[]; hang?: boolean; noBody?: boolean } = {}) {
  const chunks = options.chunks ?? [bytes()]; let index = 0;
  const reader = { read: vi.fn(async () => options.hang ? new Promise<never>(() => {}) : index < chunks.length ? { done: false, value: chunks[index++] } : { done: true, value: undefined }), cancel: vi.fn(async () => {}), releaseLock: vi.fn() };
  const body = { getReader: vi.fn(() => reader), cancel: vi.fn(async () => {}) };
  const headers = new Headers({ "content-type": options.mime ?? "application/pdf" }); if (options.length !== undefined) headers.set("content-length", options.length);
  const value = { ok: (options.status ?? 200) === 200, status: options.status ?? 200, url: options.url ?? source, redirected: options.redirected ?? false, headers, body: options.noBody ? null : body } as unknown as Response;
  return { value, body, reader };
}
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
describe("public course PDF admission and bounded memory", () => {
  it.each([source, app + path.replace("/storage/v1/", "/sb-storage/"), ownProxy + path.replace("/storage/v1/", "/sb-storage/")])("accepts only a canonical known public course object: %s", url => expect(publicCoursePdfUrl(url, [api], app)).toBe(url));
  it.each([
    source.replace(api, "https://foreign.example.test"), source.replace("/object/public/", "/object/sign/") + "?token=SYNTHETIC", source + "?token=SYNTHETIC", source.replace("/object/public/", "/object/authenticated/"), source.replace("course-files", "org-documents"), source.replace("course-files", "presentations"), "blob:" + app + "/synthetic", "data:application/pdf,synthetic", source.replace("https:", "http:"), source + "#page=2", source.replace("/documents/", "/documents/../"), source.replace("doc_", "%64oc_"), source.replace("/documents/", "/documents%2f"), source.replace("/11111111-1111-4111-8111-111111111111/", "/not-a-course/"), source.replace(".pdf", ".html"), source.replace("https://", "https://user:password@"), source + "\n",
  ])("rejects an unapproved locator before any network: %s", async url => {
    expect(publicCoursePdfUrl(url, [api], app)).toBeNull(); await expect(loadPublicCoursePdf(url, [api], app, new AbortController().signal)).rejects.toMatchObject({ reason: "source" }); expect(fetchMock).not.toHaveBeenCalled();
  });
  it("uses credential-free nonredirecting fetch, memory copies and explicit disposal", async () => {
    const original = bytes(); const r = response({ chunks: [original], length: String(original.length), mime: "Application/PDF; charset=binary" }); fetchMock.mockResolvedValue(r.value);
    const memory = await loadPublicCoursePdf(source, [api], app, new AbortController().signal);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(source, expect.objectContaining({ method: "GET", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store", mode: "cors", signal: expect.any(AbortSignal) }));
    const one = memory.copyVerifiedPdfBytes(), two = memory.copyVerifiedPdfBytes(); expect(one).toEqual(bytes()); expect(two).toEqual(bytes()); expect(one).not.toBe(two); expect(original.every(v => v === 0)).toBe(true);
    memory.dispose(); memory.dispose(); expect(() => memory.copyVerifiedPdfBytes()).toThrow(); expect(r.reader.releaseLock).toHaveBeenCalledOnce();
  });
  it.each([app, ownProxy])("admits only the same object when the existing transport rewrites storage route/origin: %s", async transportOrigin => {
    const r = response({ url: transportOrigin + path.replace("/storage/v1/", "/sb-storage/") }); fetchMock.mockResolvedValue(r.value);
    const memory = await loadPublicCoursePdf(source, [api], app, new AbortController().signal); expect(memory.previewKind).toBe("pdf"); memory.dispose();
  });
  it.each([{ mime: "text/html" }, { mime: "application/octet-stream" }, { status: 403 }, { redirected: true }, { url: source.replace("doc_", "another_") }, { url: "https://foreign.example.test" + path }, { noBody: true }])("rejects response mismatch without a viewer/fallback: %j", async options => {
    const r = response(options); fetchMock.mockResolvedValue(r.value); await expect(loadPublicCoursePdf(source, [api], app, new AbortController().signal)).rejects.toThrow(); expect(r.reader.read).not.toHaveBeenCalled(); if (!options.noBody) expect(r.body.cancel).toHaveBeenCalled();
  });
  it("holds a large Content-Length without reading the body; upload capacity is unrelated", async () => {
    const r = response({ length: String(PUBLIC_COURSE_PDF_MAX_BYTES + 1) }); fetchMock.mockResolvedValue(r.value); await expect(loadPublicCoursePdf(source, [api], app, new AbortController().signal)).rejects.toMatchObject({ reason: "size" }); expect(r.reader.read).not.toHaveBeenCalled(); expect(r.body.cancel).toHaveBeenCalled();
  });
  it("bounds streamed bytes even when Content-Length is absent or dishonest", async () => {
    const r = response({ chunks: [new Uint8Array(PUBLIC_COURSE_PDF_MAX_BYTES), new Uint8Array([1])] }); fetchMock.mockResolvedValue(r.value);
    await expect(loadPublicCoursePdf(source, [api], app, new AbortController().signal)).rejects.toMatchObject({ reason: "size" }); expect(r.reader.cancel).toHaveBeenCalledOnce();
  });
  it.each([{ chunks: [new Uint8Array(new TextEncoder().encode("<html>NOT_PDF</html>"))] }, { chunks: [] }, { length: "1" }, { length: "-1" }])("rejects invalid signature/empty/truncated body: %j", async options => {
    const r = response(options); fetchMock.mockResolvedValue(r.value); await expect(loadPublicCoursePdf(source, [api], app, new AbortController().signal)).rejects.toThrow();
  });
  it("interrupts a read that ignores abort and cancels its owning stream", async () => {
    const abort = new AbortController(), r = response({ hang: true }); fetchMock.mockResolvedValue(r.value); const pending = loadPublicCoursePdf(source, [api], app, abort.signal); const rejected = expect(pending).rejects.toThrow();
    await vi.waitFor(() => expect(r.reader.read).toHaveBeenCalled()); abort.abort(); await rejected; expect(r.reader.cancel).toHaveBeenCalledOnce(); expect(vi.mocked(fetchMock).mock.calls[0][1].signal.aborted).toBe(true);
  });
  it("bounds a hung fetch and cancels a late response body without accepting it", async () => {
    vi.useFakeTimers(); let resolve!: (r: Response) => void; fetchMock.mockReturnValue(new Promise<Response>(done => { resolve = done; })); const pending = loadPublicCoursePdf(source, [api], app, new AbortController().signal); const rejected = expect(pending).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(PUBLIC_COURSE_PDF_LOAD_MS + 1); await rejected; const late = response(); resolve(late.value); await Promise.resolve(); expect(late.body.cancel).toHaveBeenCalledOnce();
  });
  it("revokes memory access on its caller abort and makes no request for an already aborted caller", async () => {
    const abort = new AbortController(); fetchMock.mockResolvedValue(response().value); const memory = await loadPublicCoursePdf(source, [api], app, abort.signal); abort.abort(); expect(() => memory.copyVerifiedPdfBytes()).toThrow(); memory.dispose(); fetchMock.mockClear(); await expect(loadPublicCoursePdf(source, [api], app, abort.signal)).rejects.toThrow(); expect(fetchMock).not.toHaveBeenCalled();
  });
});
