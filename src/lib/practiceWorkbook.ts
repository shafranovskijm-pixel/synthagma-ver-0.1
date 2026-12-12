// A self-study document, separate from assessment questions and attempts.
// The client receives only the workbook available via enrolled-course RLS.
// Never use assessment keys, lesson submission APIs or a public asset here.
export const WORKBOOK_TYPE = "practice_workbook_v1";

export interface WorkbookRelease {
  document: string;
  course: string;
  code: string;
  sha256: string;
}

const releases: WorkbookRelease[] = [{
  document: "03c82cee-b700-4f23-ac8f-d4ce8c9a6906",
  course: "3ef04715-2be1-4981-a5c1-c84e6b57087c",
  code: "Б.9.3",
  sha256: "4ec4d81ee6935083ec9a78717036b7334b9ab867a021a42ee12967e2321016bd",
}];

export function findWorkbook(courseId: string, documents: {id: string; course_id: string; visible_to_students?: boolean}[]) {
  return releases.find(r => r.course === courseId && documents.some(d =>
    d.course_id === courseId && d.id === r.document && d.visible_to_students === true));
}

export type Reading = { number: number; prompt: string; page: number };
export type Exercise = Reading & {
  context: string | null;
  choices: string[];
  solution: number[];
  why: string;
  sources: {citation: string; url: string}[];
};
export type Card = Reading | Exercise;
export type Workbook = {
  schema: number; code: string; revision: string; source: string; sourceHash: string;
  observedAt: string; reviewDue: string; expires: string; cards: Card[];
};
export const isExercise = (c: Card): c is Exercise => "choices" in c;
export const matchesSolution = (exercise: Exercise, selected: number[]) =>
  selected.length === exercise.solution.length && exercise.solution.every(i => selected.includes(i));

export async function readWorkbook(body: string, release: WorkbookRelease): Promise<Workbook> {
  const bytes = new TextEncoder().encode(body);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,"0")).join("");
  if (hash !== release.sha256) throw Error("workbook_revision_mismatch");
  // Only reviewed and pinned text is rendered. Never interpret document HTML.
  const book = JSON.parse(body) as Workbook;
  if (book.schema !== 1 || book.code !== release.code || !Number.isFinite(Date.parse(book.expires)) ||
    !/^https:\/\/www\.gosnadzor\.ru\//.test(book.source) || !book.cards.length ||
    !book.cards.every((card, i) => card.number === i+1 && card.page > 0 && card.prompt &&
      (!isExercise(card) || (card.why && card.sources.length && card.sources.every(ref =>
        ref.citation && /^https:\/\/minjust\.consultant\.ru\/files\/\d+#page=\d+$/.test(ref.url)) &&
        card.solution.length && new Set(card.solution).size === card.solution.length &&
        card.solution.every(a => Number.isInteger(a) && !!card.choices[a]))))) throw Error("workbook_invalid");
  return book;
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
