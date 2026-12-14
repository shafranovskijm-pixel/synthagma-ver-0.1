// Keep the learner marks independent of the full course registry and reading notes.
import type { Exercise, Workbook } from "./practiceWorkbook";
export const isExercise = (c: { number:number }): c is Exercise => "choices" in c;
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
