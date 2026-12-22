import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ChatRequestsPanel } from "@/components/chat/ChatRequestsPanel";
import { EnrollmentRequestsTab } from "@/components/organization/EnrollmentRequestsTab";
import { qk } from "@/lib/queryKeys";

const api = vi.hoisted(() => ({ from: vi.fn(), enroll: vi.fn(), warn: vi.fn() }));
vi.mock("@/hooks/useStaffPermissions", () => ({ useStaffPermissions: () => ({
  organizationId: "center", canSeeOrgTab: () => true, can: () => true,
}) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: api.from, auth: { getUser: async () => ({ data: { user: { id: "owner" } } }) } },
}));
vi.mock("@/api/enrollments", () => ({
  insertEnrollmentsVerified: api.enroll,
  EnrollmentPersistenceError: class extends Error {},
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: api.warn } }));

const row = {
  id: "request", user_id: "student", course_id: "course", status: "pending",
  created_at: "2026-12-22T02:00:00Z", courses: { title: "Учебный курс" },
};
const ok = (data: unknown) => ({ data, error: null });
const fail = { data: null, error: { message: "private database failure" } };
type Response = ReturnType<typeof ok> | typeof fail;
let replies: Record<string, Response[]>;
const select = vi.fn();
const filter = vi.fn();
const range = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  replies = {
    enrollment_requests: [ok([row])],
    profiles: [ok([{ user_id: "student", full_name: "Ученик QA" }])],
    courses: [ok({ title: "Учебный курс", organization_id: "center" })],
  };
  api.from.mockImplementation((table: string) => {
    const response = replies[table]?.shift() ?? ok([]);
    const query = {
      select: (...args: unknown[]) => { select(table, ...args); return query; },
      eq: (...args: unknown[]) => { filter(table, ...args); return query; },
      range: (...args: unknown[]) => { range(...args); return query; },
      order: () => query, not: () => query, in: () => query, limit: () => query,
      update: () => query, insert: () => query, maybeSingle: () => query,
      then: (resolve: (value: Response) => void) => resolve(response),
    };
    return query;
  });
});
afterEach(cleanup);

function showCourse() {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  render(<QueryClientProvider client={client}><EnrollmentRequestsTab courseId="course" /></QueryClientProvider>);
  return invalidate;
}

describe("Заявки в курсе", () => {
  it("показывает ошибку вместо нулевого счётчика и повторяет чтение", async () => {
    replies.enrollment_requests.unshift(fail);
    showCourse();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toContain("private database failure");
    expect(screen.queryByText(/Ожидают одобрения/)).toBeNull();
    expect(screen.queryByText("Нет заявок на рассмотрении")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Повторить" }));
    expect(await screen.findByText("Ожидают одобрения (1)")).toBeTruthy();
    expect(screen.getByText("Ученик QA")).toBeTruthy();
    expect(filter).toHaveBeenCalledWith("enrollment_requests", "course_id", "course");
  });

  it("не выдаёт первую страницу за полный список, если следующая не получена", async () => {
    replies.enrollment_requests = [ok(Array(500).fill(row)), fail];
    showCourse();
    expect(await screen.findByText("Не удалось загрузить заявки на курс.")).toBeTruthy();
    expect(range.mock.calls).toEqual([[0, 499], [500, 999]]);
    expect(screen.queryByText(/Ожидают одобрения/)).toBeNull();
  });

  it("сохраняет заявку при недоступности имён и групп", async () => {
    replies.profiles = [fail];
    replies.registration_links = [fail];
    showCourse();
    expect(await screen.findByText("Ожидают одобрения (1)")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("данные учеников");
    expect(screen.getByRole("alert").textContent).toContain("группы");
  });

  it.each(["Одобрить", "Отклонить"])("%s обновляет счётчик и превью даже при сбое чата", async action => {
    replies.org_general_messages = [fail];
    const invalidate = showCourse();
    fireEvent.click(await screen.findByRole("button", { name: action }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: qk.org.enrollmentRequests("center") }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: qk.org.attentionWidget("center") });
    expect(api.enroll).toHaveBeenCalledTimes(action === "Одобрить" ? 1 : 0);
    expect(api.warn).toHaveBeenCalledOnce();
    expect(await screen.findByText("Ожидают одобрения (0)")).toBeTruthy();
  });
});

describe("Заявки в чате", () => {
  it("ограничивает курс по владельцу и сохраняет заявки компаний при сбое первой выборки", async () => {
    replies.enrollment_requests.unshift(fail);
    replies.company_requests = [ok([{ id: "company", title: "Запрос QA", created_at: row.created_at, status: "pending" }])];
    render(<ChatRequestsPanel role="organization" organizationId="center" />);
    expect(await screen.findByText("Запрос QA")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("заявки на запись");
    expect(filter).toHaveBeenCalledWith("enrollment_requests", "courses.organization_id", "center");
    expect(select).toHaveBeenCalledWith("enrollment_requests", expect.stringContaining("courses!inner(title)"));
    expect(filter).toHaveBeenCalledWith("company_requests", "organization_id", "center");
    fireEvent.click(screen.getByRole("button", { name: "Повторить" }));
    expect(await screen.findByText("Учебный курс")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Открыть заявки курса" }).getAttribute("href"))
      .toBe("/organization?tab=course-details&courseId=course&courseSection=requests");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("не скрывает заявки на запись при сбое чтения заявок компаний", async () => {
    replies.company_requests = [fail];
    render(<ChatRequestsPanel role="student" userId="student" />);
    expect(await screen.findByText("Ученик QA")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Открыть заявки курса" })).toBeNull();
    expect(filter).toHaveBeenCalledWith("enrollment_requests", "user_id", "student");
    expect(screen.getByRole("alert").textContent).toContain("заявки компаний");
  });

  it("не выполняет широкое чтение без идентификатора центра", async () => {
    render(<ChatRequestsPanel role="organization" />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText("Нет заявок")).toBeNull();
    expect(api.from).not.toHaveBeenCalled();
  });
});
