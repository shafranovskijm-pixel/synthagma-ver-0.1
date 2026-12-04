import { describe, expect, it } from "vitest";
import { isManagedRtnEpoch, parseManagedRtnCredit, parseManagedRtnLearner, parseManagedRtnManagement, parseManagedRtnPassport, parseManagedRtnSetup, validManagedRtnContext, validManagedRtnStudentLink } from "../managedRtnCourseContract";
import { bridgeExpected, bridgeIds, learnerFixture, managementFixture, setupFixture } from "./managedRtnCourseFixtures";

describe("protected managed course projection", () => {
  it("preserves bigint epochs without a lossy Number conversion", () => {
    const data = learnerFixture(); data.enrollment.learning_epoch = "9007199254740993";
    expect(parseManagedRtnLearner(data, { ...bridgeExpected, epoch: "9007199254740993" }).enrollment.learning_epoch).toBe("9007199254740993");
    expect(isManagedRtnEpoch(9007199254740992)).toBe(false);
    expect(isManagedRtnEpoch("01")).toBe(false);
    expect(isManagedRtnEpoch("9223372036854775808")).toBe(false);
  });
  it.each(["course", "organization", "enrollment", "epoch"])("rejects a response for another %s context", field => {
    const data = learnerFixture();
    if (field === "course") data.course_id = bridgeIds.assignment;
    if (field === "organization") data.organization_id = bridgeIds.assignment;
    if (field === "enrollment") data.enrollment.id = bridgeIds.assignment;
    if (field === "epoch") data.enrollment.learning_epoch = "0";
    expect(() => parseManagedRtnLearner(data, bridgeExpected)).toThrow(/не подтвердил/);
  });
  it("rejects metadata that accidentally contains a raw answer key or questions", () => {
    const data = learnerFixture();
    Object.assign(data.unit!.binding, { correct_option_ids: ["hidden"] });
    expect(() => parseManagedRtnLearner(data, bridgeExpected)).toThrow();
  });
  it("accepts an old active context only as read-only history, not the current active attempt", () => {
    const data = learnerFixture();
    const old = { attempt_id: bridgeIds.attempt, assignment_id: bridgeIds.assignment, release_id: bridgeIds.release, binding_revision_id: bridgeIds.binding, enrollment_id: bridgeIds.enrollment, learning_epoch: "0", status: "active" as const, correct: null, total: 158, score: null, passed: null, started_at: "2026-12-01T09:00:00Z", submitted_at: null, current_writable: false, is_current_learning_context: false };
    data.unit!.history = [old];
    expect(parseManagedRtnLearner(data, bridgeExpected).unit!.history[0].learning_epoch).toBe("0");
    data.unit!.active_attempt = old;
    expect(() => parseManagedRtnLearner(data, bridgeExpected)).toThrow();
  });
  it("keeps paused current-epoch attempts readable without inventing write access", () => {
    const data = learnerFixture(); data.unit!.can_start = false;
    data.unit!.active_attempt = { attempt_id: bridgeIds.attempt, assignment_id: bridgeIds.assignment, release_id: bridgeIds.release, binding_revision_id: bridgeIds.binding, enrollment_id: bridgeIds.enrollment, learning_epoch: "1", status: "active", correct: null, total: 158, score: null, passed: null, started_at: "2026-12-02T09:00:00Z", submitted_at: null, current_writable: false, is_current_learning_context: true };
    expect(parseManagedRtnLearner(data, bridgeExpected).unit!.active_attempt!.current_writable).toBe(false);
  });
  it("distinguishes an eligible release without a binding from an activated binding", () => {
    const setup = setupFixture();
    expect(parseManagedRtnSetup(setup, bridgeExpected).eligible_releases[0].binding.id).toBeNull();
    expect(() => parseManagedRtnPassport(setup.eligible_releases[0])).toThrow();
  });
  it("preserves server-denied assignment capability and rejects duplicate enrollment identities", () => {
    const management = managementFixture(); management.can_assign = false;
    expect(parseManagedRtnManagement(management, bridgeExpected).can_assign).toBe(false);
    management.enrollments.push({ ...management.enrollments[0] });
    expect(() => parseManagedRtnManagement(management, bridgeExpected)).toThrow();
  });
  it("does not hide a legacy workspace card based on a title or an incomplete link", () => {
    expect(validManagedRtnStudentLink(undefined)).toBe(true);
    expect(validManagedRtnStudentLink({ course_id: bridgeIds.course, unit_id: bridgeIds.course, integration_ready: true })).toBe(true);
    expect(validManagedRtnStudentLink({ course_id: bridgeIds.course, unit_id: bridgeIds.bank, integration_ready: true })).toBe(false);
    expect(validManagedRtnStudentLink({ title: "Ростехнадзор" })).toBe(false);
  });
  it("rejects a writable managed context that actually belongs to an older epoch", () => {
    const scope = learnerFixture().unit!.scope;
    const context = { course_id: bridgeIds.course, binding_revision_id: bridgeIds.binding, enrollment_id: bridgeIds.enrollment, learning_epoch: "0", current_enrollment_id: bridgeIds.enrollment, current_learning_epoch: "1", current_writable: false, is_current_learning_context: false, scope };
    expect(validManagedRtnContext(context)).toBe(true);
    expect(validManagedRtnContext({ ...context, current_writable: true })).toBe(false);
  });
  it("does not accept a successful test credit for another lesson or epoch", () => {
    const data = { course_id: bridgeIds.course, lesson_id: bridgeIds.lesson, enrollment_id: bridgeIds.enrollment, learning_epoch: "1", credited: true, replayed: true };
    expect(parseManagedRtnCredit(data, { ...bridgeExpected, lessonId: bridgeIds.lesson }).replayed).toBe(true);
    expect(() => parseManagedRtnCredit(data, { ...bridgeExpected, epoch: "2", lessonId: bridgeIds.lesson })).toThrow();
  });
});
