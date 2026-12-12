import { createHash, webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  availableWorkbooks, isExercise, readWorkbook, WORKBOOK_TYPE,
  type Card, type Workbook, type WorkbookRelease,
} from "../practiceWorkbook";

// The fixture is independent of the currently deployed registry and its ordering.
const registry = vi.hoisted(() => [] as WorkbookRelease[]);
vi.mock("../practiceReleaseIndex", () => ({ releaseIndex: registry }));
const course = "288b7e15-c73f-4ec4-9575-7597ba41963d";
const title = "Требования промышленной безопасности в нефтяной и газовой промышленности";
const original: WorkbookRelease = {
  course, code:"Б.2.1", kind:"official", document:"old", label:"Б.2.1 · Самоподготовка",
  sha256:"1c4804a1751f00d0bf649b1e4c6f8a328f786de9054c168e3377edee30e9c23f",
  total:405, graded:278, expires:"2026-12-31T21:00:00Z",
};
const update: WorkbookRelease = {
  ...original, document:"new", label:"Б.2.1 · Вторая редакция", sha256:"b".repeat(64), graded:291,
  supersedes:original.sha256, releasedOn:"2026-12-13",
};
const third: WorkbookRelease = {
  ...update, document:"third", label:"Б.2.1 · Третья редакция", sha256:"c".repeat(64),
  supersedes:update.sha256, releasedOn:"2026-12-14",
};
const extra = {
  ...original, document:"08c1237a-9b54-4a5b-8ecb-11e135594172",
  label:"Б.2.1 · Дополнение к перечню для чтения",
};
const doc = (r: WorkbookRelease, copy = false) => ({
  id: (copy ? "local-" : "") + r.document, course_id:copy ? "child" : course, name:r.label,
  documentType:WORKBOOK_TYPE, visible_to_students:true, file_url:null,
});
const copyOf = (...rows: WorkbookRelease[]) =>
  availableWorkbooks("child", rows.map(r => doc(r,true)), title + " (копия)", course);
const list = (...rows: WorkbookRelease[]) => availableWorkbooks(course,rows.map(r => doc(r)),title);

beforeEach(() => { registry.splice(0,registry.length,original,update); });

describe("immutable workbook history", () => {
  it("keeps a single edition and its legacy reader unchanged", () => {
    registry.pop();
    expect(list(original)).toEqual([original]);
    expect(list(original,extra)).toEqual([{...original,readingDocument:extra.document}]);
    expect(copyOf(original,extra)).toEqual([{...original,course:"child",document:"local-old",
      readingDocument:"local-" + extra.document}]);
  });
  it.each([false,true])("follows supersedes independently of order (reverse %s)", reverse => {
    registry.push(third);
    if (reverse) registry.reverse();
    expect(list(update,extra,third,original)).toEqual([{...third, previous:[
      {...update,archived:true}, {...original,archived:true,readingDocument:extra.document},
    ]}]);
    expect(list(third,original)).toEqual([{...third,previous:[{...original,archived:true}]}]);
    expect(list(update)).toEqual([{...update,archived:true}]);
    expect(list(third)).toEqual([third]);
    expect(registry.every(r => !r.archived && !r.previous && !r.readingDocument)).toBe(true);
  });
  it("binds only versions and supplements present in the copy", () => {
    const active = {...update,course:"child",document:"local-new"};
    const archived = {...original,course:"child",document:"local-old",archived:true};
    const withReader = {...archived,readingDocument:"local-" + extra.document};
    expect(copyOf(update,extra,original)).toEqual([{...active,previous:[withReader]}]);
    expect(copyOf(update,extra)).toEqual([active]);
    expect(copyOf(original)).toEqual([archived]);
    expect(copyOf(original,extra)).toEqual([withReader]);
    expect(copyOf(extra)).toEqual([]);
    expect(availableWorkbooks("child", [
      doc(original,true), doc(extra), doc(update), {...doc(update,true),visible_to_students:false},
    ],title,course)).toEqual([archived]);
    expect(availableWorkbooks("child",[doc(update,true)],title+" изменено",course)).toEqual([]);
  });
  it("refuses to guess the hash of an ambiguous label in a copy", () => {
    registry[1] = {...update,label:original.label};
    expect(copyOf(original)).toEqual([]);
    expect(copyOf(original,registry[1])).toEqual([]);
    expect(list(original,registry[1])[0].document).toBe(update.document);
  });
  const invalid: [string, WorkbookRelease[]][] = [
    ["missing predecessor", [update]],
    ["unlinked editions", [original,{...update,supersedes:undefined}]],
    ["different code", [{...original,code:"Б.2.2"},update]],
    ["duplicate SHA", [original,{...update,sha256:original.sha256}]],
    ["reused document", [original,{...update,document:original.document}]],
    ["fork", [original,update,{...third,supersedes:original.sha256}]],
    ["cycle", [{...original,supersedes:update.sha256},update]],
    ["reversed dates", [original,{...update,releasedOn:"2026-12-15"},third]],
    ["invalid date", [original,{...update,releasedOn:"2026-02-30"}]],
  ];
  it.each(invalid)("never grades an ambiguous chain (%s)", (_, rows) => {
    registry.splice(0,registry.length,...rows);
    expect(list(...rows).some(r => r.code === update.code)).toBe(false);
    expect(copyOf(...rows).some(r => r.code === update.code)).toBe(false);
  });
});

function fixture(): Workbook {
  return {
    schema:1, code:original.code, revision:"fixture", kind:"official", expires:update.expires!,
    observedAt:"2026-12-12T00:00:00Z", reviewDue:"2026-12-19",
    source:"https://www.gosnadzor.ru/service/list/fixture.pdf", sourceHash:"e".repeat(64),
    total:405, cards:Array.from({length:405}, (_,index): Card => {
      const card = {number:index+1,page:1,prompt:"Вопрос " + (index+1)};
      return index >= 291 ? card : {...card,context:null,choices:["А","Б"],solution:[0],why:"Пояснение",
        sources:[{citation:"п. 1",url:"https://minjust.consultant.ru/files/1#page=1"}]};
    }),
  };
}
function pin(book: Workbook) {
  const body = JSON.stringify(book);
  return {body, release:{...update,sha256:createHash("sha256").update(body).digest("hex")}};
}
describe("standalone Б.2.1", () => {
  it("restricts the new-check filter to a unique ordered list of actual exercises",async () => {
    const raw = fixture();
    raw.addedChecks=[3,14,291];
    const ok=pin(raw);
    expect((await readWorkbook(ok.body,ok.release)).addedChecks).toEqual([3,14,291]);
    for(const changes of [[],[1,1],[2,1],[0],[4.2],[292],[406]]) {
      const bad=pin({...raw,addedChecks:changes});
      await expect(readWorkbook(bad.body,bad.release)).rejects.toThrow("workbook_changes_invalid");
    }
  });
  beforeEach(() => { vi.stubGlobal("crypto",webcrypto); });
  afterEach(() => { vi.unstubAllGlobals(); });
  it("binds the full sequence to its own digest and never adds the old supplement",async () => {
    const raw = fixture();
    raw.cards[300].sourceNumber = 301;
    const {body,release} = pin(raw);
    const book = await readWorkbook(body,release);
    expect(book.cards.filter(isExercise)).toHaveLength(291);
    expect(book.cards.filter(c=>!isExercise(c))).toHaveLength(114);
    expect(book.cards.every((c,i)=>c.number===i+1 && c.sourceNumber===c.number)).toBe(true);
    await expect(readWorkbook(body,original)).rejects.toThrow("workbook_revision_mismatch");
    await expect(readWorkbook(body,release,"{}")).rejects.toThrow("workbook_invalid");
    await expect(readWorkbook(body,{...release,readingDocument:extra.document})).rejects.toThrow("workbook_invalid");
  });
  const broken: [string, (book: Workbook) => void][] = [
    ["missing last card", b => { b.cards.pop(); }],
    ["changed total", b => { b.total = 406; }],
    ["out of order", b => { [b.cards[0],b.cards[1]] = [b.cards[1],b.cards[0]]; }],
    ["conflicting source number", b => { b.cards[0].sourceNumber = 2; }],
    ["duplicate number", b => { b.cards[404].number = 404; }],
    ["lost exercise", b => { b.cards[0] = {number:1,page:1,prompt:"Чтение"}; }],
  ];
  it.each(broken)("rejects %s even if the payload digest matches",async (_, change) => {
    const book = fixture();
    change(book);
    const {body,release} = pin(book);
    await expect(readWorkbook(body,release)).rejects.toThrow("workbook_invalid");
  });
  it("keeps the old sparse format and its original PDF numbers", async () => {
    const raw = fixture();
    raw.cards = [raw.cards[1],raw.cards[9]];
    const {body,release} = pin(raw);
    const sparse = await readWorkbook(body,{...original,sha256:release.sha256,graded:2});
    expect(sparse.cards.map(q=>[q.number,q.sourceNumber])).toEqual([[1,2],[2,10]]);
  });
});
