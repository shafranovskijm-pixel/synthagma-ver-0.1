import { acceptsClarifications, clarificationIndex } from "./practiceClarifications";
import { practiceDeadline as authoredDeadline } from "./practiceAuthoredReview";
import { releaseIndex } from "./practiceReleaseIndex";
import type { Workbook, WorkbookRelease } from "./practiceWorkbook";

// This editorial decision concerns the training answers only. It must never
// advance a regulator check, the PDF date, or a copy's original deadline.
type Entry = {
  code: string; course: string; document: string; sha: string; original: string;
  graded: number; total: number; due: string; observed: string;
};
const signedOff: readonly Entry[] = [
  {"code":"Б.9.1","course":"3ef04715-2be1-4981-a5c1-c84e6b57087c","document":"a9c0108e-ee7d-5340-8a44-94a13bc60b49","sha":"60dbcfde0718ad34a39200f4d8f48433ec3bc3ff964e6c532dcee90c8482cb92","original":"a4e7c18b0465b82b32f2c1ad82d8943fd7829d48c99952ecccfc05973751ddd4","graded":117,"total":131,"due":"2026-12-11","observed":"2026-12-04T16:53:22.574Z"},
  {"code":"Б.9.3","course":"3ef04715-2be1-4981-a5c1-c84e6b57087c","document":"03c82cee-b700-4f23-ac8f-d4ce8c9a6906","sha":"4ec4d81ee6935083ec9a78717036b7334b9ab867a021a42ee12967e2321016bd","original":"7b99548c3efbcf7eac17172ca31820b11ae05bd4b57b75945284950fe0114c13","graded":221,"total":226,"due":"2026-12-11","observed":"2026-12-06T19:26:43.517Z"},
  {"code":"Б.9.5","course":"3ef04715-2be1-4981-a5c1-c84e6b57087c","document":"04f3b7fd-9422-5e41-8ba1-88509efaa18e","sha":"0940256fe91ff367f84d38e3da886cbb8e387ad91565444b30fbc7cad0f1e9e8","original":"444abad937eb3c551cff7f8107503aac5d532d255327cdaf40aa7df21ed030dd","graded":147,"total":173,"due":"2026-12-11","observed":"2026-12-04T16:53:22.574Z"},
  {"code":"Б.9.6","course":"3ef04715-2be1-4981-a5c1-c84e6b57087c","document":"22c20b32-2421-5f18-84b4-a56899365851","sha":"10f7c2b8591f29570e788af5bf1759b593d2eccd9e44b692684c54a424b23735","original":"e17793950c5e0f196df28b4a5bf0e021eba90068d4441aa220b7d24b96db9e94","graded":305,"total":324,"due":"2026-12-11","observed":"2026-12-04T16:53:22.574Z"},
  {"code":"Б.9.8","course":"3ef04715-2be1-4981-a5c1-c84e6b57087c","document":"86740d43-1114-5c72-8a95-ee28aab474a8","sha":"47f852e9a1885a81ab12c3422972ba45111d10a2b9c4880bc420dfdeaf719897","original":"e49baae11b834e75c58055d53b5b17fc02c15bf7cb07b6310c729014f6b6fb0b","graded":87,"total":116,"due":"2026-12-11","observed":"2026-12-04T16:53:22.574Z"},
  {"code":"Б.2.1","course":"288b7e15-c73f-4ec4-9575-7597ba41963d","document":"a9e4d8af-68d7-5c5b-83fb-ecef2207f367","sha":"1c31190f82dd8f134abdcc90c40a192042c4aa6e12949c6740d3e4887ea1ea61","original":"0f184dbaf5a992651b90197895a91b5b906662ea57910508e3775755da98776a","graded":385,"total":405,"due":"2026-12-09","observed":"2026-12-06T21:17:43.968Z"},
];
const registry: readonly WorkbookRelease[] = releaseIndex;

export function listedReview(release: WorkbookRelease, book?: Workbook) {
  if (release.archived || release.kind !== "official" || release.readingDocument ||
      release.expires !== "2026-12-31T21:00:00Z") return;
  const entry = signedOff.find(e => e.sha === release.sha256);
  if (!entry || entry.code !== release.code || entry.course !== release.course ||
      entry.document !== release.document || entry.total !== release.total ||
      entry.graded !== release.graded) return;
  if (release.clarificationDocument && (!acceptsClarifications(entry.sha) ||
      release.clarificationDocument !== clarificationIndex.document)) return;
  const source = registry.find(r => r.sha256 === entry.sha);
  if (!source || source.course !== entry.course || source.document !== entry.document ||
      source.code !== entry.code || source.total !== entry.total || source.graded !== entry.graded ||
      source.expires !== release.expires || source.kind !== release.kind ||
      source.supersedes !== release.supersedes || registry.some(r => r.supersedes === entry.sha)) return;
  if (book && (book.kind === "authored" || book.sourceHash !== entry.original ||
      book.code !== entry.code || book.observedAt !== entry.observed || book.reviewDue !== entry.due ||
      book.expires !== release.expires || book.cards.length !== entry.total)) return;
  return {
    checkedOn: "2026-12-15",
    reviewDue: entry.due,
    validUntil: "2027-03-01T00:00:00+03:00",
  };
}

export function answerDeadline(release: WorkbookRelease) {
  return listedReview(release)?.validUntil ?? authoredDeadline(release);
}
