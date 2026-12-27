import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HelpCenter from "@/pages/HelpCenter";
import { SupportRequestForm } from "@/components/onboarding/SupportRequestForm";
import { HomeView } from "./HomeView";

const external = vi.hoisted(() => vi.fn(() => { throw new Error("Unexpected external action"); }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: external, functions: { invoke: external }, storage: { from: external } },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "fixture" }, userRole: "student" }) }));
vi.mock("@/hooks/useErrorLogger", () => ({ useErrorLogger: () => ({ getRecentErrors: () => [] }) }));
vi.mock("@/hooks/useChatTheme", () => ({ useChatTheme: () => ({ bgId: "test" }) }));
vi.mock("@/components/support/HeaderBackground", () => ({ HeaderBackground: () => null }));
vi.mock("@/components/support/VersionFooter", () => ({ VersionFooter: () => null }));
vi.mock("@/components/landing/FloatingParticles", () => ({ FloatingParticles: () => null }));
vi.mock("@/components/help/HelpTutorials", () => ({ HelpTutorials: () => null }));

const chatEvents: Event[] = [];
function acceptChat(event: Event) {
  event.preventDefault();
  chatEvents.push(event);
}

beforeEach(() => {
  external.mockClear();
  chatEvents.length = 0;
  vi.stubGlobal("fetch", external);
  vi.stubGlobal("open", external);
  vi.stubGlobal("IntersectionObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  window.addEventListener("open-support-chat", acceptChat);
});

afterEach(() => {
  window.removeEventListener("open-support-chat", acceptChat);
  cleanup();
  vi.unstubAllGlobals();
  expect(external).not.toHaveBeenCalled();
});

function RouteProbe() {
  const { pathname, search } = useLocation();
  return <output data-testid="route">{pathname + search}</output>;
}

function supportButtons(count: number) {
  const buttons = screen.queryAllByRole("button", { name: /Написать в поддержку/i });
  expect(buttons.length).toBe(count);
  return buttons;
}

function expectNoInvitation(allowedLinks: string[] = []) {
  const hasInvite = Array.from(document.links).some(link =>
    (/^(?:t\.me|telegram\.me)$/i.test(link.hostname) || link.protocol === "tg:") && !allowedLinks.includes(link.href)
  );
  expect(hasInvite).toBe(false);
  for (const address of allowedLinks) {
    const link = Array.from(document.links).find(a => a.href === address);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link?.rel).toContain("noreferrer");
  }
  expect(/(?:t\.me|telegram\.me)\/(?:\+|joinchat\/)/i.test(document.body.textContent ?? "")).toBe(false);
}

describe("Вход в личную поддержку", () => {
  it("обе кнопки справки открывают личный чат и остаются на той же странице", () => {
    render(<MemoryRouter initialEntries={["/help"]}><HelpCenter /><RouteProbe /></MemoryRouter>);
    expectNoInvitation(["https://t.me/ZXCRU24_bot?start=sintagma_support", "https://t.me/sintagma_rf"]);
    expect(chatEvents).toHaveLength(0);
    supportButtons(2).forEach((button, index) => {
      fireEvent.click(button);
      expect(chatEvents).toHaveLength(index + 1);
      const event = chatEvents[index] as CustomEvent;
      expect(event).toBeInstanceOf(CustomEvent);
      expect(event.detail).toEqual({ privateChat: true });
      expect(event.cancelable).toBe(true);
      expect(event.defaultPrevented).toBe(true);
      expect(screen.getByTestId("route")).toHaveTextContent(/^\/help$/);
    });
  });

  it("кнопка модальной справки вызывает закрытие диалога и открывает личный чат", () => {
    const onOpenSupport = vi.fn();
    render(<MemoryRouter><HelpCenter isModal onOpenSupport={onOpenSupport} /></MemoryRouter>);
    fireEvent.click(supportButtons(1)[0]);
    expect(onOpenSupport).toHaveBeenCalledOnce();
    expect(chatEvents).toHaveLength(1);
    expect((chatEvents[0] as CustomEvent).detail).toEqual({ privateChat: true });
    expect(chatEvents[0].defaultPrevented).toBe(true);
    expectNoInvitation(["https://t.me/ZXCRU24_bot?start=sintagma_support"]);
  });

  it("без активного виджета отправляет на внутреннюю страницу личной поддержки", () => {
    window.removeEventListener("open-support-chat", acceptChat);
    render(<MemoryRouter initialEntries={["/help"]}><HelpCenter /><RouteProbe /></MemoryRouter>);
    fireEvent.click(supportButtons(2)[0]);
    expect(screen.getByTestId("route")).toHaveTextContent(/^\/help\?chat=support$/);
  });

  it("ссылка из формы открывает поддержку отдельно, сохраняя текст и вложение", () => {
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL() { return "blob:local-screenshot"; }
      static revokeObjectURL() {}
    });
    const { container } = render(<MemoryRouter><SupportRequestForm /></MemoryRouter>);
    const description = screen.getByPlaceholderText("Опишите проблему или ошибку...");
    const send = screen.getByRole("button", { name: "Отправить" });
    expect(send).toBeDisabled();
    fireEvent.change(description, { target: { value: "Проверка формы" } });
    expect(send).toBeEnabled();
    const file = new File(["fixture"], "fixture.png", { type: "image/png" });
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input).toHaveAttribute("accept", "image/*");
    expect(screen.getByRole("button", { name: "Скриншот" })).toBeEnabled();
    fireEvent.change(input, { target: { files: [file] } });
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "/help?chat=support");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")?.split(/\s+/)).toContain("noopener");
    link.addEventListener("click", event => event.preventDefault(), { once: true });
    fireEvent.click(link);
    expect(description).toHaveValue("Проверка формы");
    expect(screen.getByAltText("Скриншот")).toHaveAttribute("src", "blob:local-screenshot");
    expect(input.files?.[0]).toBe(file);
    expectNoInvitation();
  });

  it("на стартовом экране одна кнопка поддержки непосредственно вызывает onWrite", () => {
    const onWrite = vi.fn();
    render(<MemoryRouter><HomeView onClose={vi.fn()} onWrite={onWrite}
      status="ai" messages={[]} hasHistory={false} /></MemoryRouter>);
    expectNoInvitation();
    fireEvent.click(supportButtons(1)[0]);
    expect(onWrite).toHaveBeenCalledOnce();
    expect(chatEvents).toHaveLength(0);
  });
});
