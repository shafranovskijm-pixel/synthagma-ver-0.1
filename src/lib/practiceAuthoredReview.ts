import { releaseIndex } from "./practiceReleaseIndex";
import type { WorkbookRelease } from "./practiceWorkbook";

// Manual review of the exact authored editions in the original courses.
// No sliding deadlines. The published file and the identity of its marks stay unchanged.
// The question-list currency of a regulator is a separate check, never granted here.
const decemberReview = Object.freeze({
  checkedOn: "2026-12-15",
  reviewDue: "2026-12-22",
  validUntil: "2027-03-01T00:00:00+03:00",
});

const reviewed: readonly [string, string, number][] = [
  ["b25d31a4034c3e25496f2815fade3b32d8a4c57e6a942940a2f91217080c18d8","Б.3",6],
  ["fc56831d13cc433ff140d6f7f05a0163594df079e22b303d7c14cc65bf6f8c49","Б.4",6],
  ["b64308bc275e4b20cb5040c5380ab3d98366ec5e648c605d14eeae0961160f2f","Б.5",6],
  ["7fccd993eea02760907c6aabe2f293c1a2c172e1310a5c93dc0e1a1f06ebe19e","Б.6",6],
  ["a643bb89b199bcc986d54d16374ae08e12cf053e240cd61fc72a2ebdaa9ba7f9","Б.7",6],
  ["fc8c26cea06f408725820ad1e6208b522ae3669c78553484633b05e4b57d756a","Б.8",6],
  ["e87fd096df7efa74406b48d949cae83edff61b1f582bc18c4161537dc657d5a6","Б.10",6],
  ["d540b781739b2e938805269e3858f6ae42bd0b89a43c7da934a8ebbd684a6715","Б.12",6],
  ["cdecd47222d4ddd23de562f4381ab5ee39f38031b596131e6b6cc619a043eed3","Минприроды № 755",5],
  ["453903b7507dd04deb40c010f8bb923a5d75fcd4f732fc8c01f93b73fe8a098f","МЧС № 596, прил. 5",5],
  ["a446fbd0e81533197f82ad86a2b6250a24499985bd4b6a57048d876379f94f65","ОКПДТР 105432",5],
  ["10d100191182c188aa81e7e1eaf5f36db74761ae8c678f8f22c4b26e660a5c39","Б.11",18],
  ["b36638de44d190954305034bb135be977cdfcec412db7135d804e1d9bc0de279","МЧС № 596, прил. 3",5],
  ["4dd90e5895ebf77e722615456b5b981782dd52049e91f5368fab1c1ebd2b2b80","МЧС № 596, прил. 4",50],
];

const sources: readonly WorkbookRelease[] = releaseIndex;

export function authoredReview(r: WorkbookRelease) {
  if (r.archived || r.kind !== "authored" || r.expires !== "2027-01-01T00:00:00+03:00" ||
      r.total !== r.graded || r.readingDocument || r.clarificationDocument) return;
  const approved = reviewed.find(([hash]) => hash === r.sha256);
  if (!approved || approved[1] !== r.code || approved[2] !== r.total) return;
  // Never transfer a review to a copy, a different document or a superseded edition.
  const source = sources.find(entry => entry.sha256 === r.sha256);
  if (!source || source.document !== r.document || source.course !== r.course ||
      source.kind !== r.kind || source.code !== r.code || source.expires !== r.expires ||
      source.graded !== r.graded || source.total !== r.total ||
      sources.some(entry => entry.supersedes === r.sha256)) return;
  return decemberReview;
}

export function practiceDeadline(r: WorkbookRelease) {
  return authoredReview(r)?.validUntil ?? r.expires;
}
