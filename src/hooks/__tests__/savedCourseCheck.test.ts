import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkSavedCourse, inspectBody } from "../course-builder/savedCourseCheck";

const db = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));
const logo = '<img src="data:image/png;base64,' + "A".repeat(104000) + '">';
const rich = JSON.stringify([
  { type: "paragraph", content: logo + "<p>Учебный текст после изображения</p>" },
  { type: "callout-tip", content: "Пример" },
]);

describe("saved course readiness", () => {
  it("does not mistake a long embedded image for a broken or empty lesson", () => {
    expect(inspectBody(rich)).toMatchObject({ simple: false, empty: false });
    expect(inspectBody(logo)).toMatchObject({ simple: false, empty: false });
    expect(inspectBody('[{"type":"image","content":"path"}]')).toMatchObject({ simple: false, empty: false });
    expect(inspectBody("Текст ".repeat(550))).toMatchObject({ simple: false, empty: false });
  });

  it("distinguishes an empty block, incomplete JSON and a brief outline", () => {
    expect(inspectBody('[{"type":"paragraph","content":"<p>&nbsp;<br></p>"}]')).toMatchObject({ empty: true });
    expect(inspectBody("[]")).toMatchObject({ empty: true });
    expect(inspectBody("[{")).toMatchObject({ unreadable: true });
    expect(inspectBody("Введение")).toMatchObject({ empty: false, short: true });
  });

  const items = ["text", "text", "test", "test", "practice", "slider"].map((type, i) => ({
    type, title: "Тема " + i, id: String(i),
  }));
  let saved: typeof items;
  let published: boolean;
  let bodies: Record<string, string>;
  const check = (target = items) => checkSavedCourse("course", "org", target, new AbortController().signal);

  beforeEach(() => {
    saved = items;
    published = true;
    bodies = { "0": rich, "1": "Только описание", "4": "" };
    db.from.mockReset().mockImplementation((table: string) => {
      let columns: string;
      let ids: string[] = [];
      const eq: Record<string, string> = {};
      const query = {
        select(fields: string) { columns = fields; return this; },
        eq(key: string, value: string) { eq[key] = value; return this; },
        in(key: string, values: string[]) { if (key === "id") ids = values; return this; },
        abortSignal() { return this; },
        single() {
          expect(eq).toEqual({ id: "course", organization_id: "org" });
          return { data: { id: "course", is_published: published, updated_at: "same" } };
        },
        then(resolve: Function) {
          expect(table).toBe("lessons");
          expect(eq).toEqual({ course_id: "course" });
          if (columns === "id,content") {
            expect(ids).not.toContain("5");
            return resolve({ data: ids.map(id => ({ id, content: bodies[id] })) });
          }
          return resolve({ data: saved.map(row => ({ ...row, test_questions: [{ count: row.id === "2" ? 5 : 0 }], lesson_attachments: [{ count: 0 }] })) });
        },
      };
      return query;
    });
  });

  it("reads only, skips slides and distinguishes tests with and without questions", async () => {
    const report = await check();
    expect(report).toMatchObject({ reviewed: 5, skipped: 1, allowAI: false });
    expect(report.issues.map(issue => issue.id)).toEqual(["1", "3", "4"]);
  });

  it("fails closed on a stale lesson list", async () => {
    saved = items.slice(1);
    await expect(check()).rejects.toThrow(/Обновите/);
  });

  it("keeps AI optional only for a simple draft", async () => {
    saved = items.slice(0, 1);
    published = false;
    expect((await check(saved)).allowAI).toBe(false);
    bodies["0"] = "Подробный текст урока. ".repeat(10);
    expect((await check(saved)).allowAI).toBe(true);
    published = true;
    expect((await check(saved)).allowAI).toBe(false);
  });
});
