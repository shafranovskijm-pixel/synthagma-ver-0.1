import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PropsWithChildren, ButtonHTMLAttributes, InputHTMLAttributes } from "react";
const calls = vi.hoisted(() => ({ management: vi.fn(), setup: vi.fn(), record: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "b0000000-0000-4000-8000-000000000001" }, userRole: "admin" }) }));
vi.mock("@/components/ui/button", () => ({ Button: ({ children, size: _size, variant: _variant, ...props }: PropsWithChildren<ButtonHTMLAttributes<HTMLButtonElement> & { size?: string; variant?: string }>) => <button {...props}>{children}</button> }));
vi.mock("@/components/ui/input", () => ({ Input: (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} /> }));
vi.mock("@/components/course-learning/ManagedRtnBankPassport", () => ({ ManagedRtnBankPassport: () => <div>Паспорт проверяется отдельными контрактными тестами</div> }));
vi.mock("@/api/rtn-course-bridge", () => ({ getManagedRtnCourseManagement: calls.management, getManagedRtnCourseSetup: calls.setup, recordManagedRtnSourceEvidence: calls.record, assignManagedRtnCourse: vi.fn(), configureManagedRtnCourse: vi.fn(), setManagedRtnCourseBinding: vi.fn(), setManagedRtnService: vi.fn(), setManagedRtnSourcePolicy: vi.fn() }));
import { ManagedRtnCourseManager } from "../ManagedRtnCourseManager";
import { bridgeIds, managementFixture, setupFixture } from "@/lib/__tests__/managedRtnCourseFixtures";
function setupData(minimum: string | null = null) {
  const data = setupFixture(); data.minimum_official_edition_on = minimum;
  data.source_originals = [{ id: bridgeIds.sourceRevision, sha256: "a".repeat(64), document_url: "https://www.gosnadzor.ru/upload/synthetic.pdf", captured_at: "2026-12-03T09:00:00Z", approved_on: null }];
  data.eligible_releases[0].dates = { ...data.eligible_releases[0].dates, official_approved_on: null, official_date_kind: "unknown_date", official_edition_on: null };
  return data;
}
async function mount(minimum: string | null = null, withResult = false) {
  const management = { ...managementFixture(), can_configure: true };
  if (withResult) management.attempts = [{
    attempt_id: bridgeIds.attempt, assignment_id: bridgeIds.assignment,
    release_id: bridgeIds.release, binding_revision_id: bridgeIds.binding,
    enrollment_id: bridgeIds.enrollment, learning_epoch: "1", status: "submitted",
    correct: 171, total: 171, score: 100, passed: true,
    started_at: "2026-12-04T06:00:00Z", submitted_at: "2026-12-04T06:10:00Z",
    current_writable: false, is_current_learning_context: true,
  }];
  calls.management.mockResolvedValue(management); calls.setup.mockResolvedValue(setupData(minimum));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}><ManagedRtnCourseManager courseId={bridgeIds.course} organizationId={bridgeIds.org} courseStudents={withResult ? [{ name: "Тестовый слушатель", enrollment_id: bridgeIds.enrollment }] : []} /></QueryClientProvider>);
  await screen.findByText("Настройки администратора"); fireEvent.click(screen.getByText("Настройки администратора"));
  await screen.findByLabelText("Сохранённый оригинал");
}
function fillEvidence() {
  fireEvent.change(screen.getByLabelText("Сохранённый оригинал"), { target: { value: bridgeIds.sourceRevision } });
  fireEvent.change(screen.getByLabelText("Первичный источник"), { target: { value: "https://www.gosnadzor.ru/upload/synthetic.pdf" } });
  fireEvent.change(screen.getByLabelText("Результат проверки актуальности"), { target: { value: "Synthetic original and currentness reviewed; no official date stated in the original." } });
}
beforeEach(() => { cleanup(); vi.clearAllMocks(); calls.record.mockResolvedValue(undefined); });
describe("source-evidence form for an unknown official date", () => {
  it("clears an earlier date and attestation, then submits null only after renewed attestation", async () => {
    await mount(); fillEvidence(); fireEvent.change(screen.getByLabelText("Дата официального банка"), { target: { value: "2024-09-01" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Оригинал, дата, область/ }));
    expect(screen.getByRole("button", { name: "Зафиксировать проверку" })).toBeEnabled();
    fireEvent.change(screen.getByLabelText("Значение даты"), { target: { value: "unknown_date" } });
    expect(screen.queryByLabelText("Дата официального банка")).toBeNull();
    const attestation = screen.getByRole("checkbox", { name: /дата редакции в подтверждённом первичном источнике не указана/ });
    expect(attestation).not.toBeChecked(); expect(screen.getByRole("button", { name: "Зафиксировать проверку" })).toBeDisabled();
    fireEvent.click(attestation); fireEvent.click(screen.getByRole("button", { name: "Зафиксировать проверку" }));
    await waitFor(() => expect(calls.record).toHaveBeenCalledWith(expect.objectContaining({ officialDate: null, dateKind: "unknown_date", sha256: "a".repeat(64), accepted: true })));
    fireEvent.change(screen.getByLabelText("Значение даты"), { target: { value: "edition_on" } });
    expect(screen.getByLabelText("Дата официального банка")).toHaveValue("");
  });
  it("requires the real original, review note and attestation on the unknown path", async () => {
    await mount(); fireEvent.change(screen.getByLabelText("Значение даты"), { target: { value: "unknown_date" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /дата редакции в подтверждённом первичном источнике не указана/ }));
    expect(screen.getByRole("button", { name: "Зафиксировать проверку" })).toBeDisabled(); expect(calls.record).not.toHaveBeenCalled();
    fillEvidence(); expect(screen.getByRole("checkbox", { name: /дата редакции в подтверждённом первичном источнике не указана/ })).not.toBeChecked();
  });
  it("explains the minimum-date restriction and renders a truthful undated release label", async () => {
    await mount("2026-01-01"); fireEvent.change(screen.getByLabelText("Значение даты"), { target: { value: "unknown_date" } });
    expect(screen.getByText(/Неизвестная дата не удовлетворяет установленному минимуму 2026-01-01/)).toBeVisible();
    expect(screen.getByRole("option", { name: /дата источником не указана/ })).toBeInTheDocument();
    expect(calls.record).not.toHaveBeenCalled();
  });
  it("does not show a successful save when the backend denies recording", async () => {
    calls.record.mockRejectedValue(new Error("Synthetic server denied this review")); await mount(); fillEvidence();
    fireEvent.change(screen.getByLabelText("Значение даты"), { target: { value: "unknown_date" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /дата редакции в подтверждённом первичном источнике не указана/ }));
    fireEvent.click(screen.getByRole("button", { name: "Зафиксировать проверку" }));
    expect(await screen.findByText("Synthetic server denied this review")).toBeVisible();
    expect(screen.queryByText("Состояние сохранено и повторно проверено.")).toBeNull();
  });
  it("preserves the named staff result while saving evidence with an unknown official date", async () => {
    await mount(null, true);
    const table = await screen.findByRole("table", { name: "Результаты теста по банку Ростехнадзора" });
    expect(table).toHaveTextContent("Тестовый слушатель");
    expect(table).toHaveTextContent("171 / 171");
    expect(table).toHaveTextContent("100%");
    expect(table).toHaveTextContent("Текущее прохождение");
    fillEvidence();
    fireEvent.change(screen.getByLabelText("Значение даты"), { target: { value: "unknown_date" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /дата редакции в подтверждённом первичном источнике не указана/ }));
    fireEvent.click(screen.getByRole("button", { name: "Зафиксировать проверку" }));
    await waitFor(() => expect(calls.record).toHaveBeenCalledWith(expect.objectContaining({ officialDate: null, dateKind: "unknown_date", sha256: "a".repeat(64), accepted: true })));
    await screen.findByText("Состояние сохранено и повторно проверено.");
    const retained = screen.getByRole("table", { name: "Результаты теста по банку Ростехнадзора" });
    expect(retained).toHaveTextContent("Тестовый слушатель");
    expect(retained).toHaveTextContent("171 / 171");
    expect(retained).toHaveTextContent("100%");
    expect(retained).toHaveTextContent("Текущее прохождение");
  });
});
