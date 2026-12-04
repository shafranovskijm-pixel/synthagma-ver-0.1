import type { RtnStudentAssignment } from "./rostechnadzor";
import type { ManagedRtnPassport } from "@/lib/managedRtnCoursePassport";

export interface ManagedRtnContext {
  course_id: string;
  binding_revision_id: string;
  enrollment_id: string;
  learning_epoch: string;
  current_enrollment_id: string | null;
  current_learning_epoch: string | null;
  current_writable: boolean;
  is_current_learning_context: boolean;
  scope: ManagedRtnPassport["scope"];
}

export interface ManagedRtnStudentLink {
  course_id: string;
  unit_id: string;
  integration_ready: boolean;
}

export interface ManagedReleasePassport extends ManagedRtnPassport {
  binding: {
    id: string | null;
    bank_id: string;
    release_id: string;
    key_set_id: string;
    bank_revision_id: string;
    source_revision_id: string;
    source_sha256: string;
    source_evidence_id: string;
    is_current: boolean;
    test_lesson_id: string;
    mode: "replace_new_test";
  };
  bank: { id: string; code: string; title: string; parent_bank_id: string };
  source: ManagedRtnPassport["source"] & {
    page_url: string;
    document_url: string;
    next_check_after: string | null;
  };
}

export interface ManagedBindingPassport extends ManagedReleasePassport {
  binding: ManagedReleasePassport["binding"] & { id: string };
}

export interface ManagedAttemptSummary {
  attempt_id: string;
  assignment_id: string;
  release_id: string;
  binding_revision_id: string;
  enrollment_id: string;
  learning_epoch: string;
  status: "active" | "submitted";
  correct: number | null;
  total: number;
  score: number | null;
  passed: boolean | null;
  started_at: string;
  submitted_at: string | null;
  current_writable: boolean;
  is_current_learning_context: boolean;
}

export interface ManagedCourseUnit extends ManagedBindingPassport {
  id: string;
  state: "ready" | "awaiting_assignment" | "service_disabled" | "review_required" | "history_only" | "entitlement_denied" | "course_unpublished";
  assignment: RtnStudentAssignment | null;
  active_attempt: ManagedAttemptSummary | null;
  history: ManagedAttemptSummary[];
  can_start: boolean;
  has_replacement: boolean;
  test_lesson_id: string;
  mode: "replace_new_test";
}

export interface ManagedRtnLearnerMetadata {
  organization_id: string;
  course_id: string;
  enrollment: { id: string; learning_epoch: string; access_allowed: true };
  configured: boolean;
  replacement_required: boolean;
  test_lesson_id: string | null;
  course_published: boolean;
  service_enabled: boolean;
  unit: ManagedCourseUnit | null;
}

export interface ManagedRtnManagement {
  organization_id: string;
  course_id: string;
  can_assign: boolean;
  can_configure: boolean;
  service_enabled: boolean;
  has_replacement: boolean;
  configured: boolean;
  replacement_required: boolean;
  test_lesson_id: string | null;
  binding: ManagedBindingPassport | null;
  course_published: boolean;
  attempts: ManagedAttemptSummary[];
  enrollments: { enrollment_id: string; assignment_id: string | null; learning_epoch: string; can_prepare: boolean; reason: string | null }[];
}

export interface ManagedRtnSetup {
  organization_id: string;
  course_id: string;
  can_configure: true;
  service_enabled: boolean;
  has_replacement: boolean;
  configured: boolean;
  replacement_required: boolean;
  test_lesson_id: string | null;
  binding: ManagedBindingPassport | null;
  minimum_official_edition_on: string | null;
  parent_bank_id: string | null;
  area_code: string | null;
  eligible_releases: ManagedReleasePassport[];
  available_tests: { id: string; title: string }[];
  available_parent_banks: { id: string; code: string; title: string }[];
  source_originals: { id: string; sha256: string; document_url: string; captured_at: string; approved_on: string | null }[];
}

export interface ManagedRtnCredit {
  course_id: string;
  lesson_id: string;
  enrollment_id: string;
  learning_epoch: string;
  credited: true;
  replayed: boolean;
}
