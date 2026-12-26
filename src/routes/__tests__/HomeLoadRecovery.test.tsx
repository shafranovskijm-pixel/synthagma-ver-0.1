import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { Suspense } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lazyWithRetry } from "@/utils/lazyWithRetry";

const state = vi.hoisted(() => ({ auth: {}, active: false, key: "default", native: false, offer: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => state.auth }));
vi.mock("@/contexts/BackgroundUploadsContext", () => ({ useBackgroundUploads: () => ({ hasActive: state.active }) }));
vi.mock("react-router-dom", () => ({ useLocation: () => ({ key: state.key }) }));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => state.native } }));
vi.mock("@/utils/applicationUpdatePrompt", () => ({ applicationUpdates: { available: state.offer } }));

const origin = "https://example.test";
const home = "/?__sintagma_home=1";
const guard = "sintagma_home_recovery_attempted";
const navigate = vi.fn();
const request = vi.fn();
const entry = { type: "navigate", name: origin + "/" };
const script = document.createElement("script");
script.type = "module";
script.setAttribute("src", "/assets/index-previous.js");
const documentFor = (file: string) => '<script type="module" crossorigin src="/assets/' + file + '"></script>';
const response = (html: string) => new Response(html, { headers: { "content-type": "text/html; charset=UTF-8" } });

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubGlobal("location", { origin, href: origin + "/", replace: navigate });
  vi.stubGlobal("fetch", request);
  Object.assign(entry, { type: "navigate", name: origin + "/" });
  Object.defineProperty(performance, "getEntriesByType", { configurable: true, value: () => [entry] });
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  request.mockImplementation(async () => response(documentFor("index-current.js")));
  state.auth = { user: null, session: null, authError: null, loading: false };
  state.key = "default";
  state.active = state.native = false;
  document.head.append(script);
});

afterEach(() => {
  cleanup();
  window.dispatchEvent(new Event("pagehide"));
  script.remove();
  sessionStorage.removeItem(guard);
  sessionStorage.removeItem("TEST-session");
  localStorage.removeItem("TEST-answers");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

async function failedHome() {
  const { HomeLoadRecovery } = await import("../HomeLoadRecovery");
  const load = vi.fn().mockRejectedValue(new TypeError(
    "Failed to fetch dynamically imported module: https://example.test/assets/Index-mgsDU47m.js",
  ));
  const Home = lazyWithRetry(load, HomeLoadRecovery);
  return { load, view: <Suspense fallback={<p>Загрузка</p>}><Home /></Suspense> };
}

async function settle() {
  await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
}

describe("recovery limited to a failed public home import", () => {
  it("tries the import twice, verifies a newer shell and replaces the first empty visit only once", async () => {
    sessionStorage.setItem("TEST-session", "unchanged");
    localStorage.setItem("TEST-answers", "pending");
    const { load, view } = await failedHome();
    render(view);
    await settle();
    expect(load).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenCalledExactlyOnceWith(home, expect.objectContaining({
      credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
    }));
    expect(navigate).toHaveBeenCalledExactlyOnceWith(home);
    expect(state.offer).not.toHaveBeenCalled();
    cleanup();
    render((await failedHome()).view);
    await settle();
    expect(request).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem("TEST-session")).toBe("unchanged");
    expect(localStorage.getItem("TEST-answers")).toBe("pending");
  });

  it("keeps a sibling draft and checkbox mounted while offering a clean new tab", async () => {
    const { view } = await failedHome();
    render(<><textarea aria-label="Черновик" /><input type="checkbox" defaultChecked />{view}</>);
    const field = screen.getByRole("textbox");
    fireEvent.change(field, { target: { value: "Не отправлено" } });
    await settle();
    expect(screen.getByRole("textbox")).toBe(field);
    expect(field).toHaveValue("Не отправлено");
    expect(screen.getByRole("checkbox")).toBeChecked();
    const link = screen.getByRole("link", { name: "Открыть главную в новой вкладке" });
    expect(link).toHaveAttribute("href", home);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(request).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it.each([
    ["authentication pending", () => { state.auth = { loading: true }; }],
    ["signed in", () => { state.auth = { user: {}, session: {} }; }],
    ["uncertain identity", () => { state.auth = { authError: "SESSION_UNAVAILABLE" }; }],
    ["upload", () => { state.active = true; }],
    ["SPA transition", () => { state.key = "new"; }],
    ["return to a course", () => { entry.name = origin + "/student"; }],
    ["back button", () => { entry.type = "back_forward"; }],
    ["recovery URL", () => { entry.name = origin + home; }],
    ["private entry", () => { vi.stubGlobal("__sintagmaPrivateEntry", true); }],
    ["legacy login", () => { vi.stubGlobal("__sintagmaLegacyLoginEntry", true); }],
    ["native app", () => { state.native = true; }],
    ["offline", () => { vi.spyOn(navigator, "onLine", "get").mockReturnValue(false); }],
    ["blocked storage", () => { vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw Error("blocked"); }); }],
  ] as const)("requires a manual action for %s", async (_, setup) => {
    setup();
    render((await failedHome()).view);
    await settle();
    expect(screen.getByRole("link")).toHaveAttribute("href", home);
    expect(request).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it.each(["interaction", "timeout", "unmount", "switch account"] as const)(
    "rechecks safety after a delayed response with %s", async reason => {
      let finish!: (value: Response) => void;
      request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
      const { view } = await failedHome();
      const mounted = render(view);
      await settle();
      expect(request).toHaveBeenCalledTimes(1);
      if (reason === "interaction") fireEvent.keyDown(document, { key: "Tab" });
      if (reason === "timeout") await act(async () => { await vi.advanceTimersByTimeAsync(4100); });
      if (reason === "unmount") mounted.unmount();
      if (reason === "switch account") {
        state.auth = { user: {} };
        const { HomeLoadRecovery } = await import("../HomeLoadRecovery");
        mounted.rerender(<HomeLoadRecovery />);
      }
      finish(response(documentFor("index-current.js")));
      await settle();
      expect(navigate).not.toHaveBeenCalled();
    },
  );

  it.each([documentFor("index-previous.js"), "<h1>Gateway</h1>", '<script type="module" src="https://other.example/app.js">'])(
    "does not navigate on an unchanged or invalid reply %s", async html => {
      request.mockImplementationOnce(async () => response(html));
      render((await failedHome()).view);
      await settle();
      expect(request).toHaveBeenCalledTimes(1);
      expect(navigate).not.toHaveBeenCalled();
    },
  );

  it("strips only the recovery marker before tracking without redirecting the document", () => {
    const html = readFileSync("index.html", "utf8");
    const bootstrap = html.match(/<script id="sintagma-privacy-bootstrap">([\s\S]*?)<\/script>/)![1];
    const location = new URL(origin + home);
    const history = { state: { preserved: true }, replaceState: vi.fn((_, __, href) => { location.href = new URL(href, origin).href; }) };
    const page = { location, history, document: { referrer: "" }, URL, URLSearchParams, window: {} };
    runInNewContext(bootstrap, page);
    expect(history.replaceState).toHaveBeenCalledExactlyOnceWith({ preserved: true }, "", "/");
    expect(page.window).toMatchObject({ __sintagmaTrackingUrl: origin + "/" });
  });
});
