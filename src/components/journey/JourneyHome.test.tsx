import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JourneyHome } from "./JourneyHome";

vi.mock("@/hooks/usePublicCourseCatalog", () => ({
  usePublicCourseCatalog: () => ({ data: undefined, failureCount: 0 }),
}));
vi.mock("@/components/ui/ScrollToTop", () => ({ ScrollToTop: () => null }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function home() {
  render(<MemoryRouter><JourneyHome /></MemoryRouter>);
}

describe("public journey", () => {
  it("preserves the public entry points and opens the AI chapter from the hero", () => {
    home();
    expect(within(screen.getByRole("banner")).getByRole("link", { name: "Войти" })).toHaveAttribute("href", "/login");
    expect(screen.getByRole("link", { name: "Запросить показ" })).toHaveAttribute("href", "/demonstration");
    fireEvent.click(screen.getByRole("link", { name: /Составьте план курса/ }));
    expect(screen.getByRole("tab", { name: "Курс с ИИ" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("button", { name: "Меню" }));
    const navigation = screen.getByRole("navigation", { name: "Разделы" });
    fireEvent.click(within(navigation).getByRole("link", { name: "Магазин" }));
    expect(screen.getByRole("button", { name: "Меню" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("tab", { name: "Магазин" })).toHaveAttribute("aria-selected", "true");
  });

  it("shows a single footer with the primary number, published support address and direct links", () => {
    home();
    const footer = screen.getByRole("contentinfo");
    expect(screen.queryByRole("navigation", { name: "Быстрые ссылки" })).toBeNull();
    expect(footer.querySelector("canvas")).toBeNull();
    expect(footer.querySelector('a[href*="9247213424"]')).toBeNull();
    expect(footer.textContent).not.toContain("(924)");
    for (const [name, href] of [
      ["8 (914) 721-34-24", "tel:89147213424"], ["sintagma@dotmail.com", "mailto:sintagma@dotmail.com"],
      ["Магазин курсов", "/rostechnadzor-courses#catalog"], ["Тарифы", "#pricing"],
      ["Оферта", "/documents/paid-plan-offer"], ["Персональные данные", "/documents/personal-data-policy"],
      ["Все документы", "/documents"], ["Войти", "/login"],
    ]) expect(within(footer).getByRole("link", { name })).toHaveAttribute("href", href);
  });

  it("keeps all secondary routes within one panel and provides help and diagnostics", () => {
    home();
    const footer = within(screen.getByRole("contentinfo"));
    const open = (name: string) => {
      const button = footer.getByRole("button", { name });
      const dialog = button.nextElementSibling as HTMLDialogElement;
      dialog.showModal = () => { dialog.open = true; };
      dialog.close = () => { dialog.open = false; };
      fireEvent.click(button);
      return within(footer.getByRole("dialog", { name }));
    };
    const more = open("Ещё");
    expect(more.getByRole("link", {name: "Регистрация организации"})).toHaveAttribute("href", "/register-organization");
    expect(more.getByRole("link", {name: "Коммерческое предложение"})).toHaveAttribute("href", "/proposal/platform");
    expect(more.getAllByRole("link").map(link => link.getAttribute("href"))).toEqual([
      "/proposal/platform", "/register-organization", "#product", "/presentation", "/install", "/partner", "/blog",
      "/about", "/auto-schools", "/mailing", "/documents/user-agreement", "/documents/cookie-policy",
      "mailto:shafranovskij.m@gmail.com", "https://24zxc.ru",
    ]);
    fireEvent.click(more.getByRole("button", { name: "Закрыть" }));
    expect(footer.queryByRole("dialog")).toBeNull();
    const help = open("Помощь");
    expect(help.getByRole("link", {name: "Проверить соединение"})).toHaveAttribute("href", "/connection-check");
    const instructions = help.getByRole("link", {name: "Инструкции и обучение"});
    expect(instructions).toHaveAttribute("href", "/help");
    fireEvent.click(instructions);
    expect(footer.queryByRole("dialog")).toBeNull();
  });

  it("has no video source before a click, seeks on metadata and pauses on close", () => {
    home();
    const film = document.querySelector("video")!;
    expect(film.hasAttribute("src")).toBe(false);
    expect(film.querySelector("source")).toBeNull();
    expect(film.preload).toBe("none");
    const modal = document.querySelector<HTMLDialogElement>("#player")!;
    modal.showModal = () => { modal.open = true; };
    modal.close = () => { modal.open = false; fireEvent(modal, new Event("close")); };
    const play = vi.spyOn(film, "play").mockResolvedValue(undefined);
    const pause = vi.spyOn(film, "pause").mockImplementation(() => {});
    fireEvent.click(screen.getByRole("tab", { name: "Документы" }));
    fireEvent.click(screen.getByRole("button", { name: /Смотреть с/ }));
    expect(film.getAttribute("src")).toBe("/journey/film-public.mp4");
    expect(play).toHaveBeenCalledTimes(1);
    fireEvent.loadedMetadata(film);
    expect(film.currentTime).toBe(45.04);
    Object.defineProperty(film, "readyState", { value: 1 });
    fireEvent.click(within(modal).getByRole("button", { name: "Доступ" }));
    expect(film.currentTime).toBe(34.24);
    fireEvent.click(within(modal).getByRole("button", { name: "Закрыть фильм" }));
    expect(pause).toHaveBeenCalledOnce();
  });

  it("keeps the previous attempt visible in the interactive revision example", () => {
    home();
    fireEvent.click(screen.getByRole("button", { name: /Обновить вопросы/ }));
    expect(screen.getByText("Версия 1")).toBeInTheDocument();
    expect(screen.getByText("Версия 2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Сбросить обновление" }));
    expect(screen.getAllByText("Версия 1")).toHaveLength(2);
  });
});
