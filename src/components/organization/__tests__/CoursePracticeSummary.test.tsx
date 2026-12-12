import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { releaseIndex } from "@/lib/practiceReleaseIndex";
import { WORKBOOK_TYPE } from "@/lib/practiceWorkbook";
import { CourseDocumentsManager } from "../CourseDocumentsManager";
import { CoursePracticeDisclosure } from "../CoursePracticeSummary";

const mock = vi.hoisted(() => ({ from: vi.fn(), read: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "staff" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mock.from } }));
vi.mock("@/api/courseLibrary", () => ({ fetchCourseFileOrganization: async () => "unit" }));
vi.mock("@/components/course-learning/FilePreviewDialog", () => ({ FilePreviewDialog: () => null }));
vi.mock("@/lib/practiceWorkbook", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/practiceWorkbook")>(), readWorkbook: mock.read,
}));

const oil = releaseIndex.filter(r => r.code === "Б.2.1");
const title = "Требования промышленной безопасности в нефтяной и газовой промышленности";
const source = oil[0].course;
const row = (r: typeof oil[number]) => ({ id: "local-" + r.document, name: r.label,
  course_id: "copy", type: WORKBOOK_TYPE, visible_to_students: true,
  library_document_id: null as string | null, library_category: null as string | null, file_url: null as string | null });
const show = (id = "copy") => <CourseDocumentsManager courseId={id} courseName={title} embedded />;
let headers = oil.map(row);
let parent: string | null = source;
let actualTitle = title + " (копия)";
let failScope = false;
let body: () => Promise<unknown>;
let queries: Array<{table: string; fields: string; where: Record<string, unknown>}>;
beforeEach(() => {
  vi.resetAllMocks();
  failScope = false;
  queries = [];
  headers = oil.map(row);
  parent = source;
  actualTitle = title + " (копия)";
  body = async () => ({ data: { description: "private-body" }, error: null });
  mock.read.mockResolvedValue({ code: "Б.2.1", observedAt: "2026-12-07T12:00:00Z", reviewDue: "2026-12-09",
    source: "https://www.gosnadzor.ru/test.pdf", sourceHash: "0f184dbaf5a992651b90197895a91b5b906662ea57910508e3775755da98776a" });
  mock.from.mockImplementation((table: string) => {
    const q = { table, fields: "", where: {} as Record<string, unknown> };
    queries.push(q);
    const builder = {
      select: (s: string) => { q.fields = s; return builder; },
      eq: (field: string, value: unknown) => { q.where[field] = value; return builder; },
      neq: (field: string, value: unknown) => { q.where["!" + field] = value; return builder; },
      is: (field: string, value: unknown) => { q.where[field] = value; return builder; },
      order: async () => ({ data: failScope ? [{id:"ordinary",course_id:"copy",type:"material",name:"Методичка",
        description:"Описание файла",created_at:"2026-12-01T12:00:00Z",file_url:null}] : [], error: null }),
      maybeSingle: async () => table === "courses" ? failScope ? {data:null,error:{}} : { data: { id: q.where.id, title: actualTitle,
        organization_id: "unit", source_course_id: parent, practice: headers }, error: null } : body(),
    };
    return builder;
  });
});
afterEach(cleanup);

describe("read-only trainer entry points", () => {
  const view = (org = "unit", name = actualTitle) => <CoursePracticeDisclosure courseId="copy"
    organizationId={org} title={name} sourceCourseId={source} />;
  const expand = () => fireEvent.click(screen.getByRole("button", {name:"Проверить тренажёр"}));
  it("checks a direct copy on demand and clears the panel when the organisation changes", async () => {
    const v = render(view());
    expect(queries).toHaveLength(0);
    expand();
    const check = await screen.findByRole("button",{name:"Сверить файл"});
    expect(queries.map(q => q.table)).toEqual(["courses"]);
    fireEvent.click(check);
    expect(await screen.findByText(/Файл совпадает/)).toBeVisible();
    v.rerender(view("other"));
    expect(screen.queryByText(/Файл совпадает/)).toBeNull();
    expand();
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось подтвердить привязку");
    expect(screen.queryByRole("button",{name:"Сверить файл"})).toBeNull();
    expect(queries.filter(q=>q.table==="course_documents")).toHaveLength(1);
  });
  it("does not reuse a changed parent or title and recovers from read failure on reopening", async () => {
    const v = render(view("unit","Изменённая программа"));
    expect(screen.queryByRole("button")).toBeNull();
    v.rerender(view());
    parent = null;
    expand();
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button",{name:"Свернуть сведения"}));
    parent = source;
    failScope = true;
    expand();
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button",{name:"Свернуть сведения"}));
    failScope = false;
    expand();
    expect(await screen.findByRole("button",{name:"Сверить файл"})).toBeVisible();
    expect(queries.every(q=>q.table==="courses")).toBe(true);
  });
});

describe("Staff workbook list and scoped integrity check", () => {
  it("uses two narrow queries for all versions, and a single exact local assignment on demand", async () => {
    render(show());
    const button = await screen.findByRole("button", {name:"Сверить файл"});
    expect(queries).toHaveLength(2);
    expect(queries.find(q => q.table === "courses")).toEqual({
      table:"courses", fields:expect.stringMatching(/practice:course_documents!/), where:{id:"copy","practice.type":WORKBOOK_TYPE},
    });
    expect(queries.find(q => q.table === "courses")?.fields).toContain("library_document_id,library_category");
    expect(queries.find(q => q.table === "courses")?.fields).not.toMatch(/description|\*/);
    expect(queries.find(q => q.table === "course_documents")?.where).toEqual({course_id:"copy","!type":WORKBOOK_TYPE});
    expect(screen.getByText(/С разбором 385 из 405/)).toBeVisible();
    expect(screen.getByText(/Предыдущие редакции · 4/)).toBeVisible();
    fireEvent.click(button);
    expect(await screen.findByText(/Файл совпадает/)).toBeVisible();
    expect(queries).toHaveLength(3);
    expect(queries[2]).toEqual({table:"course_documents", fields:"description",where:{
      id:headers[4].id, course_id:"copy", type:WORKBOOK_TYPE, visible_to_students:true, file_url:null, library_document_id:null, library_category:null,
    }});
    expect(mock.read).toHaveBeenCalledWith("private-body",expect.objectContaining({
      document:headers[4].id, course:"copy", sha256:oil[4].sha256 }),undefined);
    expect(screen.getByRole("link",{name:/30.07.2024 № 70-рп/})).toHaveAttribute("href","https://www.gosnadzor.ru/test.pdf");
    expect(screen.getByText(/PDF получен 07.12.2026/)).toBeVisible();
    expect(screen.queryByText(/private-body/)).toBeNull();
    expect(screen.queryByTitle("Удалить")).toBeNull();
  });

  it("ignores a library reference with the same name as a local workbook", async () => {
    headers.push({...headers[4], id:"library", library_document_id:"reference"});
    render(show());
    expect(await screen.findByRole("button",{name:"Сверить файл"})).toBeVisible();
    expect(screen.getByText(/С разбором 385 из 405/)).toBeVisible();
  });

  it.each(["absent","hidden","duplicate","file","foreign","library","category"])("cannot promote the previous version when the latest is %s", async mode => {
    if (mode === "absent") headers.pop();
    if (mode === "library") headers[4].library_document_id = "reference";
    if (mode === "category") headers[4].library_category = "section";
    if (mode === "hidden") headers[4].visible_to_students = false;
    if (mode === "duplicate") headers.push({...headers[4],id:"conflict"});
    if (mode === "file") headers[4].file_url = "/not-a-workbook";
    if (mode === "foreign") headers[4].course_id = "other";
    render(show());
    expect(await screen.findByText(/Только архив/)).toBeVisible();
    expect(screen.queryByRole("button",{name:"Сверить файл"})).toBeNull();
    expect(mock.read).not.toHaveBeenCalled();
  });

  it("reports the exact missing area in a partial local lifting course", async () => {
    const group = releaseIndex.filter(r => r.code.startsWith("Б.9."));
    actualTitle = "Требования промышленной безопасности к подъёмным сооружениям";
    parent = group[0].course;
    headers = group.filter(r => r.code !== "Б.9.3").map(row);
    render(show());
    expect(await screen.findByText(/редакции для Б.9.3/)).toBeVisible();
    expect(screen.getAllByRole("button",{name:"Сверить файл"})).toHaveLength(4);
  });

  it.each(["renamed", "no parent"])("does not infer a binding when %s", async mode => {
    if (mode === "renamed") actualTitle = "Другая программа";
    else parent = null;
    render(show());
    await screen.findByRole("region", { name: "Самоподготовка" });
    expect(screen.queryByText(/С разбором/)).toBeNull();
    expect(screen.queryByRole("button",{name:"Сверить файл"})).toBeNull();
  });

  it("preserves ordinary materials if only the joined metadata query fails", async () => {
    failScope = true;
    render(show());
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось загрузить сведения о тренажёрах");
    expect(screen.getByText("Методичка")).toBeVisible();
    expect(screen.getByText("Описание файла")).toBeVisible();
    expect(screen.getByTitle("Просмотр")).toBeEnabled();
    expect(screen.queryByRole("button",{name:"Сверить файл"})).toBeNull();
  });

  it("does not mark unavailable content as verified and allows an explicit retry", async () => {
    mock.read.mockRejectedValueOnce(new Error("workbook_revision_mismatch"));
    render(show());
    fireEvent.click(await screen.findByRole("button", {name:"Сверить файл"}));
    const retry = await screen.findByRole("button", {name:"Повторить сверку"});
    expect(screen.queryByText(/Файл совпадает/)).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.click(retry);
    expect(await screen.findByText(/Файл совпадает/)).toBeVisible();
  });

  it("never shows an old verification after navigation", async () => {
    let resolve!: (v: unknown) => void;
    body = () => new Promise(done => { resolve = done; });
    const v = render(show());
    fireEvent.click(await screen.findByRole("button", {name:"Сверить файл"}));
    headers = headers.map(h => ({...h,course_id:"second"}));
    v.rerender(show("second"));
    await screen.findByRole("button",{name:"Сверить файл"});
    resolve({ data: { description: "private-body" }, error: null });
    await screen.findByRole("button",{name:"Сверить файл"});
    expect(screen.queryByText(/Файл совпадает/)).toBeNull();
  });
});
