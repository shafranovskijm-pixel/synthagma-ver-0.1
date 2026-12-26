import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Login from "../Login";
import ResetPassword from "../ResetPassword";

const qa = vi.hoisted(() => ({
  rpc: vi.fn(), signIn: vi.fn(), send: vi.fn(), reset: vi.fn(), error: vi.fn(),
  prefill: vi.fn(), user: null as { id: string } | null,
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ signIn: qa.signIn, user: qa.user, userRole: qa.user ? "student" : null, loading: false }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: qa.rpc, auth: { updateUser: qa.reset } } }));
vi.mock("@/utils/safeInvoke", () => ({ safeInvoke: qa.send }));
vi.mock("@/utils/getBaseUrl", () => ({ getBaseUrl: () => "https://example.invalid" }));
vi.mock("@/utils/credentialPrivacy", () => ({ consumeLegacyLoginPrefill: qa.prefill }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: qa.error } }));

beforeEach(() => {
  vi.clearAllMocks();
  qa.user = null;
  qa.rpc.mockResolvedValue({ data: [{}], error: null });
  qa.signIn.mockResolvedValue({ error: null });
  qa.send.mockResolvedValue({ error: null });
});
afterEach(cleanup);

function page(path = "/login") {
  return render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/login" element={<Login />} />
    <Route path="/reset-password" element={<ResetPassword />} />
    <Route path="/join/test" element={<p>Приглашение</p>} />
  </Routes></MemoryRouter>);
}

function submit(identifier: string) {
  // Browser autofill can update the DOM without notifying React.
  (screen.getByLabelText("Почта или логин") as HTMLInputElement).value = identifier;
  (screen.getByLabelText("Пароль") as HTMLInputElement).value = "test-only";
  fireEvent.click(screen.getByRole("button", { name: "Войти" }));
}

describe("common sign-in", () => {
  it("uses the autofilled email directly, keeps password controls and help", async () => {
    page();
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(screen.getByLabelText("Почта или логин")).toHaveAttribute("autocomplete", "username");
    const password = screen.getByLabelText("Пароль");
    expect(password).toHaveAttribute("autocomplete", "current-password");
    fireEvent.click(screen.getByRole("button", { name: "Показать пароль" }));
    expect(password).toHaveAttribute("type", "text");
    fireEvent.click(screen.getByRole("button", { name: "Скрыть пароль" }));
    expect(password).toHaveAttribute("type", "password");
    expect(screen.getByText("Не загружается?")).toHaveAttribute("href", "/connection-check");
    expect(screen.getByText("Помощь")).toHaveAttribute("href", "/help");
    submit(" qa@example.invalid ");
    await waitFor(() => expect(qa.signIn).toHaveBeenCalledExactlyOnceWith("qa@example.invalid", "test-only"));
    expect(qa.rpc).not.toHaveBeenCalled();
  });

  it("looks up the normalized login before using the existing learner sign-in", async () => {
    page();
    submit(" Test_234 ");
    await waitFor(() => expect(qa.signIn).toHaveBeenCalledExactlyOnceWith("test_234@student.local", "test-only"));
    expect(qa.rpc).toHaveBeenCalledExactlyOnceWith("public_lookup_user_by_login", { login_input: "test_234" });
  });

  it("does not sign in if the lookup fails", async () => {
    qa.rpc.mockResolvedValueOnce({ data: [], error: null });
    page();
    submit("missing");
    await waitFor(() => expect(qa.error).toHaveBeenCalledWith("Ошибка входа", { description: "Неверный логин или пароль" }));
    expect(qa.signIn).not.toHaveBeenCalled();
  });

  it("prefills a legacy invitation without automatically signing in", async () => {
    qa.prefill.mockReturnValueOnce({ login: "test_234", password: "example" });
    page();
    expect(screen.getByLabelText("Почта или логин")).toHaveValue("test_234");
    expect(screen.getByLabelText("Пароль")).toHaveValue("example");
    expect(qa.signIn).not.toHaveBeenCalled();
  });

  it("sends a signed-in learner back to the invitation", async () => {
    qa.user = { id: "qa-student" };
    page("/login?next=%2Fjoin%2Ftest");
    expect(await screen.findByText("Приглашение")).toBeVisible();
  });

  it("keeps the dedicated school registration route", () => {
    page("/login?module=driving-school");
    expect(screen.getByText("Зарегистрировать организацию")).toHaveAttribute("href", "/register-organization?module=driving-school");
  });

  it("suppresses registration during a driving school invitation", () => {
    page("/login?next=%2Fdriving-school%3Finvite%3Ddemo");
    expect(screen.queryByText("Зарегистрировать организацию")).toBeNull();
    expect(screen.getByText(/обратитесь к владельцу школы/)).toBeVisible();
  });

  it("opens recovery from an expired reset link, sending only on explicit form submission", async () => {
    qa.reset.mockResolvedValueOnce({ error: { code: "otp_expired", message: "expired" } });
    page("/reset-password");
    fireEvent.change(screen.getByLabelText("Новый пароль"), { target: { value: "test-only" } });
    fireEvent.change(screen.getByLabelText("Подтвердите пароль"), { target: { value: "test-only" } });
    fireEvent.click(screen.getByText("Сохранить пароль"));
    fireEvent.click(await screen.findByText("Запросить новую ссылку"));
    expect(await screen.findByRole("dialog", { name: "Восстановление пароля" })).toBeVisible();
    expect(qa.send).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Почта"), { target: { value: "qa@example.invalid" } });
    fireEvent.click(screen.getByText("Отправить ссылку"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(qa.send).toHaveBeenCalledExactlyOnceWith("send-password-reset", {
      body: { email: "qa@example.invalid", redirectTo: "https://example.invalid/reset-password" },
    });
    expect(qa.signIn).not.toHaveBeenCalled();
  });
});
