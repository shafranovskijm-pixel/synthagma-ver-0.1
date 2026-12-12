import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { releaseIndex } from "@/lib/practiceReleaseIndex";
import { WORKBOOK_TYPE } from "@/lib/practiceWorkbook";
import { SortableCourseRow } from "../SortableCourseRow";

const db = vi.hoisted(() => ({ from: vi.fn(), write: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: db.from, rpc: db.write } }));
vi.mock("@dnd-kit/sortable", () => ({
  useSortable: () => ({ attributes: {}, listeners: {}, setNodeRef: vi.fn(), transform: null, isDragging: false }),
}));

const organizationId = "cdd87239-1b04-47c9-8cd6-7ad57af4c54b";
const oil = releaseIndex.filter(r => r.code === "Б.2.1");
const current = oil.find(r => !oil.some(o => "supersedes" in o && o.supersedes === r.sha256))!;
const course = {
  id: current.course, title: "Требования промышленной безопасности в нефтяной и газовой промышленности",
  is_published: true, lessons_count: 18, students_count: 1,
};
const actions = { onMigrate: vi.fn(), onUpdate: vi.fn(), onDelete: vi.fn() };
const queries: Array<{table: string; fields: string; filters: Record<string, unknown>}> = [];

function show(id: string = course.id, title = course.title) {
  render(<table><tbody>
    <SortableCourseRow {...actions} course={{ ...course, id, title }} organizationId={organizationId}
      migratingCourseId={null} migrationResult={{}} />
  </tbody></table>);
}

beforeEach(() => {
  vi.clearAllMocks();
  queries.length = 0;
  db.from.mockImplementation((table: string) => {
    const q = {table, fields: "", filters: {} as Record<string, unknown>};
    queries.push(q);
    const builder = {
      select: (s: string) => { q.fields = s; return builder; },
      eq: (k: string, v: unknown) => { q.filters[k] = v; return builder; },
      is: (k: string, v: unknown) => { q.filters[k] = v; return builder; },
      insert: db.write, upsert: db.write, update: db.write, delete: db.write,
      maybeSingle: async () => table === "courses" ? {
        data: {
          ...course, organization_id: organizationId, source_course_id: null,
          practice: oil.map(r => ({
            id: r.document, course_id: course.id, name: r.label, type: WORKBOOK_TYPE,
            file_url: null, visible_to_students: true,
          })),
        }, error: null,
      } : {data: null, error: {message: "unavailable"}},
    };
    return builder;
  });
});

afterEach(() => {
  cleanup();
  for (const action of Object.values(actions)) expect(action).not.toHaveBeenCalled();
  expect(db.write).not.toHaveBeenCalled();
});

describe("admin course row practice inspection", () => {
  it("shows the classified title and requests headers, then the current file only on separate clicks", async () => {
    show();
    expect(screen.getByText("Б.2 · " + course.title)).toBeVisible();
    const open = screen.getByRole("button", {name: /Проверить тренажёр/});
    expect(db.from).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", {name: "Сверить файл"})).toBeNull();
    fireEvent.click(open);
    const verify = await screen.findByRole("button", {name: "Сверить файл"});
    expect(screen.getByText("Б.2.1 · " + current.name)).toBeVisible();
    expect(screen.getByText(new RegExp("С разбором " + current.graded + " из " + current.total))).toBeVisible();
    expect(queries).toEqual([{
      table: "courses", fields: expect.stringMatching(/practice:course_documents!/),
      filters: {id: course.id, "practice.type": WORKBOOK_TYPE},
    }]);
    expect(queries[0].fields).not.toMatch(/description|\*/);
    fireEvent.click(verify);
    expect(await screen.findByRole("button", {name: "Повторить сверку"})).toBeVisible();
    expect(screen.queryByText(/Файл совпадает/)).toBeNull();
    expect(queries).toHaveLength(2);
    expect(queries[1]).toEqual({
      table: "course_documents", fields: "description",
      filters: {course_id: course.id, id: current.document, type: WORKBOOK_TYPE, visible_to_students: true, file_url: null},
    });
  });

  it.each([
    ["00000000-0000-4000-8000-000000000001", course.title],
    [course.id, "Другая программа"],
  ])("does not infer a workbook from a title or UUID alone (%s)", (id, title) => {
    show(id, title);
    expect(screen.getByText(title)).toBeVisible();
    expect(screen.queryByRole("button", {name: /Проверить тренажёр|Сверить файл/})).toBeNull();
    expect(db.from).not.toHaveBeenCalled();
  });
});
