import { supabase } from "@/integrations/supabase/client";
import { RtnApiError } from "@/api/rostechnadzor";
import type { RtnAnswersPage, RtnAnswersRequest, RtnAnswersStatus, RtnStaffAnswer } from "@/types/rtn-answers";

const statuses: RtnAnswersStatus[] = ["not_requested", "ready", "queued", "running", "needs_review", "needs_sources", "failed", "stale"];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const object = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === "object" && !Array.isArray(x);
const count = (x: unknown): x is number => Number.isSafeInteger(x) && Number(x) >= 0;
const nullableCount = (x: unknown) => x === null || count(x);
const nullableId = (x: unknown) => x === null || typeof x === "string" && uuid.test(x);
const text = (x: unknown, max: number): x is string => typeof x === "string" && x.trim().length > 0 && x.length <= max;
const status = (x: unknown): x is RtnAnswersStatus => statuses.includes(x as RtnAnswersStatus);
function officialDate(x: unknown): boolean {
  if (x === undefined || x === null) return true;
  if (typeof x !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x) || x.startsWith("0000")) return false;
  const date = new Date(`${x}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === x;
}
function invalid(): never { throw new RtnApiError("invalid_response", "Не удалось подтвердить состояние ответов. Обновите состояние."); }
function target(organizationId: string, bankId: string) {
  if (!uuid.test(organizationId) || !uuid.test(bankId)) invalid();
  return { p_organization_id: organizationId, p_bank_id: bankId };
}
function safeError(error: unknown): RtnApiError {
  if (error instanceof RtnApiError) return error;
  const e = object(error) ? error : {};
  const c = object(e.context) ? e.context : {};
  if (e.code === "42501" || [401, 403].includes(Number(e.status || c.status))) return new RtnApiError("forbidden", "Нет прав на просмотр и подготовку ответов этой организации. Обновите доступ.");
  return new RtnApiError("network", "Не удалось получить состояние ответов. Запрос мог сохраниться; обновите состояние.");
}
type RpcResult = { data: unknown; error: unknown };
type RpcCall = PromiseLike<RpcResult> & { abortSignal(signal: AbortSignal): PromiseLike<RpcResult> };
const rpc = supabase.rpc.bind(supabase) as unknown as (name: string, args: Record<string, unknown>) => RpcCall;
async function call(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
  try {
    const request = rpc(name, args);
    const { data, error } = await (signal ? request.abortSignal(signal) : request);
    if (error) throw error;
    return data;
  } catch (error) { throw safeError(error); }
}

function requestReceipt(value: unknown, bankId: string): RtnAnswersRequest {
  if (!object(value) || !status(value.status) || value.bank_id !== bankId || !uuid.test(bankId)
    || ![value.request_id, value.source_revision_id, value.bank_revision_id, value.release_id, value.training_bank_id].every(nullableId)
    || value.source_sha256 !== null && (typeof value.source_sha256 !== "string" || !/^[0-9a-f]{64}$/.test(value.source_sha256))
    || !nullableCount(value.source_generation) || !nullableCount(value.total_questions)
    || !count(value.prepared_questions) || !count(value.held_questions) || !count(value.processed_questions) || typeof value.reused !== "boolean"
    || !officialDate(value.official_question_approved_on) || !officialDate(value.official_question_effective_from)
    || !object(value.coverage) || !count(value.coverage.prepared) || !nullableCount(value.coverage.total)
    || !["none", "partial", "full"].includes(String(value.coverage.kind))
    || value.coverage.prepared !== value.prepared_questions || value.coverage.total !== value.total_questions
    || value.coverage.kind === "none" && value.prepared_questions !== 0
    || value.coverage.kind === "full" && (value.total_questions === null || value.prepared_questions !== value.total_questions)
    || value.coverage.kind === "partial" && (value.total_questions === null || value.prepared_questions === 0 || Number(value.prepared_questions) >= Number(value.total_questions))
    || value.error_code !== null && (typeof value.error_code !== "string" || value.error_code.length > 160)
    || value.total_questions !== null && Number(value.prepared_questions) + Number(value.held_questions) > Number(value.total_questions)
    || value.status === "ready" && (!value.release_id || value.training_bank_id !== bankId)
    || value.status !== "ready" && (value.release_id !== null || value.training_bank_id !== null)
    || ["queued", "running", "needs_review", "failed", "stale"].includes(String(value.status)) && value.request_id === null) invalid();
  // Explicit allowlist: future backend fields/private identifiers never enter UI state.
  return { status: value.status as RtnAnswersStatus, request_id: value.request_id as string | null, bank_id: bankId,
    source_revision_id: value.source_revision_id as string | null, bank_revision_id: value.bank_revision_id as string | null,
    source_sha256: value.source_sha256 as string | null, source_generation: value.source_generation as number | null,
    total_questions: value.total_questions as number | null, prepared_questions: value.prepared_questions as number,
    held_questions: value.held_questions as number, processed_questions: value.processed_questions as number, reused: value.reused as boolean,
    release_id: value.release_id as string | null, training_bank_id: value.training_bank_id as string | null,
    coverage: { prepared: value.coverage.prepared as number, total: value.coverage.total as number | null, kind: value.coverage.kind as RtnAnswersRequest["coverage"]["kind"] }, error_code: value.error_code as string | null,
    ...(value.official_question_approved_on !== undefined ? { official_question_approved_on: value.official_question_approved_on as string | null } : {}),
    ...(value.official_question_effective_from !== undefined ? { official_question_effective_from: value.official_question_effective_from as string | null } : {}) };
}

export async function requestRtnAnswers(organizationId: string, bankId: string): Promise<RtnAnswersRequest> {
  return requestReceipt(await call("request_rtn_answers", target(organizationId, bankId)), bankId);
}
export async function getRtnAnswersRequest(organizationId: string, bankId: string, signal?: AbortSignal): Promise<RtnAnswersRequest> {
  return requestReceipt(await call("get_rtn_answers_request", target(organizationId, bankId), signal), bankId);
}
export async function processRtnAnswersRequest(organizationId: string, bankId: string, requestId: string): Promise<void> {
  target(organizationId, bankId); if (!uuid.test(requestId)) invalid();
  try {
    // SDK supplies only the genuine current session; no service credential or actor claims.
    const { error } = await supabase.functions.invoke("rtn-answer-request", { body: { organization_id: organizationId, bank_id: bankId, request_id: requestId } });
    if (error) throw error;
    // A dispatch acknowledgement is never a ready/progress receipt. GET is authoritative.
  } catch (error) { throw safeError(error); }
}
function safeEvidenceUrl(x: unknown): x is string {
  if (typeof x !== "string" || x.length > 4000) return false;
  try { const u = new URL(x); return !u.username && !u.password && (u.protocol === "https:" || u.protocol === "http:" && /^(publication\.|actual\.)?pravo\.gov\.ru$/.test(u.hostname)); } catch { return false; }
}
function answer(value: unknown): RtnStaffAnswer {
  if (!object(value) || !text(value.id, 160) || !Number.isSafeInteger(value.number) || Number(value.number) < 1 || !text(value.text, 30000)
    || !["verified_release", "draft", "held"].includes(String(value.review_status))
    || !Array.isArray(value.options) || value.options.length > 30 || !Array.isArray(value.correct_option_ids) || !Array.isArray(value.evidence)
    || value.explanation !== undefined && value.explanation !== null && !text(value.explanation, 30000)) invalid();
  const options = value.options.map(o => { if (!object(o) || !text(o.id, 160) || !text(o.text, 10000)) invalid(); return { id: o.id, text: o.text }; });
  const ids = new Set(options.map(o => o.id));
  if (ids.size !== options.length || value.correct_option_ids.some(id => typeof id !== "string" || !ids.has(id))
    || new Set(value.correct_option_ids).size !== value.correct_option_ids.length
    || value.review_status === "held" && value.correct_option_ids.length !== 0) invalid();
  if (value.review_status !== "held" && (options.length < 2 || value.correct_option_ids.length === 0 || value.evidence.length === 0)) invalid();
  const evidence = value.evidence.map(e => { if (!object(e) || !safeEvidenceUrl(e.url) || !text(e.citation, 4000)) invalid(); return { url: e.url, citation: e.citation }; });
  return { id: value.id, number: value.number as number, text: value.text, options, correct_option_ids: value.correct_option_ids as string[], evidence,
    ...(value.explanation !== undefined ? { explanation: value.explanation as string | null } : {}), review_status: value.review_status as RtnStaffAnswer["review_status"] };
}
export async function getRtnAnswersPage(organizationId: string, bankId: string, offset = 0, signal?: AbortSignal): Promise<RtnAnswersPage> {
  if (!count(offset) || offset > 100000) invalid();
  const value = await call("get_rtn_answers_page", { ...target(organizationId, bankId), p_offset: offset, p_limit: 20 }, signal);
  if (!object(value) || !status(value.status) || !nullableCount(value.total_questions) || !count(value.prepared_questions)
    || !count(value.total_rows) || value.offset !== offset || !nullableCount(value.next_offset)
    || !Array.isArray(value.questions) || value.questions.length > 20
    || offset + value.questions.length > Number(value.total_rows)
    || value.next_offset === null && offset + value.questions.length !== Number(value.total_rows)
    || value.next_offset !== null && (!value.questions.length || value.next_offset !== offset + value.questions.length || Number(value.next_offset) >= Number(value.total_rows))) invalid();
  const questions = value.questions.map(answer);
  if (new Set(questions.map(q => q.id)).size !== questions.length) invalid();
  return { status: value.status, total_questions: value.total_questions as number | null, prepared_questions: value.prepared_questions as number,
    total_rows: value.total_rows as number, offset, next_offset: value.next_offset as number | null, questions };
}
