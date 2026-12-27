import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import RegisterOrganization from "../RegisterOrganization";
import ResetPassword from "../ResetPassword";

const stub = vi.hoisted(() => ({
  invoke: vi.fn(), updateUser: vi.fn(), error: vi.fn(), info: vi.fn(),
}));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ loading: false, user: null, userRole: null }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: stub.invoke }, auth: { updateUser: stub.updateUser } },
}));
vi.mock("@/components/partner/ReferralBanner", () => ({ ReferralBanner: () => null }));
vi.mock("@/utils/referralCookie", () => ({ getRefCode: () => null, captureRefFromUrl: vi.fn(), clearRefCode: vi.fn() }));
vi.mock("@/utils/utmCapture", () => ({ getUtmData: () => ({}) }));
vi.mock("@/utils/safeInvoke", () => ({ safeInvoke: vi.fn() }));
vi.mock("@/utils/handleSupabaseError", () => ({ getErrorMessage: () => "Повторите попытку" }));
vi.mock("@/lib/yandexMetrika", () => ({ reachYandexGoal: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: stub.error, success: vi.fn(), info: stub.info } }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.history.replaceState(null, "", "/");
});

function edit(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

describe("Guest access pages", () => {
  it("keeps plan, typed fields, consent and login return when opening registration help", () => {
    render(<MemoryRouter initialEntries={["/register-organization?plan=start&module=driving-school"]}>
      <RegisterOrganization />
    </MemoryRouter>);
    expect(screen.getByText("Старт")).toBeVisible();
    for (const link of screen.getAllByRole("link", { name: "Войти" })) {
      expect(link).toHaveAttribute("href", "/login?next=%2Forganization%2Fdriving-school");
    }
    const name = screen.getByLabelText(/Название организации/);
    const inn = screen.getByLabelText("ИНН организации");
    const promo = screen.getByLabelText("Промокод");
    const optIn = screen.getByRole("checkbox", { name: /автошкола/ });
    expect(optIn).not.toBeChecked();
    edit(name, "Учебный центр ПРОВЕРКА");
    edit(inn, "00A00-00000000 33");
    edit(promo, "demo");
    fireEvent.click(optIn);
    const help = screen.getByRole("link", { name: "Помощь" });
    expect(help).toHaveAttribute("href", "/help");
    expect(help).toHaveAttribute("target", "_blank");
    expect(help).toHaveAttribute("rel", "noopener noreferrer");
    fireEvent.click(screen.getByRole("button", { name: "О поиске" }));
    expect(stub.info).toHaveBeenCalledOnce();
    expect(inn).toHaveAccessibleDescription(/вручную/);
    expect(inn).toHaveValue("000000000000");
    expect(promo).toHaveValue("DEMO");
    expect(name).toHaveValue("Учебный центр ПРОВЕРКА");
    expect(optIn).toBeChecked();
    expect(screen.getByText("Старт")).toBeVisible();
    expect(stub.invoke).not.toHaveBeenCalled();
  });

  it("leaves an incomplete free registration open without sending it", () => {
    render(<MemoryRouter initialEntries={["/register-organization"]}><RegisterOrganization /></MemoryRouter>);
    const org = screen.getByLabelText(/Название организации/);
    edit(org, "Проверка");
    expect(screen.queryByLabelText("Промокод")).not.toBeInTheDocument();
    fireEvent.submit(org.closest("form")!);
    expect(stub.error).toHaveBeenCalledWith("Ошибка", { description: expect.stringContaining("обязательные поля") });
    expect(org).toHaveValue("Проверка");
    expect(stub.invoke).not.toHaveBeenCalled();
  });

  it("links from the plain recovery page to email recovery without blocking an active session", () => {
    render(<MemoryRouter><ResetPassword /></MemoryRouter>);
    expect(screen.getByRole("link", { name: /Запросить ссылку/ })).toHaveAttribute("href", "/login?recovery=1");
    expect(screen.getByRole("link", { name: "Помощь" })).toHaveAttribute("href", "/help");
    expect(screen.getByRole("button", { name: "Сохранить пароль" })).toBeEnabled();
    expect(stub.updateUser).not.toHaveBeenCalled();
  });

  it("shows a replacement link if a recovery attempt reports expiry, and clears both fields", async () => {
    window.history.replaceState(null, "", "/reset-password?code=local-test");
    stub.updateUser.mockResolvedValueOnce({ error: { code: "otp_expired", message: "expired" } });
    render(<MemoryRouter><ResetPassword /></MemoryRouter>);
    expect(screen.queryByRole("link", { name: /Запросить ссылку/ })).not.toBeInTheDocument();
    const first = screen.getByLabelText("Новый пароль");
    const second = screen.getByLabelText("Подтвердите пароль");
    edit(first, "local-test-value");
    edit(second, "local-test-value");
    fireEvent.click(screen.getByRole("button", { name: "Сохранить пароль" }));
    expect(await screen.findByRole("link", { name: "Запросить новую ссылку" })).toHaveAttribute("href", "/login?recovery=1");
    expect(first).toHaveValue("");
    expect(second).toHaveValue("");
    expect(stub.updateUser).toHaveBeenCalledOnce();
  });
});
