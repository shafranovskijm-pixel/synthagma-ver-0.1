import type { TestQuestionLocal as Question } from "@/components/course-builder/LessonTypeConfig";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";

type Row = Tables<"test_questions">;
export type BankSnapshot = Map<string, Question>;
const incomplete = "Не удалось загрузить все вопросы теста. Откройте курс повторно.";
const unconfirmed = "Сохранение вопросов не подтверждено. Откройте тест повторно перед следующей попыткой.";

function normalize(row: Row): Question {
  let options: unknown = row.options;
  if (typeof options === "string") {
    try { options = JSON.parse(options); } catch { options = []; }
  }
  return {
    id: row.id, order_index: row.order_index, question: row.question,
    options: Array.isArray(options) ? options.map(o => typeof o === "string" ? { text: o } :
      { ...o, text: String(o?.text ?? o?.label ?? "") }) : [],
    // Keep legacy unkeyed rows unkeyed. Never guess an answer on load.
    correct_answer: row.correct_answer as Question["correct_answer"],
    explanation: row.explanation || "", image_url: row.image_url || null, isNew: false, isDeleted: false,
  };
}

/** Only expose a complete bank. A short page can mean a lower PostgREST row cap. */
export async function loadQuestionBanks(ids: string[], current: () => boolean) {
  const result: Record<string, Question[]> = Object.create(null);
  const seen = new Set<string>();
  for (let i = 0; i < ids.length; i += 40) {
    const chunk = ids.slice(i, i + 40);
    let total: number | undefined;
    let offset = 0;
    do {
      if (!current()) throw new Error(incomplete);
      const { data, count, error } = await supabase.from("test_questions").select("*", { count: "exact" })
        .in("lesson_id", chunk).order("lesson_id").order("order_index").order("id").range(offset, offset + 249);
      if (error || !current() || !Array.isArray(data) || count === null || !Number.isSafeInteger(count)
        || (total !== undefined && count !== total) || offset + data.length > count
        || (!data.length && offset < count)) throw new Error(incomplete);
      total = count;
      for (const row of data) {
        if (!row.id || seen.has(row.id) || !chunk.includes(row.lesson_id)) throw new Error(incomplete);
        seen.add(row.id);
        (result[row.lesson_id] ??= []).push(normalize(row));
      }
      offset += data.length;
    } while (offset < total);
  }
  return result;
}

export function toQuestionRow(lessonId: string, q: Question) {
  if (!q.question.trim()) throw new Error("Заполните текст вопроса");
  const valid = q.options.filter(o => o.text.trim());
  if (valid.length < 2) throw new Error("Добавьте минимум 2 варианта ответа");
  if (!Number.isInteger(q.correct_answer) || !q.options[q.correct_answer]?.text.trim()) {
    throw new Error("Отметьте непустой правильный вариант ответа");
  }
  // Removing blank choices must not change the option the author marked.
  const correct = q.options.slice(0, q.correct_answer).filter(o => o.text.trim()).length;
  return {
    id: q.id, lesson_id: lessonId, question: q.question.trim(), options: valid,
    correct_answer: correct, order_index: q.order_index,
    explanation: q.explanation || null, image_url: q.image_url || null,
  };
}

function same(a: Question, b: Question) {
  return a === b || (a.question === b.question && a.order_index === b.order_index
    && a.correct_answer === b.correct_answer && (a.explanation || "") === (b.explanation || "")
    && (a.image_url || null) === (b.image_url || null) && JSON.stringify(a.options) === JSON.stringify(b.options));
}

/** A generated top-up must never upsert earlier rows, reorder them or infer a deletion.
 * Track acknowledgements per lesson, including across partial saves in the same editor. */
export async function persistQuestionChanges(
  lessonId: string, questions: Question[], baseline: BankSnapshot, current: () => boolean,
) {
  const changed = questions.filter(q => {
    const old = baseline.get(q.id);
    return !q.isDeleted && (!old || !same(old, q));
  });
  const added = changed.filter(q => !baseline.has(q.id));
  const edits = changed.filter(q => baseline.has(q.id));
  const deleted = questions.filter(q => q.isDeleted && baseline.has(q.id));
  if (!changed.length && !deleted.length) return;
  if (new Set(questions.map(q => q.id)).size !== questions.length) throw new Error("Повторяется идентификатор вопроса");
  const newRows = added.map(q => toQuestionRow(lessonId, q));
  const editRows = edits.map(q => toQuestionRow(lessonId, q));
  for (let i = 0; i < newRows.length; i += 100) {
    if (!current()) throw new Error(unconfirmed);
    const rows = newRows.slice(i, i + 100);
    // A lost response can leave the exact IDs in storage. Never overwrite an
    // existing ID on retry. Verify any skipped IDs against the same lesson.
    const inserted = await supabase.from("test_questions")
      .upsert(rows, { onConflict: "id", ignoreDuplicates: true }).select("id, lesson_id");
    if (inserted.error || !Array.isArray(inserted.data) || !current()) throw new Error(unconfirmed);
    const confirmed = new Set(inserted.data.filter(row => row.lesson_id === lessonId).map(row => row.id));
    const missing = rows.filter(row => !confirmed.has(row.id));
    if (missing.length) {
      const existing = await supabase.from("test_questions").select("*")
        .eq("lesson_id", lessonId).in("id", missing.map(r => r.id));
      if (existing.error || !Array.isArray(existing.data) || !current()) throw new Error(unconfirmed);
      for (const row of missing) {
        const match = existing.data.find(r => r.id === row.id && r.lesson_id === lessonId);
        if (!match || !same(normalize(match), normalize({ ...row, is_bank_question: match.is_bank_question }))) throw new Error(unconfirmed);
      }
    }
    for (const q of added.slice(i, i + rows.length)) baseline.set(q.id, q);
  }
  for (const [index, row] of editRows.entries()) {
    if (!current()) throw new Error(unconfirmed);
    const { id, lesson_id, ...changes } = row;
    const result = await supabase.from("test_questions").update(changes)
      .eq("lesson_id", lesson_id).eq("id", id).select("id, lesson_id").single();
    if (result.error || !current() || result.data?.id !== id || result.data.lesson_id !== lesson_id) throw new Error(unconfirmed);
    baseline.set(id, edits[index]);
  }
  for (const q of deleted) {
    if (!current()) throw new Error(unconfirmed);
    const result = await supabase.from("test_questions").delete()
      .eq("lesson_id", lessonId).eq("id", q.id).select("id, lesson_id").single();
    if (result.error || !current() || result.data?.id !== q.id || result.data.lesson_id !== lessonId) throw new Error(unconfirmed);
    baseline.delete(q.id);
  }
}
