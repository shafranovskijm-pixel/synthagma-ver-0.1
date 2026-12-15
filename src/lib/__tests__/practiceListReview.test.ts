import { describe, expect, it } from "vitest";
import { releaseIndex } from "@/lib/practiceReleaseIndex";
import { answerDeadline, listedReview } from "@/lib/practiceListReview";
import { verifiedAnswerReview, type Workbook, type WorkbookRelease } from "@/lib/practiceWorkbook";

const rows: readonly WorkbookRelease[] = releaseIndex;
const decisions = new Set([
  "60dbcfde0718ad34a39200f4d8f48433ec3bc3ff964e6c532dcee90c8482cb92",
  "4ec4d81ee6935083ec9a78717036b7334b9ab867a021a42ee12967e2321016bd",
  "0940256fe91ff367f84d38e3da886cbb8e387ad91565444b30fbc7cad0f1e9e8",
  "10f7c2b8591f29570e788af5bf1759b593d2eccd9e44b692684c54a424b23735",
  "47f852e9a1885a81ab12c3422972ba45111d10a2b9c4880bc420dfdeaf719897",
  "1c31190f82dd8f134abdcc90c40a192042c4aa6e12949c6740d3e4887ea1ea61",
]);
const limit = "2027-03-01T00:00:00+03:00";

describe("Calendar of training answers for the reviewed original PDFs", () => {
  it("keeps source verification separate and does not transfer review to new editions", () => {
    for (const r of rows) {
      const current = decisions.has(r.sha256) && !rows.some(next => next.supersedes === r.sha256);
      if (!current) {
        expect(listedReview(r)).toBeUndefined();
        if (r.kind === "official") expect(answerDeadline(r)).toBe(r.expires);
        continue;
      }
      expect(listedReview(r)?.reviewDue).toBe(r.code === "Б.2.1" ? "2026-12-09" : "2026-12-11");
      expect(r.expires).toBe("2026-12-31T21:00:00Z");
      expect(answerDeadline(r)).toBe(limit);
    }
    expect(rows.filter(r => decisions.has(r.sha256))).toHaveLength(decisions.size);
    expect(Date.parse(limit)).toBe(Date.parse("2027-02-28T21:00:00Z"));
  });
  it("refuses copies, archives, unverified books and mismatched metadata", () => {
    for (const r of rows.filter(item => decisions.has(item.sha256))) {
      for (const diff of [
        {course:"other"},{document:"other"},{archived:true},{kind:"authored" as const},
        {total:1},{graded:1},{sha256:"0".repeat(64)},{code:"copy"},{expires:limit},
        {readingDocument:"other"},{clarificationDocument:"other"},{supersedes:"other"},
      ]) expect(listedReview({...r, ...diff})).toBeUndefined();
      const untrusted = {code:r.code, expires:r.expires, cards:new Array(r.total),
        reviewDue:"2026-12-11", validUntil:limit} as unknown as Workbook;
      expect(verifiedAnswerReview(untrusted,r)).toBeUndefined();
    }
  });
});
