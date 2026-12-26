import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DirectorReport, type DirectorData } from "./DirectorReport";
import { DirectorSidebar, OverviewMetrics } from "./DirectorShell";
import type { Workspace } from "./directorWorkspace";

const { allowed } = vi.hoisted(() => ({ allowed: vi.fn((_id: string) => true) }));
vi.mock("@/hooks/useStaffPermissions", () => ({ useStaffPermissions: () => ({ canSeeAdminTab: allowed }) }));
vi.mock("@/hooks/useAdminUnreadChats", () => ({ useAdminUnreadChats: () => 2 }));
vi.mock("@/hooks/useSupportUnread", () => ({ useSupportUnread: () => 3 }));
vi.mock("@/utils/proxyFetch", () => ({ proxiedAssetUrl: (url: string) => url }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const mode = { modern: true, workspaceKey: "admin:test:platform", toggle: vi.fn() };
const report: DirectorData = {
  asOf: "2026-01-02T03:04:05Z", period: "", next: "", weekly: "", goal: "Проверка навигации",
  roles: { "00": {
    name: "Координатор", tone: "ok", status: "На связи", department: "Команда",
    mode: "", responsibility: "", last: "", checked: "", value: "", measure: "", next: "", cards: [],
  } },
  decision: {
    id: "QA-1", title: "Тестовое решение", brief: "Содержание решения", why: "", delay: "",
    options: [["Первый вариант", "Начальный текст"], ["Второй вариант", "Другой текст"]],
  },
  tasks: [], long: [], short: [], focus: [], priorities: [], log: [], stats: {},
};
const workspace: Workspace = {
  report, asOf: report.asOf, metrics: { organizations: 2, profiles: 15, day: 1, week: 4, recent: 0 },
};

beforeEach(() => {
  allowed.mockImplementation(() => true);
  localStorage.clear();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); });

it("uses the current decision and cover with the existing routes, metrics and no report persistence", () => {
  const navigate = vi.fn();
  const metrics = <OverviewMetrics workspace={workspace} onSelect={navigate} />;
  const props = { data: report, tab: "director", navigate, metrics };
  const view = render(<DirectorReport {...props} mode={mode} coverUrl="/cover.jpg" coverPosition="bottom" />);
  const hero = screen.getByRole("region", { name: "На решение · QA-1" });
  expect(within(hero).getByText("Тестовое решение")).toBeTruthy();
  expect(within(hero).getByText("Содержание решения")).toBeTruthy();
  expect(hero.querySelector("img")?.style.objectPosition).toBe("center bottom");
  fireEvent.click(within(hero).getByRole("button", { name: "Фирменный фон" }));
  expect(localStorage.length).toBe(1);
  expect(localStorage.getItem(mode.workspaceKey + ":hero")).toBe("brand");
  for (const [label, target] of [
    [/Рассмотреть решение/, "decisions"], [/Дорожная карта/, "roadmap"],
    [/Организации/, "organizations"], [/Пользователи/, "users"],
    [/Вход за 24 часа/, "activity&visits=day"], [/За 5 минут/, "activity&visits=recent"],
  ] as const) {
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(navigate).toHaveBeenLastCalledWith(target);
  }
  view.rerender(<DirectorReport {...props} mode={mode} data={{ ...report, decision: null }} />);
  fireEvent.click(screen.getByRole("button", { name: "Открыть задачи" }));
  expect(navigate).toHaveBeenLastCalledWith("tasks");
  view.rerender(<DirectorReport {...props} />);
  expect(view.container.querySelector("[data-workspace-hero]")).toBeNull();
  expect(view.container.querySelector(".dr-hero")).not.toBeNull();
});

it("keeps the same draft and selected option across both appearance changes", () => {
  const props = { data: report, tab: "decisions", navigate: vi.fn(), metrics: null };
  const view = render(<DirectorReport {...props} mode={mode} />);
  fireEvent.click(screen.getByLabelText("Второй вариант"));
  const editor = screen.getByLabelText("Черновик поручения");
  fireEvent.change(editor, { target: { value: "Локальная правка" } });
  for (const modern of [false, true]) {
    view.rerender(<DirectorReport {...props} mode={{ ...mode, modern }} />);
    expect(screen.getByLabelText("Черновик поручения")).toBe(editor);
    expect(editor).toHaveValue("Локальная правка");
    expect(screen.getByLabelText("Второй вариант")).toBeChecked();
    expect(view.container.querySelector("[data-workspace-hero]")).toBeNull();
    expect(localStorage.length).toBe(0);
  }
});

it("keeps every previous destination in the modern menu and follows the original mobile callbacks", () => {
  const props = {
    activeTab: "director" as const, workspace, setActiveTab: vi.fn(),
    isMobileSidebarOpen: false, setIsMobileSidebarOpen: vi.fn(), onLogout: vi.fn(),
  };
  const view = render(<DirectorSidebar {...props} mode={mode} />);
  const dock = within(screen.getByRole("navigation", { name: "Быстрые разделы" }));
  expect(dock.getAllByRole("button")).toHaveLength(5);
  fireEvent.click(dock.getByRole("button", { name: "Центры" }));
  expect(props.setActiveTab).toHaveBeenLastCalledWith("organizations");
  fireEvent.click(dock.getByRole("button", { name: /Ещё/ }));
  expect(props.setIsMobileSidebarOpen).toHaveBeenLastCalledWith(true);
  view.rerender(<DirectorSidebar {...props} mode={mode} isMobileSidebarOpen />);
  const menu = within(screen.getByRole("navigation", { name: "Кабинет руководителя" }));
  for (const [title, target] of Object.entries({
    "Обзор": "director", "Организации": "organizations", "Пользователи": "users", "Решения": "decisions",
    "Команда": "team", "Цели и план": "roadmap", "Задачи": "tasks", "Активность": "activity",
    "Чаты": "chats", "Аналитика": "analytics", "Маркетплейс": "marketplace", "Продажи": "sales",
    "Вебинары": "webinars-admin", "База компаний": "companies", "Документы": "documents",
    "Поддержка": "support", "Контент": "content", "Настройки": "settings",
  })) {
    fireEvent.click(menu.getByText(title));
    expect(props.setActiveTab).toHaveBeenLastCalledWith(target);
    expect(props.setIsMobileSidebarOpen).toHaveBeenLastCalledWith(false);
  }
  expect(menu.getByText("5")).toBeTruthy();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(props.setIsMobileSidebarOpen).toHaveBeenLastCalledWith(false);
  view.rerender(<DirectorSidebar {...props} />);
  expect(screen.queryByRole("navigation", { name: "Быстрые разделы" })).toBeNull();
  expect(screen.getByText("Управление")).toBeTruthy();
});

it("moves hidden shortcuts to More and omits restricted destinations and their badges", () => {
  allowed.mockImplementation(id => !["users", "chats", "support", "billing", "devtools"].includes(id));
  localStorage.setItem("admin-sidebar-hidden", JSON.stringify(["organizations"]));
  render(<DirectorSidebar activeTab="activity" workspace={workspace} mode={mode} setActiveTab={vi.fn()}
    isMobileSidebarOpen={false} setIsMobileSidebarOpen={vi.fn()} onLogout={vi.fn()} />);
  expect(screen.queryByText("Центры")).toBeNull();
  expect(screen.getByText("Организации")).toBeTruthy();
  expect(screen.getByText("Активность")).toHaveAttribute("aria-current", "page");
  for (const text of ["Люди", "Пользователи", "Чаты", "Поддержка", "Биллинг", "Инструменты разработки", "5"]) {
    expect(screen.queryByText(text)).toBeNull();
  }
});
