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

  it("links to both public news channels in one footer group, separate from support", () => {
    home();
    const footer = within(screen.getByRole("contentinfo"));
    const news = within(footer.getByRole("group", { name: "Новости СИНТАГМЫ" }));
    expect(news.getByText("Новости")).toBeVisible();
    expect(news.getAllByRole("link")).toHaveLength(2);
    for (const [channel, href] of [
      ["Telegram", "https://t.me/sintagma_rf"],
      ["MAX", "https://max.ru/channel_sintagma_rf"],
    ]) {
      const link = news.getByRole("link", { name: `Новости СИНТАГМЫ в ${channel}` });
      expect(link).toHaveTextContent(channel);
      expect(link).toHaveAttribute("href", href);
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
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

  it("explains the two ways to start a course and preserves the previous public anchor", () => {
    home();
    const hero = screen.getByRole("heading", { level: 1 }).closest("section")!;
    expect(hero.querySelector("h1")).toHaveTextContent(/Запустите курс.*быстрее/);
    expect(within(hero).getByRole("link", { name: /план курса с ИИ за два нажатия/ })).toHaveAttribute("href", "#steps");
    expect(within(hero).getByRole("link", { name: /В магазине.*готовые курсы/ })).toHaveAttribute("href", "#steps");
    expect(within(hero).getByRole("link", { name: /программу и документы группы/ })).toHaveAttribute("href", "#vision");
    const nav = screen.getByRole("navigation", { name: "Разделы" });
    expect(within(nav).getByRole("link", { name: "Документы" })).toHaveAttribute("href", "#vision");
    expect(screen.queryByRole("button", { name: /Обновить вопросы/ })).toBeNull();
  });

  it("shows program approval, the separate service and working document examples", () => {
    home();
    const folder = document.getElementById("vision")!;
    expect(folder).toHaveTextContent(/закажите её разработку отдельно/);
    expect(folder).toHaveTextContent(/центр проверяет и утверждает программу/);
    expect(folder.querySelectorAll("details")).toHaveLength(3);
    const [program, admission, graduation] = Array.from(folder.querySelectorAll("details"));
    expect(program.open).toBe(true);
    fireEvent.click(admission.querySelector("summary")!);
    expect(admission.open).toBe(true);
    expect(admission).toHaveTextContent(/приказа о зачислении/);
    fireEvent.click(graduation.querySelector("summary")!);
    expect(graduation.open).toBe(true);
    expect(graduation).toHaveTextContent(/итоговой ведомостью/);
    expect(graduation).toHaveTextContent(/книгу регистрации/);
    expect(folder).toHaveTextContent(/ФИС ФРДО/);
    const example = within(folder).getByRole("link", { name: /образец свидетельства/ });
    expect(example).toHaveAttribute("href", "#steps");
    fireEvent.click(example);
    expect(screen.getByRole("tab", { name: "Документы" })).toHaveAttribute("aria-selected", "true");
    expect(within(screen.getByRole("tabpanel")).getByRole("img")).toHaveAttribute("src", "/journey/certificate.png");
    expect(admission.open).toBe(true);
  });

  it("shows a worked exercise without changing the plan or starting a generation", () => {
    home();
    fireEvent.click(screen.getByRole("tab", { name: "Курс с ИИ" }));
    const preview = screen.getByText("Пример задания из урока").closest("details")!;
    expect(preview.open).toBe(false);
    fireEvent.click(preview.querySelector("summary")!);
    expect(preview.open).toBe(true);
    expect(preview).toHaveTextContent(/выручку по регионам/);
    expect(preview).toHaveTextContent(/Количество/);
    expect(screen.getByText("Шаг 1 из 2")).toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: "Магазин" }));
    expect(screen.queryByText("Пример задания из урока")).toBeNull();
  });
});
