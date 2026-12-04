import { getRtnAssignment, getRtnAttempt, hydrateRtnAttempt, recordRtnMaterialOpen, saveRtnAttemptDraft, startRtnAttempt, submitRtnAttempt } from "@/api/rostechnadzor";

/** The same trainer can be constrained to a course without duplicating grading or draft logic. */
export interface RtnTrainingProvider {
  getAssignment: typeof getRtnAssignment;
  getAttempt: typeof getRtnAttempt;
  hydrateAttempt: typeof hydrateRtnAttempt;
  startAttempt: typeof startRtnAttempt;
  submitAttempt: typeof submitRtnAttempt;
  saveDraft: typeof saveRtnAttemptDraft;
  recordMaterialOpen: typeof recordRtnMaterialOpen;
}

export const defaultRtnTrainingProvider: RtnTrainingProvider = {
  getAssignment: getRtnAssignment,
  getAttempt: getRtnAttempt,
  hydrateAttempt: hydrateRtnAttempt,
  startAttempt: startRtnAttempt,
  submitAttempt: submitRtnAttempt,
  saveDraft: saveRtnAttemptDraft,
  recordMaterialOpen: recordRtnMaterialOpen,
};
