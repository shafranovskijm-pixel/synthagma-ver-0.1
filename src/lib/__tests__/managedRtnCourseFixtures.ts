import type { ManagedRtnLearnerMetadata, ManagedRtnManagement, ManagedRtnSetup } from "@/types/rtn-course-bridge";

export const bridgeIds = {
  course: "3ab2db6a-d705-4ce2-bae0-3074023a6eec", org: "cdd87239-1b04-47c9-8cd6-7ad57af4c54b",
  enrollment: "10000000-0000-4000-8000-000000000001", assignment: "20000000-0000-4000-8000-000000000002",
  binding: "30000000-0000-4000-8000-000000000003", bank: "40000000-0000-4000-8000-000000000004",
  release: "50000000-0000-4000-8000-000000000005", key: "60000000-0000-4000-8000-000000000006",
  bankRevision: "70000000-0000-4000-8000-000000000007", sourceRevision: "80000000-0000-4000-8000-000000000008",
  parent: "90000000-0000-4000-8000-000000000009", lesson: "eef933f7-31f5-476e-b022-8f0e4d7b6d6b",
  attempt: "a0000000-0000-4000-8000-000000000001", actor: "b0000000-0000-4000-8000-000000000001",
};

export const bridgeExpected = { courseId: bridgeIds.course, organizationId: bridgeIds.org, enrollmentId: bridgeIds.enrollment, epoch: "1" };
export function learnerFixture(): ManagedRtnLearnerMetadata {
  const id = bridgeIds;
  return {
    organization_id: id.org, course_id: id.course, enrollment: { id: id.enrollment, learning_epoch: "1", access_allowed: true }, service_enabled: true, configured: true, replacement_required: true, test_lesson_id: id.lesson, course_published: true,
    unit: {
      id: id.course, state: "ready", mode: "replace_new_test", has_replacement: true, test_lesson_id: id.lesson, can_start: true,
      binding: { id: id.binding, bank_id: id.bank, release_id: id.release, key_set_id: id.key, bank_revision_id: id.bankRevision, source_revision_id: id.sourceRevision, source_sha256: "a".repeat(64), source_evidence_id: id.sourceRevision, is_current: true, test_lesson_id: id.lesson, mode: "replace_new_test" },
      bank: { id: id.bank, code: "B.1.1-MODULE", title: "Учебный модуль Б.1.1", parent_bank_id: id.parent },
      scope: { area_code: "B.1.1", kind: "module", question_count: 158, source_question_count: 176, label: "Производственная подготовка: выбранные проверенные вопросы Б.1.1" },
      dates: { official_edition_on: "2024-08-01", official_date_kind: "edition_on", official_approved_on: "2024-08-01", source_received_at: "2026-11-30T09:00:00Z", learning_effective_from: "2026-12-02", published_at: "2026-12-02T09:00:00Z" },
      source: { primary_evidence_url: "https://www.gosnadzor.ru/bank", verified_at: "2026-12-03T01:00:00Z", page_url: "https://www.gosnadzor.ru/industrial/eptb/questions/", document_url: "https://www.gosnadzor.ru/upload/bank.pdf", last_checked_at: "2026-11-30T10:00:00Z", last_success_at: null, check_status: "error", next_check_after: "2026-12-07T10:00:00Z" },
      assignment: { id: id.assignment, assignment_id: id.assignment, organization_id: id.org, bank_id: id.bank, code: "B.1.1-MODULE", title: "Учебный модуль Б.1.1", status: "assigned", assigned_at: "2026-12-02T09:10:00Z", access_allowed: true, can_start: true, last_attempt_id: null, last_score: null, last_passed: null },
      active_attempt: null, history: [],
    },
  };
}

export function managementFixture(): ManagedRtnManagement {
  const unit = learnerFixture().unit!;
  return { organization_id: bridgeIds.org, course_id: bridgeIds.course, configured: true, replacement_required: true, course_published: true, attempts: [], can_assign: true, can_configure: false, service_enabled: true, has_replacement: true, test_lesson_id: bridgeIds.lesson, binding: { binding: unit.binding, bank: unit.bank, scope: unit.scope, dates: unit.dates, source: unit.source }, enrollments: [{ enrollment_id: bridgeIds.enrollment, assignment_id: bridgeIds.assignment, learning_epoch: "1", can_prepare: true, reason: null }] };
}

export function setupFixture(): ManagedRtnSetup {
  const management = managementFixture();
  return { organization_id: management.organization_id, course_id: management.course_id, can_configure: true, configured: true, replacement_required: true, minimum_official_edition_on: null, parent_bank_id: bridgeIds.parent, area_code: "B.1.1", available_tests: [], available_parent_banks: [], source_originals: [], service_enabled: management.service_enabled, has_replacement: management.has_replacement, test_lesson_id: management.test_lesson_id, binding: management.binding, eligible_releases: [{ ...management.binding!, binding: { ...management.binding!.binding, id: null, is_current: false } }] };
}
