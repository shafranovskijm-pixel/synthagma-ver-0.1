import { beforeEach, describe, expect, it, vi } from "vitest";
import { getRtnAnswersPage, getRtnAnswersRequest, processRtnAnswersRequest, requestRtnAnswers } from "./rtn-answers";
const sdk = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: sdk.rpc, functions: { invoke: sdk.invoke } } }));
const org = "cdd87239-1b04-47c9-8cd6-7ad57af4c54b", bank = "81000000-0000-4000-8000-000000000001", req = "81000000-0000-4000-8000-000000000002", release = "81000000-0000-4000-8000-000000000003";
function receipt(extra: Record<string, unknown> = {}) { return { status: "not_requested", request_id: null, bank_id: bank, source_revision_id: null, bank_revision_id: null, source_sha256: null, source_generation: null, total_questions: null, prepared_questions: 0, held_questions: 0, processed_questions: 0, reused: false, release_id: null, training_bank_id: null, coverage: { prepared: 0, total: null, kind: "none" }, error_code: null, ...extra }; }
function response(data: unknown, error: unknown = null) { const promise = Promise.resolve({ data, error }); return Object.assign(promise, { abortSignal: () => promise }); }
const question = { id: "source-q1", number: 1, text: "Исходный вопрос", options: [{ id: "a", text: "Первый" }, { id: "b", text: "Второй" }], correct_option_ids: ["a"], evidence: [{ url: "https://publication.pravo.gov.ru/document/example", citation: "Пункт 1" }], explanation: "Учебное пояснение", review_status: "draft" };
beforeEach(() => { vi.resetAllMocks(); sdk.rpc.mockReturnValue(response(receipt())); sdk.invoke.mockResolvedValue({ data: { status: "dispatched" }, error: null }); });
describe("selected-course answers API", () => {
  it("accepts true unknown metadata and sends exact tenant/bank only", async () => {
    expect(await getRtnAnswersRequest(org, bank)).toMatchObject({ status: "not_requested", total_questions: null, source_generation: null });
    expect(sdk.rpc).toHaveBeenCalledWith("get_rtn_answers_request", { p_organization_id: org, p_bank_id: bank });
  });
  it("preserves an actually released partial scope and strips private extras", async () => {
    sdk.rpc.mockReturnValue(response(receipt({ status: "ready", reused: true, release_id: release, training_bank_id: bank, total_questions: 211, prepared_questions: 207, processed_questions: 207, coverage: { prepared: 207, total: 211, kind: "partial" }, private_original_path: "must-not-enter-ui" })));
    const data = await requestRtnAnswers(org, bank);
    expect(data.coverage).toEqual({ prepared: 207, total: 211, kind: "partial" }); expect(data.held_questions).toBe(0);
    expect(data).not.toHaveProperty("private_original_path"); expect(sdk.invoke).not.toHaveBeenCalled();
  });
  it.each([{ bank_id: req }, { status: "ready", release_id: null, training_bank_id: bank }, { status: "ready", release_id: release, training_bank_id: req }, { status: "needs_review", release_id: release, training_bank_id: bank }])("rejects mismatched bank or unearned admission %j", async patch => {
    sdk.rpc.mockReturnValue(response(receipt(patch))); await expect(requestRtnAnswers(org, bank)).rejects.toMatchObject({ code: "invalid_response" });
  });
  it("does not dispatch or create a job while merely reading it", async () => { await getRtnAnswersRequest(org, bank); expect(sdk.rpc).toHaveBeenCalledTimes(1); expect(sdk.invoke).not.toHaveBeenCalled(); });
  it("dispatches only explicit genuine-SDK snake-case identifiers and trusts no ready acknowledgement", async () => {
    await expect(processRtnAnswersRequest(org, bank, req)).resolves.toBeUndefined();
    expect(sdk.invoke).toHaveBeenCalledWith("rtn-answer-request", { body: { organization_id: org, bank_id: bank, request_id: req } }); expect(sdk.rpc).not.toHaveBeenCalled();
  });
  it("retains draft classification, uses bounded manual page arguments and strips private fields", async () => {
    sdk.rpc.mockReturnValue(response({ status: "needs_review", total_questions: 176, prepared_questions: 1, offset: 0, total_rows: 1, next_offset: null, questions: [{ ...question, private_prompt: "secret" }] }));
    const data = await getRtnAnswersPage(org, bank); expect(data.questions[0].review_status).toBe("draft"); expect(data.questions[0]).not.toHaveProperty("private_prompt");
    expect(sdk.rpc).toHaveBeenCalledWith("get_rtn_answers_page", { p_organization_id: org, p_bank_id: bank, p_offset: 0, p_limit: 20 });
  });
  it.each([{ ...question, review_status: "held" }, { ...question, correct_option_ids: ["foreign-option"] }])("rejects held grading or unrelated answer IDs", async q => {
    sdk.rpc.mockReturnValue(response({ status: "needs_review", total_questions: 176, prepared_questions: 1, offset: 0, total_rows: 1, next_offset: null, questions: [q] }));
    await expect(getRtnAnswersPage(org, bank)).rejects.toMatchObject({ code: "invalid_response" });
  });
  it("rejects a pagination cursor that would repeat the same page", async () => {
    sdk.rpc.mockReturnValue(response({ status: "needs_review", total_questions: 176, prepared_questions: 2, offset: 0, total_rows: 2, next_offset: 0, questions: [question] }));
    await expect(getRtnAnswersPage(org, bank)).rejects.toMatchObject({ code: "invalid_response" });
  });
  it("rejects an early null pagination cursor instead of silently hiding remaining answers", async () => {
    sdk.rpc.mockReturnValue(response({ status: "needs_review", total_questions: 176, prepared_questions: 2, offset: 0, total_rows: 2, next_offset: null, questions: [question] }));
    await expect(getRtnAnswersPage(org, bank)).rejects.toMatchObject({ code: "invalid_response" });
  });
  it("rejects a full-coverage claim for a partial answer set", async () => {
    sdk.rpc.mockReturnValue(response(receipt({ status: "ready", release_id: release, training_bank_id: bank, prepared_questions: 1, total_questions: 176, coverage: { prepared: 1, total: 176, kind: "full" } })));
    await expect(getRtnAnswersRequest(org, bank)).rejects.toMatchObject({ code: "invalid_response" });
  });
  it("rejects empty prepared proposals instead of displaying source-only text as an answer", async () => {
    sdk.rpc.mockReturnValue(response({ status: "needs_review", total_questions: 176, prepared_questions: 1, offset: 0, total_rows: 1, next_offset: null, questions: [{ ...question, options: [], correct_option_ids: [] }] }));
    await expect(getRtnAnswersPage(org, bank)).rejects.toMatchObject({ code: "invalid_response" });
  });
  it("preserves explicitly confirmed official dates independently from course dates", async () => {
    sdk.rpc.mockReturnValue(response(receipt({ official_question_approved_on: "2026-08-10", official_question_effective_from: "2026-09-01", source_sha256: "d7ff37b15a42d8d6a1b1a06542028871886d849c87d3be113871e247248a99db" })));
    expect(await getRtnAnswersRequest(org, bank)).toMatchObject({ official_question_approved_on: "2026-08-10", official_question_effective_from: "2026-09-01" });
  });
  it.each(["2026-02-30", "2026-09-01T00:00:00Z", "not-a-date"])("rejects malformed official date %s", async date => {
    sdk.rpc.mockReturnValue(response(receipt({ official_question_effective_from: date }))); await expect(getRtnAnswersRequest(org, bank)).rejects.toMatchObject({ code: "invalid_response" });
  });
  it("rejects unsafe target/evidence before displaying them and preserves permission errors", async () => {
    await expect(requestRtnAnswers(org, "foreign")).rejects.toMatchObject({ code: "invalid_response" }); expect(sdk.rpc).not.toHaveBeenCalled();
    sdk.rpc.mockReturnValue(response(null, { code: "42501", message: "internal body must not be rendered" }));
    await expect(getRtnAnswersRequest(org, bank)).rejects.toMatchObject({ code: "forbidden" });
  });
});
