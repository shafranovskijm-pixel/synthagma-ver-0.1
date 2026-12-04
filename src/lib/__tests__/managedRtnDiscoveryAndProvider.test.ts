import { describe, expect, it, vi } from "vitest";
import { holdOrdinaryRtnTest, MANAGED_RTN_ORGANIZATION_ID } from "../managedRtnCourseDiscovery";
import { parseManagedRtnLearner } from "../managedRtnCourseContract";
import { bridgeExpected, bridgeIds, learnerFixture } from "./managedRtnCourseFixtures";
import type { RtnAttempt } from "@/types/rostechnadzor";
const api = vi.hoisted(() => ({ getAttempt: vi.fn(), startAttempt: vi.fn(), hydrateAttempt: vi.fn(), saveDraft: vi.fn(), submitAttempt: vi.fn(), getAssignment: vi.fn(), recordMaterialOpen: vi.fn() }));
vi.mock("@/components/student/rtn/rtnTrainingProvider", () => ({ defaultRtnTrainingProvider: api }));
vi.mock("@/hooks/course-learning/useManagedRtnCourseBridge", () => ({ ManagedRtnStaleView: class extends Error {} }));
import { managedRtnTrainingProvider } from "../managedRtnTrainingProvider";
describe("required replacement and immutable provider pins", () => {
  const base = { organizationId: MANAGED_RTN_ORGANIZATION_ID, lessonId: bridgeIds.lesson, lessonType: "test", resolved: true, replacementRequired: true, testLessonId: bridgeIds.lesson };
  it("holds scalar testing when the configured service/head is disabled or missing", () => {
    expect(holdOrdinaryRtnTest(base)).toBe(true);
    expect(holdOrdinaryRtnTest({ ...base, resolved: false })).toBe(true);
    expect(holdOrdinaryRtnTest({ ...base, resolved: false, replacementRequired: false })).toBe(true);
  });
  it("leaves unconfigured courses, unrelated tests, and other organizations on their normal path", () => {
    expect(holdOrdinaryRtnTest({ ...base, replacementRequired: false, testLessonId: null })).toBe(false);
    expect(holdOrdinaryRtnTest({ ...base, lessonId: bridgeIds.actor })).toBe(false);
    expect(holdOrdinaryRtnTest({ ...base, organizationId: bridgeIds.actor, resolved: false })).toBe(false);
    expect(holdOrdinaryRtnTest({ ...base, lessonType: "text", resolved: false })).toBe(false);
  });
  it("parses a configured but unbound unit without authorizing fallback", () => {
    const p = learnerFixture(); p.unit = null;
    expect(parseManagedRtnLearner(p, bridgeExpected).replacement_required).toBe(true);
    p.configured = false;
    expect(() => parseManagedRtnLearner(p, bridgeExpected)).toThrow();
  });
  it("reads historical pins across a later bank change and never edits that history", async () => {
    const unit = learnerFixture().unit!;
    const oldAssignment = bridgeIds.parent;
    unit.history = [{ attempt_id: bridgeIds.attempt, assignment_id: oldAssignment, release_id: bridgeIds.sourceRevision, binding_revision_id: bridgeIds.bankRevision, enrollment_id: bridgeIds.enrollment, learning_epoch: "0", status: "submitted", correct: 1, total: 1, score: 100, passed: true, started_at: "2026-12-01T00:00:00Z", submitted_at: "2026-12-01T00:01:00Z", current_writable: false, is_current_learning_context: false }];
    const old = { attempt_id: bridgeIds.attempt, assignment_id: oldAssignment, release_id: bridgeIds.sourceRevision, questions: [{}], managed_context: { course_id: bridgeIds.course, binding_revision_id: bridgeIds.bankRevision, enrollment_id: bridgeIds.enrollment, learning_epoch: "0", current_enrollment_id: bridgeIds.enrollment, current_learning_epoch: "1", current_writable: false, is_current_learning_context: false, scope: unit.scope } } as RtnAttempt;
    api.getAttempt.mockResolvedValueOnce(old);
    const provider = managedRtnTrainingProvider({ unit, scope: bridgeExpected, current: () => true });
    expect((await provider.getAttempt(bridgeIds.attempt)).assignment_id).toBe(oldAssignment);
    await expect(provider.saveDraft(bridgeIds.attempt, {}, 0)).rejects.toThrow();
    expect(api.saveDraft).not.toHaveBeenCalled();
  });
  it("rejects a start response missing authoritative assignment identity", async () => {
    const unit = learnerFixture().unit!;
    api.startAttempt.mockResolvedValueOnce({ attempt_id: bridgeIds.attempt, release_id: bridgeIds.release, questions: Array(158).fill({}), managed_context: { course_id: bridgeIds.course, binding_revision_id: bridgeIds.binding, enrollment_id: bridgeIds.enrollment, learning_epoch: "1", is_current_learning_context: true, current_writable: true } });
    const provider = managedRtnTrainingProvider({ unit, scope: bridgeExpected, current: () => true });
    await expect(provider.startAttempt(bridgeIds.assignment)).rejects.toThrow();
  });
});
