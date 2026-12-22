import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { qk } from "@/lib/queryKeys";
import { RequiresAttentionWidget } from "../RequiresAttentionWidget";

const state = vi.hoisted(() => ({
  org: "org-1",
  actor: "owner",
  chat: true,
  grant: "org-1",
  count: 1234 as number | null,
  denied: false,
  profileError: false,
  homework: 0,
  select: vi.fn(),
  eq: vi.fn(),
  limit: vi.fn(),
  profileIds: vi.fn(),
}));

vi.mock("@/contexts/OrgDashboardContext", () => ({
  useOrgDashboard: () => ({
    organizationId: state.org, user: { id: state.actor },
    featureAccess: { ready: true }, isEnabled: () => true,
  }),
}));
vi.mock("@/hooks/useStaffPermissions", () => ({
  useStaffPermissions: () => ({
    organizationId: state.grant, loading: false,
    canSeeOrgTab: (tab: string) => tab !== "chats" || state.chat,
    can: (perm: string) => perm === "courses.read" || (perm === "chats.read" && state.chat),
  }),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from(table: string) {
      const result = () => {
        if (table === "enrollment_requests") {
          if (state.denied) return { error: { message: "backend details" }, count: null, data: null };
          return {
            count: state.count, error: null,
            data: Array.from({ length: Math.min(state.count ?? 0, 3) }, (_, i) => ({
              id: "request-" + i, user_id: "user-" + i, course_id: "course-" + i,
              created_at: "2026-09-16T16:38:00Z",
              courses: { id: "course-" + i, organization_id: state.org, title: state.org + " / Курс " + i },
            })),
          };
        }
        if (table === "profiles") return state.profileError
          ? { data: null, error: { message: "private details" } }
          : { data: [{ user_id: "user-0", full_name: "Тестовый заявитель" }], error: null };
        return { count: table === "homework_submissions" ? state.homework : 0, error: null };
      };
      const query = {
        select(...args: unknown[]) { state.select(table, ...args); return query; },
        eq(...args: unknown[]) { state.eq(table, ...args); return query; },
        in(...args: unknown[]) { if (table === "profiles") state.profileIds(...args); return query; },
        limit(limit: number) { state.limit(table, limit); return query; },
        order: () => query, is: () => query, lte: () => query, gte: () => query,
        then: (done: (value: unknown) => unknown) => Promise.resolve(result()).then(done),
      };
      return query;
    },
  },
}));

function Location() {
  const { search } = useLocation();
  return <output data-testid="url">{search}</output>;
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/organization?tab=courses&adminView=1&studentId=old&chatId=old"]}>
        <RequiresAttentionWidget />
        <Location />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(tree());
  return { client, rerender: () => view.rerender(tree()) };
}

const url = () => new URLSearchParams(screen.getByTestId("url").textContent ?? "");
const expand = async () => fireEvent.click(await screen.findByRole("button", { name: /Заявки на зачисление/ }));

describe("RequiresAttentionWidget • Заявки на зачисление", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(state, {
      org: "org-1", grant: "org-1", actor: "owner", chat: true,
      count: 1234, denied: false, profileError: false, homework: 0,
    });
  });

  it("counts all pending requests via the course FK, previews three and opens the course list directly", async () => {
    setup();
    await screen.findByRole("button", { name: /Заявки на зачисление.*1234/ });
    expect(state.select).toHaveBeenCalledWith("enrollment_requests",
      "id, course_id, user_id, created_at, courses!inner(id, organization_id, title)", { count: "exact" });
    expect(state.eq).toHaveBeenCalledWith("enrollment_requests", "courses.organization_id", "org-1");
    expect(state.eq).toHaveBeenCalledWith("enrollment_requests", "status", "pending");
    expect(state.limit).toHaveBeenCalledWith("enrollment_requests", 3);
    expect(state.profileIds).not.toHaveBeenCalled();
    await expand();
    await screen.findByText("Тестовый заявитель");
    expect(state.profileIds).toHaveBeenCalledWith("user_id", ["user-0", "user-1", "user-2"]);
    const buttons = screen.getAllByRole("button", { name: /Заявки курса/ });
    expect(buttons).toHaveLength(3);
    fireEvent.click(buttons[2]);
    expect(url().get("tab")).toBe("course-details");
    expect(url().get("courseId")).toBe("course-2");
    expect(url().get("courseSection")).toBe("requests");
    expect(url().get("adminView")).toBe("1");
    expect(url().has("studentId")).toBe(false);
  });

  it("keeps the course links and inbox when profile lookup fails", async () => {
    state.profileError = true;
    setup();
    await expand();
    await screen.findByText(/Имена загрузить не удалось/);
    expect(screen.queryByText(/private details/)).toBeNull();
    expect(screen.getAllByRole("button", { name: /Заявки курса/ })).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Заявки в чатах" }));
    expect(url().get("tab")).toBe("chats");
    expect(url().get("chatSection")).toBe("requests");
    expect(url().has("chatId")).toBe(false);
  });

  it.each(["query", "count"])("shows a retry instead of a false zero on %s failure, without hiding other events", async failure => {
    state.denied = failure === "query";
    state.count = null;
    state.homework = 2;
    setup();
    await screen.findByRole("alert");
    await screen.findByText("Домашние на проверку");
    expect(screen.queryByText(/backend details|Всего событий/)).toBeNull();
    state.denied = false;
    state.count = 1;
    fireEvent.click(screen.getByRole("button", { name: "Повторить" }));
    await screen.findByText("Заявки на зачисление");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("drops the preview on refresh failure or when the last pending request is handled", async () => {
    const { client } = setup();
    await expand();
    await screen.findByText("Тестовый заявитель");
    state.denied = true;
    await client.invalidateQueries({ queryKey: qk.org.enrollmentRequests("org-1") });
    await screen.findByRole("alert");
    expect(screen.queryByText("Тестовый заявитель")).toBeNull();
    state.denied = false;
    state.count = 0;
    fireEvent.click(screen.getByRole("button", { name: "Повторить" }));
    await waitFor(() => expect(screen.queryByText("Требует внимания")).toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("hides the inbox without chat access and does not reuse the preview in another workspace", async () => {
    state.chat = false;
    const { rerender } = setup();
    await expand();
    await screen.findByText("Тестовый заявитель");
    expect(screen.queryByText("Заявки в чатах")).toBeNull();
    state.org = "org-2";
    rerender();
    expect(screen.queryByText("Тестовый заявитель")).toBeNull();
    expect(state.eq).not.toHaveBeenCalledWith("enrollment_requests", "courses.organization_id", "org-2");
    state.grant = "org-2";
    rerender();
    await screen.findByText("Заявки на зачисление");
    expect(state.eq).toHaveBeenCalledWith("enrollment_requests", "courses.organization_id", "org-2");
    expect(screen.queryByText("Тестовый заявитель")).toBeNull();
  });
});
