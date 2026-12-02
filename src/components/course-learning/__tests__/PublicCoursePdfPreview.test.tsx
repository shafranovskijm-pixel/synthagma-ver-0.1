// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PublicCoursePdfPreview } from "../PublicCoursePdfPreview";
import type { VerifiedPdfBytesLease } from "@/lib/selectedPdfCanvas";
const m = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock("@/lib/selectedPdfCanvas", () => ({ openSelectedPdf: (...args: unknown[]) => m.open(...args) }));
const api = "https://storage.example.test", prefix = api + "/storage/v1/object/public/course-files/11111111-1111-4111-8111-111111111111/documents/";
const sourceA = prefix + "a.pdf", sourceB = prefix + "b.pdf";
const fetchMock = vi.fn();
function deferred<T>() { let resolve!: (value: T) => void; return { promise: new Promise<T>(done => { resolve = done; }), resolve: (value: T) => resolve(value) }; }
function response(url: string, extra: { mime?: string; length?: string } = {}) {
  let sent = false; const data = new Uint8Array(new TextEncoder().encode("%PDF-1.7 SYNTHETIC_PUBLIC_PREVIEW"));
  const body = { cancel: vi.fn(async () => {}), getReader: () => ({ read: async () => sent ? { done: true } : (sent = true, { done: false, value: data }), cancel: vi.fn(async () => {}), releaseLock: vi.fn() }) };
  const headers = new Headers({ "content-type": extra.mime ?? "application/pdf" }); if (extra.length) headers.set("content-length", extra.length);
  return { value: { ok: true, url, redirected: false, headers, body } as unknown as Response, body };
}
function session() { return { pages: 2, render: vi.fn(async (canvas: HTMLCanvasElement) => { canvas.width = 120; canvas.height = 160; }), close: vi.fn() }; }
beforeEach(() => { vi.stubEnv("VITE_SUPABASE_URL", api); vi.stubGlobal("fetch", fetchMock); fetchMock.mockReset().mockImplementation(async (url: string) => response(url).value); m.open.mockReset().mockImplementation(async (memory: VerifiedPdfBytesLease) => { expect(Array.from(memory.copyVerifiedPdfBytes().subarray(0, 5))).toEqual([37, 80, 68, 70, 45]); return session(); }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const open = () => fireEvent.click(screen.getByRole("button", { name: "Открыть документ" }));
const ready = () => waitFor(() => expect(screen.getByRole("img").className).not.toContain("hidden"));
describe("public PDF preview intent and lifecycle", () => {
  it("waits for explicit Open, uses verified bytes, pages and cleans up without browser/external viewer", async () => {
    const s = session(); m.open.mockResolvedValue(s); const view = render(<PublicCoursePdfPreview sourceUrl={sourceA} title="Synthetic A" />);
    expect(fetchMock).not.toHaveBeenCalled(); expect(m.open).not.toHaveBeenCalled(); open(); await ready();
    expect(fetchMock).toHaveBeenCalledOnce(); expect(m.open).toHaveBeenCalledWith(expect.objectContaining({ mime: "application/pdf", previewKind: "pdf" }), expect.any(AbortSignal));
    expect(screen.getByText("Страница 1 из 2")).toBeInTheDocument(); fireEvent.click(screen.getByRole("button", { name: "Далее" }));
    await waitFor(() => expect(s.render).toHaveBeenLastCalledWith(expect.any(HTMLCanvasElement), 2, expect.any(AbortSignal)));
    expect(view.container.querySelector("iframe,object,embed,a[href]")).toBeNull(); const signal = m.open.mock.calls[0][1]; view.unmount(); expect(signal.aborted).toBe(true); expect(s.close).toHaveBeenCalled();
  });
  it("does not refetch or close a public session on ordinary rerender/focus", async () => {
    const s = session(); m.open.mockResolvedValue(s); const view = render(<PublicCoursePdfPreview sourceUrl={sourceA} title="A" initiallyOpen />); await ready();
    view.rerender(<PublicCoursePdfPreview sourceUrl={sourceA} title="A label" initiallyOpen />); fireEvent.focus(window); await act(async () => {});
    expect(fetchMock).toHaveBeenCalledOnce(); expect(m.open).toHaveBeenCalledOnce(); expect(s.close).not.toHaveBeenCalled(); expect(screen.getByRole("img")).toHaveAttribute("aria-label", "A label · страница 1");
  });
  it.each(["https://foreign.example/a.pdf", sourceA + "?token=SYNTHETIC", sourceA.replace("/object/public/", "/object/sign/"), "blob:https://storage.example.test/synthetic"])("never fetches an external/private locator: %s", async source => {
    const view = render(<PublicCoursePdfPreview sourceUrl={source} title="Held" initiallyOpen downloadAvailable={false} />); await act(async () => {});
    expect(fetchMock).not.toHaveBeenCalled(); expect(m.open).not.toHaveBeenCalled(); expect(screen.getByRole("status")).toHaveTextContent("Попросите организатора"); expect(view.container.querySelector("iframe,object,embed,a[href]")).toBeNull();
  });
  it("gives an honest8MiB fallback and never feeds oversize bytes to the renderer", async () => {
    fetchMock.mockResolvedValue(response(sourceA, { length: String(8 * 1024 * 1024 + 1) }).value); render(<PublicCoursePdfPreview sourceUrl={sourceA} title="Large" />); open();
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("до 8 МБ")); expect(screen.getByRole("status")).toHaveTextContent("Скачать"); expect(m.open).not.toHaveBeenCalled();
  });
  it("reports non-PDF responses with no native fallback; retry is explicit", async () => {
    fetchMock.mockResolvedValueOnce(response(sourceA, { mime: "text/html" }).value); const view = render(<PublicCoursePdfPreview sourceUrl={sourceA} title="A" />); open();
    await waitFor(() => expect(screen.getByRole("button", { name: "Повторить" })).toBeInTheDocument()); expect(fetchMock).toHaveBeenCalledOnce(); expect(m.open).not.toHaveBeenCalled(); expect(view.container.querySelector("iframe,object,embed")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Повторить" })); await ready(); expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("aborts A, waits for a new explicit B intent and ignores late A fetch without clearing B", async () => {
    const old = deferred<Response>(); fetchMock.mockReturnValueOnce(old.promise); const view = render(<PublicCoursePdfPreview sourceUrl={sourceA} title="A" />); open(); await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce()); const oldSignal = fetchMock.mock.calls[0][1].signal;
    view.rerender(<PublicCoursePdfPreview sourceUrl={sourceB} title="B" />); expect(oldSignal.aborted).toBe(true); expect(fetchMock).toHaveBeenCalledOnce(); open(); await ready(); const bCanvas = screen.getByRole("img") as HTMLCanvasElement;
    const late = response(sourceA); await act(async () => { old.resolve(late.value); }); expect(late.body.cancel).toHaveBeenCalled(); expect(m.open).toHaveBeenCalledOnce(); expect(bCanvas.width).toBe(120); expect(bCanvas.className).not.toContain("hidden"); expect(bCanvas).toHaveAttribute("aria-label", "B · страница 1");
  });
  it("fences A→B→A and closes a late old decoder instead of reviving it", async () => {
    const old = deferred<ReturnType<typeof session>>(), fresh = session(); m.open.mockReturnValueOnce(old.promise).mockResolvedValueOnce(fresh); const view = render(<PublicCoursePdfPreview sourceUrl={sourceA} title="First A" />); open(); await waitFor(() => expect(m.open).toHaveBeenCalledOnce());
    view.rerender(<PublicCoursePdfPreview sourceUrl={sourceB} title="B" />); view.rerender(<PublicCoursePdfPreview sourceUrl={sourceA} title="New A" />); open(); await ready(); const stale = session(); await act(async () => { old.resolve(stale); });
    expect(stale.close).toHaveBeenCalledOnce(); expect(stale.render).not.toHaveBeenCalled(); expect(screen.getByRole("img").className).not.toContain("hidden"); expect(fresh.render).toHaveBeenCalledOnce();
  });
  it("closes late decoder resolution after unmount and does not render it", async () => {
    const old = deferred<ReturnType<typeof session>>(); m.open.mockReturnValueOnce(old.promise); const view = render(<PublicCoursePdfPreview sourceUrl={sourceA} title="A" initiallyOpen />); await waitFor(() => expect(m.open).toHaveBeenCalledOnce()); view.unmount(); const late = session(); await act(async () => { old.resolve(late); }); expect(late.close).toHaveBeenCalledOnce(); expect(late.render).not.toHaveBeenCalled();
  });
  it("hides a failed page and offers retry without a URL/Office/Google fallback", async () => {
    const s = session(); s.render.mockRejectedValue(new Error("SYNTHETIC_RENDER_FAILURE")); m.open.mockResolvedValue(s); const view = render(<PublicCoursePdfPreview sourceUrl={sourceA} title="A" initiallyOpen />);
    await screen.findByRole("button", { name: "Повторить" }); expect(screen.getByRole("img").className).toContain("hidden"); expect(view.container.innerHTML).not.toMatch(/iframe|officeapps|docs.google/); expect(fetchMock).toHaveBeenCalledOnce();
  });
});
