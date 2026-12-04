import { supabase } from "@/integrations/supabase/client";
import { isManagedRtnEpoch, isManagedRtnUuid, ManagedRtnResponseError, parseManagedRtnCredit, parseManagedRtnLearner, parseManagedRtnManagement, parseManagedRtnPassport, parseManagedRtnSetup } from "@/lib/managedRtnCourseContract";
import type { ManagedBindingPassport } from "@/types/rtn-course-bridge";
import { isManagedRtnOfficialDateEvidence, type ManagedRtnKnownDateKind } from "@/lib/managedRtnCoursePassport";

export interface ManagedCourseScope { courseId: string; organizationId: string }
export interface ManagedLearningScope extends ManagedCourseScope { enrollmentId: string; epoch: string }

export class ManagedRtnApiError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

// New RPCs retain their server-side permission checks until generated types catch up.
const rpc = supabase.rpc.bind(supabase) as unknown as (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
async function call(name: string, args: Record<string, unknown>): Promise<unknown> {
  try {
    const { data, error } = await rpc(name, args);
    if (error) throw error;
    return data;
  } catch (error) {
    if (error instanceof ManagedRtnApiError || error instanceof ManagedRtnResponseError) throw error;
    const e = error && typeof error === "object" ? error as Record<string, unknown> : {};
    if (e.code === "42501") throw new ManagedRtnApiError("42501", "Доступ к подключённым тестам не подтверждён. Обновите страницу или обратитесь к преподавателю.");
    if (e.code === "40001") throw new ManagedRtnApiError("40001", "Редакция или учебный прогресс изменились. Повторно проверьте состояние перед действием.");
    if (e.code === "55000") throw new ManagedRtnApiError("55000", "Подготовка по этому банку сейчас выключена. Предыдущие результаты сохранены.");
    if (e.code === "P0001") throw new ManagedRtnApiError("P0001", "Сервер не подтвердил назначение в текущих условиях доступа и лимитов. Обычное зачисление сохранено; обратитесь к администратору.");
    throw new ManagedRtnApiError(String(e.code || "network"), "Не удалось проверить подключённые тесты. Повторите запрос.");
  }
}

function validScope(scope: ManagedCourseScope): void {
  if (!isManagedRtnUuid(scope.courseId) || !isManagedRtnUuid(scope.organizationId)) throw new ManagedRtnResponseError();
}

export async function getManagedRtnCourseUnit(scope: ManagedLearningScope) {
  validScope(scope);
  if (!isManagedRtnUuid(scope.enrollmentId) || !isManagedRtnEpoch(scope.epoch)) throw new ManagedRtnResponseError();
  return parseManagedRtnLearner(await call("get_managed_rtn_course_unit", { p_course_id: scope.courseId }), scope);
}

export async function getManagedRtnCourseManagement(scope: ManagedCourseScope) {
  validScope(scope);
  return parseManagedRtnManagement(await call("get_managed_rtn_course_management", { p_course_id: scope.courseId }), scope);
}

export async function getManagedRtnCourseSetup(scope: ManagedCourseScope) {
  validScope(scope);
  return parseManagedRtnSetup(await call("admin_get_managed_rtn_course_setup", { p_course_id: scope.courseId }), scope);
}

export async function assignManagedRtnCourse(scope: ManagedCourseScope, enrollmentIds: string[], bindingId: string) {
  validScope(scope);
  if (!isManagedRtnUuid(bindingId) || !enrollmentIds.length || enrollmentIds.length > 500 || new Set(enrollmentIds).size !== enrollmentIds.length || !enrollmentIds.every(isManagedRtnUuid)) throw new ManagedRtnResponseError();
  const data = await call("assign_managed_rtn_course", { p_course_id: scope.courseId, p_enrollment_ids: enrollmentIds, p_expected_binding_revision_id: bindingId });
  const r = data as { binding_revision_id?: unknown; assignments?: unknown; replayed?: unknown } | null;
  if (!r || r.binding_revision_id !== bindingId || typeof r.replayed !== "boolean" || !Array.isArray(r.assignments) || r.assignments.length !== enrollmentIds.length) throw new ManagedRtnResponseError();
  const assignments = r.assignments as { enrollment_id: string; assignment_id: string; replayed: boolean }[];
  if (new Set(assignments.map(a => a.enrollment_id)).size !== assignments.length || assignments.some(a => !enrollmentIds.includes(a.enrollment_id) || !isManagedRtnUuid(a.assignment_id) || typeof a.replayed !== "boolean")) throw new ManagedRtnResponseError();
  return { binding_revision_id: bindingId, assignments, replayed: r.replayed };
}

export async function setManagedRtnService(organizationId: string, enabled: boolean) {
  if (!isManagedRtnUuid(organizationId) || typeof enabled !== "boolean") throw new ManagedRtnResponseError();
  const data = await call("admin_set_managed_rtn_service", { p_organization_id: organizationId, p_enabled: enabled });
  const r = data as { organization_id?: unknown; enabled?: unknown } | null;
  if (!r || r.organization_id !== organizationId || r.enabled !== enabled) throw new ManagedRtnResponseError();
  return { organization_id: organizationId, enabled };
}

export async function setManagedRtnCourseBinding(scope: ManagedCourseScope, releaseId: string | null, scopeLabel: string) {
  validScope(scope);
  const label = scopeLabel.trim();
  if (!(releaseId === null || isManagedRtnUuid(releaseId)) || !label || Array.from(label).length > 240 || /[\u0000-\u001f\u007f]/.test(label)) throw new ManagedRtnResponseError();
  const data = await call("admin_set_managed_rtn_course_binding", { p_course_id: scope.courseId, p_release_id: releaseId, p_scope_label: label });
  const r = data as { organization_id?: unknown; course_id?: unknown; binding?: unknown } | null;
  if (!r || r.organization_id !== scope.organizationId || r.course_id !== scope.courseId) throw new ManagedRtnResponseError();
  const binding: ManagedBindingPassport | null = r.binding === null ? null : parseManagedRtnPassport(r.binding);
  if ((releaseId === null && binding !== null) || (releaseId !== null && binding?.binding.release_id !== releaseId)) throw new ManagedRtnResponseError();
  return { organization_id: scope.organizationId, course_id: scope.courseId, binding };
}

export async function creditManagedRtnCourseTest(scope: ManagedLearningScope, lessonId: string, attemptId: string) {
  validScope(scope);
  if (!isManagedRtnUuid(scope.enrollmentId) || !isManagedRtnEpoch(scope.epoch) || !isManagedRtnUuid(lessonId) || !isManagedRtnUuid(attemptId)) throw new ManagedRtnResponseError();
  return parseManagedRtnCredit(await call("credit_managed_rtn_course_test", { p_attempt_id: attemptId }), { ...scope, lessonId });
}

export async function configureManagedRtnCourse(scope: ManagedCourseScope, testLessonId: string, parentBankId: string, areaCode: string) {
  validScope(scope);
  if (![testLessonId, parentBankId].every(isManagedRtnUuid) || !areaCode.trim()) throw new ManagedRtnResponseError();
  const data = await call("admin_configure_managed_rtn_course", { p_course_id: scope.courseId, p_test_lesson_id: testLessonId, p_parent_bank_id: parentBankId, p_area_code: areaCode });
  const r = data as Record<string, unknown>;
  if (!r || r.course_id !== scope.courseId || r.organization_id !== scope.organizationId || r.configured !== true || r.replacement_required !== true || r.test_lesson_id !== testLessonId || r.parent_bank_id !== parentBankId) throw new ManagedRtnResponseError();
}
export type ManagedRtnSourceEvidenceInput = { parentBankId: string; sourceRevisionId: string; sha256: string; url: string; note: string; accepted: boolean } & (
  | { officialDate: string; dateKind: ManagedRtnKnownDateKind }
  | { officialDate: null; dateKind: "unknown_date" }
);
export async function recordManagedRtnSourceEvidence(input: ManagedRtnSourceEvidenceInput) {
  if (![input.parentBankId, input.sourceRevisionId].every(isManagedRtnUuid) || !/^[a-f\d]{64}$/i.test(input.sha256)
    || !isManagedRtnOfficialDateEvidence(input.officialDate, input.dateKind) || !/^https:\/\/[^\s]+$/.test(input.url) || input.note.trim().length < 20 || input.note.trim().length > 4000 || typeof input.accepted !== "boolean") throw new ManagedRtnResponseError();
  const data = await call("admin_record_managed_rtn_source_evidence", { p_parent_bank_id: input.parentBankId, p_source_revision_id: input.sourceRevisionId, p_source_sha256: input.sha256, p_official_edition_on: input.officialDate, p_official_date_kind: input.dateKind, p_primary_evidence_url: input.url, p_review_note: input.note, p_accepted: input.accepted });
  const r = data as Record<string, unknown>;
  if (!r || !isManagedRtnUuid(r.id) || r.source_revision_id !== input.sourceRevisionId || r.source_sha256 !== input.sha256 || r.verdict !== (input.accepted ? "accepted" : "withdrawn") || r.official_date_kind !== input.dateKind || r.official_edition_on !== input.officialDate) throw new ManagedRtnResponseError();
}
export async function setManagedRtnSourcePolicy(organizationId: string, minimumDate: string | null) {
  if (!isManagedRtnUuid(organizationId) || !(minimumDate === null || /^\d{4}-\d{2}-\d{2}$/.test(minimumDate))) throw new ManagedRtnResponseError();
  const data = await call("admin_set_managed_rtn_source_policy", { p_organization_id: organizationId, p_minimum_official_edition_on: minimumDate });
  const r = data as Record<string, unknown>;
  if (!r || r.organization_id !== organizationId || r.minimum_official_edition_on !== minimumDate) throw new ManagedRtnResponseError();
}
