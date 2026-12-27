import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PublicHeader } from "./PublicHeader";

afterEach(cleanup);

function mount() {
  const toggle = vi.fn();
  render(<MemoryRouter initialEntries={["/features"]}>
    <PublicHeader feature backToBlog controls={<button onClick={toggle}>Радио</button>} />
    <main>Материалы</main>
  </MemoryRouter>);
  return { toggle, button: screen.getByRole("button", { name: "Открыть меню" }) };
}

describe("Public header", () => {
  it("preserves the account, plans, course catalog, article return and injected player", () => {
    const { toggle } = mount();
    for (const [name, path] of [
      ["СИНТАГМА, на главную", "/"], ["К тарифам", "/#pricing"], ["Войти", "/login"],
      ["Попробовать", "/register-organization"], ["Курсы", "/rostechnadzor-courses#catalog"],
      ["Справка", "/help"], ["← Назад к блогу", "/blog"],
    ]) expect(screen.getByRole("link", { name })).toHaveAttribute("href", path);
    expect(screen.getByRole("link", { name: "Возможности" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("button", { name: "Радио" }));
    expect(toggle).toHaveBeenCalledOnce();
    // The router must handle this click without unloading the radio player.
    expect(fireEvent.click(screen.getByRole("link", { name: "Курсы" }))).toBe(false);
    expect(screen.getByRole("link", { name: "Возможности" })).not.toHaveAttribute("aria-current");
  });

  it("opens the phone menu and closes it after following the private chat route", () => {
    const { button } = mount();
    expect(button).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(button);
    const drawer = screen.getByRole("navigation", { name: "Дополнительные разделы" });
    expect(button).toHaveAttribute("aria-controls", drawer.id);
    expect(button).toHaveAttribute("aria-expanded", "true");
    const links = within(drawer);
    expect(links.getByRole("link", { name: "Регистрация организации" })).toHaveAttribute("href", "/register-organization");
    expect(links.getByRole("link", { name: "Документы" })).toHaveAttribute("href", "/documents");
    const support = links.getByRole("link", { name: "Написать в поддержку" });
    expect(support).toHaveAttribute("href", "/help?chat=support");
    fireEvent.click(support);
    expect(drawer).not.toBeVisible();
    expect(button).toHaveAttribute("aria-expanded", "false");
  });

  it("returns focus on Escape and supports pointer dismissal", () => {
    const { button } = mount();
    fireEvent.click(button);
    screen.getByRole("link", { name: "Презентация" }).focus();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(button);
    fireEvent.pointerDown(screen.getByRole("main"));
    expect(button).toHaveAttribute("aria-expanded", "false");
  });
});
