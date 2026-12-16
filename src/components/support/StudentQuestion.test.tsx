import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { StudentOrgChat } from "@/components/student/StudentOrgChat";
import { LessonQuestion } from "@/components/course-learning/LessonQuestion";
import { currentCourseOptions } from "./studentCourseChoices";
import { SupportChatWidget } from "./SupportChatWidget";

const course = (id: string) => ({ id, title: "Курс " + id, organization_id: "school", is_published: true });
const enrolled = (id: string) => ({ status: "active", expires_at: null, courses: course(id) });
const row = (id: string, content: string) => ({
  id, sender_user_id: "student", student_user_id: "student", organization_id: "school",
  content, created_at: "2026-01-02T10:00:00Z", is_read: false,
});
const state = vi.hoisted(() => ({
  role: "student", enrolled: [] as unknown[], history: [] as unknown[], insert: vi.fn(), order: vi.fn(),
  invoke: vi.fn(), error: vi.fn(), events: vi.fn(), read: vi.fn(), upload: vi.fn(),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ userRole: state.role, user: { id: "student" } }) }));
vi.mock("@/hooks/useChatTheme", () => ({ useChatTheme: () => ({ theme: { accent: "230 60% 50%" } }) }));
vi.mock("@/components/support/HeaderBackground", () => ({ HeaderBackground: () => null }));
vi.mock("@/components/support/VersionFooter", () => ({ VersionFooter: () => null }));
vi.mock("@/components/ui/SigmaLogo", () => ({ SigmaLogo: () => null }));
vi.mock("@/utils/storageHelpers", () => ({ getSignedStorageUrl: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: state.error } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: state.invoke },
    storage: { from: () => ({ upload: state.upload }) },
    channel: () => ({
      on(_event: string, params: { table: string; event: string }, fn: unknown) {
        if (params.table === "org_student_messages" && params.event === "INSERT") state.events(fn);
        return this;
      },
      subscribe() { return this; },
    }),
    removeChannel: vi.fn(),
    from: (table: string) => ({
      select() { return this; }, eq() { return this; }, neq() { return this; }, is() { return this; },
      order(field: string, opts: object) { state.order(table, field, opts); return this; },
      update(payload: object) { state.read(payload); return this; },
      insert(payload: object) { state.insert(payload); return this; },
      single: async () => ({ data: row("attachment", "Вложение") }),
      maybeSingle: async () => ({ data: table === "profiles"
        ? { organization_id: "school", organizations: { name: "Учебный центр" } }
        : { id: "old-ticket", status: "human" } }),
      in: async () => ({ data: table === "enrollments" ? state.enrolled : [] }),
      limit(n: number) { return table === "support_conversations" ? this : { data: state.history.slice(0, n) }; },
    }),
  },
}));

const messageBox = () => screen.findByRole("textbox", { name: "Сообщение учебному центру" });
const submit = () => screen.getByRole("button", { name: "Отправить в учебный центр" });
beforeEach(() => {
  vi.clearAllMocks();
  state.enrolled = [enrolled("A")];
  state.history = [];
  state.role = "student";
  state.invoke.mockImplementation(async (_, { body }) => ({ data: body.action === "history"
    ? { conversationId: "old-ticket", status: "human", messages: [{ id: "old", role: "user", content: "Старый вопрос оператору" }] }
    : { message: row(body.requestId, body.message) } }));
  state.upload.mockResolvedValue({ error: null });
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

describe("выбор получателя", () => {
  it("не копирует старую переписку и не открывает её вместо выбора", async () => {
    render(<MemoryRouter initialEntries={["/student"]}><SupportChatWidget /></MemoryRouter>);
    await waitFor(() => expect(state.invoke).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Открыть чат поддержки" }));
    expect(screen.getByText("Переписка с техподдержкой")).toBeVisible();
    fireEvent.click(screen.getByText("Вопрос по курсу"));
    const input = await messageBox();
    expect(screen.queryByText("Старый вопрос оператору")).toBeNull();
    expect(screen.queryByLabelText("Прикрепить файл")).toBeNull();
    expect(screen.getByLabelText("Курс")).toHaveValue("A");
    fireEvent.change(input, { target: { value: "Где презентация?" } });
    fireEvent.click(submit());
    expect(await screen.findByText("Где презентация?")).toBeVisible();
    expect(state.invoke.mock.calls[1][1].body).toEqual({
      action: "course_message", requestId: expect.any(String), message: "Где презентация?", courseId: "A", lessonId: undefined,
    });
    expect(state.insert).not.toHaveBeenCalled();
  });
  it("оставляет техподдержку отдельным каналом и передаёт выбранный курс", async () => {
    state.enrolled.push(enrolled("B"));
    render(<MemoryRouter initialEntries={["/student"]}><SupportChatWidget /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Открыть чат поддержки" }));
    fireEvent.click(screen.getByText("Техподдержка СИНТАГМЫ"));
    fireEvent.change(await screen.findByLabelText("Курс"), { target: { value: "B" } });
    const input = screen.getByPlaceholderText("Сообщение...");
    fireEvent.change(input, { target: { value: "Не открывается видео" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(state.invoke.mock.calls[1][1].body).toMatchObject({
      conversationId: "old-ticket", source: "student", courseId: "B", message: "Не открывается видео",
    }));
    expect(state.insert).not.toHaveBeenCalled();
  });
  it("закрепляет курс и урок без перехода на другую страницу", async () => {
    state.enrolled.push(enrolled("B"));
    const pause = vi.fn();
    render(<LessonQuestion studentId="student" onOpen={pause} context={{
      course: course("B"), organizationId: "school", lesson: { id: "lesson", title: "Тема 2" },
    }} />);
    fireEvent.click(screen.getByRole("button", { name: /Задать вопрос/ }));
    fireEvent.change(await messageBox(), { target: { value: "Подскажите" } });
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(pause).toHaveBeenCalledOnce();
    fireEvent.click(submit());
    expect(await screen.findByText("Подскажите")).toBeVisible();
    expect(state.invoke.mock.calls[0][1].body).toMatchObject({ action: "course_message", courseId: "B", lessonId: "lesson" });
  });
  it("не предлагает чужое, скрытое или просроченное зачисление", () => {
    const rows = [enrolled("A"), enrolled("A"), { ...enrolled("B"), expires_at: "2020-01-01" },
      { ...enrolled("C"), status: "cancelled" }, { ...enrolled("D"), courses: { ...course("D"), organization_id: "other" } },
      { ...enrolled("E"), courses: { ...course("E"), is_published: false } }, { ...enrolled("F"), status: "completed" }];
    expect(currentCourseOptions(rows, "school").map(c => c.id)).toEqual(["A", "F"]);
  });
  it("закрывает чат при несовпадении организации", async () => {
    render(<StudentOrgChat studentUserId="student" organizationId="other" />);
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(state.invoke).not.toHaveBeenCalled();
  });
  it("требует выбор из нескольких программ и повторяет только неподтверждённое с тем же id", async () => {
    state.enrolled.push(enrolled("B"));
    state.invoke.mockResolvedValueOnce({ data: {} });
    render(<StudentOrgChat studentUserId="student" question />);
    const input = await messageBox();
    fireEvent.change(input, { target: { value: "Поясните тему" } });
    expect(submit()).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Курс"), { target: { value: "B" } });
    fireEvent.click(submit());
    await waitFor(() => expect(state.error).toHaveBeenCalledOnce());
    expect(input).toHaveValue("Поясните тему");
    fireEvent.click(submit());
    await waitFor(() => expect(input).toHaveValue(""));
    const [first, second] = state.invoke.mock.calls;
    expect(first[1].body).toEqual(second[1].body);
    act(() => state.events.mock.calls[0][0]({ new: row(first[1].body.requestId, "Поясните тему") }));
    expect(screen.getAllByText("Поясните тему")).toHaveLength(1);
  });
  it("загружает последние 200, принимает ответ центра и игнорирует чужие события", async () => {
    state.history = Array.from({ length: 210 }, (_, n) => row("m" + n, "Запись " + n));
    render(<StudentOrgChat studentUserId="student" />);
    await messageBox();
    expect(state.order).toHaveBeenCalledWith("org_student_messages", "created_at", { ascending: false });
    expect(screen.getByText("Запись 0")).toBeVisible();
    expect(screen.queryByText("Запись 200")).toBeNull();
    const receive = state.events.mock.calls[0][0];
    act(() => receive({ new: { ...row("response", "Ответ центра"), sender_user_id: "teacher" } }));
    act(() => receive({ new: { ...row("foreign", "Чужой ответ"), organization_id: "other" } }));
    expect(screen.getByText("Ответ центра")).toBeVisible();
    expect(screen.queryByText("Чужой ответ")).toBeNull();
    expect(state.read).toHaveBeenCalledWith({ is_read: true });
  });
  it("сохраняет одно вложение до уведомления, даже при недоступном Telegram", async () => {
    state.invoke.mockRejectedValueOnce(new Error("network"));
    const view = render(<StudentOrgChat studentUserId="student" />);
    await messageBox();
    const file = new File(["hello"], "sample.pdf", { type: "application/pdf" });
    fireEvent.change(view.container.querySelector("input[type=file]")!, { target: { files: [file] } });
    await waitFor(() => expect(state.invoke).toHaveBeenCalledOnce());
    expect(state.upload).toHaveBeenCalledOnce();
    expect(state.insert).toHaveBeenCalledOnce();
    expect(state.invoke.mock.calls[0][1].body).toMatchObject({ action: "notify_student_attachment", messageId: "attachment", courseId: "A" });
    expect(state.error).not.toHaveBeenCalled();
  });
});
