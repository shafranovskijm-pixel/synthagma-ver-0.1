import { describe, expect, it } from "vitest";
import { isManagedRtnDate, managedRtnCoverage, managedRtnDate, managedRtnDateRows, managedRtnSourceCheckNotice } from "../managedRtnCoursePassport";
import { learnerFixture } from "./managedRtnCourseFixtures";
describe("official edition and actual source proof", () => {
  it("separates official date, manual verification, receipt, teaching publication and failed automatic HTTP", () => {
    const passport = learnerFixture().unit!;
    const rows = managedRtnDateRows(passport);
    expect(rows).toHaveLength(5);
    expect(rows[0].value).toBe("01.08.2024");
    expect(rows[1].value).toBe("03.12.2026");
    expect(rows[2].value).toBe("30.11.2026");
    expect(rows[3].value).toContain("02.12.2026");
    expect(rows[4].value).toContain("не подтверждена");
    expect(managedRtnSourceCheckNotice(passport.source)).toContain("не подтверждает отсутствие обновлений");
  });
  it("does not imply full broad-course coverage for a reviewed subarea", () => {
    const { scope } = learnerFixture().unit!;
    expect(managedRtnCoverage(scope)).toContain("158 из 176");
    expect(managedRtnCoverage(scope)).toContain("учебный модуль");
    expect(managedRtnCoverage({ ...scope, kind: "full_bank" })).toBe("Охват вопросов не подтверждён");
  });
  it.each([0, 177, 158.5])("refuses invalid reviewed coverage %s", count => {
    expect(managedRtnCoverage({ ...learnerFixture().unit!.scope, question_count: count })).toBe("Охват вопросов не подтверждён");
  });
  it("uses the proven date meaning and does not invent a normative approval date", () => {
    const p = learnerFixture().unit!;
    expect(managedRtnDateRows({ ...p, dates: { ...p.dates, official_date_kind: "effective_from", official_approved_on: null } })[0].label).toBe("Банк применяется с");
    expect(isManagedRtnDate("2026-02-30")).toBe(false);
    expect(managedRtnDate("2024-02-29")).toBe("29.02.2024");
  });
});
