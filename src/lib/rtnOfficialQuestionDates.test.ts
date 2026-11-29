import { describe, expect, it } from "vitest";
import { rtnOfficialQuestionDates } from "./rtnOfficialQuestionDates";
const energy = { source_id: "69bb9b88-ac67-408f-9977-53a92afed950", source_revision_id: "9ece8edd-746e-4216-86a3-1c87f6d6f9fd", approved_on: null };
const b11 = { source_id: "b13b7a50-ed1b-41bd-aab7-a017e1869e6d", source_revision_id: "6cf84a8d-f38a-458a-9ac2-de6a15845dd3", approved_on: null };
const unknown = { approved_on: null, effective_from: null };
const different = "81000000-0000-4000-8000-000000000001";
describe("immutable official source date provenance", () => {
  it("pins the actual energy source/revision to Aug approval and September2026 applicability, independently from learning/upload dates", () => {
    const bank = { ...energy, effective_from: "2026-11-29", source_received_at: "2026-11-30T00:00:00Z", title: "Другой текст" };
    expect(rtnOfficialQuestionDates(bank)).toEqual({ approved_on: "2026-08-10", effective_from: "2026-09-01" });
    expect(bank.effective_from).toBe("2026-11-29");
  });
  it("pins actual B1 original approval but does not invent a catalogue/application date", () => {
    expect(rtnOfficialQuestionDates(b11)).toEqual({ approved_on: "2024-08-01", effective_from: null });
  });
  it("keeps the captured A1 original date unknown despite catalogue/title/release hints", () => {
    const bank = { source_id: "c8b8b3b6-39d7-430b-b198-b5073b0741b2", source_revision_id: "31f41b6d-b527-44a7-8a29-8d6f76ddde9b", approved_on: "2024-09-01", code: "А.1", title: "Вопросы с сентября2024", effective_from: "2026-11-22" };
    expect(rtnOfficialQuestionDates(bank)).toEqual(unknown);
  });
  it("requires both exact source and revision IDs rather than a revision alone or orphan metadata", () => {
    expect(rtnOfficialQuestionDates({ ...energy, source_id: different })).toEqual(unknown);
    expect(rtnOfficialQuestionDates({ ...b11, source_revision_id: energy.source_revision_id })).toEqual(unknown);
    expect(rtnOfficialQuestionDates({ ...energy, source_revision_id: null, approved_on: "2026-08-10" })).toEqual(unknown);
    expect(rtnOfficialQuestionDates({ ...energy, source_id: "", approved_on: "2026-08-10" })).toEqual(unknown);
  });
  it("never lends a known source old approval to a different new revision", () => {
    expect(rtnOfficialQuestionDates({ ...energy, source_revision_id: different, approved_on: "2026-08-10" })).toEqual(unknown);
  });
  it("chooses an unknown pending revision over a known current date without carrying legacy approval", () => {
    expect(rtnOfficialQuestionDates({ ...energy, pending_source_revision_id: different, approved_on: "2026-08-10" })).toEqual(unknown);
    expect(rtnOfficialQuestionDates({ ...b11, pending_source_revision_id: different, approved_on: "2024-08-01" })).toEqual(unknown);
  });
  it("uses a separately known pending revision and treats a same-ID pending marker as current", () => {
    expect(rtnOfficialQuestionDates({ ...energy, source_revision_id: different, pending_source_revision_id: energy.source_revision_id })).toEqual({ approved_on: "2026-08-10", effective_from: "2026-09-01" });
    expect(rtnOfficialQuestionDates({ ...b11, pending_source_revision_id: b11.source_revision_id })).toEqual({ approved_on: "2024-08-01", effective_from: null });
  });
  it("preserves other verified current approval metadata only and validates actual calendar dates", () => {
    const other = { source_id: different, source_revision_id: "81000000-0000-4000-8000-000000000002", approved_on: "2025-01-02" };
    expect(rtnOfficialQuestionDates(other)).toEqual({ approved_on: "2025-01-02", effective_from: null });
    expect(rtnOfficialQuestionDates({ ...other, approved_on: "2026-02-30" })).toEqual(unknown);
    expect(rtnOfficialQuestionDates({ ...other, pending_source_revision_id: "81000000-0000-4000-8000-000000000003" })).toEqual(unknown);
  });
});
