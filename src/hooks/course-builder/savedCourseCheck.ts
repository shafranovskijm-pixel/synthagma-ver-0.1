import { supabase } from "@/integrations/supabase/client";

type Item = { id: string; title: string; type: string };
export type Issue = { id: string; title: string; advice: string };
export type Check = { reviewed: number; skipped: number; issues: Issue[]; allowAI: boolean };

const textTypes = new Set(["text", "lesson", "practice", "homework"]);
const refresh = "Список занятий изменился или доступен не полностью. Обновите страницу и повторите проверку.";

// Never render lesson HTML or slice through an embedded image. Template contents
// stay inert. A non-text block is evidence of material, not proof of an empty lesson.
export function inspectBody(raw: string | null) {
  const body = raw?.trim() || "";
  if (!body) return { empty: true, simple: false, short: false };
  let value: unknown = body;
  if (/^[\[{]/.test(body)) {
    try { value = JSON.parse(body); }
    catch { return { unreadable: true, simple: false }; }
  }
  let hasOther = false;
  const parts: string[] = [];
  const visit = (part: unknown, depth: number) => {
    if (!part || depth > 8) return;
    if (Array.isArray(part)) { part.forEach(child => visit(child, depth + 1)); return; }
    if (typeof part === "object") {
      const block = part as Record<string, unknown>;
      if (typeof block.type === "string" && !["paragraph", "heading", "text"].includes(block.type)) hasOther = true;
      if ("content" in block || "text" in block) visit(block.content ?? block.text, depth + 1);
      else if (!block.type && Object.keys(block).length) hasOther = true;
      return;
    }
    if (typeof part !== "string") return;
    const template = document.createElement("template");
    template.innerHTML = part;
    template.content.querySelectorAll("script,style,noscript").forEach(node => node.remove());
    if (template.content.querySelector("img,svg,video,audio,iframe,object,embed,canvas")) hasOther = true;
    parts.push(template.content.textContent || "");
  };
  visit(value, 0);
  const text = parts.join(" ").replace(/[\s\u200b\ufeff]+/g, " ").trim();
  return {
    empty: !text && !hasOther,
    short: !!text && text.length < 100 && !hasOther,
    simple: !!text && !hasOther && body.length <= 3000 && !/data:|base64|<img/i.test(body)
      && (typeof value === "string" || Array.isArray(value)),
  };
}

export async function checkSavedCourse(courseId: string, organizationId: string, expected: Item[], signal: AbortSignal): Promise<Check> {
  const course = await supabase.from("courses").select("id,is_published,updated_at")
    .eq("id", courseId).eq("organization_id", organizationId).abortSignal(signal).single();
  if (course.error || course.data?.id !== courseId || !expected.length) throw new Error(refresh);
  const report: Check = { reviewed: 0, skipped: 0, issues: [], allowAI: course.data.is_published === false };
  const list = await supabase.from("lessons").select("id,title,type,test_questions(count),lesson_attachments(count)")
    .eq("course_id", courseId).abortSignal(signal);
  const byId = new Map(list.data?.map(row => [row.id, row]));
  if (list.error || byId.size !== expected.length || expected.some(item => {
    const row = byId.get(item.id);
    return !row || row.type !== item.type || row.title !== item.title;
  })) throw new Error(refresh);

  // Never request the contents of slide decks, videos or PDF lessons.
  const bodies = new Map<string, ReturnType<typeof inspectBody>>();
  const targets = expected.filter(item => textTypes.has(item.type));
  for (let i = 0; i < targets.length; i += 8) {
    const ids = targets.slice(i, i + 8).map(row => row.id);
    const chunk = await supabase.from("lessons").select("id,content").eq("course_id", courseId)
      .in("type", [...textTypes]).in("id", ids).abortSignal(signal);
    if (chunk.error || !chunk.data || chunk.data.length !== ids.length) throw new Error(refresh);
    for (const row of chunk.data) bodies.set(row.id, inspectBody(row.content));
  }
  for (const item of expected) {
    const { id, title, type } = item;
    const row = byId.get(id)!;
    const issue = (advice: string) => report.issues.push({ id, title, advice });
    if (type === "test") {
      const count = row.test_questions?.[0]?.count;
      if (typeof count !== "number") throw new Error(refresh);
      if (!count) issue("В тесте не видно вопросов. Откройте его и проверьте банк вопросов.");
    } else if (textTypes.has(type)) {
      const body = bodies.get(id);
      if (!body) throw new Error(refresh);
      if (!body.simple) report.allowAI = false;
      if (body.unreadable) issue("Не удалось прочитать блоки. Проверьте занятие в предпросмотре.");
      else if (body.empty && row.lesson_attachments?.[0]?.count === 0) {
        issue((type === "text" || type === "lesson") ? "Нет материала. Добавьте текст или файл." : "Добавьте условие задания или прикрепите файл.");
      } else if (body.short && (type === "text" || type === "lesson") && !row.lesson_attachments?.[0]?.count) {
        issue("Короткий текст. Проверьте, не осталось ли здесь только описание темы.");
      }
    } else {
      report.skipped++;
      report.allowAI = false;
      continue;
    }
    report.reviewed++;
  }
  const end = await supabase.from("courses").select("id,is_published,updated_at")
    .eq("id", courseId).eq("organization_id", organizationId).abortSignal(signal).single();
  if (end.error || end.data?.id !== courseId || end.data.updated_at !== course.data.updated_at
    || end.data.is_published !== course.data.is_published || signal.aborted) throw new Error(refresh);
  if (report.issues.length) report.allowAI = false;
  return report;
}
