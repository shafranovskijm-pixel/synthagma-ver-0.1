export type RtnAnswersStatus = "not_requested" | "ready" | "queued" | "running" | "needs_review" | "needs_sources" | "failed" | "stale";

/** Staff-only metadata. Preparing answers never grants access to a test. */
export interface RtnAnswersRequest {
  status: RtnAnswersStatus;
  request_id: string | null;
  bank_id: string;
  source_revision_id: string | null;
  bank_revision_id: string | null;
  source_sha256: string | null;
  source_generation: number | null;
  total_questions: number | null;
  prepared_questions: number;
  held_questions: number;
  processed_questions: number;
  reused: boolean;
  release_id: string | null;
  training_bank_id: string | null;
  coverage: { prepared: number; total: number | null; kind: "none" | "partial" | "full" };
  error_code: string | null;
  official_question_approved_on?: string | null;
  official_question_effective_from?: string | null;
}

export interface RtnStaffAnswer {
  id: string;
  number: number;
  text: string;
  options: { id: string; text: string }[];
  correct_option_ids: string[];
  evidence: { url: string; citation: string }[];
  explanation?: string | null;
  review_status: "verified_release" | "draft" | "held";
}

export interface RtnAnswersPage {
  status: RtnAnswersStatus;
  total_questions: number | null;
  prepared_questions: number;
  total_rows: number;
  offset: number;
  next_offset: number | null;
  questions: RtnStaffAnswer[];
}
