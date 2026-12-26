import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CourseLanding from "../CourseLanding";
const m = vi.hoisted(() => ({ route: "11111111-1111-4111-8111-111111111111", actor: "22222222-2222-4222-8222-222222222222", coursePrice: 6000, pending: false, duplicate: false, loads: 0,
  insertResult: null as null | Promise<{ error: { code: string } | null }>, insert: vi.fn(), invoke: vi.fn(), info: vi.fn(), success: vi.fn(), error: vi.fn(), navigate: vi.fn() }));
vi.mock("react-router-dom", () => ({ useLocation: () => ({ hash: "" }), useParams: () => ({ courseId: m.route }), useNavigate: () => m.navigate }));
vi.mock("react-helmet-async", () => ({ Helmet: () => null }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: m.actor } }) }));
vi.mock("sonner", () => ({ toast: { info: m.info, success: m.success, error: m.error } }));
vi.mock("@/lib/leadTracking", () => ({ captureLeadSource: () => {}, getLeadTracking: () => ({ source: "test" }) }));
vi.mock("@/lib/platformCourseCatalog", () => ({ getCourseLandingPresentation: (course: any) => ({ price: course.price, landingContent: course.landing_content }) }));
vi.mock("@/components/course-landing/LandingThemeProvider", () => ({ LandingThemeProvider: ({ children }: any) => children }));
vi.mock("@/components/course-landing/LandingPricingSection", () => ({ LandingPricingSection: ({ tiers, onSelectTier, selectedTierIndex }: any) => <div>{tiers.map((tier: any, index: number) => <button key={index} onClick={() => onSelectTier?.(index)} aria-pressed={selectedTierIndex === index}>Тариф {index + 1}</button>)}</div> }));
vi.mock("@/components/course-landing/LandingCtaSection", () => ({ LandingCtaSection: ({ onSubmit, requestPending, requestJustSubmitted, selectedPricingLabel }: any) => requestPending
  ? <p>{requestJustSubmitted ? `Заявка принята: ${selectedPricingLabel}` : "Заявка уже отправлена"}</p>
  : <button onClick={() => void onSubmit({ consent: true, name: "QA Applicant", email: "contact@example.invalid", phone: "+70000000000", extra: { comment: "Вечером" } })}>Отправить заявку</button> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: m.invoke }, from: (table: string) => {
  const course = { id: m.route, title: "Synthetic course", organization_id: "33333333-3333-4333-8333-333333333333", price: m.coursePrice,
    landing_content: { sections_order: ["pricing", "cta"], pricing: { title: "Тарифы", tiers: [{ name: "Тариф", price: 6000 }, { name: "Тариф", price: 0 }, { name: "Тариф", price: 60000 }] }, enrollment: null } };
  const value = () => ({ data: table === "courses" ? (m.loads++, course) : table === "organizations" ? { name: "QA Centre" } : table === "profiles" ? { full_name: "Current Profile", email: "profile@example.invalid" } : table === "enrollment_requests" ? m.pending ? { id: "old-request" } : null : table === "enrollments" ? null : [], error: null });
  const chain: any = { select: () => chain, eq: () => chain, order: () => chain, maybeSingle: async () => value(), then: (resolve: any) => Promise.resolve(value()).then(resolve),
    insert: async (data: unknown) => { m.insert(table, data); if (m.duplicate) m.pending = true; return m.insertResult ?? { error: m.duplicate ? { code: "23505" } : null }; } };
  return chain;
} } }));
beforeEach(() => { vi.clearAllMocks(); m.route = "11111111-1111-4111-8111-111111111111"; m.actor = "22222222-2222-4222-8222-222222222222"; m.coursePrice = 6000; m.pending = false; m.duplicate = false; m.insertResult = null; m.loads = 0; m.invoke.mockResolvedValue({ data: { success: true }, error: null }); });
afterEach(cleanup);
const send = async () => fireEvent.click(await screen.findByRole("button", { name: "Отправить заявку" }));
describe("selected public tariff stays a manual enrollment inquiry", () => {
  it("requires a choice before inserting any request", async () => {
    render(<CourseLanding />); await send(); expect(m.info).toHaveBeenCalledWith("Выберите тариф для заявки"); expect(m.insert).not.toHaveBeenCalled(); expect(m.invoke).not.toHaveBeenCalled();
  });
  it("stores the exact full-price snapshot and separate form contact without changing the auth identity", async () => {
    render(<CourseLanding />); fireEvent.click(await screen.findByRole("button", { name: "Тариф 3" })); await send();
    await screen.findByText(/Заявка принята:/);
    expect(m.insert).toHaveBeenCalledOnce(); const [table, row] = m.insert.mock.calls[0];
    expect(table).toBe("enrollment_requests"); expect(row.user_id).toBe("22222222-2222-4222-8222-222222222222"); expect(row.status).toBe("pending");
    expect(row.extra_fields).toEqual({ _sintagma_course_consent: { v: 1, accepted: true, url: "/personal-data" }, comment: "Вечером", _sintagma_course_pricing: { v: 1, tier_index: 2, name: "Тариф", price: 60000, currency: "RUB" }, _sintagma_course_contact: { v: 1, name: "QA Applicant", email: "contact@example.invalid", phone: "+70000000000" } });
    expect(m.invoke.mock.calls.map(call => call[0])).toEqual(["notify-enrollment-request"]);
  });
  it("keeps the free choice pending and never auto-enrolls or starts a payment", async () => {
    render(<CourseLanding />); fireEvent.click(await screen.findByRole("button", { name: "Тариф 2" })); await send(); await screen.findByText(/Заявка принята:/);
    const [table, row] = m.insert.mock.calls[0]; expect(table).toBe("enrollment_requests"); expect(row.status).toBe("pending"); expect(row.extra_fields._sintagma_course_pricing.price).toBe(0);
    expect(m.invoke.mock.calls.map(call => call[0])).toEqual(["notify-enrollment-request"]);
  });
  it("shows an existing request without deleting, updating or submitting it again", async () => {
    m.pending = true; render(<CourseLanding />); await screen.findByText("Заявка уже отправлена"); expect(screen.queryByRole("button", { name: "Отправить заявку" })).toBeNull(); expect(m.insert).not.toHaveBeenCalled(); expect(m.invoke).not.toHaveBeenCalled();
  });
  it("turns a concurrent duplicate into request status and does not resend notifications", async () => {
    m.duplicate = true; render(<CourseLanding />); fireEvent.click(await screen.findByRole("button", { name: "Тариф 1" })); await send(); await screen.findByText("Заявка уже отправлена"); expect(m.insert).toHaveBeenCalledOnce(); expect(m.invoke).not.toHaveBeenCalled(); expect(m.error).not.toHaveBeenCalled();
  });
  it("does not carry a selected plan across course routes", async () => {
    const view = render(<CourseLanding />); fireEvent.click(await screen.findByRole("button", { name: "Тариф 3" }));
    m.route = "44444444-4444-4444-8444-444444444444"; view.rerender(<CourseLanding />); await waitFor(() => expect(m.loads).toBeGreaterThan(1)); await send(); expect(m.insert).not.toHaveBeenCalled(); expect(m.info).toHaveBeenCalledWith("Выберите тариф для заявки");
  });
  it.each([
    { data: { success: true, request_saved: true, notification_warning: true }, error: null },
    { data: null, error: Error("Notification outcome unknown") },
  ])("retains the saved request and shows notification warning without creating another lead: %j", async result => {
    m.invoke.mockResolvedValue(result); render(<CourseLanding />); fireEvent.click(await screen.findByRole("button", { name: "Тариф 3" })); await send(); await screen.findByText(/Заявка принята:/);
    expect(m.insert).toHaveBeenCalledOnce(); expect(m.invoke).toHaveBeenCalledOnce(); expect(m.success).not.toHaveBeenCalled();
    expect(m.info).toHaveBeenCalledWith("Заявка сохранена. Доставка уведомления учебному центру требует проверки."); expect(screen.queryByRole("button", { name: "Отправить заявку" })).toBeNull();
  });
  it.each([6000, 0])("retains the already saved request when notification invoke throws in the base-price %i branch", async basePrice => {
    m.coursePrice = basePrice; m.invoke.mockRejectedValue(Error("Thrown notification transport")); render(<CourseLanding />);
    fireEvent.click(await screen.findByRole("button", { name: "Тариф 3" })); await send(); await screen.findByText(/Заявка принята:/);
    await waitFor(() => expect(m.info).toHaveBeenCalledWith("Заявка сохранена. Доставка уведомления учебному центру требует проверки."));
    expect(m.insert).toHaveBeenCalledOnce(); expect(m.invoke).toHaveBeenCalledOnce(); expect(m.error).not.toHaveBeenCalled(); expect(screen.queryByRole("button", { name: "Отправить заявку" })).toBeNull();
  });
  it.each(["route", "actor"] as const)("does not apply a delayed old notification outcome after %s changes", async change => {
    let resolve!: (value: unknown) => void;
    m.invoke.mockImplementation(() => new Promise(result => { resolve = result; }));
    const view = render(<CourseLanding />); fireEvent.click(await screen.findByRole("button", { name: "Тариф 3" })); await send();
    await screen.findByText(/Заявка принята:/); expect(m.insert).toHaveBeenCalledOnce();
    if (change === "route") m.route = "44444444-4444-4444-8444-444444444444";
    else m.actor = "55555555-5555-4555-8555-555555555555";
    view.rerender(<CourseLanding />); await screen.findByRole("button", { name: "Отправить заявку" });
    await act(async () => resolve({ data: { success: true, notification_warning: true }, error: null }));
    expect(screen.getByRole("button", { name: "Отправить заявку" })).toBeInTheDocument(); expect(screen.queryByText(/Заявка принята:/)).toBeNull();
    expect(m.info).not.toHaveBeenCalled(); expect(m.success).not.toHaveBeenCalled(); expect(m.error).not.toHaveBeenCalled(); expect(m.insert).toHaveBeenCalledOnce(); expect(m.invoke).toHaveBeenCalledOnce();
  });
  it("notifies the original committed request after a deferred insert and route change without touching the new route UI", async () => {
    let commit!: (value: { error: null }) => void;
    m.insertResult = new Promise(resolve => { commit = resolve; });
    const oldCourse = m.route;
    const view = render(<CourseLanding />); fireEvent.click(await screen.findByRole("button", { name: "Тариф 3" })); await send();
    await waitFor(() => expect(m.insert).toHaveBeenCalledOnce());
    m.route = "44444444-4444-4444-8444-444444444444"; view.rerender(<CourseLanding />); await screen.findByRole("button", { name: "Отправить заявку" });
    await act(async () => commit({ error: null })); await waitFor(() => expect(m.invoke).toHaveBeenCalledOnce());
    expect(m.invoke.mock.calls[0][1].body.course_id).toBe(oldCourse);
    expect(screen.getByRole("button", { name: "Отправить заявку" })).toBeInTheDocument(); expect(screen.queryByText(/Заявка принята:/)).toBeNull();
    expect(m.info).not.toHaveBeenCalled(); expect(m.success).not.toHaveBeenCalled(); expect(m.error).not.toHaveBeenCalled(); expect(m.insert).toHaveBeenCalledOnce();
  });
});
