import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JourneyHome } from "./JourneyHome";

vi.mock("@/hooks/usePublicCourseCatalog", () => ({
  usePublicCourseCatalog: () => ({ data: undefined, failureCount: 0 }),
}));
vi.mock("@/components/landing/Footer", () => ({ Footer: () => <footer /> }));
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
    expect(screen.getByRole("link", { name: "Войти" })).toHaveAttribute("href", "/login");
    expect(screen.getByRole("link", { name: "Регистрация организации" })).toHaveAttribute("href", "/register-organization");
    expect(screen.getByRole("link", { name: "Запросить показ" })).toHaveAttribute("href", "/demonstration");
    fireEvent.click(screen.getByRole("link", { name: /Составьте план курса/ }));
    expect(screen.getByRole("tab", { name: "Курс с ИИ" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("button", { name: "Меню" }));
    const navigation = screen.getByRole("navigation", { name: "Разделы" });
    fireEvent.click(within(navigation).getByRole("link", { name: "Магазин" }));
    expect(screen.getByRole("button", { name: "Меню" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("tab", { name: "Магазин" })).toHaveAttribute("aria-selected", "true");
  });

  it("has no video source before a click, seeks on metadata and pauses on close", () => {
    home();
    const film = document.querySelector("video")!;
    expect(film.hasAttribute("src")).toBe(false);
    expect(film.querySelector("source")).toBeNull();
    expect(film.preload).toBe("none");
    const modal = document.querySelector("dialog")!;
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
