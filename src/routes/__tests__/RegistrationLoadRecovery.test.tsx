import { Suspense } from "react";
import { MemoryRouter } from "react-router-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lazyWithRetry } from "@/utils/lazyWithRetry";
import { RegistrationLoadRecovery, registrationRecoveryHref } from "../RegistrationLoadRecovery";

const state = vi.hoisted(() => ({ offer: vi.fn(), native: false }));
vi.mock("@/utils/applicationUpdatePrompt", () => ({ applicationUpdates: { available: state.offer } }));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => state.native } }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  state.native = false;
  state.offer.mockClear();
});

describe("organization registration after a release", () => {
  it.each(["/register", "/register-organization"])("keeps the existing page and exposes a fresh link for %s", async path => {
    vi.useFakeTimers();
    const load = vi.fn().mockRejectedValue(new TypeError("Failed to fetch dynamically imported module: /assets/RegisterOrganization-old.js"));
    const Component = lazyWithRetry(load, RegistrationLoadRecovery);
    render(<MemoryRouter initialEntries={[path + "?plan=start"]}>
      <input aria-label="Черновик" />
      <Suspense fallback="Загрузка"><Component /></Suspense>
    </MemoryRouter>);
    fireEvent.change(screen.getByLabelText("Черновик"), { target: { value: "Локальный черновик" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(1600); });
    const link = screen.getByRole("link", { name: "Открыть регистрацию в новой вкладке" });
    expect(link).toHaveAttribute("href", path + "?plan=start&__sintagma_register=1");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(screen.getByLabelText("Черновик")).toHaveValue("Локальный черновик");
    expect(screen.getByRole("link", { name: "Перейти ко входу" })).toHaveAttribute("href", "/login");
    expect(load).toHaveBeenCalledTimes(2);
    expect(state.offer).not.toHaveBeenCalled();
  });

  it.each(["free", "start", "standard", "professional", "maximum"])("keeps the %s tariff and validated destination", plan => {
    const next = "/organization?tab=services&catalogCourseId=12345678-0000-4000-8000-0123456789ab";
    const source = new URLSearchParams({ plan, next, ref: "partner_2" });
    const parsed = new URL(registrationRecoveryHref("/register", source.toString()), "https://example.test");
    expect(parsed.searchParams.get("plan")).toBe(plan);
    expect(parsed.searchParams.get("next")).toBe(next);
    expect(parsed.searchParams.get("ref")).toBe("partner_2");
  });

  it("uses only the trusted entry options and never passes through arbitrary navigation or credentials", () => {
    const plain = "/register-organization?__sintagma_register=1";
    expect(registrationRecoveryHref("/register-organization", "")).toBe(plain);
    expect(registrationRecoveryHref("//external.invalid", "?plan=constructor&token=t&next=//external.invalid&password=p&ref=a/b")).toBe(plain);
    expect(registrationRecoveryHref("/register", "?module=driving-school&partner_ref=org-1&u=u&p=p"))
      .toBe("/register?module=driving-school&partner_ref=org-1&__sintagma_register=1");
  });

  it("keeps native navigation inside the application", () => {
    state.native = true;
    render(<MemoryRouter initialEntries={["/register"]}><RegistrationLoadRecovery /></MemoryRouter>);
    expect(screen.queryByText("Открыть регистрацию в новой вкладке")).toBeNull();
    expect(screen.getByRole("link")).toHaveAttribute("href", "/login");
  });
});
