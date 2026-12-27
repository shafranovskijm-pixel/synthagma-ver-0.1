import { createContext, StrictMode, useContext } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLATFORM_CONTACTS } from "../../../supabase/functions/_shared/platform-support-contacts";
import { displayedSupportText, openPrivateSupport, SUPPORT_CHAT_PATH } from "./privateSupport";
import { SupportChatWidget } from "./SupportChatWidget";
import { CONVERSATION_ID_KEY } from "./utils";

const state = vi.hoisted(() => ({
  loading: false, user: null as null | { id: string }, native: false,
  invoke: vi.fn(), lookup: vi.fn(), write: vi.fn(),
}));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => state.native } }));
const AuthLoading = createContext(false);
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: state.user, loading: useContext(AuthLoading) }) }));
vi.mock("@/hooks/useChatTheme", () => ({ useChatTheme: () => ({ theme: { accent: "230 60% 50%" } }) }));
vi.mock("@/components/support/HeaderBackground", () => ({ HeaderBackground: () => null }));
vi.mock("@/components/support/VersionFooter", () => ({ VersionFooter: () => null }));
vi.mock("@/components/ui/SigmaLogo", () => ({ SigmaLogo: () => null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: state.invoke },
    from: () => ({
      select() { return this; }, eq() { return this; }, neq() { return this; },
      order() { return this; }, limit() { return this; }, maybeSingle: state.lookup,
      insert: state.write, update: state.write,
    }),
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    removeChannel: vi.fn(),
  },
}));

function Probe() {
  const { pathname, search, hash } = useLocation();
  return <output>{pathname + search + hash}</output>;
}
const app = (path: string = SUPPORT_CHAT_PATH) => (
  <AuthLoading.Provider value={state.loading}>
    <MemoryRouter initialEntries={[path]}><Probe /><SupportChatWidget /></MemoryRouter>
  </AuthLoading.Provider>
);
const box = () => screen.getByLabelText("Сообщение в поддержку");
const legacy = "Чат поддержки в Telegram: [Написать](https://t.me/+EXAMPLE_ONLY)";
const history = (status = "ai") => ({ data: {
  status, conversationId: "existing", unread_for_user: 1,
  messages: [{ id: "original", role: "ai", content: legacy }],
} });
beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
  state.loading = state.native = false;
  state.user = null;
  state.lookup.mockResolvedValue({ data: { id: "existing" } });
  state.invoke.mockResolvedValue(history());
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("private support entry", () => {
  it("uses the published address, consumes only chat, and never sends from a link", async () => {
    expect(PLATFORM_CONTACTS.supportChat).toBe("https://синтагма.рф" + SUPPORT_CHAT_PATH);
    render(<StrictMode>{app("/help?utm_source=news&chat=support&message=no&operator=true&conversationId=ignore#faq")}</StrictMode>);
    expect(screen.getByText("/help?utm_source=news&message=no&operator=true&conversationId=ignore#faq")).toBeVisible();
    expect(box()).toHaveValue("");
    expect(box()).toBeEnabled();
    expect(screen.queryByText("Связаться с оператором")).toBeNull();
    fireEvent.change(box(), { target: { value: "Черновик" } });
    fireEvent.click(screen.getByLabelText("Закрыть чат"));
    expect(screen.queryByRole("textbox")).toBeNull();
    act(() => { expect(openPrivateSupport()).toBe(true); expect(openPrivateSupport()).toBe(true); });
    expect(box()).toHaveValue("Черновик");
    expect(state.invoke).not.toHaveBeenCalled();
    expect(state.write).not.toHaveBeenCalled();
    expect(localStorage.getItem(CONVERSATION_ID_KEY)).toBeNull();
  });
  it.each(["/help", "/login?chat=support", "/?chat=support", "/help?chat=operator", "/help?chat=support&chat=support"])(
    "does not auto-open at %s", path => {
      render(app(path));
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(state.invoke).not.toHaveBeenCalled();
    });
  it("leaves native navigation alone", () => {
    state.native = true;
    render(app());
    expect(screen.queryByRole("textbox")).toBeNull();
  });
  it("waits for the authenticated identity, ignores guest state and only reads the owner's history", async () => {
    state.loading = true;
    localStorage.setItem(CONVERSATION_ID_KEY, "different");
    const root = render(app());
    expect(state.invoke).not.toHaveBeenCalled();
    state.user = { id: "fixture" };
    state.loading = false;
    root.rerender(app());
    expect(box()).toBeDisabled();
    await waitFor(() => expect(box()).toBeEnabled());
    expect(state.invoke).toHaveBeenCalledOnce();
    expect(state.invoke.mock.calls[0][1].body).toEqual({ action: "history", conversationId: "existing" });
    expect(state.write).not.toHaveBeenCalled();
    expect(screen.getByText(/Вы уже в личном чате/)).toBeVisible();
    expect(document.querySelector('a[href*="t.me"]')).toBeNull();
    fireEvent.click(screen.getByLabelText("Назад"));
    expect(screen.getByText(/Вы уже в личном чате/)).toBeVisible();
    expect(document.body.textContent).not.toContain("EXAMPLE_ONLY");
  });
  it("retries a failed guest read without opening a new conversation", async () => {
    localStorage.setItem(CONVERSATION_ID_KEY, "existing");
    state.invoke.mockResolvedValueOnce({ error: { context: { status: 503 } } });
    render(app());
    fireEvent.click(await screen.findByText("Повторить"));
    expect(box()).toBeDisabled();
    await waitFor(() => expect(box()).toBeEnabled());
    expect(state.invoke.mock.calls.map(c => c[1].body.action)).toEqual(["history", "history"]);
    expect(localStorage.getItem(CONVERSATION_ID_KEY)).toBe("existing");
  });
  it("a closed guest ticket can be followed by an empty draft without creating or changing any ticket", async () => {
    localStorage.setItem(CONVERSATION_ID_KEY, "existing");
    state.invoke.mockResolvedValue(history("closed"));
    render(app());
    fireEvent.click(await screen.findByText("Начать новый диалог"));
    expect(box()).toBeEnabled();
    expect(box()).toHaveValue("");
    expect(state.invoke).toHaveBeenCalledOnce();
    expect(state.invoke.mock.calls[0][1].body.action).toBe("history");
    expect(state.write).not.toHaveBeenCalled();
  });
  it("prevents a second send during one manually submitted draft (mock only)", async () => {
    render(app());
    state.invoke.mockReturnValue(new Promise(() => {}));
    fireEvent.change(box(), { target: { value: "Локальный пример" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(state.invoke).toHaveBeenCalledOnce();
  });
  it("keeps normal contact lines, news and human messages intact", () => {
    const safe = "Поддержка: " + PLATFORM_CONTACTS.supportEmail + "\nНовости https://t.me/sintagma_rf";
    for (const role of ["operator", "user"] as const) {
      expect(displayedSupportText({ role, content: legacy })).toBe(legacy);
    }
    for (const content of [legacy, "t.me/+EXAMPLE", "https://telegram.me/joinchat/EXAMPLE", "Telegram поддержки"]) {
      const result = displayedSupportText({ role: "system", content: safe + "\n" + content });
      expect(result).toContain(safe);
      expect(result).not.toContain(content);
    }
  });
});
