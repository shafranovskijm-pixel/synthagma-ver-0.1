import { isManagedRtnDate } from "./managedRtnCoursePassport";
import type { ManagedAttemptSummary, ManagedBindingPassport, ManagedReleasePassport, ManagedRtnContext, ManagedRtnCredit, ManagedRtnLearnerMetadata, ManagedRtnManagement, ManagedRtnSetup, ManagedRtnStudentLink } from "@/types/rtn-course-bridge";
import type { RtnStudentAssignment } from "@/types/rostechnadzor";

type Row = Record<string, unknown>;
const uuidPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
export const isManagedRtnUuid = (v: unknown): v is string => typeof v === "string" && uuidPattern.test(v);
export const isManagedRtnEpoch = (v: unknown): v is string => typeof v === "string" && /^(0|[1-9]\d{0,18})$/.test(v) && BigInt(v) <= 9223372036854775807n;
const row = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const date = (v: unknown) => v === null || isManagedRtnDate(v);
const positive = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;

export class ManagedRtnResponseError extends Error {
  constructor() { super("Сервер не подтвердил данные подключённого банка. Повторите проверку."); }
}
function fail(): never { throw new ManagedRtnResponseError(); }
function cleanMetadata(value: unknown): void {
  if (Array.isArray(value)) { value.forEach(cleanMetadata); return; }
  if (!row(value)) return;
  for (const [key, item] of Object.entries(value)) {
    if (["questions", "answers", "correct_answer", "correct_option_ids", "answer_key"].includes(key)) fail();
    cleanMetadata(item);
  }
}

function scope(v: unknown): v is ManagedBindingPassport["scope"] {
  return row(v) && text(v.area_code) && ["module", "full_bank"].includes(String(v.kind))
    && positive(v.question_count) && positive(v.source_question_count) && v.question_count <= v.source_question_count
    && (v.kind !== "full_bank" || v.question_count === v.source_question_count) && text(v.label);
}

export function validManagedRtnContext(v: unknown): v is ManagedRtnContext {
  if (!row(v) || !["course_id", "binding_revision_id", "enrollment_id"].every(k => isManagedRtnUuid(v[k]))
    || !isManagedRtnEpoch(v.learning_epoch) || !(v.current_enrollment_id === null || isManagedRtnUuid(v.current_enrollment_id))
    || !(v.current_learning_epoch === null || isManagedRtnEpoch(v.current_learning_epoch))
    || typeof v.current_writable !== "boolean" || typeof v.is_current_learning_context !== "boolean" || !scope(v.scope)) return false;
  const same = v.enrollment_id === v.current_enrollment_id && v.learning_epoch === v.current_learning_epoch;
  return (!v.is_current_learning_context || same) && (!v.current_writable || (same && v.is_current_learning_context === true));
}

export function validManagedRtnStudentLink(v: unknown): v is ManagedRtnStudentLink | null | undefined {
  return v === undefined || v === null || (row(v) && isManagedRtnUuid(v.course_id) && isManagedRtnUuid(v.unit_id)
    && v.course_id === v.unit_id && typeof v.integration_ready === "boolean");
}

function parsePassport(value: unknown, eligible: boolean): ManagedReleasePassport {
  cleanMetadata(value);
  if (!row(value) || !row(value.binding) || !row(value.bank) || !row(value.dates) || !row(value.source) || !scope(value.scope)) fail();
  const b = value.binding, bank = value.bank, d = value.dates, s = value.source;
  if (!(isManagedRtnUuid(b.id) || (eligible && b.id === null && b.is_current === false))
    || !["bank_id", "release_id", "key_set_id", "bank_revision_id", "source_revision_id", "test_lesson_id", "source_evidence_id"].every(k => isManagedRtnUuid(b[k]))
    || typeof b.source_sha256 !== "string" || !/^[a-f\d]{64}$/i.test(b.source_sha256)
    || typeof b.is_current !== "boolean" || b.mode !== "replace_new_test"
    || !isManagedRtnUuid(bank.id) || bank.id !== b.bank_id || !isManagedRtnUuid(bank.parent_bank_id) || !text(bank.code) || !text(bank.title)
    || !["official_approved_on", "source_received_at", "learning_effective_from", "published_at"].every(k => date(d[k]))
    || !isManagedRtnDate(d.official_edition_on) || !["approved_on", "effective_from", "edition_on"].includes(String(d.official_date_kind))
    || !isManagedRtnDate(s.verified_at) || typeof s.primary_evidence_url !== "string" || !/^https:\/\/[^\s]+$/.test(s.primary_evidence_url)
    || typeof s.page_url !== "string" || typeof s.document_url !== "string"
    || !["last_checked_at", "last_success_at", "next_check_after"].every(k => date(s[k]))
    || !(s.check_status === null || typeof s.check_status === "string")) fail();
  return value as unknown as ManagedReleasePassport;
}

export function parseManagedRtnPassport(value: unknown): ManagedBindingPassport { return parsePassport(value, false) as ManagedBindingPassport; }
export function parseManagedRtnEligibleRelease(value: unknown): ManagedReleasePassport { return parsePassport(value, true); }

function summary(v: unknown): ManagedAttemptSummary {
  if (!row(v) || !["attempt_id", "assignment_id", "release_id", "binding_revision_id", "enrollment_id"].every(k => isManagedRtnUuid(v[k]))
    || !isManagedRtnEpoch(v.learning_epoch) || !["active", "submitted"].includes(String(v.status)) || !positive(v.total)
    || !(v.correct === null || (Number.isSafeInteger(v.correct) && (v.correct as number) >= 0 && (v.correct as number) <= v.total))
    || !(v.score === null || (typeof v.score === "number" && Number.isFinite(v.score) && v.score >= 0 && v.score <= 100))
    || !(v.passed === null || typeof v.passed === "boolean") || !isManagedRtnDate(v.started_at) || !date(v.submitted_at)
    || typeof v.current_writable !== "boolean" || typeof v.is_current_learning_context !== "boolean") fail();
  if (v.status === "submitted" && (v.score === null || v.correct === null || v.passed === null || v.submitted_at === null)) fail();
  return v as unknown as ManagedAttemptSummary;
}

function assignment(v: unknown, orgId: string, bankId: string): RtnStudentAssignment | null {
  if (v === null) return null;
  if (!row(v) || !["id", "assignment_id", "organization_id", "bank_id"].every(k => isManagedRtnUuid(v[k]))
    || v.id !== v.assignment_id || v.organization_id !== orgId || v.bank_id !== bankId
    || !["code", "title", "status"].every(k => text(v[k])) || !isManagedRtnDate(v.assigned_at)
    || typeof v.access_allowed !== "boolean" || typeof v.can_start !== "boolean"
    || !(v.last_attempt_id === null || isManagedRtnUuid(v.last_attempt_id))
    || !(v.last_score === null || (typeof v.last_score === "number" && Number.isFinite(v.last_score)))
    || !(v.last_passed === null || typeof v.last_passed === "boolean")) fail();
  return v as unknown as RtnStudentAssignment;
}

export function parseManagedRtnLearner(value: unknown, expected: { courseId: string; organizationId: string; enrollmentId: string; epoch: string }): ManagedRtnLearnerMetadata {
  cleanMetadata(value);
  if (!row(value) || value.course_id !== expected.courseId || value.organization_id !== expected.organizationId || typeof value.service_enabled !== "boolean"
    || !row(value.enrollment) || value.enrollment.id !== expected.enrollmentId || value.enrollment.learning_epoch !== expected.epoch
    || value.enrollment.access_allowed !== true || !isManagedRtnEpoch(value.enrollment.learning_epoch)) fail();
  if (typeof value.configured !== "boolean" || typeof value.replacement_required !== "boolean" || typeof value.course_published !== "boolean"
    || !(value.test_lesson_id === null || isManagedRtnUuid(value.test_lesson_id)) || (value.configured && (!value.replacement_required || !isManagedRtnUuid(value.test_lesson_id)))
    || (!value.configured && (value.replacement_required || value.test_lesson_id !== null || value.unit !== null))) fail();
  if (value.unit === null) return value as unknown as ManagedRtnLearnerMetadata;
  const p = parseManagedRtnPassport(value.unit), u = value.unit as Row;
  if (u.id !== expected.courseId || !["ready", "awaiting_assignment", "service_disabled", "review_required", "history_only", "entitlement_denied", "course_unpublished"].includes(String(u.state))
    || typeof u.can_start !== "boolean" || typeof u.has_replacement !== "boolean" || u.mode !== "replace_new_test" || u.test_lesson_id !== p.binding.test_lesson_id
    || !Array.isArray(u.history)) fail();
  const a = assignment(u.assignment, expected.organizationId, p.bank.id);
  const active = u.active_attempt === null ? null : summary(u.active_attempt);
  const history = u.history.map(summary);
  if (new Set(history.map(x => x.attempt_id)).size !== history.length) fail();
  if (active && (active.status !== "active" || active.enrollment_id !== expected.enrollmentId || active.learning_epoch !== expected.epoch
    || !active.is_current_learning_context)) fail();
  if (u.can_start === true && (!a || !a.access_allowed)) fail();
  if (u.can_start === true && u.has_replacement !== true) fail();
  for (const h of history) if ((h.current_writable || h.is_current_learning_context) && (h.enrollment_id !== expected.enrollmentId || h.learning_epoch !== expected.epoch)) fail();
  return { ...value, unit: { ...u, ...p, assignment: a, active_attempt: active, history } } as unknown as ManagedRtnLearnerMetadata;
}

export function parseManagedRtnManagement(value: unknown, expected: { courseId: string; organizationId: string }): ManagedRtnManagement {
  cleanMetadata(value);
  if (!row(value) || value.course_id !== expected.courseId || value.organization_id !== expected.organizationId
    || !["can_assign", "can_configure", "service_enabled", "has_replacement"].every(k => typeof value[k] === "boolean")
    || typeof value.configured !== "boolean" || typeof value.replacement_required !== "boolean" || typeof value.course_published !== "boolean"
    || !(value.test_lesson_id === null || isManagedRtnUuid(value.test_lesson_id)) || !Array.isArray(value.attempts) || !Array.isArray(value.enrollments)) fail();
  const binding = value.binding === null ? null : parseManagedRtnPassport(value.binding);
  if (binding && binding.binding.test_lesson_id !== value.test_lesson_id) fail();
  for (const e of value.enrollments) if (!row(e) || !isManagedRtnUuid(e.enrollment_id) || !(e.assignment_id === null || isManagedRtnUuid(e.assignment_id))
    || !isManagedRtnEpoch(e.learning_epoch) || typeof e.can_prepare !== "boolean" || !(e.reason === null || typeof e.reason === "string")) fail();
  if (new Set(value.enrollments.map(e => (e as Row).enrollment_id)).size !== value.enrollments.length) fail();
  if (value.configured !== value.replacement_required || (value.configured !== (value.test_lesson_id !== null))) fail();
  return { ...value, binding, attempts: value.attempts.map(summary) } as unknown as ManagedRtnManagement;
}

export function parseManagedRtnSetup(value: unknown, expected: { courseId: string; organizationId: string }): ManagedRtnSetup {
  cleanMetadata(value);
  if (!row(value) || value.course_id !== expected.courseId || value.organization_id !== expected.organizationId || value.can_configure !== true
    || typeof value.service_enabled !== "boolean" || typeof value.has_replacement !== "boolean" || typeof value.configured !== "boolean" || typeof value.replacement_required !== "boolean"
    || !(value.test_lesson_id === null || isManagedRtnUuid(value.test_lesson_id)) || !Array.isArray(value.eligible_releases)) fail();
  const binding = value.binding === null ? null : parseManagedRtnPassport(value.binding);
  const eligible = value.eligible_releases.map(parseManagedRtnEligibleRelease);
  if (eligible.some(e => e.binding.test_lesson_id !== value.test_lesson_id) || (binding && binding.binding.test_lesson_id !== value.test_lesson_id)) fail();
  if (value.configured !== value.replacement_required || value.configured !== (value.test_lesson_id !== null)
    || !(value.minimum_official_edition_on === null || isManagedRtnDate(value.minimum_official_edition_on))
    || !(value.parent_bank_id === null || isManagedRtnUuid(value.parent_bank_id)) || !(value.area_code === null || text(value.area_code))
    || !Array.isArray(value.available_tests) || !Array.isArray(value.available_parent_banks) || !Array.isArray(value.source_originals)) fail();
  for (const x of value.available_tests) if (!row(x) || !isManagedRtnUuid(x.id) || !text(x.title)) fail();
  for (const x of value.available_parent_banks) if (!row(x) || !isManagedRtnUuid(x.id) || !text(x.code) || !text(x.title)) fail();
  for (const x of value.source_originals) if (!row(x) || !isManagedRtnUuid(x.id) || typeof x.sha256 !== "string" || !/^[a-f\d]{64}$/i.test(x.sha256)
    || typeof x.document_url !== "string" || !isManagedRtnDate(x.captured_at) || !date(x.approved_on)) fail();
  return { ...value, binding, eligible_releases: eligible } as unknown as ManagedRtnSetup;
}

export function parseManagedRtnCredit(value: unknown, expected: { courseId: string; lessonId: string; enrollmentId: string; epoch: string }): ManagedRtnCredit {
  if (!row(value) || value.course_id !== expected.courseId || value.lesson_id !== expected.lessonId || value.enrollment_id !== expected.enrollmentId
    || value.learning_epoch !== expected.epoch || !isManagedRtnEpoch(value.learning_epoch) || value.credited !== true || typeof value.replayed !== "boolean") fail();
  return value as unknown as ManagedRtnCredit;
}
