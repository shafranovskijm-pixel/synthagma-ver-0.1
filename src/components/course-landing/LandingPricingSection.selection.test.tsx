import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultLandingTheme } from "@/lib/landing-templates/types";
import { LandingPricingSection } from "./LandingPricingSection";
import { LandingCtaSection } from "./LandingCtaSection";
const state = vi.hoisted(() => ({ layout: "cards" }));
vi.mock("./LandingThemeProvider", () => ({
  useLandingTheme: () => ({ theme: { ...defaultLandingTheme, pricing_layout: state.layout }, accent: "#22b8a6" }),
  useTemplateStyle: () => ({}),
}));
const tiers = [{ name: "Тариф", price: 6000, features: ["Ежемесячно"], is_popular: true }, { name: "Тариф", price: 0, features: ["Первые три урока"], is_popular: false }, { name: "Тариф", price: 60000, features: ["Полный курс"], is_popular: false }];
function Choice({ editing = false }: { editing?: boolean }) {
  const [index, select] = useState<number | null>(null);
  return <LandingPricingSection title="Тарифы" tiers={tiers} isEditing={editing} selectedTierIndex={index} onSelectTier={select} />;
}
afterEach(cleanup);
describe("existing tariff cards are operable in every design", () => {
  it.each(["cards", "highlight-middle", "comparison", "hero-focus", "language-levels", "package-json", "aurora-spotlight"])("selects the exact full-course card in %s without changing stored prices", layout => {
    state.layout = layout; const before = JSON.stringify(tiers); render(<Choice />);
    const cards = screen.getAllByRole("radio", { name: /Тариф 3 — 60/ });
    fireEvent.click(cards[0]);
    expect(cards[0]).toHaveAttribute("aria-checked", "true");
    expect(cards[0]).toHaveAttribute("data-course-tier-selected", "true");
    expect(screen.getByRole("status")).toHaveTextContent(/Выбрано: Тариф 3 — 60/);
    expect(JSON.stringify(tiers)).toBe(before);
  });
  it("supports arrow/space selection including the free option with a roving focus target", () => {
    state.layout = "cards"; render(<Choice />);
    const first = screen.getByRole("radio", { name: /Тариф 1 — 6/ });
    expect(first).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(first, { key: "ArrowRight" });
    const free = screen.getByRole("radio", { name: "Тариф 2 — Бесплатно" });
    expect(free).toHaveAttribute("aria-checked", "true"); expect(free).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(free, { key: "End" });
    expect(screen.getByRole("radio", { name: /Тариф 3 — 60/ })).toHaveAttribute("aria-checked", "true");
  });
  it("leaves editing controls as editing controls rather than radio choices", () => {
    state.layout = "cards"; render(<Choice editing />); expect(screen.queryByRole("radio")).toBeNull(); expect(screen.queryByRole("radiogroup")).toBeNull();
  });
  it("renders every configured Aurora tier when the first tier is popular", () => {
    state.layout = "aurora-spotlight"; render(<Choice />); expect(screen.getAllByRole("radio")).toHaveLength(3);
  });
  it("shows a pending request without another form or an email-delivery promise", () => {
    render(<LandingCtaSection title="Заявка" subtitle="" accentColor={null} requestPending />);
    expect(screen.getByRole("status")).toHaveTextContent("Заявка уже отправлена"); expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText(/пароль отправлен/)).toBeNull();
  });
  it("shows the saved plan after a new request, but does not invent it for an old pending request", () => {
    const view = render(<LandingCtaSection title="Заявка" subtitle="" accentColor={null} requestPending requestJustSubmitted selectedPricingLabel="Тариф 3 — 60 000 ₽" />);
    expect(screen.getByRole("status")).toHaveTextContent("Тариф в заявке: Тариф 3");
    view.rerender(<LandingCtaSection title="Заявка" subtitle="" accentColor={null} requestPending selectedPricingLabel="Тариф 3 — 60 000 ₽" />);
    expect(screen.getByRole("status")).not.toHaveTextContent("Тариф в заявке:");
  });
  it("shows delivery warning while retaining the saved-request state without another form", () => {
    render(<LandingCtaSection title="Заявка" subtitle="" accentColor={null} requestPending requestJustSubmitted requestNotificationWarning />);
    expect(screen.getByRole("alert")).toHaveTextContent("Заявка сохранена"); expect(screen.queryByRole("textbox")).toBeNull();
  });
});
