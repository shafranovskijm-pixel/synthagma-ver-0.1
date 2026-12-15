import { normalizeLessonBlocks } from "@/components/course-builder/block-editor/legacyLessonBlocks";
import { supabase } from "@/integrations/supabase/client";

export type QuizLesson = { id: string; title: string; type: string };
export type QuizCard = {
  lessonId: string; blockId: string; question: string; options: string[];
  answer: number; explanation: string;
};
export type TrainingCard = QuizCard & { key: string };

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

// Use the lesson renderer's aliases. Never infer the solution from position or an absent flag.
export function lessonCards(lessonId: string, content: string): QuizCard[] {
  let values: unknown;
  try { values = JSON.parse(content); } catch { return []; }
  if (!Array.isArray(values)) return [];
  const cards: QuizCard[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    if (!isObject(raw) || raw.type !== "quiz" || typeof raw.id !== "string" || !raw.id.trim() || seen.has(raw.id)) continue;
    try {
      const [block] = normalizeLessonBlocks([raw]);
      const question = block.quizQuestion?.trim();
      const options = block.quizOptions ?? [];
      const texts = options.map(o => o.text.trim());
      const answer = options.findIndex(o => o.isCorrect === true);
      if (!question || texts.length < 2 || texts.some(t => !t) ||
          new Set(texts.map(t => t.toLowerCase().replace(/\s+/g, " "))).size !== texts.length ||
          options.filter(o => o.isCorrect === true).length !== 1 ||
          ("correctIndex" in raw && raw.correctIndex !== answer)) continue;
      seen.add(raw.id);
      cards.push({ lessonId, blockId: raw.id, question, options: texts, answer, explanation: block.quizExplanation?.trim() ?? "" });
    } catch { /* A malformed editor block should not prevent other questions from loading. */ }
  }
  return cards;
}

async function fingerprint(s: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

export async function loadQuiz(scope: string, courseId: string, ids: string[], signal: AbortSignal) {
  if (!scope.trim() || !courseId.trim()) throw new Error("Missing course context");
  const grouped = new Map<string, QuizCard[]>();
  // content is a text column, so JSON parsing happens only for matching text lessons.
  for (let i = 0; i < ids.length; i += 32) {
    if (signal.aborted) throw new Error("Closed");
    const batch = ids.slice(i, i + 32);
    const { data, error } = await supabase.from("lessons").select("id,content")
      .eq("course_id", courseId).eq("type", "text").in("id", batch)
      .like("content", '%"quiz"%').abortSignal(signal);
    if (error || !data) throw new Error("Lesson read failed");
    for (const row of data) {
      if (batch.includes(row.id) && row.content) grouped.set(row.id, lessonCards(row.id, row.content));
    }
  }
  const cards = ids.flatMap(id => grouped.get(id) ?? []);
  if (signal.aborted) throw new Error("Closed");
  try {
    // Fingerprint each card independently so unlocking another lesson cannot reset progress.
    const store = "atlas.quiz.v1." + await fingerprint(JSON.stringify([scope, courseId]));
    const questions = await Promise.all(cards.map(async c => ({ ...c, key: await fingerprint(JSON.stringify(c)) })));
    return { store, questions };
  } catch {
    // Without a stable version, do not read or overwrite anyone's saved answers.
    return { store: "", questions: cards.map((c, i) => ({ ...c, key: String(i) })) };
  }
}

export type Entry = {
  marked?: boolean; first?: number; last?: number; count?: number;
  pending?: number | null; // null means a fresh retry, previous choice hidden
};
export type Progress = { cursor?: string; records: Record<string, Entry> };
export type Snapshot = { raw: string | null; value: Progress; warning: string };
const temporary = "Прогресс доступен только до закрытия тренировки.";
const hashPattern = /^[a-f0-9]{64}$/;
const position = (n: unknown, max: number) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n < max;

export function readProgress(store: string, cards: TrainingCard[]): Snapshot {
  const empty: Snapshot = { raw: null, value: { records: {} }, warning: "" };
  if (!store) return { ...empty, warning: temporary };
  let raw: string | null;
  try { raw = localStorage.getItem(store); } catch { return { ...empty, warning: temporary }; }
  if (raw === null) return empty;
  try {
    const value = JSON.parse(raw);
    if (!isObject(value) || !isObject(value.records) || !hashPattern.test(String(value.cursor))) throw new Error();
    const limits = new Map(cards.map(c => [c.key, c.options.length]));
    for (const [hash, r] of Object.entries(value.records)) {
      const max = limits.get(hash) ?? Number.MAX_SAFE_INTEGER;
      if (!hashPattern.test(hash) || !isObject(r) ||
          (r.marked !== undefined && typeof r.marked !== "boolean") ||
          (r.pending != null && !position(r.pending, max)) ||
          (r.count != null || r.first != null || r.last != null
            ? !position(r.count, Number.MAX_SAFE_INTEGER) || !r.count || !position(r.first, max) || !position(r.last, max)
            : r.pending === null)) throw new Error();
    }
    return { raw, value: value as Progress, warning: "" };
  } catch { return { ...empty, warning: "Предыдущую запись прочитать не удалось. " + temporary }; }
}

export function saveProgress(store: string, old: Snapshot, value: Progress): Snapshot {
  const next = { ...old, value };
  if (old.warning || !store) return next;
  try {
    if (localStorage.getItem(store) !== old.raw) {
      return { ...next, warning: "В другой вкладке уже есть изменения. " + temporary };
    }
    const raw = JSON.stringify(value);
    localStorage.setItem(store, raw);
    return { raw, value, warning: "" };
  } catch { return { ...next, warning: temporary }; }
}
