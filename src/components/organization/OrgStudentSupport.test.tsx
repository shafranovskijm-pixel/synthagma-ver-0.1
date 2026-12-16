import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor, renderHook } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OrgNotifications } from "./OrgNotifications";
import { OrgShowcaseAndTelegramSection } from "./OrgShowcaseAndTelegramSection";
import { ChatTab } from "./student-detail/ChatTab";
import { useOrgUnreadChats } from "@/hooks/useOrgUnreadChats";

const fx = vi.hoisted(() => ({
  permissions: new Set<string>(), update: vi.fn(), selected: vi.fn(), mark: vi.fn(),
  test: vi.fn(), rows: [] as Record<string, unknown>[], enabled: false, order: vi.fn(),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "staff" }, loading: false }) }));
vi.mock("@/hooks/useStaffPermissions", () => ({ useStaffPermissions: () => ({
  organizationId: "org", loading: false, error: null, can: (key: string) => fx.permissions.has(key), canSeeOrgTab: () => true,
}) }));
vi.mock("@/hooks/useRtnPersonalNotifications", () => ({ useRtnPersonalNotifications: () => ({ forbidden: true }) }));
vi.mock("@/components/organization/rtn/RtnPersonalBellItems", () => ({ RtnPersonalBellItems: () => null }));
vi.mock("@/utils/storageHelpers", () => ({ getSignedStorageUrl: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: { getUser: async () => ({ data: { user: null } }) },
  from: (table: string) => {
    let change: object | undefined;
    const org = () => ({ id: "org", telegram_notify_enabled: fx.enabled, telegram_notify_chat_id: fx.enabled ? "12345678" : null });
    const query = {
      select: (fields: string) => { fx.selected(table, fields); return query; },
      eq: () => query,
      order: (...args: unknown[]) => { fx.order(...args); return query; },
      update: (payload: object) => { change = payload; fx.update(table, payload); return query; },
      single: async () => ({ data: { ...org(), ...change } }),
      maybeSingle: async () => ({ data: org() }),
      limit: async () => ({ data: table === "org_student_messages" ? fx.rows : [] }),
      range: async (start: number, end: number) => ({ data: fx.rows.slice(start, end + 1) }),
      in: async (_: string, ids: string[]) => {
        if (table === "profiles") return { data: [{ user_id: "learner", full_name: "Тестовый ученик" }] };
        fx.mark(ids);
        return { error: null };
      },
    };
    return query;
  },
  functions: { invoke: (...args: unknown[]) => fx.test(...args) },
  channel: () => { const c = { on: () => c, subscribe: () => c }; return c; },
  removeChannel: vi.fn(),
} }));

const post = (id: string, sender = "learner", content = "Курс по истории") => ({
  id, content, organization_id: "org", student_user_id: "learner", sender_user_id: sender, is_read: false,
  created_at: "2026-12-16T08:36:00Z",
});
const thread = () => <ChatTab organizationId="org" currentUserId="staff" studentUserId="learner" studentName="Тестовый ученик" />;
const chats = {
  organizationId: "org", currentUserId: "staff",
  conversations: [{ studentUserId: "learner", studentName: "Тестовый ученик", lastMessage: "Ответ коллеги", lastSenderIsOrg: true,
    lastMessageAt: "2026-12-16T08:36:00Z", unreadCount: 2, latestUnread: "Курс по истории" }],
};
function Location() { const location = useLocation(); return <output data-testid="chat-path">{location.pathname + location.search}</output>; }
function mount(view: React.ReactElement) {
  return render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><Location />{view}</MemoryRouter></QueryClientProvider>);
}
function bell(visible = chats) {
  mount(<OrgNotifications organizationId="org" orgChats={visible} />);
  fireEvent.click(screen.getByRole("button", { name: /^Уведомления об обучении/ }));
}
beforeEach(() => {
  vi.clearAllMocks();
  fx.permissions = new Set(["chats.read", "settings.write", "chats.write"]);
  fx.test.mockResolvedValue({ data: { username: "school_notifications_bot" } });
  fx.enabled = false;
  fx.rows = [];
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
});
afterEach(cleanup);

describe("Вопросы учеников в кабинете организации", () => {
  it("groups only unread student messages and drops the previous scope immediately", async () => {
    fx.rows = [post("3", "colleague", "Ответ"), post("2"), post("1"), { ...post("0"), is_read: true }];
    const { result, rerender } = renderHook(({ org }) => useOrgUnreadChats(org, "staff"), { initialProps: { org: "org" } });
    await waitFor(() => expect(result.current.totalUnread).toBe(2));
    expect(result.current.conversations).toMatchObject([{ latestUnread: "Курс по истории", unreadCount: 2 }]);
    rerender({ org: "other" });
    expect(result.current.conversations).toEqual([]);
  });
  it("navigates directly to the learner chat without acknowledging from the bell", async () => {
    bell();
    expect(await screen.findByRole("link", { name: /Подключить Telegram/ })).toHaveAttribute("href", "/organization?tab=profile&section=showcase");
    expect(screen.getByRole("button", { name: "Все 2" })).toBeInTheDocument();
    expect(screen.queryByText("Ответ коллеги")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Тестовый ученик/ }));
    expect(screen.getByTestId("chat-path")).toHaveTextContent("/organization?tab=chats&chatId=learner");
    expect(fx.update).not.toHaveBeenCalled();
  });
  it.each([{ currentUserId: "other" }, { organizationId: "elsewhere" }])("ignores chats outside the current workspace or identity", overrides => {
    bell({ ...chats, ...overrides });
    expect(screen.queryByText("Тестовый ученик")).toBeNull();
  });
  it("does not show a Telegram prompt to readers without settings access", () => {
    fx.permissions.delete("settings.write");
    bell();
    expect(screen.getByText("Тестовый ученик")).toBeVisible();
    expect(screen.queryByText("Подключить Telegram")).toBeNull();
    expect(fx.selected.mock.calls.some(([table]) => table === "organizations")).toBe(false);
  });
  it("hides questions when chat permission is missing", () => {
    fx.permissions.delete("chats.read");
    bell();
    expect(screen.queryByText("Тестовый ученик")).toBeNull();
  });
  it("marks only the learner's visible incoming messages and restricts replies for read-only staff", async () => {
    fx.permissions.delete("chats.write");
    fx.rows = [post("2", "colleague", "Ответ"), post("1"), { ...post("0"), organization_id: "foreign" }];
    mount(thread());
    expect(await screen.findByText("Курс по истории")).toBeInTheDocument();
    expect(fx.order).toHaveBeenCalledWith("created_at", { ascending: false });
    await waitFor(() => expect(fx.mark).toHaveBeenCalledWith(["1"]));
    expect(screen.queryByRole("textbox")).toBeNull();
  });
  it("only links to a verified bot username and offers a retry", async () => {
    fx.test.mockResolvedValueOnce({ data: { username: "unknown?start=foreign" } });
    mount(<OrgShowcaseAndTelegramSection organizationId="org" />);
    const retry = await screen.findByRole("button", { name: "Повторить" });
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.click(retry);
    expect(await screen.findByRole("link", { name: "@school_notifications_bot" })).toBeVisible();
  });
  it("requires a valid persisted destination and sends only the scoped test request", async () => {
    mount(<OrgShowcaseAndTelegramSection organizationId="org" />);
    expect(await screen.findByRole("link", { name: "@school_notifications_bot" })).toHaveAttribute("href", "https://t.me/school_notifications_bot?start=sintagma");
    expect(fx.test).toHaveBeenCalledWith("support-chat", { body: { action: "telegram_info", organizationId: "org" } });
    fireEvent.click(await screen.findByRole("switch"));
    const save = screen.getByRole("button", { name: "Сохранить" });
    const test = screen.getByRole("button", { name: "Тестовое сообщение" });
    const field = screen.getByLabelText("Chat ID");
    fireEvent.change(field, { target: { value: "oops" } });
    expect(save).toBeDisabled();
    fireEvent.change(field, { target: { value: "12345678" } });
    expect(test).toBeDisabled();
    fireEvent.click(save);
    await waitFor(() => expect(test).toBeEnabled());
    fx.test.mockResolvedValue({ data: { delivery: "sent" } });
    fireEvent.click(test);
    expect(fx.test).toHaveBeenCalledWith("test-organization-telegram", { body: { organization_id: "org", request_id: expect.any(String) } });
    await waitFor(() => expect(test).toBeEnabled());
    fireEvent.change(field, { target: { value: "87654321" } });
    expect(test).toBeDisabled();
  });
});
