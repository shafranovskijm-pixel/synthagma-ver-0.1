import type { Lesson } from "./LessonTypeConfig";
import type { Detail, DraftMode, GenerationDraft, GenerationInput } from "@/lib/courseGeneration";
import { blocksToJson, jsonToBlocks } from "./block-editor/parsers";

export type Scope = { kind: "course" } | { kind: "lesson"; id: string; mode: DraftMode }
  | { kind: "new"; lesson: Lesson; instructions: string };
export type Settings = { detail: Detail; intermediate: number; final: number };
export type Preview = { input: GenerationInput; draft: GenerationDraft };
export const canGenerateFor = (l: Lesson) => ["text", "lesson", "practice", "test"].includes(l.type);
export const bankSize = (l: Lesson) => l.questions?.filter(q => !q.isDeleted).length ?? 0;
export const usableBank = (l: Lesson) => (l.questions ?? []).every(q => q.isDeleted || (
  !!q.question?.trim() && q.options?.filter(o => o.text?.trim()).length >= 2
  && Number.isInteger(q.correct_answer) && !!q.options[q.correct_answer]?.text?.trim()));
export const validCount = (value: number) => Number.isInteger(value) && value >= 1 && value <= 100;
export const filled = (l: Lesson) => !!(l.blocks?.length || (l.content.trim() && l.content.trim() !== "[]"));
export const hasResult = ({ draft }: Preview) => !!(draft.blocks.length || draft.questions.length);

export function readSettings(l?: Lesson): Settings {
  const record = l?.metadata?.ai_generation;
  const data = record && typeof record === "object" && !Array.isArray(record) ? record : {};
  return {
    detail: data.detail === "short" || data.detail === "detailed" ? data.detail : "standard",
    intermediate: typeof data.intermediate === "number" && validCount(data.intermediate) ? data.intermediate : 10,
    final: typeof data.final === "number" && validCount(data.final) ? data.final : 30,
  };
}

export function canAppend(lesson: Lesson) {
  if (lesson.type === "test") return !lesson.content.includes('"generatedQuestions"');
  try {
    const old = lesson.blocks?.length ? lesson.blocks : jsonToBlocks(lesson.content);
    blocksToJson([...old, { id: crypto.randomUUID(), type: "paragraph", content: "Проверка" }], lesson.content);
    return true;
  } catch { return false; }
}

export function appendDraft({ input: { lesson }, draft }: Preview, settings: Settings): Lesson {
  const metadata = { ...lesson.metadata, ai_generation: { ...settings } };
  if (lesson.type === "test") {
    const old = lesson.questions ?? [];
    const start = old.reduce((max, q) => Math.max(max, q.order_index), -1) + 1;
    const added = draft.questions.map((q, i) => ({
      id: crypto.randomUUID(), order_index: start + i, question: q.question, isNew: true,
      correct_answer: q.correctAnswer, options: q.options.map(text => ({ text })), explanation: q.explanation,
    }));
    return { ...lesson, metadata, questions: [...old, ...added] };
  }
  const previous = lesson.blocks?.length ? lesson.blocks : jsonToBlocks(lesson.content);
  const blocks = [...previous, ...draft.blocks];
  return { ...lesson, metadata, blocks, content: blocksToJson(blocks, lesson.content) };
}

// Use the preceding module or all prior lessons for the final. Never include answer keys or media.
export function sourcesFor(test: Lesson, lessons: Lesson[], final: boolean) {
  const at = lessons.findIndex(l => l.id === test.id);
  if (at < 0) return [];
  const previous = lessons.slice(0, at);
  const boundary = previous.map(l => l.type).lastIndexOf("test");
  return previous.filter((l, i) => l.type !== "test" && canGenerateFor(l)
    && (final || (test.module_id ? test.module_id === l.module_id
      : i > boundary)));
}

export function materialFor(sources: Lesson[], previews: Preview[]) {
  const limit = Math.max(1, Math.floor(11500 / Math.max(1, sources.length)));
  return sources.map(l => {
    const blocks = l.blocks?.length ? l.blocks : jsonToBlocks(l.content);
    const pending = previews.find(p => p.input.lesson.id === l.id)?.draft.blocks ?? [];
    const body = [...blocks, ...pending]
      .filter(b => ["paragraph", "heading1", "heading2", "heading3", "heading4", "callout-success", "bulletList", "numberedList", "highlight", "quote",
        "callout-info", "callout-warning", "callout-tip", "callout-danger", "accordion"].includes(b.type))
      .map(b => b.type === "accordion" ? [b.accordionTitle, b.content, ...(b.accordionItems ?? []).map(item => item.title + " " + item.content)].join(" ") : b.content).join(" ").replace(/data:[^\s"']+/gi, " ").replace(/<[^>]*>/g, " ").trim();
    return body ? (l.title + "\n" + body).slice(0, limit) : "";
  }).filter(Boolean).join("\n");
}
