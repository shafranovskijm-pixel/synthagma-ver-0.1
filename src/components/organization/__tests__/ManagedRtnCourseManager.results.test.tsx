import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PropsWithChildren, ButtonHTMLAttributes, InputHTMLAttributes } from "react";
import type { ManagedAttemptSummary, ManagedRtnManagement } from "@/types/rtn-course-bridge";
const calls = vi.hoisted(() => ({ management: vi.fn(), setup: vi.fn(), role: "admin" as "admin" | "student" | null }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "b0000000-0000-4000-8000-000000000001" }, userRole: calls.role }) }));
vi.mock("@/components/ui/button", () => ({ Button: ({ children, size: _size, variant: _variant, ...props }: PropsWithChildren<ButtonHTMLAttributes<HTMLButtonElement> & { size?: string; variant?: string }>) => <button {...props}>{children}</button> }));
vi.mock("@/components/ui/input", () => ({ Input: (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} /> }));
vi.mock("@/components/course-learning/ManagedRtnBankPassport", () => ({ ManagedRtnBankPassport: () => <div>Паспорт</div> }));
vi.mock("@/api/rtn-course-bridge", () => ({ getManagedRtnCourseManagement: calls.management, getManagedRtnCourseSetup: calls.setup, recordManagedRtnSourceEvidence: vi.fn(), assignManagedRtnCourse: vi.fn(), configureManagedRtnCourse: vi.fn(), setManagedRtnCourseBinding: vi.fn(), setManagedRtnService: vi.fn(), setManagedRtnSourcePolicy: vi.fn() }));
import { ManagedRtnCourseManager } from "../ManagedRtnCourseManager";
import { bridgeIds as id, managementFixture } from "@/lib/__tests__/managedRtnCourseFixtures";
const secondEnrollment = "10000000-0000-4000-8000-000000000002";
const secondAttempt = "a0000000-0000-4000-8000-000000000002";
const clients: QueryClient[] = [];
function summary(patch: Partial<ManagedAttemptSummary> = {}): ManagedAttemptSummary {
  return { attempt_id: id.attempt, assignment_id: id.assignment, release_id: id.release, binding_revision_id: id.binding, enrollment_id: id.enrollment, learning_epoch: "1", status: "submitted", correct: 171, total: 171, score: 100, passed: true, started_at: "2026-12-04T06:00:00Z", submitted_at: "2026-12-04T06:10:00Z", current_writable: false, is_current_learning_context: true, ...patch };
}
function mount(data: ManagedRtnManagement, courseStudents: { name: string; enrollment_id: string | null }[], seedCache = false) {
  calls.management.mockResolvedValue(data);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } }); clients.push(client);
  if (seedCache) client.setQueryData(["managed-rtn-management", JSON.stringify([id.actor, calls.role, id.org, id.course])], data);
  return render(<QueryClientProvider client={client}><ManagedRtnCourseManager courseId={id.course} organizationId={id.org} courseStudents={courseStudents} /></QueryClientProvider>);
}
beforeEach(() => { vi.clearAllMocks(); calls.role = "admin"; });
afterEach(() => { cleanup(); clients.splice(0).forEach(client => client.clear()); });
describe("course staff can read actual managed test results", () => {
  it("maps two enrollments to their actual results without exposing internal identifiers or keys", async () => {
    const data = managementFixture();
    data.enrollments.push({ ...data.enrollments[0], enrollment_id: secondEnrollment });
    data.attempts = [Object.assign(summary(), { answers: { secret_question: ["SECRET_ANSWER_KEY"] }, correct_option_ids: ["SECRET_ANSWER_KEY"], private_proof: "PRIVATE_PROOF_SENTINEL" }), summary({ attempt_id: secondAttempt, enrollment_id: secondEnrollment, correct: 169, score: 98.83, passed: false })];
    const { container } = mount(data, [{ name: "Иван", enrollment_id: secondEnrollment }, { name: "Анна", enrollment_id: id.enrollment }]);
    const table = await screen.findByRole("table", { name: "Результаты теста по банку Ростехнадзора" });
    const anna = within(table).getByText("Анна").closest("tr")!;
    const ivan = within(table).getByText("Иван").closest("tr")!;
    expect(anna).toHaveTextContent("171 / 171"); expect(anna).toHaveTextContent("100%"); expect(within(anna).getByText("Пройден")).toBeVisible();
    expect(ivan).toHaveTextContent("169 / 171"); expect(ivan).toHaveTextContent("98.83%"); expect(within(ivan).getByText("Не пройден")).toBeVisible();
    expect(anna.querySelector("time")).toHaveAttribute("datetime", "2026-12-04T06:10:00Z");
    for (const hidden of [...Object.values(id), secondEnrollment, secondAttempt, "SECRET_ANSWER_KEY", "PRIVATE_PROOF_SENTINEL", "correct_option_ids"]) expect(container.textContent).not.toContain(hidden);
    expect(calls.setup).not.toHaveBeenCalled();
  });
  it("labels a reset epoch as previous and an unfinished current attempt without a fabricated result", async () => {
    const data = managementFixture(); data.enrollments[0].learning_epoch = "2";
    data.attempts = [summary({ learning_epoch: "1", is_current_learning_context: true }), summary({ attempt_id: secondAttempt, learning_epoch: "2", status: "active", correct: null, score: null, passed: null, submitted_at: null, current_writable: true })];
    mount(data, [{ name: "Анна", enrollment_id: id.enrollment }]);
    const table = await screen.findByRole("table", { name: "Результаты теста по банку Ростехнадзора" });
    const oldRow = within(table).getByText("Пройден").closest("tr")!;
    const activeRow = within(table).getByText("В работе").closest("tr")!;
    expect(within(oldRow).getByText("Предыдущее прохождение")).toBeVisible();
    expect(within(activeRow).getByText("Текущее прохождение")).toBeVisible();
    expect(activeRow).toHaveTextContent("Ещё не отправлен"); expect(activeRow).toHaveTextContent("— / 171");
    expect(activeRow.querySelector("time")).toBeNull(); expect(activeRow).not.toHaveTextContent("100%");
  });
  it("uses an honest missing-name label for historical enrollments without displaying their UUID", async () => {
    const data = managementFixture(); data.enrollments = []; data.attempts = [summary()];
    mount(data, []); const table = await screen.findByRole("table", { name: "Результаты теста по банку Ростехнадзора" });
    expect(within(table).getByText("Имя слушателя пока не загружено")).toBeVisible();
    expect(within(table).getByText("Предыдущее прохождение")).toBeVisible(); expect(table.textContent).not.toContain(id.enrollment);
  });
  it.each(["student", null] as const)("does not accept cached staff results for actor role %s", async role => {
    calls.role = role; const data = managementFixture(); data.attempts = [summary()];
    const { container } = mount(data, [{ name: "PRIVATE_STAFF_NAME", enrollment_id: id.enrollment }], true);
    expect(screen.queryByRole("table")).toBeNull(); expect(container.textContent).not.toContain("PRIVATE_STAFF_NAME"); expect(container.textContent).not.toContain("171"); expect(calls.management).not.toHaveBeenCalled(); expect(calls.setup).not.toHaveBeenCalled();
  });
});
