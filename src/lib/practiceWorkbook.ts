import { releaseIndex } from "./practiceReleaseIndex";
import { classifiedCourseOrigin } from "./courseClassification";
import { readingNoteFor } from "./practiceReadingNotes";

// A private self-study document is loaded only by the enrolled course.
// Registry entries contain identifiers and hashes, never assessment answers.
export const WORKBOOK_TYPE = "practice_workbook_v1";
export interface WorkbookRelease {
  document: string;
  readingDocument?: string;
  course: string;
  code: string;
  sha256: string;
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

export function availableWorkbooks(courseId: string, documents: DocumentRef[], title?: string, parent?: string | null) {
  const books: WorkbookRelease[] = [];
  // A copied course needs an identified source, an unchanged programme name
  // and its own readable assignment. Never fetch documents across courses.
  const origin = title === undefined ? courseId : classifiedCourseOrigin(title, courseId, parent);
  if (!origin) return books;
  const direct = origin === courseId.toLowerCase();
  // Mirror the workbook reader's NULL-file requirement, including the supplement.
  const local = documents.filter(d => d.id && d.course_id === courseId && d.visible_to_students === true && d.file_url == null);
  for (const release of releases) {
    if (release.course !== origin || books.some(b => b.code === release.code)) continue;
    const found = local.filter(d => direct
      ? d.id === release.document && (d.documentType === undefined || d.documentType === WORKBOOK_TYPE)
      : d.documentType === WORKBOOK_TYPE && !!release.label && d.name === release.label);
    if (found.length !== 1) continue;
    const assigned = direct ? release : {...release, course: courseId, document: found[0].id};
    const reading = release.sha256 === readingIndex.base ? local.filter(d =>
      d.documentType === WORKBOOK_TYPE &&
      d.name === readingIndex.label && (direct ? d.id === readingIndex.document : d.id !== assigned.document)) : [];
    books.push(reading.length === 1 ? {...assigned, readingDocument:reading[0].id} : assigned);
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
  observedAt: string; reviewDue: string; expires: string; cards: Card[];
};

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
export const isExercise = (c: Card): c is Exercise => "choices" in c;
export const matchesSolution = (exercise: Exercise, selected: number[]) =>
  selected.length === exercise.solution.length && exercise.solution.every(i => selected.includes(i));

async function sha256(body: string) {
  const bytes = new TextEncoder().encode(body);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,"0")).join("");
}

export async function readWorkbook(body: string, release: WorkbookRelease, readingBody?: string): Promise<Workbook> {
  const hash = await sha256(body);
  if (hash !== release.sha256) throw Error("workbook_revision_mismatch");
  const book = JSON.parse(body) as Workbook;
  if (release.expires !== undefined && book.expires !== release.expires) throw Error("workbook_expiry_mismatch");
  const authored = book.kind === "authored";
  const seen = new Set<number>();
  if (book.schema !== 1 || book.code !== release.code || authored !== (release.kind === "authored") ||
      !book.revision || !Number.isFinite(Date.parse(book.observedAt)) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(book.reviewDue) || !Number.isFinite(Date.parse(book.expires)) ||
      (!authored && (!/^https:\/\/(?:www\.)?gosnadzor\.ru\//.test(book.source || "") ||
        !/^[a-f0-9]{64}$/.test(book.sourceHash || ""))) ||
      !Array.isArray(book.cards) || !book.cards.some(isExercise) ||
      (release.graded !== undefined && book.cards.filter(isExercise).length !== release.graded) ||
      !book.cards.every(card => {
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
  return book;
}

export function validCitation(ref: Citation) {
  if (!ref?.citation?.trim() || !ref.url || /[\s\\]/.test(ref.url)) return false;
  return /^https:\/\/minjust\.consultant\.ru\/files\/\d+#page=[1-9]\d*$/.test(ref.url)
    || /^https?:\/\/publication\.pravo\.gov\.ru\/(?:file\/pdf\?eoNumber=|document\/|Document\/View\/)\d{16}(?:#page=[1-9]\d*)?$/.test(ref.url)
    || /^https:\/\/www\.consultant\.ru\/document\/cons_doc_LAW_\d+\/(?:[0-9a-f]{40}\/)?(?:#[a-zA-Z0-9_-]+)?$/.test(ref.url);
}

export type DrillState = { current: number; results: Record<number, boolean>; saved: number[] };
export function restoreDrill(book: Workbook, key?: string): DrillState {
  const empty: DrillState = {current: 1, results: {}, saved: []};
  if (!key) return empty;
  try {
    const stored = JSON.parse(localStorage.getItem(key) || "null");
    if (!stored) return empty;
    const state: DrillState = { ...empty, results: {}, saved: [] };
    for (const card of book.cards) {
      const no = card.number;
      if (stored.current === no) state.current = no;
      if (isExercise(card) && typeof stored.results?.[no] === "boolean") state.results[no] = stored.results[no];
      if (Array.isArray(stored.saved) && stored.saved.includes(no)) state.saved.push(no);
    }
    return state;
  } catch { return empty; }
}
