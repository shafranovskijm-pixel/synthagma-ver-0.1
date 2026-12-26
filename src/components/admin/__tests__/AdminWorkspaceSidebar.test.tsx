import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ADMIN_ROLE_SECTIONS } from "@/constants/rolePermissions";
import { AdminSidebar, type AdminTabType } from "../AdminSidebar";

const api = vi.hoisted(() => ({
  chat: vi.fn(() => 4), support: vi.fn(() => 3), loading: false, error: false,
  permissions: new Set<string>(), logout: vi.fn(), jump: vi.fn(), theme: vi.fn(),
}));
vi.mock("@/hooks/useAdminUnreadChats", () => ({ useAdminUnreadChats: api.chat }));
vi.mock("@/hooks/useSupportUnread", () => ({ useSupportUnread: api.support }));
vi.mock("@/hooks/useStaffPermissions", () => ({
  useStaffPermissions: () => ({ loading: api.loading, error: api.error, canSeeAdminTab: (id: string) => api.permissions.has(id) }),
}));
vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "light", setTheme: api.theme }) }));

function App({ active = "organizations", modern = true }: { active?: AdminTabType; modern?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <TooltipProvider>
      <AdminSidebar activeTab={active} modern={modern} setActiveTab={api.jump}
        isMobileSidebarOpen={open} setIsMobileSidebarOpen={setOpen} onLogout={api.logout} />
    </TooltipProvider>
  );
}

let desktop = true;
beforeEach(() => {
  vi.clearAllMocks();
  desktop = true;
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: desktop && query === "(min-width: 1024px)", addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
  api.permissions = new Set(ADMIN_ROLE_SECTIONS.super_admin);
  api.loading = false;
  api.error = false;
});
afterEach(() => {
  cleanup();
  localStorage.removeItem("admin-sidebar-hidden");
  vi.unstubAllGlobals();
});

describe("Обычная админка · меню", () => {
  it.each(["loading", "error"] as const)("does not mount private controls or unread subscriptions while %s", state => {
    api[state] = true;
    render(<App />);
    expect(screen.queryByText("Организации")).toBeNull();
    expect(api.chat).not.toHaveBeenCalled();
    expect(api.support).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Выйти" }));
    expect(api.logout).toHaveBeenCalledTimes(1);
  });

  it("offers every ordinary, routable tab once and none of the director or legacy destinations", () => {
    localStorage.setItem("admin-sidebar-hidden", "[]");
    api.permissions.add("director");
    api.permissions.add("team");
    render(<App />);
    expect(screen.getByRole("button", { name: "Организации" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("button", { name: "Ещё" }));
    const sections = within(screen.getByRole("navigation", { name: "Разделы администратора" }));
    for (const button of sections.getAllByRole("button")) {
      if (button.textContent !== "Ещё") fireEvent.click(button);
    }
    const expected = ADMIN_ROLE_SECTIONS.super_admin.filter(id => id !== "staff" && id !== "support-chats");
    expect(api.jump.mock.calls.map(([id]) => id).sort()).toEqual(expected.sort());
    expect(screen.getByText("7")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Сменить тему" }));
    expect(api.theme).toHaveBeenCalledWith("dark");
  });

  it("honours hidden defaults and responds to personalisation in this window and other windows", () => {
    render(<App active="billing" />);
    expect(screen.getByRole("button", { name: "Биллинг" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByText("Вебинары")).toBeNull();
    localStorage.setItem("admin-sidebar-hidden", '["chats","users"]');
    fireEvent(window, new Event("admin-sidebar-visibility-change"));
    expect(screen.queryByText("Чаты")).toBeNull();
    expect(screen.queryByText("Пользователи")).toBeNull();
    expect(screen.getByText("Вебинары")).toBeVisible();
    localStorage.setItem("admin-sidebar-hidden", "[]");
    fireEvent(window, new StorageEvent("storage", { key: "admin-sidebar-hidden" }));
    expect(screen.getByText("Чаты")).toBeVisible();
  });

  it("filters by permissions before choosing shortcuts or fetching counters", () => {
    api.permissions = new Set(["users", "sales", "settings", "staff", "support-chats"]);
    render(<App />);
    expect(screen.getByText("Пользователи")).toBeVisible();
    expect(screen.getByText("Продажи")).toBeVisible();
    expect(screen.getByText("Настройки")).toBeVisible();
    expect(screen.queryByText("Чаты")).toBeNull();
    expect(screen.queryByText("Организации")).toBeNull();
    expect(api.chat).not.toHaveBeenCalled();
    expect(api.support).not.toHaveBeenCalled();
  });

  it("uses four permitted shortcuts and More on phones and closes the drawer on selection and logout", () => {
    desktop = false;
    render(<App />);
    const dock = screen.getByRole("navigation", { name: "Главное меню администратора" });
    expect(within(dock).getAllByRole("button")).toHaveLength(5);
    expect(within(dock).getByText("7")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Ещё" }));
    const panel = screen.getByRole("dialog", { name: "Меню администратора" });
    fireEvent.click(within(panel).getByRole("button", { name: "Продажи" }));
    expect(api.jump).toHaveBeenCalledWith("sales");
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Ещё" }));
    fireEvent.click(screen.getByRole("button", { name: "Выйти" }));
    expect(api.logout).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the original compact sidebar when the new view is disabled", () => {
    render(<App modern={false} />);
    expect(screen.getByRole("navigation", { name: "Админ навигация" })).toHaveClass("w-[88px]");
    expect(screen.queryByText("Ещё")).toBeNull();
  });
});
