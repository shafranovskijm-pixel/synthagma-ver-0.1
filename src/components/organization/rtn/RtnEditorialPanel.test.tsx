import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RtnEditorialPanel } from "./RtnEditorialPanel";
import type { EditorialWorkspace } from "@/api/rtn-editorial";

const auth = vi.hoisted(() => ({ current: { user: { id: "admin-a" } as { id: string } | null, userRole: "admin" as string | null, authError: null as string | null } }));
const api = vi.hoisted(() => ({ getRtnEditorial: vi.fn(), publishRtnModule: vi.fn(), reviewRtnModule: vi.fn(), rtnEditorialWorker: vi.fn(), openRtnPaidRollout: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth.current }));
vi.mock("@/api/rtn-editorial", () => api);
vi.mock("./RtnOfficialFileUpload", () => ({ RtnOfficialFileUpload: () => null }));
vi.mock("./RtnPrivateSourcePreparation", () => ({ RtnPrivateSourcePreparation: () => null }));

const data: EditorialWorkspace = {
  sources: [{ id: "source-a", code: "A.1", title: "Официальный перечень А.1" }],
  banks: [
    { id: "parent-bank", source_id: "source-a", code: "A.1", title: "Исходный банк А.1", parent_bank_id: null },
    { id: "child-bank", source_id: "source-a", code: "A.1-116", title: "Дочерний учебный модуль", parent_bank_id: "parent-bank" },
  ],
  source_revisions: [{ id: "source-revision", source_id: "source-a", sha256: "a".repeat(64), captured_at: "2026-11-14T09:00:00Z", normalization_required: true }],
  bank_revisions: [
    { id: "parent-revision", bank_id: "parent-bank", source_revision_id: "source-revision", question_count: 211, created_at: "2026-11-14T09:00:00Z" },
    { id: "child-revision", bank_id: "child-bank", source_revision_id: "source-revision", question_count: 10, created_at: "2026-11-14T09:00:00Z" },
  ],
  key_sets: [{ id: "key-a", bank_id: "child-bank", bank_revision_id: "child-revision", question_count: 10, material_count: 3, reviewed_at: "2026-11-14T10:00:00Z", normative_status: "current", normative_cutoff_at: "2026-11-21T00:00:00+03:00", editorial_review_before: "2026-11-21" }],
  releases: [],
};

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30000, retry: false }, mutations: { retry: false } } });
  return { ...render(<RtnEditorialPanel organizationId="org-a" />, { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> }), client };
}
function openPanel() { fireEvent.click(screen.getByRole("button", { name: /Редакции и предметная проверка/ })); }
beforeEach(() => {
  vi.resetAllMocks();
  auth.current = { user: { id: "admin-a" }, userRole: "admin", authError: null };
  api.getRtnEditorial.mockResolvedValue(data);
});
afterEach(cleanup);

describe("question-first editorial policy", () => {
  const capability = { source_tracked_v2: true as const, version: "source-tracked-v2" as const, legal_assessment: "applicable_norms_and_end_dates_reviewed" as const };
  const assessment = "Проверены применимые нормы, их редакции и объявленные предельные даты.";
  const packageText = JSON.stringify({ questions: [{ id: "synthetic-question" }], review_note: "Предметная проверка технического пакета", module: { title: "Технический модуль", review_before: "2026-11-27" } });
  it("uses the confirmed new policy for a fresh review with a substantive assessment and no extra consent checkbox", async () => {
    api.getRtnEditorial.mockResolvedValue({ ...data, review_policy_capabilities: capability });
    api.reviewRtnModule.mockResolvedValue({ key_set_id: "new-v2-key" });
    mount(); openPanel(); await screen.findByRole("textbox", { name: "Проверенный пакет JSON" });
    fireEvent.change(screen.getByLabelText("Этап"), { target: { value: "review" } });
    fireEvent.change(screen.getByLabelText("Исходная редакция"), { target: { value: "parent-revision" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Проверенный пакет JSON" }), { target: { value: packageText } });
    expect(screen.getByText(/Плановая сверка не прерывает обучение/)).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    const confirm = screen.getByRole("button", { name: "Подтвердить предметную проверку" });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Заключение о применимых нормах и сроках"), { target: { value: assessment } });
    fireEvent.click(confirm);
    await waitFor(() => expect(api.reviewRtnModule).toHaveBeenCalledWith("parent-bank", "parent-revision", JSON.parse(packageText), {
      version: capability.version, legal_assessment: capability.legal_assessment, legal_review_note: assessment,
    }));
  });
  it("does not reuse a legal assessment after the source or reviewed package changes", async () => {
    api.getRtnEditorial.mockResolvedValue({ ...data, review_policy_capabilities: capability });
    mount(); openPanel(); await screen.findByRole("textbox", { name: "Проверенный пакет JSON" });
    fireEvent.change(screen.getByLabelText("Этап"), { target: { value: "review" } });
    fireEvent.change(screen.getByLabelText("Исходная редакция"), { target: { value: "parent-revision" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Проверенный пакет JSON" }), { target: { value: packageText } });
    const note = screen.getByLabelText("Заключение о применимых нормах и сроках");
    fireEvent.change(note, { target: { value: assessment } });
    fireEvent.change(screen.getByRole("textbox", { name: "Проверенный пакет JSON" }), { target: { value: `${packageText} ` } });
    expect(note).toHaveValue("");
    fireEvent.change(note, { target: { value: assessment } });
    fireEvent.change(screen.getByLabelText("Исходная редакция"), { target: { value: "" } });
    expect(note).toHaveValue(""); expect(api.reviewRtnModule).not.toHaveBeenCalled();
  });
  it("shows an overdue routine review as a reminder rather than disabling an otherwise admitted new-policy release", async () => {
    api.getRtnEditorial.mockResolvedValue({ ...data, review_policy_capabilities: capability, key_sets: [{ ...data.key_sets[0], approval_policy: "source-tracked-v2", editorial_status: "due", normative_status: "current", legal_cutoff_at: null, legal_validity: "no_declared_cutoff_reviewed" }] });
    api.publishRtnModule.mockResolvedValue({ release_id: "new-release" });
    mount(); openPanel(); await screen.findByRole("textbox", { name: "Проверенный пакет JSON" });
    expect(screen.getByRole("option", { name: /плановая сверка.*срок наступил, выпуск доступен/ })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Проверенный набор"), { target: { value: "key-a" } });
    fireEvent.change(screen.getByLabelText("Применять с"), { target: { value: "2026-11-22" } });
    fireEvent.change(screen.getByLabelText("Основание выпуска"), { target: { value: "Проверенный выпуск с учётом нормативных оснований" } });
    fireEvent.click(screen.getByRole("button", { name: "Выпустить проверенную учебную редакцию" }));
    await waitFor(() => expect(api.publishRtnModule).toHaveBeenCalledTimes(1));
  });
});

describe("actual-admin RTN editorial controls", () => {
  it("does not enable general rollout until server integration gates and both live receipts are present", async () => {
    api.getRtnEditorial.mockResolvedValue({ ...data, rollout: { stage: "pilot", revision: 2, quota_integration_ready: true, privacy_integration_ready: false } });
    mount(); openPanel();
    const enable = await screen.findByRole("button", { name: "Включить для организаций с действующим доступом" });
    fireEvent.change(screen.getByLabelText("Подтверждение проверки QA"), { target: { value: "outputs/actual-qa-receipt.json" } });
    fireEvent.change(screen.getByLabelText("Подтверждение проверки Техносервиса"), { target: { value: "outputs/actual-tech-receipt.json" } });
    fireEvent.change(screen.getByLabelText("Основание включения"), { target: { value: "Подтверждённая живая приёмка" } });
    expect(enable).toBeDisabled();
    expect(api.openRtnPaidRollout).not.toHaveBeenCalled();
  });

  it("retries an uncertain rollout with the exact original CAS request and receipts", async () => {
    const ready = { ...data, rollout: { stage: "pilot" as const, revision: 7, quota_integration_ready: true, privacy_integration_ready: true } };
    api.getRtnEditorial.mockResolvedValue(ready);
    api.openRtnPaidRollout.mockRejectedValueOnce(new Error("Ответ потерян после сохранения")).mockResolvedValueOnce({ stage: "paid", revision: 8 });
    mount(); openPanel();
    const enable = await screen.findByRole("button", { name: "Включить для организаций с действующим доступом" });
    expect(enable).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Подтверждение проверки QA"), { target: { value: "outputs/actual-qa-receipt.json" } });
    fireEvent.change(screen.getByLabelText("Подтверждение проверки Техносервиса"), { target: { value: "outputs/actual-tech-receipt.json" } });
    fireEvent.change(screen.getByLabelText("Основание включения"), { target: { value: "Подтверждённая живая приёмка" } });
    fireEvent.click(enable);
    expect(await screen.findByRole("alert")).toHaveTextContent("Ответ потерян после сохранения");
    expect(screen.getByLabelText("Подтверждение проверки QA")).toBeDisabled();
    fireEvent.click(enable);
    await waitFor(() => expect(api.openRtnPaidRollout).toHaveBeenCalledTimes(2));
    expect(api.openRtnPaidRollout.mock.calls[1]).toEqual(api.openRtnPaidRollout.mock.calls[0]);
    expect(api.openRtnPaidRollout.mock.calls[0][0]).toMatchObject({ expectedRevision: 7, evidence: { qa_acceptance_receipt: "outputs/actual-qa-receipt.json", technoservice_acceptance_receipt: "outputs/actual-tech-receipt.json" } });
  });

  it("makes no editorial request and exposes no control to an organization actor", () => {
    auth.current = { user: { id: "org-owner" }, userRole: "organization", authError: null };
    const mounted = mount();
    expect(mounted.container).toBeEmptyDOMElement();
    expect(api.getRtnEditorial).not.toHaveBeenCalled();
    expect(api.rtnEditorialWorker).not.toHaveBeenCalled();
  });

  it("waits for an actual administrator to explicitly open the editor before reading metadata", async () => {
    mount();
    expect(api.getRtnEditorial).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox", { name: "Проверенный пакет JSON" })).not.toBeInTheDocument();
    openPanel();
    expect(await screen.findByRole("textbox", { name: "Проверенный пакет JSON" })).toBeInTheDocument();
    expect(api.getRtnEditorial).toHaveBeenCalledTimes(1);
  });

  it("resets the JSON, source selection, date and release note when the same actor switches organization", async () => {
    const mounted = mount(); openPanel();
    const json = await screen.findByRole("textbox", { name: "Проверенный пакет JSON" });
    fireEvent.change(json, { target: { value: '{"do_not_reuse":"org-a"}' } });
    fireEvent.change(screen.getByLabelText("Исходная редакция"), { target: { value: "source-revision" } });
    fireEvent.change(screen.getByLabelText("Применять с"), { target: { value: "2026-11-16" } });
    fireEvent.change(screen.getByLabelText("Основание выпуска"), { target: { value: "Только для прежнего контекста" } });
    mounted.rerender(<RtnEditorialPanel organizationId="org-b" />);
    expect(screen.getByRole("button", { name: /Редакции и предметная проверка/ })).toHaveAttribute("aria-expanded", "false");
    openPanel();
    expect(await screen.findByRole("textbox", { name: "Проверенный пакет JSON" })).toHaveValue("");
    expect(screen.getByLabelText("Исходная редакция")).toHaveValue("");
    expect(screen.getByLabelText("Применять с")).toHaveValue("");
    expect(screen.getByLabelText("Основание выпуска")).toHaveValue("");
    expect(api.reviewRtnModule).not.toHaveBeenCalled();
  });

  it("does not expose a previous administrator's cached metadata after an actor change", async () => {
    let finish: (value: EditorialWorkspace) => void = () => {};
    const mounted = mount(); openPanel();
    await screen.findByRole("option", { name: /Официальный перечень А.1/ });
    api.getRtnEditorial.mockReturnValue(new Promise<EditorialWorkspace>(resolve => { finish = resolve; }));
    auth.current = { user: { id: "admin-b" }, userRole: "admin", authError: null };
    mounted.rerender(<RtnEditorialPanel organizationId="org-a" />);
    openPanel();
    expect(screen.queryByRole("option", { name: /Официальный перечень А.1/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Проверенный пакет JSON" })).not.toBeInTheDocument();
    finish({ ...data, sources: [{ id: "source-a", code: "A.1", title: "Новая серверная выборка" }] });
    expect(await screen.findByRole("option", { name: /Новая серверная выборка/ })).toBeInTheDocument();
    expect(api.getRtnEditorial).toHaveBeenCalledTimes(2);
  });

  it("keeps source bootstrap available after a partial first registration", async () => {
    api.rtnEditorialWorker.mockResolvedValue({ status: "queued" });
    mount(); openPanel();
    const bootstrap = await screen.findByRole("button", { name: "Проверить подключение источников" });
    expect(bootstrap).toBeEnabled();
    fireEvent.click(bootstrap);
    await waitFor(() => expect(api.rtnEditorialWorker).toHaveBeenCalledWith({ operation: "bootstrap" }));
    expect(await screen.findByText(/Официальные источники зарегистрированы/)).toBeInTheDocument();
  });

  it("allows review from original parent revisions and excludes previously derived child modules", async () => {
    mount(); openPanel();
    await screen.findByRole("textbox", { name: "Проверенный пакет JSON" });
    fireEvent.change(screen.getByLabelText("Этап"), { target: { value: "review" } });
    const selector = screen.getByLabelText("Исходная редакция");
    expect(within(selector).getByRole("option", { name: /Исходный банк А.1/ })).toBeInTheDocument();
    expect(within(selector).queryByRole("option", { name: /Дочерний учебный модуль/ })).not.toBeInTheDocument();
  });

  it("removes editorial controls immediately when the actual session loses admin status", async () => {
    const mounted = mount(); openPanel();
    await screen.findByRole("textbox", { name: "Проверенный пакет JSON" });
    auth.current = { user: { id: "admin-a" }, userRole: "organization", authError: null };
    mounted.rerender(<RtnEditorialPanel organizationId="org-a" />);
    expect(mounted.container).toBeEmptyDOMElement();
    expect(api.rtnEditorialWorker).not.toHaveBeenCalled();
  });

  it("offers an explicit retry after an initial failed metadata read", async () => {
    api.getRtnEditorial.mockRejectedValueOnce(new Error("Сервер временно недоступен")).mockResolvedValueOnce(data);
    mount(); openPanel();
    expect(await screen.findByRole("alert")).toHaveTextContent("Сервер временно недоступен");
    expect(screen.queryByRole("textbox", { name: "Проверенный пакет JSON" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Повторить загрузку редакций" }));
    expect(await screen.findByRole("textbox", { name: "Проверенный пакет JSON" })).toBeInTheDocument();
  });

  it("hides cached editorial actions after a failed permission refresh", async () => {
    mount(); openPanel();
    await screen.findByRole("textbox", { name: "Проверенный пакет JSON" });
    api.getRtnEditorial.mockRejectedValue(new Error("Нужны права администратора платформы."));
    fireEvent.click(screen.getByRole("button", { name: "Обновить данные" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Нужны права администратора");
    expect(screen.queryByRole("button", { name: "Сохранить формулировки" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Выпустить проверенную учебную редакцию" })).not.toBeInTheDocument();
  });

  it("disables mutations during refresh and rejects a selected key published by another administrator", async () => {
    let finish: (value: EditorialWorkspace) => void = () => {};
    mount(); openPanel();
    await screen.findByRole("textbox", { name: "Проверенный пакет JSON" });
    fireEvent.change(screen.getByLabelText("Проверенный набор"), { target: { value: "key-a" } });
    fireEvent.change(screen.getByLabelText("Применять с"), { target: { value: "2026-11-16" } });
    fireEvent.change(screen.getByLabelText("Основание выпуска"), { target: { value: "Проверенный выпуск учебного модуля" } });
    api.getRtnEditorial.mockReturnValue(new Promise<EditorialWorkspace>(resolve => { finish = resolve; }));
    fireEvent.click(screen.getByRole("button", { name: "Обновить данные" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Выпустить проверенную учебную редакцию" })).toBeDisabled());
    expect(screen.getByRole("button", { name: "Проверить подключение источников" })).toBeDisabled();
    finish({ ...data, releases: [{ id: "other-admin-release", key_set_id: "key-a", effective_from: "2026-11-16" }] });
    await waitFor(() => expect(screen.getByRole("button", { name: "Выпустить проверенную учебную редакцию" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Выпустить проверенную учебную редакцию" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("этот набор уже выпущен или недоступен");
    expect(api.publishRtnModule).not.toHaveBeenCalled();
  });

  it("clears release fields after a confirmed publication so a second release needs a new deliberate choice", async () => {
    api.publishRtnModule.mockResolvedValue({ release_id: "new-release" });
    mount(); openPanel();
    await screen.findByRole("textbox", { name: "Проверенный пакет JSON" });
    fireEvent.change(screen.getByLabelText("Проверенный набор"), { target: { value: "key-a" } });
    fireEvent.change(screen.getByLabelText("Применять с"), { target: { value: "2026-11-16" } });
    fireEvent.change(screen.getByLabelText("Основание выпуска"), { target: { value: "Проверенный выпуск учебного модуля" } });
    fireEvent.click(screen.getByRole("button", { name: "Выпустить проверенную учебную редакцию" }));
    expect(await screen.findByText(/Учебная редакция выпущена: new-release/)).toBeInTheDocument();
    expect(api.publishRtnModule).toHaveBeenCalledWith("key-a", "2026-11-16", "Проверенный выпуск учебного модуля");
    expect(screen.getByLabelText("Проверенный набор")).toHaveValue("");
    expect(screen.getByLabelText("Применять с")).toHaveValue("");
    expect(screen.getByLabelText("Основание выпуска")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Выпустить проверенную учебную редакцию" })).toBeDisabled();
  });
});


describe("version-title regressions", () => {
const oldTitle = "Электробезопасность — частичная подборка 150 из 701";
const newTitle = "Электробезопасность — частичная подборка 220 из 701";
const bank = { id: "stable-bank", source_id: "official-source", code: "ENERGY-V-AUTHORIAL-CORE", title: oldTitle, parent_bank_id: "parent-v" };
function workspace(): EditorialWorkspace {
  return { sources: [], banks: [bank], source_revisions: [], bank_revisions: [], releases: [], key_sets: [
    { id: "old-key", bank_id: bank.id, bank_revision_id: "old-revision", display_title: oldTitle, question_count: 150, material_count: 8, reviewed_at: "2026-11-29T16:00:00Z", normative_status: "current" },
    { id: "new-key", bank_id: bank.id, bank_revision_id: "new-revision", display_title: newTitle, question_count: 220, material_count: 11, reviewed_at: "2026-11-29T17:00:00Z", normative_status: "current" },
  ] };
}
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}><RtnEditorialPanel organizationId="tech-test" /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: /Редакции и предметная проверка/ }));
}
beforeEach(() => { vi.resetAllMocks(); api.getRtnEditorial.mockResolvedValue(workspace()); api.publishRtnModule.mockResolvedValue({ release_id: "new-release" }); });

describe("reviewed version titles for one stable bank", () => {
  it("shows each key-set title and publishes the explicitly selected new key without renaming the stable bank", async () => {
    mount();
    expect(await screen.findByRole("option", { name: new RegExp(`${newTitle} · 220 вопросов, 11 разделов`) })).toHaveValue("new-key");
    expect(screen.getByRole("option", { name: new RegExp(`${oldTitle} · 150 вопросов, 8 разделов`) })).toHaveValue("old-key");
    expect(screen.queryByRole("option", { name: new RegExp(`${oldTitle} · 220 вопросов`) })).not.toBeInTheDocument();
    expect(api.publishRtnModule).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Проверенный набор"), { target: { value: "new-key" } });
    fireEvent.change(screen.getByLabelText("Применять с"), { target: { value: "2026-11-29" } });
    fireEvent.change(screen.getByLabelText("Основание выпуска"), { target: { value: "Новая проверенная редакция с сохранением прежних попыток" } });
    fireEvent.click(screen.getByRole("button", { name: "Выпустить проверенную учебную редакцию" }));
    await waitFor(() => expect(api.publishRtnModule).toHaveBeenCalledWith("new-key", "2026-11-29", "Новая проверенная редакция с сохранением прежних попыток"));
    expect(bank.title).toBe(oldTitle); expect(api.reviewRtnModule).not.toHaveBeenCalled(); expect(api.rtnEditorialWorker).not.toHaveBeenCalled();
  });

  it("uses the stable bank title as a legacy fallback when a server response omits display_title", async () => {
    const legacy = workspace(); delete legacy.key_sets[0].display_title; legacy.key_sets = [legacy.key_sets[0]];
    api.getRtnEditorial.mockResolvedValue(legacy); mount();
    expect(await screen.findByRole("option", { name: new RegExp(`${oldTitle} · 150 вопросов`) })).toHaveValue("old-key");
    expect(api.publishRtnModule).not.toHaveBeenCalled();
  });
});

});
