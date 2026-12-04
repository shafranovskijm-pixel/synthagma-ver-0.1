export type RtnKeyStatus = "unreviewed" | "reviewed" | "released";
export type RtnCheckStatus = "queued" | "running" | "unchanged" | "changed" | "error" | "success";

export interface RtnReviewPolicySummary {
  approval_policy?: "legacy-weekly-v1" | "source-tracked-v2" | "not_reviewed";
  legal_validity?: "bounded" | "no_declared_cutoff_reviewed" | "unassessed";
  legal_cutoff_at?: string | null;
  editorial_review_before?: string | null;
  editorial_status?: "scheduled" | "due" | "unassessed";
  key_reviewed_at?: string | null;
  admission_reason?: "ready" | "not_reviewed" | "legacy_review_required" | "legal_limit_reached" | "source_revision_changed" | "normalization_changed";
}

export interface RtnBank extends RtnReviewPolicySummary {
  id: string;
  code: string;
  title: string;
  domain: string;
  source_id: string;
  source_revision_id: string | null;
  source_acquisition_method?: "admin_upload" | "official_http" | "unknown";
  source_received_at?: string | null;
  bank_revision_id?: string | null;
  /** Existing workspace projection; UI validates counts before display. */
  coverage?: { kind: "full_bank" | "module"; question_count: number; source_question_count: number };
  source_url: string | null;
  document_url?: string | null;
  approved_on: string | null;
  effective_from: string | null;
  question_count: number;
  release_id: string | null;
  published_at?: string | null;
  key_status: RtnKeyStatus;
  normative_status?: "current" | "review_required";
  normative_cutoff_at?: string | null;
  available_for_training: boolean;
  can_manual_check: boolean;
  next_check_after?: string | null;
  last_checked_at: string | null;
  last_success_at: string | null;
  check_status: RtnCheckStatus | null;
  pending_source_revision_id?: string | null;
  pending_bank_revision_id?: string | null;
  pending_key_status?: "normalization_required" | "unreviewed" | "reviewed" | null;
  active_release?: {
    release_id: string;
    source_revision_id: string;
    bank_revision_id: string;
    question_count: number;
    effective_from: string;
    approved_on: string | null;
    published_at?: string | null;
  } | null;
}

export interface RtnSettings {
  notify_updates: boolean;
  show_archived_releases: boolean;
}

export interface RtnSourceCheck {
  id: string;
  run_id?: string;
  source_id: string;
  status: RtnCheckStatus;
  queued_at?: string | null;
  completed_at?: string | null;
  last_success_at?: string | null;
  error?: string | null;
}

export interface RtnAssignment {
  id: string;
  bank_id: string;
  student_id: string;
  status?: string;
  assigned_at?: string | null;
  student_name?: string | null;
}

export interface RtnResult {
  attempt_id: string;
  assignment_id?: string;
  student_id: string;
  bank_id: string;
  release_id: string;
  title?: string;
  score?: number | null;
  correct?: number | null;
  total?: number | null;
  passed?: boolean | null;
  submitted_at?: string | null;
  student_name?: string | null;
}

export interface RtnWorkspace {
  access: { allowed: boolean; reason: string | null; can_manage: boolean; can_assign: boolean; can_view_results: boolean; pilot: boolean; pilot_kind?: 'technoservice' | 'technical_qa' | null };
  banks: RtnBank[];
  settings: RtnSettings;
  checks: RtnSourceCheck[];
  assignments: RtnAssignment[];
  results: RtnResult[];
  students: { id: string; user_id: string; full_name: string; group_id?: string | null; group_ids?: string[] }[];
  groups: { id: string; name: string }[];
  archived_releases?: RtnReleaseMetadata[];
}

export interface RtnReleaseMetadata {
  title?: string;
  bank_id: string;
  bank_code: string;
  release_id: string;
  key_set_id: string;
  bank_revision_id: string;
  source_revision_id: string;
  question_count: number;
  effective_from: string;
  published_at: string;
  is_current: boolean;
  state: "current" | "archived" | "scheduled";
  source_url: string;
  document_url: string;
}

export interface RtnCheckResult {
  run_id: string;
  status: RtnCheckStatus;
  queued_at?: string | null;
  last_success_at?: string | null;
  error?: string | null;
  replayed?: boolean;
  retry_after?: string | null;
  can_manual_check?: boolean;
}

export function canAssignRtnBank(bank: RtnBank): boolean {
  return bank.available_for_training === true && bank.key_status === "released"
    && bank.normative_status === "current" && !!bank.release_id;
}

export interface RtnStudentAssignment extends RtnReviewPolicySummary {
  managed_course?: import("./rtn-course-bridge").ManagedRtnStudentLink | null;
  id: string;
  assignment_id: string;
  organization_id: string;
  bank_id: string;
  code: string;
  title: string;
  status: string;
  assigned_at: string;
  access_allowed: boolean;
  can_start?: boolean;
  normative_status?: "current" | "review_required";
  normative_cutoff_at?: string | null;
  last_attempt_id: string | null;
  last_score: number | null;
  last_passed: boolean | null;
}

export interface RtnStudentWorkspace {
  assignments: RtnStudentAssignment[];
  access: { allowed: boolean };
}

export interface RtnPublicQuestion {
  id: string;
  number: number;
  text: string;
  reviewed_display_text?: string;
  training_context?: string;
  options: { id: string; text: string }[];
  options_origin?: "authorial_training" | "official";
  expected_correct_count?: number;
}

export type RtnAnswers = Record<string, string[]>;

export interface RtnAttemptDraft {
  attempt_id: string;
  status: "active" | "submitted";
  revision: number;
  answers: RtnAnswers;
  saved_at: string | null;
}

export interface RtnAttempt {
  managed_context?: import("./rtn-course-bridge").ManagedRtnContext;
  attempt_id: string;
  assignment_id?: string;
  release_id: string;
  title?: string;
  code?: string;
  status: "active" | "submitted";
  questions: RtnPublicQuestion[];
  materials?: RtnMaterial[];
  feedback?: { id: string; explanation?: string | null; evidence: { url: string; citation: string }[] }[] | null;
  answers?: RtnAnswers;
  draft_revision?: number;
  started_at: string;
  score?: number | null;
  total?: number;
  correct?: number | null;
  passed?: boolean | null;
  submitted_at?: string | null;
}

export interface RtnSubmission {
  attempt_id: string;
  release_id: string;
  status: "submitted";
  score: number;
  total: number;
  correct: number;
  passed: boolean;
  submitted_at: string;
}

export interface RtnMaterial {
  id: string;
  title: string;
  body: string;
  source_refs: { url: string; citation: string }[];
}

export interface RtnAssignmentDetail {
  assignment: RtnReviewPolicySummary & { id: string; organization_id: string; bank_id: string; code: string; title: string; status: string; can_start?: boolean; normative_status?: "current" | "review_required"; normative_cutoff_at?: string | null };
  release: { id: string; effective_from: string; question_count: number };
  source: { page_url: string; document_url: string; approved_on: string | null };
  materials: RtnMaterial[];
}
