import { describe, it, expect } from "vitest";
import { releaseIndex } from "@/lib/practiceReleaseIndex";
import { authoredReview, practiceDeadline } from "@/lib/practiceAuthoredReview";
import { verifiedAnswerReview, type Workbook, type WorkbookRelease } from "@/lib/practiceWorkbook";

describe("Manual review of self-study answers", () => {
  const rows: readonly WorkbookRelease[] = releaseIndex;
  const known = rows.find(r => r.sha256 === "b25d31a4034c3e25496f2815fade3b32d8a4c57e6a942940a2f91217080c18d8")!;
  it("never transfers to a copy, a different file, another course or an archive", () => {
    for (const change of [
      { course: "copy" }, { document: "another" }, { sha256: "0".repeat(64) },
      { code: "another" }, { archived: true }, { graded: 1234 }, { total: 1234 },
      { kind: "official" as const }, { expires: "2027-04-01T00:00:00+03:00" },
      { readingDocument: "extra" }, { clarificationDocument: "extra" },
    ]) {
      const candidate = {...known,...change};
      expect(authoredReview(candidate)).toBeUndefined();
      expect(practiceDeadline(candidate)).toBe(candidate.expires);
    }
  });
  it("keeps the original file deadline, even when a later decision is available", () => {
    expect(known.expires).toBe("2027-01-01T00:00:00+03:00");
    const future = rows.some(x => x.supersedes === known.sha256);
    expect(practiceDeadline(known)).toBe(future ? known.expires : "2027-03-01T00:00:00+03:00");
    expect(verifiedAnswerReview({ kind: "authored", code: known.code, expires: known.expires,
      reviewDue: "2026-12-19", cards: new Array(known.total) } as Workbook, known)).toBeUndefined();
  });
  it("does not affect regulator lists, superseded files or the March exclusion", () => {
    for (const r of rows) {
      if (r.kind === "official" || rows.some(s => s.supersedes === r.sha256)) {
        expect(authoredReview(r)).toBeUndefined();
        expect(practiceDeadline(r)).toBe(r.expires);
      }
      const decision = authoredReview(r);
      if (decision) {
        expect(Date.parse(decision.validUntil)).toBe(Date.parse("2027-02-28T21:00:00Z"));
        expect(Date.parse(decision.reviewDue) - Date.parse(decision.checkedOn)).toBe(7 * 86400000);
      }
    }
  });
});
