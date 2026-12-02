// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentBlock } from "../DocumentBlock";
import { BlockRenderer } from "../../../BlockRenderer";
import { blocksToJson, parseLessonContent } from "../../../parsers";
import type { ContentBlock } from "../../../types";
const m = vi.hoisted(() => ({ from: vi.fn(), upload: vi.fn(), open: vi.fn(), error: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { storage: { from: m.from } } }));
vi.mock("@/lib/selectedPdfCanvas", () => ({ openSelectedPdf: (...args: unknown[]) => m.open(...args) }));
vi.mock("sonner", () => ({ toast: { error: m.error } }));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock("@/mobile/NativeWebMaterial", () => ({ NativeWebMaterial: () => null }));
vi.mock("@/components/course-builder/VideoPreviewInline", () => ({ VideoPreviewInline: () => null }));
vi.mock("@/components/course-builder/block-editor/FormulaRender", () => ({ FormulaRender: () => null }));
vi.mock("@/utils/proxyFetch", () => ({ proxiedAssetUrl: (value: string) => value }));
const api = "https://storage.example.test", course = "11111111-1111-4111-8111-111111111111";
const initial = { id: "synthetic-document", type: "document", content: "", documentUrl: "", documentName: "" } as ContentBlock;
function body(url: string, length?: number) {
  let read = false; const bytes = new Uint8Array(new TextEncoder().encode("%PDF-1.7 SYNTHETIC_ORIGINAL"));
  const headers = new Headers({ "content-type": "application/pdf" }); if (length) headers.set("content-length", String(length));
  return { ok: true, url, redirected: false, headers, body: { cancel: async () => {}, getReader: () => ({ read: async () => read ? { done: true } : (read = true, { done: false, value: bytes }), cancel: async () => {}, releaseLock: () => {} }) } } as unknown as Response;
}
function Harness({ update }: { update: (value: Partial<ContentBlock>) => void }) { const [block, setBlock] = useState(initial); return <DocumentBlock block={block} courseId={course} onUpdate={value => { update(value); setBlock(previous => ({ ...previous, ...value })); }} />; }
beforeEach(() => { vi.stubEnv("VITE_SUPABASE_URL", api); m.upload.mockReset().mockResolvedValue({ error: null }); m.from.mockReset().mockReturnValue({ upload: m.upload }); m.error.mockClear(); vi.stubGlobal("fetch", vi.fn(async (url: string) => body(url))); m.open.mockReset().mockImplementation(async (memory: { copyVerifiedPdfBytes: () => Uint8Array }) => { expect(Array.from(memory.copyVerifiedPdfBytes().subarray(0, 5))).toEqual([37, 80, 68, 70, 45]); return { pages: 2, close: vi.fn(), render: vi.fn(async (canvas: HTMLCanvasElement) => { canvas.width = 120; canvas.height = 160; }) }; }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe("PDF File block memory renderer integration", () => {
  it("uploads the original once, keeps URL/name/serialization and activates memory preview without an iframe", async () => {
    const update = vi.fn(), view = render(<Harness update={update} />); const file = new File(["%PDF-1.7 SYNTHETIC_ORIGINAL"], "Учебный материал.pdf", { type: "application/pdf" });
    fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [file] } }); await waitFor(() => expect(update).toHaveBeenCalledOnce());
    expect(m.from).toHaveBeenCalledExactlyOnceWith("course-files"); expect(m.upload.mock.calls[0][1]).toBe(file); expect(m.upload.mock.calls[0][2]).toEqual({ upsert: true });
    const value = update.mock.calls[0][0]; expect(Object.keys(value).sort()).toEqual(["documentName", "documentUrl"]); expect(value.documentUrl).toBe(api + "/storage/v1/object/public/course-files/" + m.upload.mock.calls[0][0]); expect(value.documentName).toBe(file.name);
    expect(fetch).not.toHaveBeenCalled(); expect(screen.getByRole("link", { name: "Скачать" })).toHaveAttribute("href", value.documentUrl); fireEvent.click(screen.getByRole("button", { name: "Открыть документ" }));
    await waitFor(() => expect(screen.getByText("Страница 1 из 2")).toBeInTheDocument()); expect(view.container.querySelector("iframe,object,embed")).toBeNull(); expect(update).toHaveBeenCalledOnce(); expect(fetch).toHaveBeenCalledOnce();
    const content = blocksToJson([{ ...initial, ...value }], JSON.stringify([initial])); const hydrated = parseLessonContent(content); expect(hydrated[0].documentUrl).toBe(value.documentUrl); expect(hydrated[0].documentName).toBe(file.name); expect(blocksToJson(hydrated, content)).toBe(content);
  });
  it("readonly lesson waits for explicit Open and uses the same bounded memory viewer", async () => {
    const source = api + "/storage/v1/object/public/course-files/" + course + "/documents/existing.pdf"; const view = render(<BlockRenderer blocks={[{ ...initial, documentUrl: source, documentName: "Existing.pdf" }]} />);
    expect(fetch).not.toHaveBeenCalled(); expect(view.container.querySelector("iframe")).toBeNull(); fireEvent.click(screen.getByRole("button", { name: "Открыть документ" }));
    await waitFor(() => expect(screen.getByText("Страница 1 из 2")).toBeInTheDocument()); expect(m.open).toHaveBeenCalledOnce(); expect(screen.getByRole("link", { name: "Скачать" })).toHaveAttribute("href", source);
  });
  it("preserves uploads between8and50MiB while giving an honest preview8MiB fallback", async () => {
    const update = vi.fn(), view = render(<Harness update={update} />); const file = new File(["SYNTHETIC"], "Large.pdf", { type: "application/pdf" }); Object.defineProperty(file, "size", { value: 9 * 1024 * 1024 });
    fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [file] } }); await waitFor(() => expect(update).toHaveBeenCalledOnce());
    vi.mocked(fetch).mockImplementation(async input => body(String(input), 9 * 1024 * 1024)); fireEvent.click(screen.getByRole("button", { name: "Открыть документ" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("до 8 МБ")); expect(screen.getByRole("link", { name: "Скачать" })).toBeInTheDocument(); expect(m.open).not.toHaveBeenCalled(); expect(m.error).not.toHaveBeenCalled();
  });
  it("leaves an existing signed/private PDF locator as an original action without fetching or external viewer", async () => {
    const source = api + "/storage/v1/object/sign/course-files/" + course + "/private.pdf?token=SYNTHETIC_PRIVATE"; const view = render(<DocumentBlock block={{ ...initial, documentUrl: source, documentName: "Private.pdf" }} courseId={course} onUpdate={vi.fn()} />);
    expect(screen.getByRole("link", { name: "Скачать" })).toHaveAttribute("href", source); expect(screen.queryByRole("button", { name: "Открыть документ" })).toBeNull(); expect(fetch).not.toHaveBeenCalled(); expect(view.container.innerHTML).not.toMatch(/iframe|officeapps|docs.google/);
  });
});
