import { ManagedRtnResponseError } from "./managedRtnCourseContract";
import { ManagedRtnStaleView } from "@/hooks/course-learning/useManagedRtnCourseBridge";
import { defaultRtnTrainingProvider, type RtnTrainingProvider } from "@/components/student/rtn/rtnTrainingProvider";
import type { ManagedCourseUnit } from "@/types/rtn-course-bridge";
import type { ManagedLearningScope } from "@/api/rtn-course-bridge";
import type { RtnAttempt } from "@/types/rostechnadzor";

/** Client context fences complement, and never replace, the scoped server authorization. */
export function managedRtnTrainingProvider(input: { unit: ManagedCourseUnit; scope: ManagedLearningScope; current: () => boolean }): RtnTrainingProvider {
  const { unit, scope } = input;
  const known = new Map([...unit.history, ...(unit.active_attempt ? [unit.active_attempt] : [])].map(a => [a.attempt_id, {
    assignment: a.assignment_id, release: a.release_id, binding: a.binding_revision_id, enrollment: a.enrollment_id, epoch: a.learning_epoch, total: a.total,
  }]));
  const contexts = new Map<string, RtnAttempt["managed_context"]>();
  const current = () => { if (!input.current()) throw new ManagedRtnStaleView(); };
  const checkAttempt = (attempt: RtnAttempt, starting = false) => {
    if (!attempt.managed_context || attempt.managed_context.course_id !== scope.courseId) throw new ManagedRtnResponseError();
    const ctx = attempt.managed_context;
    let expected = known.get(attempt.attempt_id);
    if (!expected && starting && attempt.assignment_id === unit.assignment?.id && ctx.enrollment_id === scope.enrollmentId && ctx.learning_epoch === scope.epoch && ctx.is_current_learning_context && ctx.current_writable
      && ctx.binding_revision_id === unit.binding.id && attempt.release_id === unit.binding.release_id) {
      expected = { assignment: unit.assignment!.id, release: attempt.release_id, binding: ctx.binding_revision_id, enrollment: ctx.enrollment_id, epoch: ctx.learning_epoch, total: unit.scope.question_count };
      known.set(attempt.attempt_id, expected);
    }
    if (!expected || expected.assignment !== attempt.assignment_id || expected.release !== attempt.release_id || expected.binding !== ctx.binding_revision_id || expected.enrollment !== ctx.enrollment_id
      || expected.epoch !== ctx.learning_epoch || expected.total !== attempt.questions.length) throw new ManagedRtnResponseError();
    contexts.set(attempt.attempt_id, ctx);
    return attempt;
  };
  const writable = (id: string) => {
    current();
    const ctx = contexts.get(id);
    if (!ctx?.current_writable || !ctx.is_current_learning_context || ctx.enrollment_id !== scope.enrollmentId || ctx.learning_epoch !== scope.epoch) throw new ManagedRtnStaleView();
  };
  return {
    getAssignment: async id => {
      current(); if (id !== unit.assignment?.id) throw new ManagedRtnResponseError();
      const detail = await defaultRtnTrainingProvider.getAssignment(id); current();
      if (detail.assignment.id !== id || detail.assignment.organization_id !== scope.organizationId || detail.assignment.bank_id !== unit.bank.id || detail.release.id !== unit.binding.release_id) throw new ManagedRtnResponseError();
      return detail;
    },
    startAttempt: async id => {
      current(); if (id !== unit.assignment?.id || !unit.can_start) throw new ManagedRtnResponseError();
      const attempt = await defaultRtnTrainingProvider.startAttempt(id); current();
      return checkAttempt(attempt, true);
    },
    getAttempt: async id => {
      current(); if (!known.has(id)) throw new ManagedRtnResponseError();
      const attempt = await defaultRtnTrainingProvider.getAttempt(id); current();
      return checkAttempt(attempt);
    },
    hydrateAttempt: async loaded => {
      current(); checkAttempt(loaded);
      const attempt = await defaultRtnTrainingProvider.hydrateAttempt(loaded); current();
      return checkAttempt(attempt);
    },
    saveDraft: async (id, answers, revision) => {
      writable(id); const draft = await defaultRtnTrainingProvider.saveDraft(id, answers, revision); current();
      if (draft.attempt_id !== id) throw new ManagedRtnResponseError();
      return draft;
    },
    submitAttempt: async (id, answers) => {
      writable(id); const result = await defaultRtnTrainingProvider.submitAttempt(id, answers); current();
      const expected = known.get(id);
      if (result.attempt_id !== id || result.release_id !== expected?.release || result.total !== expected.total) throw new ManagedRtnResponseError();
      return result;
    },
    recordMaterialOpen: async (assignmentId, releaseId) => {
      current(); if (assignmentId !== unit.assignment?.id || (releaseId !== unit.binding.release_id
        && ![...contexts.values()].some(ctx => ctx?.current_writable && [...known.values()].some(k => k.binding === ctx.binding_revision_id && k.release === releaseId)))) throw new ManagedRtnResponseError();
      await defaultRtnTrainingProvider.recordMaterialOpen(assignmentId, releaseId); current();
    },
  };
}
