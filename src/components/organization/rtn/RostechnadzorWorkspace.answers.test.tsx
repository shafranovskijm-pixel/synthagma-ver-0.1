import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RostechnadzorWorkspace } from "./RostechnadzorWorkspace";
import type { RtnBank, RtnWorkspace } from "@/types/rostechnadzor";
import type { RtnAnswersRequest } from "@/types/rtn-answers";
import { officialQuestionsApprovalLabel, officialQuestionsEffectiveLabel } from "./RtnAnswersPanel";
const api = vi.hoisted(() => ({ getRtnWorkspace: vi.fn(), checkRtnSource: vi.fn(), assignRtnTraining: vi.fn(), saveRtnSettings: vi.fn() }));
const answers = vi.hoisted(() => ({ requestRtnAnswers: vi.fn(), getRtnAnswersRequest: vi.fn(), getRtnAnswersPage: vi.fn(), processRtnAnswersRequest: vi.fn() }));
vi.mock("@/api/rostechnadzor", () => ({ ...api, RtnApiError: class extends Error { constructor(readonly code: string, message: string) { super(message); } } }));
vi.mock("@/api/rtn-answers", () => answers);
vi.mock("./RtnEditorialPanel", () => ({ RtnEditorialPanel: () => null }));
vi.mock("./RtnUpdatesFeed", () => ({ RtnUpdatesFeed: () => null }));
vi.mock("./RtnPersonalPreferences", () => ({ RtnPersonalPreferences: () => null }));
vi.mock("./RtnNewsSourceCheck", () => ({ RtnNewsSourceCheck: () => null }));
const org = "cdd87239-1b04-47c9-8cd6-7ad57af4c54b", otherOrg = "81000000-0000-4000-8000-000000000009";
const bank: RtnBank = { id: "81000000-0000-4000-8000-000000000001", code: "Б.1.1", title: "Химические объекты", domain: "industrial-safety", source_id: "81000000-0000-4000-8000-000000000002", source_revision_id: "81000000-0000-4000-8000-000000000003", bank_revision_id: "81000000-0000-4000-8000-000000000004", source_url: "https://www.gosnadzor.ru/service/list/example/", approved_on: "2024-08-01", effective_from: null, question_count: 176, release_id: null, key_status: "unreviewed", normative_status: "review_required", available_for_training: false, can_manual_check: false, last_checked_at: null, last_success_at: null, check_status: null };
const second = { ...bank, id: "81000000-0000-4000-8000-000000000005", code: "Б.1.2", title: "Другой курс" };
function workspace(banks = [bank, second]): RtnWorkspace { return { access: { allowed: true, reason: "included", can_manage: true, can_assign: true, can_view_results: true, pilot: true }, banks, settings: { notify_updates: true, show_archived_releases: false }, checks: [], assignments: [], results: [], students: [], groups: [] }; }
function receipt(extra: Partial<RtnAnswersRequest> = {}): RtnAnswersRequest { return { status: "not_requested", request_id: null, bank_id: bank.id, bank_revision_id: bank.bank_revision_id!, source_revision_id: bank.source_revision_id, source_sha256: "3".repeat(64), source_generation: 1, total_questions: 176, prepared_questions: 0, held_questions: 0, processed_questions: 0, reused: false, release_id: null, training_bank_id: null, coverage: { prepared: 0, total: 176, kind: "none" }, error_code: null, ...extra }; }
const queued = receipt({ status: "queued", request_id: "81000000-0000-4000-8000-000000000006" });
const question = { id: "source-q1", number: 1, text: "Исходная формулировка вопроса", options: [{ id: "a", text: "Правильный учебный вариант" }, { id: "b", text: "Другой вариант" }], correct_option_ids: ["a"], evidence: [{ url: "https://publication.pravo.gov.ru/document/example", citation: "Пункт 1" }], explanation: "Пояснение по норме", review_status: "draft" };
function page(extra = {}) { return { status: "needs_review", total_questions: 176, prepared_questions: 1, total_rows: 1, offset: 0, next_offset: null, questions: [question], ...extra }; }
function mount(props: Partial<React.ComponentProps<typeof RostechnadzorWorkspace>> = {}) { const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }); return { ...render(<QueryClientProvider client={client}><RostechnadzorWorkspace organizationId={org} actorId="actor-one" {...props} /></QueryClientProvider>), client }; }
async function card() { return (await screen.findByRole("heading", { name: "Б.1.1. Химические объекты" })).closest("article")!; }
beforeEach(() => { vi.resetAllMocks(); Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" }); api.getRtnWorkspace.mockResolvedValue(workspace()); answers.getRtnAnswersRequest.mockResolvedValue(receipt()); answers.requestRtnAnswers.mockResolvedValue(queued); answers.processRtnAnswersRequest.mockResolvedValue(undefined); answers.getRtnAnswersPage.mockResolvedValue(page()); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("selected-course Get answers journey", () => {
  it("does not read jobs or answer keys for the catalogue; a click queues only its chosen bank", async () => {
    mount(); const article = await card(); expect(within(article).getByText("Учебная редакция ещё не готова")).toBeInTheDocument(); expect(within(article).queryByText("Ответы проходят предметную проверку")).not.toBeInTheDocument(); expect(answers.getRtnAnswersRequest).not.toHaveBeenCalled(); expect(answers.getRtnAnswersPage).not.toHaveBeenCalled();
    answers.getRtnAnswersRequest.mockResolvedValue(queued);
    fireEvent.click(within(article).getByRole("button", { name: "Получить ответы" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await waitFor(() => expect(answers.processRtnAnswersRequest).toHaveBeenCalledTimes(1));
    expect(answers.requestRtnAnswers).toHaveBeenCalledWith(org, bank.id);
    expect(answers.processRtnAnswersRequest).toHaveBeenCalledWith(org, bank.id, queued.request_id);
    expect(answers.getRtnAnswersRequest.mock.calls.every(c => c[1] === bank.id)).toBe(true);
    expect(screen.getByText("Запрос сохранён · ожидает обработки")).toBeInTheDocument(); expect(api.assignRtnTraining).not.toHaveBeenCalled();
  });
  it("reuses verified partial answers, opens the actual answer page and never dispatches a new job", async () => {
    const readyBank = { ...bank, release_id: "81000000-0000-4000-8000-000000000007", key_status: "released" as const, normative_status: "current" as const, available_for_training: true };
    api.getRtnWorkspace.mockResolvedValue(workspace([readyBank]));
    const ready = receipt({ status: "ready", reused: true, release_id: readyBank.release_id, training_bank_id: bank.id, prepared_questions: 170, processed_questions: 170, coverage: { prepared: 170, total: 176, kind: "partial" } });
    answers.requestRtnAnswers.mockResolvedValue(ready); answers.getRtnAnswersRequest.mockResolvedValue(ready); answers.getRtnAnswersPage.mockResolvedValue(page({ status: "ready", prepared_questions: 170, questions: [{ ...question, review_status: "verified_release" }] }));
    mount(); fireEvent.click(within(await card()).getByRole("button", { name: "Получить ответы" }));
    expect(await screen.findByText("Проверенный учебный ответ")).toBeInTheDocument();
    expect(screen.getByText("Проверенные ответы: 170 из 176.")).toBeInTheDocument(); expect(screen.getByText(/Остальные вопросы пока не входят/)).toBeInTheDocument();
    expect(screen.queryByText(/Без оценки: 6/)).not.toBeInTheDocument(); expect(answers.processRtnAnswersRequest).not.toHaveBeenCalled();
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Включить курс" })).toBeEnabled(); expect(api.assignRtnTraining).not.toHaveBeenCalled();
  });
  it("restores a durable queued request through details after reload without creating/dispatching one", async () => {
    answers.getRtnAnswersRequest.mockResolvedValue(queued);
    mount({ navigation: { view: "training", bankId: bank.id, eventId: null, invalidTarget: false } });
    expect(await screen.findByText("Запрос сохранён · ожидает обработки")).toBeInTheDocument();
    expect(answers.requestRtnAnswers).not.toHaveBeenCalled(); expect(answers.processRtnAnswersRequest).not.toHaveBeenCalled();
  });
  it("marks draft proposals and held records plainly and keeps assignment unavailable", async () => {
    const draft = receipt({ ...queued, status: "needs_review", prepared_questions: 1, held_questions: 1, processed_questions: 2, coverage: { prepared: 1, total: 176, kind: "partial" } });
    answers.getRtnAnswersRequest.mockResolvedValue(draft); answers.requestRtnAnswers.mockResolvedValue(draft);
    answers.getRtnAnswersPage.mockResolvedValue(page({ total_rows: 2, questions: [question, { ...question, id: "q-held", number: 2, options: [], correct_option_ids: [], review_status: "held" }] }));
    mount(); fireEvent.click(within(await card()).getByRole("button", { name: "Получить ответы" }));
    expect(await screen.findByText("Проект ответа · ожидает проверки")).toBeInTheDocument(); expect(screen.getByText("Без оценки · нужен дополнительный разбор")).toBeInTheDocument();
    expect(screen.getByText("Ответы подготовлены · ожидают проверки")).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Включить курс" })).toBeDisabled(); expect(api.assignRtnTraining).not.toHaveBeenCalled();
  });
  it("loads further pages only by an explicit staff click", async () => {
    const data = receipt({ ...queued, status: "needs_review", prepared_questions: 2, processed_questions: 2, coverage: { prepared: 2, total: 176, kind: "partial" } }); answers.getRtnAnswersRequest.mockResolvedValue(data);
    answers.getRtnAnswersPage.mockImplementation((_org, _bank, offset) => Promise.resolve(offset === 0 ? page({ total_rows: 2, next_offset: 1 }) : page({ offset: 1, total_rows: 2, questions: [{ ...question, id: "q2", number: 2 }] })));
    mount({ navigation: { view: "training", bankId: bank.id, eventId: null, invalidTarget: false } });
    const more = await screen.findByRole("button", { name: "Показать ещё 20" }); expect(answers.getRtnAnswersPage).toHaveBeenCalledTimes(1);
    fireEvent.click(more); await waitFor(() => expect(answers.getRtnAnswersPage).toHaveBeenCalledTimes(2));
    expect(answers.getRtnAnswersPage.mock.calls[1].slice(0, 3)).toEqual([org, bank.id, 1]);
  });
  it("retains a queued job after a dispatch failure and never calls POST automatically again", async () => {
    answers.getRtnAnswersRequest.mockResolvedValue(queued); answers.processRtnAnswersRequest.mockRejectedValue(new Error("temporary"));
    mount(); fireEvent.click(within(await card()).getByRole("button", { name: "Получить ответы" }));
    expect(await screen.findByText("Запрос сохранён. Автоматическая обработка продолжится; обновите состояние.")).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Обновить состояние" }));
    await waitFor(() => expect(answers.getRtnAnswersRequest.mock.calls.length).toBeGreaterThan(1)); expect(answers.processRtnAnswersRequest).toHaveBeenCalledTimes(1);
  });
  it("does not request paid work for staff without course management permission", async () => {
    const w = workspace(); w.access.can_manage = false; api.getRtnWorkspace.mockResolvedValue(w);
    mount(); expect(within(await card()).getByRole("button", { name: "Получить ответы" })).toBeDisabled();
    fireEvent.click(within(await card()).getByRole("button", { name: "Посмотреть состав" })); expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(answers.requestRtnAnswers).not.toHaveBeenCalled(); expect(api.assignRtnTraining).not.toHaveBeenCalled();
  });
  it("stops selected-job polling when hidden, closed, or after its bounded observation window", async () => {
    vi.useFakeTimers(); answers.getRtnAnswersRequest.mockResolvedValue(queued);
    mount({ navigation: { view: "training", bankId: bank.id, eventId: null, invalidTarget: false } });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(answers.getRtnAnswersRequest).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" }); fireEvent(document, new Event("visibilitychange"));
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); }); expect(answers.getRtnAnswersRequest).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" }); fireEvent(document, new Event("visibilitychange"));
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
    const count = answers.getRtnAnswersRequest.mock.calls.length; expect(count).toBeLessThanOrEqual(14);
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000); }); expect(answers.getRtnAnswersRequest).toHaveBeenCalledTimes(count);
    cleanup(); await act(async () => { await vi.advanceTimersByTimeAsync(20_000); }); expect(answers.getRtnAnswersRequest).toHaveBeenCalledTimes(count);
  });
  it("prevents double dispatch while the explicit request is being saved", async () => {
    let resolve!: (v: RtnAnswersRequest) => void; answers.requestRtnAnswers.mockImplementation(() => new Promise<RtnAnswersRequest>(done => { resolve = done; })); answers.getRtnAnswersRequest.mockResolvedValue(queued);
    mount(); const button = within(await card()).getByRole("button", { name: "Получить ответы" }); fireEvent.click(button); fireEvent.click(button);
    await waitFor(() => expect(answers.requestRtnAnswers).toHaveBeenCalledTimes(1)); expect(answers.processRtnAnswersRequest).not.toHaveBeenCalled(); expect(answers.getRtnAnswersRequest).not.toHaveBeenCalled();
    await act(async () => { resolve(queued); }); await waitFor(() => expect(answers.processRtnAnswersRequest).toHaveBeenCalledTimes(1));
  });
  it("clears a previous selected-bank job and its private answer rows after switching course", async () => {
    const draft = receipt({ ...queued, status: "needs_review", prepared_questions: 1, processed_questions: 1, coverage: { prepared: 1, total: 176, kind: "partial" } });
    answers.getRtnAnswersRequest.mockImplementation((_org, id) => Promise.resolve(id === bank.id ? draft : receipt({ bank_id: second.id })));
    mount(); fireEvent.click(within(await card()).getByRole("button", { name: "Посмотреть состав" })); expect(await screen.findByText(question.text, { exact: false })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" }); await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const article = screen.getByRole("heading", { name: "Б.1.2. Другой курс" }).closest("article")!; fireEvent.click(within(article).getByRole("button", { name: "Посмотреть состав" }));
    expect(await screen.findByText("Ответы для этого курса ещё не запрошены")).toBeInTheDocument(); expect(screen.queryByText(question.text, { exact: false })).not.toBeInTheDocument();
    expect(answers.getRtnAnswersRequest.mock.calls.at(-1)?.slice(0, 2)).toEqual([org, second.id]);
  });
  it("shows the official approval date separately from a recent upload/course publication", async () => {
    api.getRtnWorkspace.mockResolvedValue(workspace([{ ...bank, source_id: "b13b7a50-ed1b-41bd-aab7-a017e1869e6d", source_revision_id: "6cf84a8d-f38a-458a-9ac2-de6a15845dd3", approved_on: "2024-08-01", source_acquisition_method: "admin_upload", source_received_at: "2026-11-29T19:01:00Z", release_id: "81000000-0000-4000-8000-000000000007", published_at: "2026-11-30T00:00:00Z" }]));
    mount(); const article = await card(); expect(within(article).getByText("Вопросы утверждены 01.08.2024")).toBeInTheDocument();
    expect(within(article).getByText("Учебный выпуск").nextElementSibling).toHaveTextContent("30.11.2026");
    expect(within(article).getByRole("link", { name: "Официальный источник банка" })).toHaveAttribute("href", bank.source_url);
    fireEvent.click(within(article).getByRole("button", { name: "Посмотреть состав" })); const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Вопросы утверждены 01.08.2024")).toBeInTheDocument(); expect(answers.requestRtnAnswers).not.toHaveBeenCalled();
  });
  it("pins the September2026 official date only to the independently verified unchanged energy original", () => {
    expect(officialQuestionsEffectiveLabel("d7ff37b15a42d8d6a1b1a06542028871886d849c87d3be113871e247248a99db", "2026-09-01")).toBe("Официальный перечень применяется с 01.09.2026");
    expect(officialQuestionsEffectiveLabel("d7ff37b15a42d8d6a1b1a06542028871886d849c87d3be113871e247248a99db")).toBeNull();
    expect(officialQuestionsEffectiveLabel("d7ff37b15a42d8d6a1b1a06542028871886d849c87d3be113871e247248a99db", "2026-11-30")).toBeNull();
    expect(officialQuestionsEffectiveLabel("3958886072a2f6781c29e4a23cbd6c9bc4cb6d6aa5590912bf50ffb55635ef53")).toBeNull();
    expect(officialQuestionsEffectiveLabel(null)).toBeNull(); expect(officialQuestionsEffectiveLabel("1".repeat(64))).toBeNull();
    expect(officialQuestionsApprovalLabel("3958886072a2f6781c29e4a23cbd6c9bc4cb6d6aa5590912bf50ffb55635ef53", "2024-08-01")).toBe("Официальные вопросы утверждены: 01.08.2024");
    expect(officialQuestionsApprovalLabel("3958886072a2f6781c29e4a23cbd6c9bc4cb6d6aa5590912bf50ffb55635ef53", "2026-09-01")).toBeNull();
  });
  it("opens the existing personal notification settings without requesting work or subscribing to news", async () => {
    mount(); fireEvent.click(within(await card()).getByRole("button", { name: "Посмотреть состав" }));
    fireEvent.click(await screen.findByRole("button", { name: "Настроить уведомления о вопросах" }));
    expect(await screen.findByRole("tab", { name: "Источники", selected: true })).toBeInTheDocument(); expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(answers.requestRtnAnswers).not.toHaveBeenCalled(); expect(answers.processRtnAnswersRequest).not.toHaveBeenCalled(); expect(api.saveRtnSettings).not.toHaveBeenCalled();
  });
  it("opens actual assignment from Enable course only for a verified release, without pretending assignment is saved", async () => {
    const readyBank = { ...bank, release_id: "81000000-0000-4000-8000-000000000007", key_status: "released" as const, normative_status: "current" as const, available_for_training: true };
    api.getRtnWorkspace.mockResolvedValue(workspace([readyBank]));
    answers.getRtnAnswersRequest.mockResolvedValue(receipt({ status: "ready", reused: true, release_id: readyBank.release_id, training_bank_id: bank.id, prepared_questions: 176, processed_questions: 176, coverage: { prepared: 176, total: 176, kind: "full" } }));
    mount(); fireEvent.click(within(await card()).getByRole("button", { name: "Посмотреть состав" }));
    const dialog = await screen.findByRole("dialog"); fireEvent.click(within(dialog).getByRole("button", { name: "Включить курс" }));
    expect(await screen.findByRole("region", { name: "Назначение обучения" })).toBeInTheDocument(); expect(screen.getByLabelText("Программа")).toHaveValue(bank.id);
    expect(api.assignRtnTraining).not.toHaveBeenCalled(); expect(answers.requestRtnAnswers).not.toHaveBeenCalled(); expect(answers.processRtnAnswersRequest).not.toHaveBeenCalled();
  });
  it("refreshes the selected first answer page when a running job advances its durable cursor", async () => {
    vi.useFakeTimers();
    let current = receipt({ ...queued, status: "running", prepared_questions: 1, processed_questions: 1, coverage: { prepared: 1, total: 176, kind: "partial" } });
    answers.getRtnAnswersRequest.mockImplementation(() => Promise.resolve(current));
    answers.getRtnAnswersPage.mockImplementation(() => Promise.resolve(page({ status: "running", prepared_questions: current.prepared_questions, total_rows: current.prepared_questions, questions: current.prepared_questions === 1 ? [question] : [question, { ...question, id: "q2", number: 2, text: "Новый подготовленный вопрос" }] })));
    mount({ navigation: { view: "training", bankId: bank.id, eventId: null, invalidTarget: false } });
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(answers.getRtnAnswersPage).toHaveBeenCalledTimes(1);
    current = { ...current, prepared_questions: 2, processed_questions: 2, coverage: { prepared: 2, total: 176, kind: "partial" } };
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(screen.getByText(/Новый подготовленный вопрос/)).toBeInTheDocument(); expect(answers.getRtnAnswersPage).toHaveBeenCalledTimes(2);
    expect(answers.getRtnAnswersPage.mock.calls.every(c => c[1] === bank.id && c[2] === 0)).toBe(true); expect(answers.requestRtnAnswers).not.toHaveBeenCalled();
  });
  it("recovers a failed answer-page read with the same job context through explicit state refresh", async () => {
    answers.getRtnAnswersRequest.mockResolvedValue(receipt({ ...queued, status: "needs_review", prepared_questions: 1, processed_questions: 1, coverage: { prepared: 1, total: 176, kind: "partial" } }));
    answers.getRtnAnswersPage.mockRejectedValueOnce(new Error("temporary read failure")).mockResolvedValue(page());
    mount({ navigation: { view: "training", bankId: bank.id, eventId: null, invalidTarget: false } });
    expect(await screen.findByText("Не удалось загрузить ответы. Обновите состояние или откройте курс заново.")).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Обновить состояние" }));
    expect(await screen.findByText(question.text, { exact: false })).toBeInTheDocument(); expect(answers.getRtnAnswersPage).toHaveBeenCalledTimes(2);
    expect(answers.getRtnAnswersPage.mock.calls[1].slice(0, 3)).toEqual([org, bank.id, 0]); expect(answers.requestRtnAnswers).not.toHaveBeenCalled();
  });
});
