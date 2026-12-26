import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate, useSearchParams } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveLoginDestination } from "@/utils/loginDestination";
import CourseLanding from "../CourseLanding";

const qa = vi.hoisted(() => ({
  id: "aaaaaaaa-0000-4000-8000-000000000001", slug: "qa-course",
  actor: "aaaaaaaa-0000-4000-8000-000000000002", loggedIn: false,
  pending: false, readError: false, material: false, requiredPhoneMode: "", insert: vi.fn(), invoke: vi.fn(),
  error: vi.fn(), info: vi.fn(), success: vi.fn(), reads: vi.fn(),
}));
vi.mock("@/api/courseReviewer", () => ({ fetchCourseReviewSnapshot: vi.fn() }));
vi.mock("react-helmet-async", () => ({ Helmet: () => null }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: qa.loggedIn ? { id: qa.actor } : null }) }));
vi.mock("sonner", () => ({ toast: { info: qa.info, success: qa.success, error: qa.error } }));
vi.mock("@/lib/leadTracking", () => ({ captureLeadSource: vi.fn(), getLeadTracking: () => ({ source: "qa" }) }));
vi.mock("@/components/course-landing/LandingThemeProvider", () => ({
  LandingThemeProvider: ({ children }: any) => children,
  useLandingTheme: () => ({ theme: {} }), useTemplateStyle: () => ({}),
}));
vi.mock("@/components/course-landing/LandingHeroSection", () => ({
  LandingHeroSection: ({ enrollButton }: any) => <header>{enrollButton}</header>,
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  functions: { invoke: qa.invoke },
  from: (table: string) => {
    const filters: Record<string, unknown> = {};
    const chain = {
      select: () => chain,
      eq: (key: string, value: unknown) => { filters[key] = value; return chain; },
      order: async () => ({ data: [], error: null }),
      insert: qa.insert,
      maybeSingle: async () => {
        if (table === "courses") return { data: {
          id: qa.id, slug: qa.slug, title: "QA", organization_id: "aaaaaaaa-0000-4000-8000-000000000003",
          price: 0, landing_content: { sections_order: ["hero", "cta"], enrollment: {
            mode: qa.requiredPhoneMode || "request", lead_magnet_url: qa.material ? "https://materials.example.org/qa.pdf" : undefined,
            fields: qa.requiredPhoneMode ? [
              { key: "name", label: "Ваше имя", type: "text", required: true },
              { key: "email", label: "Email", type: "email", required: true },
              { key: "phone", label: "Телефон", type: "phone", required: true },
            ] : undefined,
          } },
        }, error: null };
        if (table === "enrollment_requests") {
          qa.reads(filters);
          return { data: qa.pending ? { id: "previous", created_at: "2026-09-16T09:00:00Z" } : null,
            error: qa.readError ? new Error("temporary failure") : null };
        }
        return { data: null, error: null };
      },
    };
    return chain;
  },
} }));

function LoginFixture() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = params.get("next");
  return <button onClick={async () => {
    qa.loggedIn = true;
    navigate(await resolveLoginDestination(qa.actor, "student", next), { replace: true });
  }}>{next}</button>;
}

function open(path = "/c/qa-course") {
  return render(<MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/c/:slug" element={<CourseLanding />} />
      <Route path="/course/:courseId/landing" element={<CourseLanding />} />
      <Route path="/login" element={<LoginFixture />} />
    </Routes>
  </MemoryRouter>);
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.clearAllMocks();
  qa.loggedIn = false;
  qa.pending = false;
  qa.readError = false;
  qa.material = false;
  qa.requiredPhoneMode = "";
  qa.insert.mockResolvedValue({ error: null });
  qa.invoke.mockResolvedValue({ data: { success: true }, error: null });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const form = async () => {
  const name = await screen.findByLabelText("Ваше имя");
  fireEvent.change(name, { target: { value: "Synthetic QA" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "test@example.invalid" } });
  fireEvent.click(screen.getByRole("checkbox"));
  return name.closest("form")!;
};

describe("public manual request through login", () => {
  it("explains how to change an existing session without bouncing through login", async () => {
    qa.loggedIn = true;
    qa.requiredPhoneMode = "instant";
    qa.invoke.mockResolvedValueOnce({ data: null, error: {
      context: new Response(JSON.stringify({ code: "SIGN_IN_REQUIRED" }), { status: 401 }),
    } });
    open();
    const target = await form();
    fireEvent.change(screen.getByLabelText("Телефон"), { target: { value: "+7 000 000 0000" } });
    fireEvent.submit(target);
    await screen.findByText(/в другом профиле браузера/);
    expect(screen.queryByRole("button", { name: "Войти как ученик" })).toBeNull();
    expect(qa.invoke).toHaveBeenCalledOnce();
    expect(qa.insert).not.toHaveBeenCalled();
  });
  it.each(["request", "instant"])("enforces the configured phone on a three-field %s form", async mode => {
    qa.loggedIn = mode === "request";
    qa.requiredPhoneMode = mode;
    open();
    const target = await form();
    const phone = screen.getByLabelText("Телефон");
    expect(phone).toBeRequired();
    fireEvent.submit(target);
    expect(qa.error).toHaveBeenLastCalledWith("Поле «Телефон» обязательно");
    fireEvent.change(phone, { target: { value: "000" } });
    fireEvent.submit(target);
    expect(qa.error).toHaveBeenLastCalledWith("Слишком короткий номер");
    expect(qa.insert).not.toHaveBeenCalled();
    expect(qa.invoke).not.toHaveBeenCalled();
    fireEvent.change(phone, { target: { value: "+7 000 000 0000" } });
    if (mode === "instant") qa.invoke.mockResolvedValueOnce({ data: { ok: true, created_new: true, enrolled: true } });
    fireEvent.submit(target);
    await screen.findByRole("heading", { name: mode === "request" ? "Заявка принята" : "Вы зачислены на курс" });
    expect(qa.invoke).toHaveBeenCalledOnce();
    expect(qa.invoke.mock.calls[0][0]).toBe(mode === "request" ? "notify-enrollment-request" : "landing-self-enroll");
    expect(qa.insert).toHaveBeenCalledTimes(mode === "request" ? 1 : 0);
    if (mode === "instant") expect(qa.invoke.mock.calls[0][1].body).toMatchObject({ consent: true, phone: "+7 000 000 0000" });
  });
  it("blocks an unchecked standard form and stores the explicit consent with one request", async () => {
    qa.loggedIn = true;
    open();
    const target = await form();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.submit(target);
    expect(qa.error).toHaveBeenCalledWith(expect.stringContaining("Подтвердите согласие"));
    expect(qa.insert).not.toHaveBeenCalled();
    expect(qa.invoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.submit(target);
    await screen.findByText("Заявка принята");
    expect(qa.insert.mock.calls[0][0].extra_fields).toEqual({
      _sintagma_course_consent: { v: 1, accepted: true, url: "/personal-data" },
      _sintagma_course_contact: { v: 1, name: "Synthetic QA", email: "test@example.invalid", phone: "" },
    });
  });

  it.each([
    ["sent", /передано почтовому сервису/],
    ["failed", /Отправку материала подтвердить не удалось/],
    ["unknown", /Отправку материала подтвердить не удалось/],
    [undefined, /Отправку материала подтвердить не удалось/],
    ["already_attempted", /Повторное письмо не отправлялось/],
    ["unverified_email", /нет подтверждённого адреса/],
  ] as const)("reports %s independently from the new saved request", async (status, feedback) => {
    qa.loggedIn = qa.material = true;
    qa.invoke.mockResolvedValueOnce({ data: {
      success: true, notification_warning: false,
      lead_magnet: status ? { status, material_url: "https://materials.example.org/qa.pdf" } : undefined,
    }, error: null });
    open();
    fireEvent.submit(await form());
    await screen.findByText(feedback);
    expect(screen.getByText("Заявка принята")).toBeInTheDocument();
    expect(qa.insert).toHaveBeenCalledOnce();
    expect(qa.invoke).toHaveBeenCalledOnce();
    const link = screen.queryByRole("link", { name: "Открыть материал" });
    if (status === "unverified_email") expect(link).toHaveAttribute("href", "https://materials.example.org/qa.pdf");
    else expect(link).toBeNull();
  });

  it.each(["/c/qa-course", "/course/" + qa.id + "/landing"])("returns to %s without auto-submitting", async path => {
    open(path + "?email=private%40example.invalid#untrusted");
    const buttons = await screen.findAllByRole("button", { name: "Войти для подачи заявки" });
    expect(screen.queryByLabelText("Email")).toBeNull();
    fireEvent.click(buttons[1]);
    expect(qa.reads).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: path + "#course-request" }));
    const target = await form();
    expect(qa.reads).toHaveBeenCalledWith({ user_id: qa.actor, course_id: qa.id, status: "pending" });
    fireEvent.click(screen.getAllByRole("button", { name: "Оставить заявку" })[0]);
    expect(screen.getByLabelText("Ваше имя")).toHaveFocus();
    expect(qa.insert).not.toHaveBeenCalled();
    expect(qa.invoke).not.toHaveBeenCalled();
    fireEvent.submit(target);
    await screen.findByText("Заявка принята");
    expect(qa.insert).toHaveBeenCalledOnce();
    const row = qa.insert.mock.calls[0][0];
    expect(row).toMatchObject({ id: expect.stringMatching(/^[a-f0-9-]{36}$/), user_id: qa.actor, course_id: qa.id, status: "pending" });
    expect(qa.invoke).toHaveBeenCalledOnce();
    expect(qa.invoke).toHaveBeenCalledWith("notify-enrollment-request", { body: { course_id: qa.id, request_id: row.id } });
  });

  it("shows the date of an old request after login and reload without resending", async () => {
    qa.pending = true;
    const view = open();
    fireEvent.click((await screen.findAllByRole("button", { name: "Войти для подачи заявки" }))[0]);
    fireEvent.click(await screen.findByRole("button", { name: "/c/qa-course#course-request" }));
    await screen.findByText("Заявка уже отправлена");
    view.unmount();
    open();
    await screen.findByText(/ожидает рассмотрения. Новая заявка не создавалась/);
    expect(screen.getByRole("button", { name: /^Заявка от / })).toBeDisabled();
    expect(screen.queryByLabelText("Email")).toBeNull();
    expect(qa.insert).not.toHaveBeenCalled();
    expect(qa.invoke).not.toHaveBeenCalled();
  });

  it("does not hide a failed status read or submit until the check succeeds", async () => {
    qa.loggedIn = qa.readError = true;
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось проверить статус заявки");
    qa.readError = false;
    fireEvent.click(screen.getByText("Повторить загрузку"));
    const target = await form();
    qa.readError = true;
    fireEvent.submit(target);
    await waitFor(() => expect(qa.error).toHaveBeenCalledWith(expect.stringContaining("Не удалось проверить статус заявки")));
    qa.readError = false;
    qa.pending = true;
    fireEvent.submit(target);
    await screen.findByText("Заявка уже отправлена");
    expect(qa.insert).not.toHaveBeenCalled();
    expect(qa.invoke).not.toHaveBeenCalled();
  });

  it("sends once even when a slow insert races a second submit", async () => {
    qa.loggedIn = true;
    let finish!: (value: { error: null }) => void;
    qa.insert.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    open();
    const target = await form();
    fireEvent.submit(target);
    await waitFor(() => expect(qa.insert).toHaveBeenCalledOnce());
    fireEvent.submit(target);
    await act(async () => finish({ error: null }));
    await screen.findByText("Заявка принята");
    expect(qa.insert).toHaveBeenCalledOnce();
    expect(qa.invoke).toHaveBeenCalledOnce();
  });

  it("does not call a resolved duplicate pending when there is no pending record", async () => {
    qa.loggedIn = true;
    qa.insert.mockResolvedValueOnce({ error: { code: "23505" } });
    open();
    fireEvent.submit(await form());
    await waitFor(() => expect(qa.info).toHaveBeenCalledWith(expect.stringContaining("Повторная заявка не создана")));
    expect(screen.queryByText("Заявка уже отправлена")).toBeNull();
    expect(qa.invoke).not.toHaveBeenCalled();
  });
});
