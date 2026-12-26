import { fireEvent, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import AdminDashboard from "@/pages/AdminDashboard";

const port = vi.hoisted(() => ({ rpc: vi.fn(), allowed: new Set<string>() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({user: {id:"actor"}, signOut:vi.fn()}) }));
vi.mock("@/hooks/useStaffPermissions", () => ({ useStaffPermissions: () => ({
  loading: false, adminRole: "super_admin", canSeeAdminTab: (tab: string) => port.allowed.has(tab),
}) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: port.rpc, from: () => ({select() {return this;}, order() {return this;}, limit:async () => ({data:[]})}),
  channel: () => ({on(){return this;},subscribe(){return this;}}), removeChannel: vi.fn(),
} }));
vi.mock("@/hooks/useAdminUnreadChats", () => ({ useAdminUnreadChats: () => 0 }));
vi.mock("@/hooks/useSupportUnread", () => ({ useSupportUnread: () => 0 }));
vi.mock("@/hooks/useAdminBranding", () => ({ useAdminBranding: () => ({branding:{ customName:"Пример" }}) }));
vi.mock("@/components/admin/OrganizationsManager", () => ({
  OrganizationsManager: () => <input aria-label="Поиск организаций" />,
}));
vi.mock("@/components/admin/UsersManager", () => ({UsersManager: () => <div>Люди</div>}));
vi.mock("@/components/admin/AdminChatsManager", () => ({AdminChatsManager: () => <div>Чат открыт</div>}));
vi.mock("@/components/admin/AdminDashboardFooter", () => ({AdminDashboardFooter: () => null}));
vi.mock("@/components/account/AccountSettingsLink", () => ({AccountSettingsMenuItem: () => null}));
vi.mock("@/components/shared/HeroBannerSwiper", () => ({HeroBannerSwiper: () => <div>Прежний баннер</div>}));
vi.mock("@/components/shared/HelpCenterDialog", () => ({HelpCenterDialog: () => null, useHelpCenterDialog: () => ({})}));
vi.mock("@/components/shared/GlobalCommandPalette", () => ({GlobalCommandPalette: () => null}));
vi.mock("@/components/radio/RadioPlayerButton", () => ({
  RadioPlayerButton: () => <button>Радио</button>, RestoreRadio: () => <button>Вернуть радио</button>,
}));
vi.mock("next-themes", () => ({useTheme: () => ({theme:"light",setTheme:vi.fn()})}));

function Route() {
  const {search} = useLocation();
  return <div data-testid="route">{search}</div>;
}
function visit(path = "/admin") {
  return render(<MemoryRouter initialEntries={[path]}><TooltipProvider>
    <AdminDashboard /><Route />
  </TooltipProvider></MemoryRouter>);
}
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({matches:true, addEventListener:vi.fn(), removeEventListener:vi.fn()}));
  port.allowed = new Set(["organizations"]);
  port.rpc.mockReset().mockReturnValue({abortSignal: async () => ({data:null, error:null})});
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

it("keeps a private route closed without access, including for the old layout", async () => {
  for (const mode of ["modern","classic"]) {
    localStorage.setItem("sintagma.workspace.v1:admin:actor:platform", mode);
    const view = visit("/admin?tab=decisions");
    expect(await screen.findByRole("alert")).toHaveTextContent("Нет доступа");
    expect(screen.queryByRole("button", {name:"Открыть чаты"})).toBeNull();
    expect(port.rpc).not.toHaveBeenCalled();
    view.unmount();
  }
});

it("requires a real workspace even when all ordinary tabs are available", async () => {
  port.allowed.add("users");
  visit("/admin?tab=director");
  expect(await screen.findByRole("alert")).toHaveTextContent("Нет доступа");
  expect(port.rpc).toHaveBeenCalledWith("director_workspace");
  expect(screen.queryByRole("navigation", {name:"Кабинет руководителя"})).toBeNull();
});

it("preserves the current organization and local input through a layout change", async () => {
  visit("/admin?organizationId=qa&organizationSection=students");
  const input = await screen.findByRole("textbox", { name:"Поиск организаций" });
  fireEvent.change(input, {target:{value:"Центр"}});
  expect(screen.queryByRole("button", {name:"К списку"})).toBeNull();
  for (const name of ["Прежний интерфейс","Новый интерфейс"]) {
    fireEvent.keyDown(screen.getByRole("button", {name:"Меню профиля"}), {key:"Enter"});
    const item = await screen.findByRole("menuitem", {name});
    expect(screen.queryByRole("menuitem", {name:"Документооборот"})).toBeNull();
    fireEvent.click(item);
    expect(screen.getByRole("textbox", {name:"Поиск организаций"})).toHaveValue("Центр");
    expect(screen.getByTestId("route")).toHaveTextContent("?organizationId=qa&organizationSection=students");
  }
});

it("opens only the permitted chat using the existing tab route", async () => {
  port.allowed.add("chats");
  visit();
  expect(await screen.findByRole("button", {name:"К списку"})).toBeVisible();
  fireEvent.click(screen.getByRole("button", {name:"Открыть чаты"}));
  expect(await screen.findByText("Чат открыт")).toBeVisible();
  expect(screen.getByTestId("route")).toHaveTextContent("?tab=chats");
});
