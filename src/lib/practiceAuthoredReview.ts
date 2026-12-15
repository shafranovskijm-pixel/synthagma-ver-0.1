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

const reviewed: readonly [sha256: string, code: string, graded: number, course: string, document: string][] = [
  ["b25d31a4034c3e25496f2815fade3b32d8a4c57e6a942940a2f91217080c18d8","Б.3",6,"168cd8e0-6c32-4f2c-ac6a-fc567649ab8d","23465f90-1e17-5a75-811f-7d698c91be2c"],
  ["fc56831d13cc433ff140d6f7f05a0163594df079e22b303d7c14cc65bf6f8c49","Б.4",6,"a78bfbe6-706b-4ac8-b2d8-e0d6b08761e6","44366307-be37-5bbd-8912-8dc0a6193cff"],
  ["b64308bc275e4b20cb5040c5380ab3d98366ec5e648c605d14eeae0961160f2f","Б.5",6,"58936fc0-6cf6-4903-9084-eb30f3cd3a67","47e58c7c-5643-5a64-95be-9536962b9e92"],
  ["7fccd993eea02760907c6aabe2f293c1a2c172e1310a5c93dc0e1a1f06ebe19e","Б.6",6,"e0b9a2fc-2623-4b5b-bc80-96346c5a0cad","ca5bf08e-21e1-558e-85b1-4d22d35e26d2"],
  ["a643bb89b199bcc986d54d16374ae08e12cf053e240cd61fc72a2ebdaa9ba7f9","Б.7",6,"95920700-642d-4020-8fc5-19f0de71ba74","8429d573-8a21-50e1-b116-d341d2c7bf6f"],
  ["fc8c26cea06f408725820ad1e6208b522ae3669c78553484633b05e4b57d756a","Б.8",6,"f6912690-77f4-4325-bfda-6749abe92a11","aee2db55-5c0e-5998-8758-30d4e220c644"],
  ["e87fd096df7efa74406b48d949cae83edff61b1f582bc18c4161537dc657d5a6","Б.10",6,"59ce1164-208b-4f99-98c8-652fb0770cbd","66389e19-f434-51ec-8ccb-c3691f33e66e"],
  ["d540b781739b2e938805269e3858f6ae42bd0b89a43c7da934a8ebbd684a6715","Б.12",6,"7d98d2f1-60f7-4d1f-8daf-21f71688c1f5","56e0d8ff-607b-540b-8883-e7745c8113cf"],
  ["cdecd47222d4ddd23de562f4381ab5ee39f38031b596131e6b6cc619a043eed3","Минприроды № 755",5,"205d29f9-09cf-4787-9971-1ca512601f15","e60070f3-e59e-5670-be0d-cb6fb2c6ef76"],
  ["453903b7507dd04deb40c010f8bb923a5d75fcd4f732fc8c01f93b73fe8a098f","МЧС № 596, прил. 5",5,"94941683-7564-4d63-b19d-6fca1600c3c6","7c0c5cd4-19cd-5a8a-8d86-bd88d61bec22"],
  ["a446fbd0e81533197f82ad86a2b6250a24499985bd4b6a57048d876379f94f65","ОКПДТР 105432",5,"75d7f2be-83bc-4609-bca8-e07cc8cf56bc","94635055-0506-530d-900b-f099a8482861"],
  ["10d100191182c188aa81e7e1eaf5f36db74761ae8c678f8f22c4b26e660a5c39","Б.11",18,"42b745e8-c5d0-4242-a3a5-fa0f364c6a0d","c133d644-b9ca-59d9-be8a-188e276272ec"],
  ["b36638de44d190954305034bb135be977cdfcec412db7135d804e1d9bc0de279","МЧС № 596, прил. 3",5,"d3afb1df-f7b9-432c-b20e-d7120fe249bd","dd4170b9-29bb-508a-84a4-c49f1b20c36e"],
  ["4dd90e5895ebf77e722615456b5b981782dd52049e91f5368fab1c1ebd2b2b80","МЧС № 596, прил. 4",50,"2c333f8c-4eb5-4a24-8e49-67b5ffd35072","a9ed05a4-24a2-502e-8df0-7b8f7bed1a5a"],
];

const sources: readonly WorkbookRelease[] = releaseIndex;

export function authoredReview(r: WorkbookRelease) {
  if (r.archived || r.kind !== "authored" || r.expires !== "2027-01-01T00:00:00+03:00" ||
      r.total !== r.graded || r.readingDocument || r.clarificationDocument) return;
  const approved = reviewed.find(([hash]) => hash === r.sha256);
  if (!approved || approved[1] !== r.code || approved[2] !== r.total ||
      approved[3] !== r.course || approved[4] !== r.document) return;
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
