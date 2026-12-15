import { acceptsClarifications, applyClarifications, clarificationIndex } from "./practiceClarifications";
import { isExercise } from "./drillState";
import { releaseIndex } from "./practiceReleaseIndex";
import { authoredReview } from "./practiceAuthoredReview";
import { listedReview } from "./practiceListReview";
import { classifiedCourseOrigin } from "./courseClassification";
import { readingNoteFor } from "./practiceReadingNotes";

// A private self-study document is loaded only by the enrolled course.
// Registry entries contain identifiers and hashes, never assessment answers.
export const WORKBOOK_TYPE = "practice_workbook_v1";
export interface WorkbookRelease {
  document: string;
  readingDocument?: string;
  clarificationDocument?: string;
  course: string;
  code: string;
  sha256: string;
  supersedes?: string;
  releasedOn?: string;
  // Derived from the registry and visible documents in this exact course.
  previous?: WorkbookRelease[];
  archived?: boolean;
  expires?: string;
  name?: string;
  label?: string;
  graded?: number;
  total?: number;
  kind?: "authored" | "official";
}
type DocumentRef = {id: string; course_id: string; name?: string; documentType?: string; visible_to_students?: boolean; file_url?: string | null};
const releases: readonly WorkbookRelease[] = releaseIndex;
// Only the digest and assignment of the supplement are public. The questions
// are fetched under the same enrolled-course policy as the main workbook.
const readingIndex = {
  base: "1c4804a1751f00d0bf649b1e4c6f8a328f786de9054c168e3377edee30e9c23f",
  document: "08c1237a-9b54-4a5b-8ecb-11e135594172",
  label: "Б.2.1 · Дополнение к перечню для чтения",
  sha256: "1ef024df4e93cabc3ab401d379cb58d984cd49b44c293a4e480c1eb38c47f4a6",
};

// A version is superseded even in a copy that only has its old document.
// Validate the complete registry chain before filtering by local availability.
function newestFirst(group: WorkbookRelease[]): WorkbookRelease[] {
  const byHash = new Map<string, WorkbookRelease>();
  const documents = new Set<string>();
  const replaced = new Set<string>();
  for (const r of group) {
    if (!/^[a-f0-9]{64}$/.test(r.sha256) || byHash.has(r.sha256) ||
        !r.document || documents.has(r.document)) return [];
    if (r.releasedOn !== undefined) {
      const date = Date.parse(r.releasedOn + "T00:00:00Z");
      if (!Number.isFinite(date) || new Date(date).toISOString().slice(0,10) !== r.releasedOn) return [];
    }
    if (r.supersedes !== undefined) {
      if (replaced.has(r.supersedes)) return []; // two successors of one edition
      replaced.add(r.supersedes);
    }
    byHash.set(r.sha256, r);
    documents.add(r.document);
  }
  const ordered = group.filter(r => !replaced.has(r.sha256));
  if (ordered.length !== 1) return [];
  let current = ordered[0];
  while (current.supersedes !== undefined) {
    const older = byHash.get(current.supersedes);
    if (!older || ordered.length >= group.length ||
        (older.releasedOn && current.releasedOn && older.releasedOn > current.releasedOn)) return [];
    ordered.push(older);
    current = older;
  }
  return ordered.length === group.length ? ordered : [];
}

// Use the complete validated history, even when a course copy has only one
// readable document. Same-day releases keep distinct and stable numbers.
export function practiceEditionNumber(release: Pick<WorkbookRelease, "code" | "sha256">) {
  const matches = releases.filter(r => r.code === release.code && r.sha256 === release.sha256);
  if (matches.length !== 1) return;
  const chain = newestFirst(releases.filter(r => r.course === matches[0].course && r.code === release.code));
  const index = chain.indexOf(matches[0]);
  if (index >= 0) return chain.length - index;
}

export function availableWorkbooks(courseId: string, documents: DocumentRef[], title?: string, parent?: string | null) {
  const books: WorkbookRelease[] = [];
  // A copied course needs an identified source, an unchanged programme name
  // and its own readable assignment. Never fetch documents across courses.
  const origin = title === undefined ? courseId : classifiedCourseOrigin(title, courseId, parent);
  if (!origin) return books;
  const direct = origin === courseId.toLowerCase();
  // Mirror the workbook reader's NULL-file requirement, including the supplement.
  const local = documents.filter(d => d.id && d.course_id === courseId && d.visible_to_students === true && d.file_url == null);
  const groups = new Map<string, WorkbookRelease[]>();
  const labels = new Map<string, number>();
  for (const r of releases) {
    if (r.course !== origin) continue;
    if (!groups.has(r.code)) groups.set(r.code, []);
    groups.get(r.code)!.push(r);
    if (r.label) labels.set(r.label, (labels.get(r.label) ?? 0) + 1);
  }
  for (const group of groups.values()) {
    const versions = newestFirst(group);
    const visible: WorkbookRelease[] = [];
    for (const release of versions) {
      // Copies have local IDs. Never guess a hash for an ambiguous label.
      if (!direct && (!release.label || labels.get(release.label) !== 1)) continue;
      const found = local.filter(d => direct
        ? d.id === release.document && (d.documentType === undefined || d.documentType === WORKBOOK_TYPE)
        : d.documentType === WORKBOOK_TYPE && d.name === release.label);
      if (found.length !== 1) continue;
      const assigned = {...release, course: courseId, document: found[0].id};
      if (release !== versions[0]) assigned.archived = true;
      const reading = release.sha256 === readingIndex.base ? local.filter(d =>
        d.documentType === WORKBOOK_TYPE &&
        d.name === readingIndex.label && (direct ? d.id === readingIndex.document : d.id !== assigned.document)) : [];
      if (reading.length === 1) assigned.readingDocument = reading[0].id;
      if (!assigned.archived && acceptsClarifications(assigned.sha256)) {
        const feedback = local.filter(d => d.documentType === WORKBOOK_TYPE &&
          d.name === clarificationIndex.label && d.id !== assigned.document &&
          (direct ? d.id === clarificationIndex.document : d.id !== clarificationIndex.document));
        if (feedback.length === 1) assigned.clarificationDocument = feedback[0].id;
      }
      visible.push(assigned);
    }
    if (!visible.length) continue;
    const [first, ...previous] = visible;
    books.push(previous.length ? {...first, previous} : first);
  }
  return books;
}

export function findWorkbook(courseId: string, documents: DocumentRef[]) {
  return availableWorkbooks(courseId, documents)[0];
}

type Citation = {citation: string; url: string};
export type Reading = {number: number; sourceNumber?: number; prompt: string; page: number;
  note?: { why: string; sources: Citation[] }};
export type Exercise = Reading & {
  context: string | null;
  choices: string[];
  solution: number[];
  why: string;
  sources: {citation: string; url: string}[];
};
export type Card = Reading | Exercise;
export type Workbook = {
  schema: number; code: string; revision: string; source?: string; sourceHash?: string;
  total?: number; kind?: "authored" | "official";
  addedChecks?: number[];
  clarifiedCount?: number;
  observedAt: string; reviewDue: string; expires: string; cards: Card[];
};

// Older editions used sparse PDF numbers and appended their reading cards.
// Never interpret a previous browser slot as the same slot in a newer book.
export type PracticeReference = {
  code: string; hash: string; sourceNumber: number; page: number; prompt: string;
};
export function locatePracticeReference(book: Workbook, target?: PracticeReference) {
  if (!target || !target.hash || book.kind === "authored" ||
      book.sourceHash !== target.hash || book.code !== target.code) return;
  return book.cards.find(c => (c.sourceNumber ?? c.number) === target.sourceNumber &&
    c.page === target.page && c.prompt === target.prompt)?.number;
}

// A catalogue heading, a download and a publication are different events.
// Only identify an approval for the exact official PDF carrying its stamp.
export function sourceApproval(book: Pick<Workbook, "kind" | "code" | "sourceHash">) {
  if (book.kind === "authored") return;
  if (book.code === "Б.1.1" && book.sourceHash === "3958886072a2f6781c29e4a23cbd6c9bc4cb6d6aa5590912bf50ffb55635ef53")
    return {date: "2024-08-01", order: "72-рп"};
  if (book.code === "Б.2.1" && book.sourceHash === "0f184dbaf5a992651b90197895a91b5b906662ea57910508e3775755da98776a")
    return {date: "2024-07-30", order: "70-рп"};
  if (book.code === "Б.9.1" && book.sourceHash === "a4e7c18b0465b82b32f2c1ad82d8943fd7829d48c99952ecccfc05973751ddd4")
    return {date: "2024-07-10", order: "54-рп"};
}
export { isExercise, restoreDrill, type DrillState } from "./drillState";
export const matchesSolution = (exercise: Exercise, selected: number[]) =>
  selected.length === exercise.solution.length && exercise.solution.every(i => selected.includes(i));

async function sha256(body: string) {
  const bytes = new TextEncoder().encode(body);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,"0")).join("");
}

// Only a validated in-memory workbook can receive a later editorial decision.
// A field in an uploaded JSON file can never provide this authority.
const reviewedHashes = new WeakMap<Workbook, string>();
export function verifiedAnswerReview(book: Workbook, release: WorkbookRelease) {
  if (reviewedHashes.get(book) !== release.sha256 || book.expires !== release.expires ||
      book.code !== release.code || book.cards.length !== release.total) return;
  if (book.kind !== "authored") return listedReview(release, book);
  if (book.reviewDue !== "2026-12-19") return;
  return authoredReview(release);
}

export async function readWorkbook(body: string, release: WorkbookRelease, readingBody?: string, clarificationBody?: string): Promise<Workbook> {
  const hash = await sha256(body);
  if (hash !== release.sha256) throw Error("workbook_revision_mismatch");
  const book = JSON.parse(body) as Workbook;
  if (release.expires !== undefined && book.expires !== release.expires) throw Error("workbook_expiry_mismatch");
  const authored = book.kind === "authored";
  // The original oil workbook has sparse PDF numbers plus an optional reader.
  // Its successors are standalone and must contain every source slot, in order.
  const fullOil = release.code === "Б.2.1" && release.supersedes !== undefined;
  if (fullOil && (authored || hash === readingIndex.base || release.readingDocument ||
      readingBody !== undefined || !Number.isSafeInteger(release.total) || book.total !== release.total ||
      !Array.isArray(book.cards) || book.cards.length !== release.total)) throw Error("workbook_invalid");
  const seen = new Set<number>();
  if (book.addedChecks !== undefined && (!fullOil || !Array.isArray(book.addedChecks)
      || !book.addedChecks.length || book.addedChecks.length > book.cards.length
      || !book.addedChecks.every((n,i,list) => Number.isSafeInteger(n) && n > (i ? list[i-1] : 0)
        && n <= book.cards.length && book.cards[n-1]?.number === n && isExercise(book.cards[n-1]))))
    throw Error("workbook_changes_invalid");
  if (book.schema !== 1 || book.code !== release.code || authored !== (release.kind === "authored") ||
      !book.revision || !Number.isFinite(Date.parse(book.observedAt)) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(book.reviewDue) || !Number.isFinite(Date.parse(book.expires)) ||
      (!authored && (!/^https:\/\/(?:www\.)?gosnadzor\.ru\//.test(book.source || "") ||
        !/^[a-f0-9]{64}$/.test(book.sourceHash || ""))) ||
      !Array.isArray(book.cards) || !book.cards.some(isExercise) ||
      (release.graded !== undefined && book.cards.filter(isExercise).length !== release.graded) ||
      !book.cards.every((card, i) => {
        if (fullOil && (card.number !== i + 1 ||
            (card.sourceNumber !== undefined && card.sourceNumber !== card.number))) return false;
        if (!Number.isSafeInteger(card.number) || card.number < 1 || card.number > (book.total ?? book.cards.length) ||
          seen.has(card.number) || !Number.isSafeInteger(card.page) || card.page < 0 ||
          typeof card.prompt !== "string" || !card.prompt.trim()) return false;
        seen.add(card.number);
        if (!isExercise(card)) return !("solution" in card) && (!card.note || !!card.note.why && card.note.sources.every(validCitation));
        return !!card.why && !!card.sources?.length && card.sources.every(validCitation) &&
          card.choices.length >= 2 && card.choices.every(x => typeof x === "string" && x.trim()) &&
          new Set(card.choices).size === card.choices.length &&
          card.solution.length > 0 && new Set(card.solution).size === card.solution.length &&
          card.solution.every(a => Number.isInteger(a) && !!card.choices[a]);
      })) throw Error("workbook_invalid");
  // A subset retains the numbers in the original PDF. Navigation uses
  // sequential local keys only within this immutable digest.
  book.cards = book.cards.map((card, i) => {
    const note = !isExercise(card) ? readingNoteFor(hash, card.number) : undefined;
    if (note && (!note.sources.length || !note.sources.every(validCitation))) throw Error("invalid_reading_note");
    return {...card, number:i+1, sourceNumber:card.number, ...(note && {note})};
  });
  if (release.readingDocument) {
    if (hash !== readingIndex.base || !readingBody || await sha256(readingBody) !== readingIndex.sha256)
      throw Error("reading_revision_mismatch");
    const extra = JSON.parse(readingBody);
    if (extra.schema !== 1 || extra.base !== hash || extra.source !== book.sourceHash ||
        !Array.isArray(extra.reading) || extra.reading.length + book.cards.length !== book.total)
      throw Error("reading_source_mismatch");
    // Keep the original local slots intact. Appending in source order gives
    // each new bookmark a stable slot without moving any previously saved one.
    let previous = 0;
    for (const {number, page, text} of extra.reading) {
      if (!Number.isSafeInteger(number) || number <= previous || number > book.total! || seen.has(number) ||
          !Number.isSafeInteger(page) || page < 1 || typeof text !== "string" || !text.trim())
        throw Error("invalid_reading_entry");
      book.cards.push({number:book.cards.length+1, sourceNumber:number, page, prompt:text});
      previous = number;
    }
  }
  // This signed-off pair predates the change list in the document format.
  // Only the reviewed successor appends cases 7–18. Never infer additions
  // from a larger total or accept a change list supplied by authored JSON.
  if (authored && release.code === "Б.11" &&
      hash === "10d100191182c188aa81e7e1eaf5f36db74761ae8c678f8f22c4b26e660a5c39" &&
      release.supersedes === "d5c841dbdbd0a2abde85655cb6f8d2c055f5c133c75528f3fe14219a106993be") {
    book.addedChecks = [7,8,9,10,11,12,13,14,15,16,17,18];
  }
  const review = authored ? book.reviewDue === "2026-12-19" && authoredReview(release)
    : listedReview(release, book);
  if (review && book.cards.length === release.total) {
    reviewedHashes.set(book, hash);
  }
  delete book.clarifiedCount;
  return withWorkbookClarifications(book, release, clarificationBody);
}

// Only for the already verified edition. A supplement can change feedback,
// never the questions, their order or the learner's progress identity.
export async function withWorkbookClarifications(book: Workbook, release: WorkbookRelease, clarificationBody?: string): Promise<Workbook> {
  const hash = release.sha256;
  if (release.clarificationDocument && !release.archived && acceptsClarifications(hash) &&
      clarificationBody && await sha256(clarificationBody) === clarificationIndex.sha256) {
    const annotated = applyClarifications(book, hash, JSON.parse(clarificationBody));
    if (verifiedAnswerReview(book, release)) reviewedHashes.set(annotated, hash);
    return annotated;
  }
  return book;
}

export function validCitation(ref: Citation) {
  if (!ref?.citation?.trim() || !ref.url || /[\s\\]/.test(ref.url)) return false;
  return /^https:\/\/minjust\.consultant\.ru\/files\/\d+#page=[1-9]\d*$/.test(ref.url)
    || /^https?:\/\/publication\.pravo\.gov\.ru\/(?:file\/pdf\?eoNumber=|document\/|Document\/View\/)\d{16}(?:#page=[1-9]\d*)?$/.test(ref.url)
    || /^https:\/\/www\.consultant\.ru\/document\/cons_doc_LAW_\d+\/(?:[0-9a-f]{40}\/)?(?:#[a-zA-Z0-9_-]+)?$/.test(ref.url);
}
