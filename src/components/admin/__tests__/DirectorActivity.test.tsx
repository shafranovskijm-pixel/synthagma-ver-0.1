import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DirectorActivity } from "../director/DirectorActivity";

const port = vi.hoisted(() => ({ rpc: vi.fn(), auth: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: port.rpc } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: port.auth }));

const owner = { user: { id: "test-owner" }, userRole: "admin", loading: false };
const visit = {
  user_id: "test-user", name: "Учебный пример", organization_id: "test-org",
  organization: "Тестовый центр", last_sign_in_at: "2025-09-30T19:30:00Z", last_visit_at: null,
};
const page = { data: { total: 1, rows: [visit] }, error: null };
const openOrg = vi.fn();
const tick = async (ms = 0) => { await act(() => vi.advanceTimersByTimeAsync(ms)); };
const activity = (initialFilter?: "day" | "week" | "recent" | "all", enabled = true) => (
  <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <DirectorActivity openOrg={openOrg} initialFilter={initialFilter} enabled={enabled} />
  </MemoryRouter>
);

describe("DirectorActivity", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    port.auth.mockReset().mockReturnValue(owner);
    port.rpc.mockReset().mockImplementation(() => ({ abortSignal: () => Promise.resolve(page) }));
    openOrg.mockReset();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it.each([
    [undefined, "Все"], ["day", "Вход за 24 часа"], ["week", "Вход за 7 суток"],
    ["recent", "Посещение за 5 минут"],
  ] as const)("opens the dashboard metric directly with filter %s", async (filter, label) => {
    render(activity(filter));
    await tick();
    expect(screen.getByRole("button", { name: label })).toHaveAttribute("aria-pressed", "true");
    expect(port.rpc).toHaveBeenCalledTimes(1);
    expect(port.rpc).toHaveBeenCalledWith("director_visits", { p_filter: filter ?? "all", p_search: "", p_page: 0 });
  });

  it("makes no request before authorization or when disabled and clears rows on disable", async () => {
    const view = render(activity("day", false));
    await tick();
    port.auth.mockReturnValue({ ...owner, loading: true });
    view.rerender(activity("day"));
    await tick();
    port.auth.mockReturnValue({ ...owner, userRole: "organization" });
    view.rerender(activity("day"));
    await tick();
    expect(port.rpc).not.toHaveBeenCalled();
    port.auth.mockReturnValue(owner);
    view.rerender(activity("day"));
    await tick();
    expect(screen.getByText(visit.name)).toBeInTheDocument();
    view.rerender(activity("day", false));
    expect(screen.queryByText(visit.name)).not.toBeInTheDocument();
    expect(port.rpc).toHaveBeenCalledTimes(1);
  });

  it("aborts obsolete requests and ignores late rows after switching metrics", async () => {
    let stale: AbortSignal;
    let finish: (value: typeof page) => void;
    port.rpc.mockReturnValueOnce({
      abortSignal: (signal: AbortSignal) => {
        stale = signal;
        return new Promise<typeof page>(resolve => { finish = resolve; });
      },
    });
    const view = render(activity("day"));
    await tick();
    view.rerender(activity("week"));
    await tick();
    expect(stale!.aborted).toBe(true);
    await act(async () => finish!({ data: { total: 1, rows: [{ ...visit, name: "Старая запись" }] }, error: null }));
    expect(screen.queryByText("Старая запись")).not.toBeInTheDocument();
    expect(screen.getByText(visit.name)).toBeInTheDocument();
    expect(port.rpc).toHaveBeenLastCalledWith("director_visits", { p_filter: "week", p_search: "", p_page: 0 });
  });

  it("debounces search, requests page zero and distinguishes an absent visit from a sign-in", async () => {
    render(activity("day"));
    await tick();
    expect(screen.getByText("Нет отметки")).toBeInTheDocument();
    const local = new Intl.DateTimeFormat("ru-RU", {
      day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
    }).format(new Date(visit.last_sign_in_at));
    expect(screen.getByText(local)).toHaveAttribute("datetime", "2025-09-30T19:30:00.000Z");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: " Тест" } });
    fireEvent.change(screen.getByRole("textbox"), { target: { value: " Тестовый " } });
    await tick(299);
    expect(port.rpc).toHaveBeenCalledTimes(1);
    await tick(1);
    expect(port.rpc).toHaveBeenCalledTimes(2);
    expect(port.rpc).toHaveBeenLastCalledWith("director_visits", { p_filter: "day", p_search: "Тестовый", p_page: 0 });
  });

  it("keeps failures private, handles a null denial and lets the owner retry", async () => {
    port.rpc.mockReturnValueOnce({ abortSignal: async () => ({ data: null, error: { code: "500", message: "internal" } }) })
      .mockReturnValueOnce({ abortSignal: async () => ({ data: null, error: null }) });
    render(activity());
    await tick();
    expect(screen.getByRole("alert")).toHaveTextContent("Не удалось загрузить активность");
    expect(screen.getByRole("alert")).not.toHaveTextContent("internal");
    fireEvent.click(screen.getByRole("button", { name: "Повторить" }));
    await tick();
    expect(screen.getByRole("alert")).toHaveTextContent("Нет доступа к активности");
    expect(screen.queryByText(visit.name)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Повторить" }));
    await tick();
    expect(screen.getByText(visit.name)).toBeInTheDocument();
  });

  it("opens the organization and navigates to the existing user activity tab", async () => {
    function Destination() {
      const location = useLocation();
      return <output>{location.pathname + location.search}</output>;
    }
    render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/" element={<DirectorActivity openOrg={openOrg} initialFilter="recent" />} />
        <Route path="/admin/user/:userId" element={<Destination />} />
      </Routes>
    </MemoryRouter>);
    await tick();
    fireEvent.click(screen.getByRole("button", { name: visit.organization }));
    expect(openOrg).toHaveBeenCalledWith(visit.organization_id);
    fireEvent.click(screen.getByRole("link", { name: /История пользователя/ }));
    await tick();
    expect(screen.getByText("/admin/user/test-user?studentSection=activity")).toBeInTheDocument();
  });
});
