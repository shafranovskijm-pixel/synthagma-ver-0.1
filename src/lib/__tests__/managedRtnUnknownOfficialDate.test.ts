import { describe, expect, it } from "vitest";
import { parseManagedRtnLearner, parseManagedRtnSetup } from "../managedRtnCourseContract";
import { isManagedRtnOfficialDateEvidence, managedRtnDateRows, managedRtnSourceCheckNotice } from "../managedRtnCoursePassport";
import { bridgeExpected, learnerFixture, setupFixture } from "./managedRtnCourseFixtures";

function unknownLearner() {
  const data = learnerFixture();
  data.unit!.dates = { ...data.unit!.dates, official_approved_on: null, official_date_kind: "unknown_date", official_edition_on: null };
  return data;
}
describe("explicit unknown official date", () => {
  it.each(["approved_on", "effective_from", "edition_on"])("retains known %s with a genuine calendar date", kind => {
    expect(isManagedRtnOfficialDateEvidence("2024-08-01", kind)).toBe(true);
    expect(isManagedRtnOfficialDateEvidence(null, kind)).toBe(false);
  });
  it.each(["", "2024-09-01", "2026-12-03T09:00:00Z", undefined])("does not let unknown borrow a date %s", date => {
    expect(isManagedRtnOfficialDateEvidence(date, "unknown_date")).toBe(false);
  });
  it.each(["2026-02-30", "2026-13-01", "2026-12-03T09:00:00Z"])("rejects a non-calendar official date %s", date => {
    expect(isManagedRtnOfficialDateEvidence(date, "edition_on")).toBe(false);
  });
  it("accepts explicit null only with unknown_date, in learner and eligible-release projections", () => {
    const data = unknownLearner();
    expect(parseManagedRtnLearner(data, bridgeExpected).unit!.dates.official_edition_on).toBeNull();
    const setup = setupFixture(); setup.eligible_releases[0].dates = data.unit!.dates;
    expect(parseManagedRtnSetup(setup, bridgeExpected).eligible_releases[0].dates.official_date_kind).toBe("unknown_date");
  });
  it.each(["approved_on", "effective_from", "edition_on", "catalogue_date", "unknown"])("rejects null with an unsupported or dated kind %s", kind => {
    const data = unknownLearner(); Object.assign(data.unit!.dates, { official_date_kind: kind });
    expect(() => parseManagedRtnLearner(data, bridgeExpected)).toThrow();
  });
  it("does not hide a contradictory unknown plus concrete date", () => {
    const data = unknownLearner(); Object.assign(data.unit!.dates, { official_edition_on: "2024-09-01" });
    expect(() => parseManagedRtnLearner(data, bridgeExpected)).toThrow();
  });
  it("shows unknown separately from source receipt, source verification and failed automatic HTTP", () => {
    const p = unknownLearner().unit!; const rows = managedRtnDateRows(p);
    expect(rows[0]).toEqual({ label: "Официальная дата банка", value: "Не указана в подтверждённом источнике" });
    expect(rows[0].value).not.toContain("2026");
    expect(rows[1].value).toBe("03.12.2026"); expect(rows[2].value).toBe("30.11.2026");
    expect(rows[4].value).toContain("не подтверждена");
    expect(managedRtnSourceCheckNotice(p.source)).toContain("не подтверждает отсутствие обновлений");
  });
  it("does not relax source proof or private-answer guards for unknown dates", () => {
    const noProof = unknownLearner(); Object.assign(noProof.unit!.source, { verified_at: null });
    expect(() => parseManagedRtnLearner(noProof, bridgeExpected)).toThrow();
    const leaked = unknownLearner(); Object.assign(leaked.unit!.binding, { answer_key: ["secret"] });
    expect(() => parseManagedRtnLearner(leaked, bridgeExpected)).toThrow();
  });
});
