import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudentRtnCourses } from "./StudentRtnCourses";
import type { RtnAttempt, RtnStudentAssignment } from "@/types/rostechnadzor";

const api = vi.hoisted(() => ({ getRtnStudentWorkspace: vi.fn(), getRtnAssignment: vi.fn(), startRtnAttempt: vi.fn(), getRtnAttempt: vi.fn(), submitRtnAttempt: vi.fn(), hydrateRtnAttempt: vi.fn(), getRtnAttemptDraft: vi.fn(), saveRtnAttemptDraft: vi.fn(), recordRtnMaterialOpen: vi.fn() }));
vi.mock("@/api/rostechnadzor", () => ({ ...api, RtnApiError: class extends Error {} }));
const canonical = "Какое требование к эксплуатации сооруж-ений указано неверно?";
const display = "Какое требование к эксплуатации сооружений указано неверно?";
const assignment: RtnStudentAssignment = {
  id: "assignment-a", assignment_id: "assignment-a", organization_id: "org-a", bank_id: "bank-a", code: "А.1",
  title: "Учебный модуль", status: "assigned", assigned_at: "2026-11-28T09:00:00Z", access_allowed: true,
  last_attempt_id: null, last_score: null, last_passed: null, can_start: true, normative_status: "current", normative_cutoff_at: null,
};
const material = { id: "lesson-a", title: "Материал", body: "Учебный материал.", source_refs: [{ url: "http://actual.pravo.gov.ru/", citation: "Проверенное нормативное основание" }] };
const attempt: RtnAttempt = {
  attempt_id: "attempt-a", assignment_id: "assignment-a", release_id: "release-pinned", status: "active", started_at: "2026-11-28T09:00:00Z", materials: [material],
  questions: [{ id: "source-q211", number: 211, text: canonical, options_origin: "authorial_training", expected_correct_count: 1, options: [{ id: "a", text: "Первый вариант" }, { id: "b", text: "Второй вариант" }] }],
};
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<StudentRtnCourses userId="learner-a" organizationId="org-a" />, { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
}
async function openQuestions() {
  fireEvent.click(await screen.findByRole("button", { name: "Открыть обучение" }));
  await screen.findByRole("region", { name: "Учебные материалы" });
  fireEvent.click(screen.getByRole("button", { name: "Перейти к учебным вопросам" }));
}
beforeEach(() => {
  vi.resetAllMocks();
  api.getRtnStudentWorkspace.mockResolvedValue({ access: { allowed: true }, assignments: [assignment] });
  api.getRtnAssignment.mockResolvedValue({ assignment, release: { id: "release-pinned", effective_from: "2026-11-28", question_count: 1 }, source: { page_url: "https://www.gosnadzor.ru/", document_url: "https://www.gosnadzor.ru/questions.pdf", approved_on: null }, materials: [material] });
  api.startRtnAttempt.mockResolvedValue(attempt);
  api.hydrateRtnAttempt.mockImplementation(async loaded => loaded);
  api.getRtnAttemptDraft.mockResolvedValue({ attempt_id: "attempt-a", status: "active", revision: 0, answers: {}, saved_at: null });
  api.saveRtnAttemptDraft.mockImplementation(async (id, answers, revision) => ({ attempt_id: id, status: "active", revision: revision + 1, answers, saved_at: "2026-11-28T09:01:00Z" }));
  api.recordRtnMaterialOpen.mockResolvedValue(undefined);
});
afterEach(cleanup);

describe("source-preserving learner display and visible training context", () => {
  it("uses the separately reviewed text for a new attempt while keeping the canonical source unchanged", async () => {
    const corrected: RtnAttempt = { ...attempt, questions: [{ ...attempt.questions[0], reviewed_display_text: display }] };
    const before = structuredClone(corrected);
    api.startRtnAttempt.mockResolvedValue(corrected);
    mount(); await openQuestions();
    expect(await screen.findByText(`211. ${display}`)).toBeInTheDocument();
    expect(screen.queryByText(`211. ${canonical}`)).not.toBeInTheDocument();
    expect(screen.getByText(/Варианты ответов разработаны СИНТАГМОЙ/)).toBeInTheDocument();
    expect(corrected).toEqual(before);
    expect(api.startRtnAttempt).toHaveBeenCalledTimes(1);
  });

  it("puts the separate subject context before the stem while retaining legend as the first fieldset child", async () => {
    const context = "Проведение экспертизы промышленной безопасности";
    api.startRtnAttempt.mockResolvedValue({ ...attempt, questions: [{ ...attempt.questions[0], number: 166, training_context: context }] });
    mount(); await openQuestions();
    const clarification = await screen.findByText(`Учебное уточнение: ${context}`);
    const legend = clarification.closest("legend");
    const fieldset = clarification.closest("fieldset");
    expect(legend).not.toBeNull();
    expect(fieldset?.firstElementChild).toBe(legend);
    expect(legend?.textContent?.indexOf("Учебное уточнение:")).toBeLessThan(legend?.textContent?.indexOf("166.") ?? -1);
    expect(screen.getAllByText(`Учебное уточнение: ${context}`)).toHaveLength(1);
    expect(legend).toHaveTextContent(canonical);
    expect(screen.getByLabelText("Первый вариант")).toBeInTheDocument();
  });

  it.each([320, 390])("keeps a long context visible with wrapping safeguards at %ipx", async viewport => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: viewport });
    try {
      const context = "ДлинныйУчебныйКонтекст".repeat(35);
      api.startRtnAttempt.mockResolvedValue({ ...attempt, questions: [{ ...attempt.questions[0], training_context: context }] });
      mount(); await openQuestions();
      const clarification = await screen.findByText(`Учебное уточнение: ${context}`);
      expect(clarification).toHaveClass("block", "max-w-full", "break-words", "[overflow-wrap:anywhere]");
      expect(clarification.className).not.toMatch(/truncate|line-clamp|whitespace-nowrap/);
      expect(clarification.closest("fieldset")).toHaveClass("min-w-0");
      expect(clarification.closest("legend")).toHaveClass("max-w-full", "break-words");
      expect(clarification).toHaveTextContent(context);
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: originalWidth });
    }
  });

  it("submits the original question and option IDs when both annotations are visible", async () => {
    const annotated: RtnAttempt = { ...attempt, questions: [{ ...attempt.questions[0], reviewed_display_text: display, training_context: "Проведение экспертизы промышленной безопасности" }] };
    api.startRtnAttempt.mockResolvedValue(annotated);
    const completed = { ...annotated, status: "submitted", score: 100, correct: 1, total: 1, passed: true, submitted_at: "2026-11-28T09:02:00Z", answers: { "source-q211": ["a"] } };
    api.submitRtnAttempt.mockResolvedValue(completed);
    api.getRtnAttempt.mockResolvedValue(completed);
    mount(); await openQuestions();
    await screen.findByText(`211. ${display}`);
    fireEvent.click(screen.getByLabelText("Первый вариант"));
    const submit = screen.getByRole("button", { name: "Завершить и отправить результат" });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    await screen.findByText("100% · 1 из 1");
    expect(api.submitRtnAttempt).toHaveBeenCalledWith("attempt-a", { "source-q211": ["a"] });
    expect(annotated.questions[0].text).toBe(canonical);
  });

  it("renders the original text of an old submitted snapshot and never starts a new attempt", async () => {
    api.getRtnStudentWorkspace.mockResolvedValue({ access: { allowed: true }, assignments: [{ ...assignment, status: "completed", last_attempt_id: "attempt-old", last_score: 100, last_passed: true }] });
    api.getRtnAttempt.mockResolvedValue({ ...attempt, attempt_id: "attempt-old", status: "submitted", score: 100, correct: 1, total: 1, passed: true, submitted_at: "2026-11-22T15:08:17Z", answers: { "source-q211": ["a"] } });
    mount(); fireEvent.click(await screen.findByRole("button", { name: "Результат" }));
    await screen.findByText("100% · 1 из 1");
    fireEvent.click(screen.getByRole("button", { name: "Посмотреть свои ответы" }));
    expect(await screen.findByText(`211. ${canonical}`)).toBeInTheDocument();
    expect(screen.queryByText(`211. ${display}`)).not.toBeInTheDocument();
    expect(screen.queryByText(/Учебное уточнение:/)).not.toBeInTheDocument();
    expect(api.startRtnAttempt).not.toHaveBeenCalled();
  });
});

describe("standalone energy practice", () => {
  const energy: RtnStudentAssignment = {
    ...assignment, code: "ENERGY-I-AUTHORIAL-CORE", status: "in_progress", last_attempt_id: attempt.attempt_id,
    editorial_status: "due", editorial_review_before: "2026-12-06",
  };
  it("focuses a partially answered question on resume without writing answers or starting an attempt", async () => {
    const one = attempt.questions[0];
    const two = { ...one, id: "partial", number: 65, text: "Выберите два варианта", expected_correct_count: 2 };
    const three = { ...one, id: "last", number: 72, text: "Вопрос с пропущенным ответом" };
    const resumed: RtnAttempt = { ...attempt, code: energy.code, materials: [], questions: [one, two, three],
      answers: { [one.id]: ["a"], partial: ["b"] }, draft_revision: 3 };
    api.getRtnStudentWorkspace.mockResolvedValue({ access: { allowed: true }, assignments: [energy] });
    api.getRtnAttempt.mockResolvedValue(resumed);
    mount();
    expect(await screen.findByText("Можно тренироваться по сохранённой редакции.")).toBeVisible();
    fireEvent.click(await screen.findByRole("button", { name: "Продолжить" }));
    const jumps = await screen.findAllByRole("button", { name: "К вопросу № 65 без полного ответа" });
    expect(jumps).toHaveLength(2);
    const group = screen.getByRole("group", { name: /65\. Выберите два варианта/ });
    for (const jump of jumps) {
      fireEvent.click(jump);
      expect(group).toHaveFocus();
    }
    expect(api.saveRtnAttemptDraft).not.toHaveBeenCalled();
    expect(api.startRtnAttempt).not.toHaveBeenCalled();
    expect(api.submitRtnAttempt).not.toHaveBeenCalled();
    fireEvent.click(group.querySelector('[role="checkbox"]')!);
    expect(screen.getAllByText("К вопросу № 72 без полного ответа")).toHaveLength(2);
    expect(screen.queryByText("К вопросу № 65 без полного ответа")).not.toBeInTheDocument();
  });

  it("does not claim permission when the server declines another start", async () => {
    api.getRtnStudentWorkspace.mockResolvedValue({ access: { allowed: true }, assignments: [
      { ...energy, status: "completed", can_start: false },
    ] });
    mount();
    expect(await screen.findByRole("button", {name: "Пройти ещё раз"})).toBeDisabled();
    expect(screen.queryByText("Можно тренироваться по сохранённой редакции.")).toBeNull();
    expect(screen.queryByText(/без полного ответа/)).toBeNull();
  });
});
