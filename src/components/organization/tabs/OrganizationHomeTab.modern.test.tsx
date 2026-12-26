import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OrganizationHomeTab } from "./OrganizationHomeTab";

const api = vi.hoisted(() => ({
  from: vi.fn(), select: vi.fn(), eq: vi.fn(), order: vi.fn(), limit: vi.fn(), abortSignal: vi.fn(),
  fetchOrganizationStudentGroupCounts: vi.fn(),
}));
const jump = vi.fn();
const showDialog = vi.fn();
const tab = vi.fn();
const granted = new Set<string>();
const disabled = new Set<string>();
const settings = { showStudents: true, showDocuments: true };
let summaryAvailable = true;
let accessConfirmed = true;
let canAdd = true;
let staffOrgId: string | null = "test-center";
let adminView = false;
let confirmedAdminOrgId: string | null = null;

vi.mock("@/contexts/OrgDashboardContext", () => ({
  useOrgDashboard: () => ({
    organizationId: "test-center", organizationName: "Учебный центр", user: { id: "actor" },
    isAdminView: adminView, confirmedAdminOrgId,
    branding: { brandingSettings: {} }, dashboardSettings: { menuSettings: settings },
    featureAccess: { ready: accessConfirmed }, isEnabled: (key: string) => !disabled.has(key),
    subscriptionLimits: { plan: "professional", accessReady: true, canCreateCourse: true, canAddStudent: canAdd, limits: {} },
    tabNavigation: { setActiveTab: tab, openGroupFolder: jump },
    studentManagement: { setShowAddStudentDialog: showDialog },
    courses: [{ id: "a" }], isLoadingCourses: false,
    hasSummaryData: summaryAvailable, summaryErrorKind: summaryAvailable ? null : "network",
    stats: { totalStudents: 21, totalCourses: 2, completedCount: 6, averageProgress: 44 },
  }),
}));
vi.mock("@/hooks/useStaffPermissions", () => ({
  useStaffPermissions: () => ({
    loading: false, organizationId: staffOrgId, canSeeOrgTab: () => true, can: (key: string) => granted.has(key),
  }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: api }));
vi.mock("@/api/students", () => api);
vi.mock("@/hooks/useThemeEnforcement", () => ({ useThemeEnforcement: () => true }));
vi.mock("@/components/organization/QuickStartCard", () => ({ QuickStartCard: () => <div>Быстрый старт</div> }));
vi.mock("@/components/organization/rtn/RtnUpdatesHomeCard", () => ({
  RtnUpdatesHomeCard: ({ canReadCourses }: { canReadCourses: boolean }) => canReadCourses ? <div>Новости программ</div> : null,
}));

function home() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={client}>
    <OrganizationHomeTab modern workspaceKey="test-center/actor" />
  </QueryClientProvider></MemoryRouter>);
}
const rows = [{ id: "b", name: "Группа Б" }, { id: "a", name: "Группа А" }, { id: "c", name: "Группа В" }];

beforeEach(() => {
  vi.clearAllMocks();
  granted.clear();
  disabled.clear();
  granted.add("students.read");
  settings.showStudents = true;
  summaryAvailable = accessConfirmed = canAdd = true;
  staffOrgId = "test-center";
  adminView = false;
  confirmedAdminOrgId = null;
  for (const fn of [api.from, api.select, api.eq, api.order, api.limit]) fn.mockReturnValue(api);
  api.abortSignal.mockResolvedValue({ data: rows, count: 15, error: null });
  api.fetchOrganizationStudentGroupCounts.mockResolvedValue([{ group_id: "a", active_count: 2 }]);
});
afterEach(cleanup);

describe("Центр · Сегодня", () => {
  it("uses the exact scope and total, not page length or a sum of memberships, and opens the selected folder", async () => {
    home();
    expect(await screen.findByText("15 групп · 21 слушатель")).toBeInTheDocument();
    expect(api.from).toHaveBeenCalledWith("student_groups");
    expect(api.select).toHaveBeenCalledWith("id, name", { count: "exact" });
    expect(api.eq).toHaveBeenCalledWith("organization_id", "test-center");
    expect(api.limit).toHaveBeenCalledWith(3);
    expect(await screen.findByText("2 слушателя")).toBeInTheDocument();
    expect(screen.queryByText("0 слушателей")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Группа А/ }));
    expect(jump).toHaveBeenCalledWith("a");
    fireEvent.click(screen.getByRole("button", { name: "Открыть группу" }));
    expect(jump).toHaveBeenCalledWith("b");
    fireEvent.click(screen.getByRole("button", { name: "Все группы" }));
    expect(tab).toHaveBeenCalledWith("students");
    expect(screen.queryByText("Добавить ученика")).toBeNull();
    expect(screen.getByText("44%")).toBeInTheDocument();
  });

  it.each(["access", "menu", "feature", "unconfirmed", "other-center", "unconfirmed-admin"])("does not read groups with %s disabled", mode => {
    if (mode === "access") granted.delete("students.read");
    if (mode === "menu") settings.showStudents = false;
    if (mode === "feature") disabled.add("students");
    if (mode === "unconfirmed") accessConfirmed = false;
    if (mode === "other-center") staffOrgId = "other-center";
    if (mode === "unconfirmed-admin") { adminView = true; confirmedAdminOrgId = "other-center"; }
    home();
    expect(api.from).not.toHaveBeenCalled();
    expect(api.fetchOrganizationStudentGroupCounts).not.toHaveBeenCalled();
    expect(screen.queryByText("Все группы")).toBeNull();
    expect(screen.queryByText("Быстрый старт")).toBeNull();
  });

  it("uses only the confirmed centre in admin preview", async () => {
    staffOrgId = null;
    adminView = true;
    confirmedAdminOrgId = "test-center";
    home();
    expect(await screen.findByText("15 групп · 21 слушатель")).toBeInTheDocument();
    expect(api.eq).toHaveBeenCalledWith("organization_id", confirmedAdminOrgId);
  });

  it("distinguishes a failed read from an empty group directory and supports a manual retry", async () => {
    summaryAvailable = false;
    api.abortSignal.mockResolvedValueOnce({ data: null, error: new Error("offline"), count: null });
    home();
    expect(await screen.findByText(/Список групп недоступен/)).toBeInTheDocument();
    expect(screen.queryByText("Групп пока нет.")).toBeNull();
    expect(screen.queryByText("44%")).toBeNull();
    expect(api.fetchOrganizationStudentGroupCounts).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Повторить запрос"));
    expect(await screen.findByText("15 групп")).toBeInTheDocument();
  });

  it("retains group links without inventing counts if the group totals are unavailable", async () => {
    api.fetchOrganizationStudentGroupCounts.mockRejectedValueOnce(new Error("offline"));
    home();
    expect(await screen.findByText(/Не удалось получить численность групп/)).toBeInTheDocument();
    expect(screen.queryByText("0 слушателей")).toBeNull();
    expect(screen.getByRole("button", { name: /Группа Б/ })).toBeInTheDocument();
  });

  it("reuses actions, permissions and widgets in the first launch guide", async () => {
    ["students.write", "courses.read", "courses.write", "documents.read", "documents.write"].forEach(p => granted.add(p));
    home();
    await screen.findByText("15 групп · 21 слушатель");
    fireEvent.click(screen.getByRole("button", { name: "Первый запуск" }));
    expect(screen.getByText("Путь группы")).toBeInTheDocument();
    expect(screen.getByText("Быстрый старт")).toBeInTheDocument();
    expect(screen.getByText("Новости программ")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Добавить слушателя" }));
    expect(tab).toHaveBeenCalledWith("students");
    await waitFor(() => expect(showDialog).toHaveBeenCalledWith(true));
    fireEvent.click(screen.getByRole("button", { name: "В работе" }));
    expect(screen.getByText("Все группы")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Создать курс" }));
    expect(tab).toHaveBeenCalledWith("courses");
  });

  it("does not offer a write action when the limit is reached", async () => {
    granted.add("students.write");
    canAdd = false;
    api.abortSignal.mockResolvedValueOnce({ data: [], count: 0, error: null });
    home();
    expect(await screen.findByText("Групп пока нет.")).toBeInTheDocument();
    expect(screen.queryByText("Добавить ученика")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Первый запуск" }));
    expect(screen.queryByText(/Добавить слушател/)).toBeNull();
    expect(api.fetchOrganizationStudentGroupCounts).not.toHaveBeenCalled();
  });
});
