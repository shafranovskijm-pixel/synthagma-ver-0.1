import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import {afterEach, expect, it, vi} from "vitest";
import PracticeWorkbook, {Drill} from "../PracticeWorkbook";
import * as practiceSync from "@/lib/usePracticeSync";
import * as workbookReader from "@/lib/practiceWorkbook";
import {availableWorkbooks, practiceEditionNumber, findWorkbook, restoreDrill, sourceApproval, validCitation, WORKBOOK_TYPE, type Workbook} from "@/lib/practiceWorkbook";
import {applyClarifications, clarificationIndex} from "@/lib/practiceClarifications";
import {oilExamples,oilRelease,oilSource} from "@/lib/oilPracticeExamples";
import {weldingBooks,weldingExamples} from "@/lib/weldingPracticeExamples";
import {liftingBooks, liftingExamples} from "@/lib/liftingPracticeExamples";
import {passengerBook} from "@/lib/passengerPracticeExamples";
import {areaBooks, type AreaBook} from "@/lib/areaPracticeExamples";
import {sourceGuide} from "@/lib/practiceSourceGuide";
import {sourcePages} from "@/lib/practiceSourcePages";
import {readingNoteFor} from "@/lib/practiceReadingNotes";
import {releaseIndex} from "@/lib/practiceReleaseIndex";

const source = "https://minjust.consultant.ru/files/25513#page=57";
const single = {number:1, prompt:"Найдите документ", page:1, choices:["Первый","Второй"], solution:[1],
  why:"Пояснение после выбора", context:null, sources:[{citation:"Пункт 140",url:source}]};
const book:Workbook = {schema:1, code:"Б.9.3", revision:"v", source:"https://www.gosnadzor.ru/file.pdf",
  sourceHash:"hash", observedAt:"2026-12-06T19:26:43Z", reviewDue:"2026-12-11", expires:"2099-01-01T00:00:00Z",
  cards:[single, {...single,number:2,prompt:"Два ответа",context:"Учебное условие",choices:["А","Б","В"],solution:[0,2]}, {number:3,prompt:"Без ключа",page:2}]};
const click = (name:string|RegExp) => fireEvent.click(screen.getByRole("button",{name}));
afterEach(()=>{ cleanup(); vi.useRealTimers(); localStorage.clear(); vi.restoreAllMocks(); });

const queryDocument = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {from: () => {
    let id: string;
    return {
      select() { return this; }, is() { return this; },
      eq(field: string, value: string) { if (field === "id") id = value; return this; },
      maybeSingle: () => queryDocument(id),
    };
  }},
}));
const documents = {document:"base", clarificationDocument:"extra", course:"course", code:book.code, sha256:"v"};
const doc = (description: string) => ({data:{description},error:null});

it("searches visible case details with Cyrillic spelling variants but never indexes an answer or its feedback", () => {
  const scenario = {...single, context:"На складе включён резервный  насос.", sourceNumber:43};
  render(<Drill book={{...book, cards:[scenario, ...book.cards.slice(1)]}}/>);
  click(/Все вопросы/);
  const search = (value: string) => fireEvent.change(screen.getByRole("searchbox"),{target:{value}});
  const result = () => screen.queryByRole("button",{name:/№ 43 /});
  for (const term of ["ВКЛЮЧЕН  резервный", "резервный насос", "Найдите документ", "43"]) {
    search(term);
    expect(result()).toBeVisible();
  }
  for (const term of ["Пояснение после выбора", "Второй", "Пункт 140", "1"]) {
    search(term);
    expect(result()).toBeNull();
  }
  search("насос");
  click(/№ 43 /);
  expect(screen.getByText(/На складе включён резервный/)).toBeVisible();
  expect(screen.queryByText(single.why)).toBeNull();
});

it("opens the verified exercises before slow feedback and keeps the same sync store and answer",async()=>{
  const sync = vi.spyOn(practiceSync,"usePracticeSync");
  const verified = vi.spyOn(workbookReader,"readWorkbook").mockResolvedValue(book);
  const annotate = vi.spyOn(workbookReader,"withWorkbookClarifications").mockResolvedValue({
    ...book,clarifiedCount:1,cards:[{...single,why:"Уточнённый разбор"},...book.cards.slice(1)],
  });
  let finish!: () => void;
  queryDocument.mockImplementation(id => id === "extra" ?
    new Promise(resolve => { finish = () => resolve(doc("extra")); }) : doc("body"));
  render(<PracticeWorkbook releases={[documents]} scope="one" close={()=>{}}/>);
  expect(await screen.findByText(/Загружаем уточнения/)).toBeVisible();
  expect(verified).toHaveBeenCalledWith("body",documents,undefined);
  expect(screen.queryByText(/Уточнения не загрузились/)).toBeNull();
  fireEvent.click(screen.getByLabelText("Второй"));
  click("Проверить ответ");
  expect(screen.getByText(single.why)).toBeVisible();
  await act(async()=>finish());
  expect(annotate).toHaveBeenCalledWith(book,documents,"extra");
  expect(screen.getByText("Уточнённый разбор")).toBeVisible();
  expect(screen.getByLabelText("Второй")).toBeChecked();
  expect(sync.mock.calls.every(([current])=>current===book)).toBe(true);
  expect(verified).toHaveBeenCalledTimes(1);
});

it("never reuses another session's pending feedback and keeps base explanations on denial",async()=>{
  vi.spyOn(workbookReader,"readWorkbook").mockResolvedValue(book);
  const annotate = vi.spyOn(workbookReader,"withWorkbookClarifications");
  let finish!: () => void;
  queryDocument.mockImplementation(id => id === "extra" ?
    new Promise(resolve => { finish = () => resolve(doc("first-session")); }) : doc("body"));
  const view = (scope:string) => <PracticeWorkbook releases={[documents]} scope={scope} close={()=>{}}/>;
  const first = render(view("one"));
  await screen.findByText(/Загружаем уточнения/);
  queryDocument.mockImplementation(id => id === "extra" ? {data:null,error:{status:403}} : doc("body"));
  first.rerender(view("two"));
  expect(await screen.findByText(/Уточнения не загрузились/)).toBeVisible();
  await act(async()=>finish());
  expect(annotate).not.toHaveBeenCalledWith(book,documents,"first-session");
  expect(screen.getByText("Вопрос № 1")).toBeVisible();
});

it("never opens a book from optional feedback alone when required reading fails",async()=>{
  const verified = vi.spyOn(workbookReader,"readWorkbook");
  queryDocument.mockImplementation(id => id === "required" ? {data:null,error:{status:403}} : doc(id));
  render(<PracticeWorkbook releases={[{...documents,readingDocument:"required"}]} close={()=>{}}/>);
  expect(await screen.findByText(/Не удалось проверить учебный материал/)).toBeVisible();
  expect(screen.queryByText(single.prompt)).toBeNull();
  expect(verified).not.toHaveBeenCalled();
});

it("commits a list filter only on opening a row and preserves the current answer on return",()=>{
  render(<Drill book={book} storageKey="back"/>);
  fireEvent.click(screen.getByLabelText("Второй"));
  click(/Все вопросы/); click("Для чтения"); click("К вопросу");
  expect(screen.getByLabelText("Второй")).toBeChecked();
  expect(screen.getByText("Вопрос № 1")).toBeVisible();
  click("Проверить ответ"); click("Далее");
  expect(screen.getByText("Вопрос № 2")).toBeVisible();
  click(/Все вопросы/); click("Закладки · 0"); click("К вопросу");
  click("Предыдущий вопрос");
  expect(screen.getByText("Вопрос № 1")).toBeVisible();
  click(/Все вопросы/); click("Без ответа"); click(/^№ 2 /);
  click(/Все вопросы/); click("Все"); click("К вопросу");
  expect(screen.getByText("Вопрос № 2 · Без ответа")).toBeVisible();
  fireEvent.click(screen.getByLabelText("А")); fireEvent.click(screen.getByLabelText("В"));
  click("Проверить ответ");
  expect(screen.getByText("Вопрос № 2 · Фильтр «Без ответа»")).toBeVisible();
  click("К списку");
  expect(screen.getByRole("button",{name:"Без ответа"})).toHaveAttribute("aria-pressed","true");
  expect(screen.getByText("Здесь пока нет вопросов.")).toBeVisible();
});

const sourceEdition = (hash: string) => {
  const release = releaseIndex.find(r => r.sha256 === hash)!;
  return {area: release, release, switchTo: vi.fn()};
};

it("reveals the relevant paragraph after grading only and keeps the section link",()=>{
  const edition = sourceEdition("a643bb89b199bcc986d54d16374ae08e12cf053e240cd61fc72a2ebdaa9ba7f9");
  const ref = {"url":"https://www.consultant.ru/document/cons_doc_LAW_15234/3b668215163e75b4b35ed3e0c0286007fd4ddfbd/","citation":"116-ФЗ, ст. 9, п. 1"};
  const exercise = {...single, sourceNumber:5, sources:[ref]};
  render(<Drill book={{...book,code:"Б.7",cards:[exercise]}} edition={edition}/>);
  expect(screen.queryByText(/Фрагмент закона/)).toBeNull();
  expect(screen.queryByText(/приборов и систем контроля/)).toBeNull();
  fireEvent.click(screen.getByLabelText("Первый"));
  click("Проверить ответ");
  expect(screen.getByRole("link",{name:ref.citation})).toHaveAttribute("href",ref.url);
  expect(screen.getByText(/приборов и систем контроля/)).not.toBeVisible();
  fireEvent.click(screen.getByText(/Фрагмент закона/));
  expect(screen.getByText(/приборов и систем контроля/)).toBeVisible();
  expect(screen.getByText(/pravo.gov.ru от 28.11.2026/)).toBeVisible();
  expect(screen.queryByText(/вести учет аварий/)).toBeNull();
});

it("uses the exact edition, question, section and label even for identical citations",()=>{
  const hash = "a643bb89b199bcc986d54d16374ae08e12cf053e240cd61fc72a2ebdaa9ba7f9";
  const ref = {"url":"https://www.consultant.ru/document/cons_doc_LAW_15234/3b668215163e75b4b35ed3e0c0286007fd4ddfbd/","citation":"116-ФЗ, ст. 9, п. 1"};
  expect(sourceGuide("10d100191182c188aa81e7e1eaf5f36db74761ae8c678f8f22c4b26e660a5c39",5,ref)).toMatchObject({kind:"law",paragraphs:[expect.any(String),expect.stringContaining("вести учет аварий")]});
  expect(sourceGuide(hash,6,ref)).toBeUndefined();
  expect(sourceGuide(undefined,5,ref)).toBeUndefined();
  expect(sourceGuide("0".repeat(64),5,ref)).toBeUndefined();
  expect(sourceGuide(hash,5,{...ref,url:ref.url+"?other"})).toBeUndefined();
  expect(sourceGuide(hash,5,{...ref,citation:ref.citation+"а"})).toBeUndefined();
});

it("adds pages for each relevant document after a correct response",()=>{
  const edition = sourceEdition("1c31190f82dd8f134abdcc90c40a192042c4aa6e12949c6740d3e4887ea1ea61");
  const sources = [{"url":"https://www.consultant.ru/document/cons_doc_LAW_372483/601cbc4c9b1a8f59351e55befd3cdb760cbb1452/","citation":"Правила № 528, п. 27"},{"url":"https://www.consultant.ru/document/cons_doc_LAW_372483/5dc0a3e602ba215d47a65b9f3b14a846f6e0799f/","citation":"Правила № 528, пп. 2–4"},{"url":"https://www.consultant.ru/document/cons_doc_LAW_372483/111d7ff61a9ca79dafe5444acb983b8edba3cc39/","citation":"Правила № 528, п. 21"}];
  const exercise = {...single,sourceNumber:395,sources};
  render(<Drill book={{...book,code:"Б.2.1",cards:[exercise]}} edition={edition}/>);
  expect(screen.queryByRole("link",{name:/Приказ № 528/})).toBeNull();
  fireEvent.click(screen.getByLabelText("Второй")); click("Проверить ответ");
  expect(screen.getAllByRole("link",{name:/Приказ № 528, PDF/}).map(a=>a.getAttribute("href"))).toEqual(
    [15,2,3,4,12,13].map(n=>"http://publication.pravo.gov.ru/file/pdf?eoNumber=0001202012280041#page="+n));
});

it("preserves both ungraded references without directing learners to the superseded PDF",()=>{
  const edition = sourceEdition("1c31190f82dd8f134abdcc90c40a192042c4aa6e12949c6740d3e4887ea1ea61");
  const note = readingNoteFor(edition.release.sha256,2)!;
  render(<Drill edition={edition} book={{...book,code:"Б.2.1",cards:[{number:1,sourceNumber:2,prompt:"Разбор",page:2,note}]}}/>);
  expect(screen.getByText(/Только для чтения.*В статистику/)).toBeVisible();
  for(const ref of note.sources) expect(screen.getByRole("link",{name:ref.citation})).toHaveAttribute("href",ref.url);
  expect(screen.getAllByRole("link",{name:/PDF, страница/}).map(a=>a.getAttribute("href"))).toEqual(
    [4,5].map(n=>"http://publication.pravo.gov.ru/file/pdf?eoNumber=0001202009180021#page="+n));
  expect(screen.queryByRole("button",{name:"Проверить ответ"})).toBeNull();
});

it("keeps the scope of the exception in the read-only article 7 extract",()=>{
  const edition = sourceEdition("60dbcfde0718ad34a39200f4d8f48433ec3bc3ff964e6c532dcee90c8482cb92");
  const note=readingNoteFor(edition.release.sha256,49)!;
  render(<Drill edition={edition} book={{...book,code:"Б.9.1",cards:[{number:1,sourceNumber:49,prompt:"Разбор",page:6,note}]}}/>);
  fireEvent.click(screen.getByText(/Фрагмент закона/));
  expect(screen.getByText(/^2\. Если техническим регламентом/)).toBeVisible();
  expect(screen.getByText(/^при отсутствии в технической документации/)).toBeVisible();
  expect(screen.queryByRole("button",{name:"Проверить ответ"})).toBeNull();
});

// The hook supplies internal slots, whereas the learner sees PDF question numbers.
const handoffBook: Workbook = {...book, total:226, cards:[
  {...single,sourceNumber:10}, {...single,number:2,sourceNumber:11,prompt:"Другая тема"},
  {number:3,sourceNumber:194,prompt:"Спорный вопрос",page:12},
]};
const syncScope: practiceSync.PracticeSyncScope = {
  userId:"user",organizationId:"org",courseId:"course",enrollmentId:"enrollment",epoch:"1",sha256:"c".repeat(64),
};
function handoff(saved=[1], archive=false, workbook=handoffBook) {
  const state={current:2,saved,results:{} as Record<number,boolean>};
  const hook={
    state, status:"synced" as const, volatile:false, readBack:true, awaitingRead:false,
    setState:vi.fn(), flush:vi.fn(async()=>{}),
    recordPosition:vi.fn((n:number)=>{state.current=n;}),
    recordResult:vi.fn((n:number,correct:boolean)=>{state.current=n;state.results[n]=correct;}),
  };
  vi.spyOn(practiceSync,"usePracticeSync").mockReturnValue(hook);
  const drill=()=> <Drill book={workbook} sync={syncScope} storageKey="handoff" archive={archive}/>;
  const view=render(drill());
  const arrive=(n:number)=>{state.current=n;view.rerender(drill());};
  return {hook,arrive};
}

it("offers a confirmed handoff by source number without losing an unchecked selection or writing a new position",()=>{
  const {hook,arrive}=handoff();
  click(/Все вопросы/); click("Закладки · 1"); click(/^№ 10 /);
  expect(hook.recordPosition).toHaveBeenCalledExactlyOnceWith(1);
  expect(screen.queryByText(/Продолжить с вопроса/)).toBeNull();
  fireEvent.click(screen.getByLabelText("Второй"));
  hook.readBack=false;
  arrive(3);
  expect(screen.queryByText(/Продолжить с вопроса/)).toBeNull();
  hook.readBack=true;
  arrive(3);
  expect(screen.getByText("Вопрос № 10 · Закладки")).toBeVisible();
  expect(screen.getByText(/снимется фильтр «Закладки»/)).toBeVisible();
  expect(screen.getByLabelText("Второй")).toBeChecked();
  const jump="Продолжить с вопроса № 194";
  screen.getByRole("button",{name:jump}).focus();
  click(jump);
  expect(screen.getByText(/Непроверенный выбор не сохранится/)).toBeVisible();
  expect(screen.getByRole("button",{name:"Остаться на вопросе № 10"})).toHaveFocus();
  click("Остаться на вопросе № 10");
  expect(screen.getByLabelText("Второй")).toBeChecked();
  expect(screen.getByRole("button",{name:jump})).toHaveFocus();
  click(jump); click("Перейти без проверки");
  expect(screen.getByText("Вопрос № 194")).toBeVisible();
  expect(screen.getByRole("heading",{name:"Спорный вопрос"})).toHaveFocus();
  expect(screen.queryByText(/Продолжить с вопроса/)).toBeNull();
  expect(hook.recordResult).not.toHaveBeenCalled();
  expect(hook.recordPosition).toHaveBeenCalledTimes(1);
  click(/Все вопросы/);
  expect(screen.getByRole("button",{name:"Все"})).toHaveAttribute("aria-pressed","true");
});

it("keeps the checked explanation, search and matching bookmark filter through a handoff",()=>{
  const {hook,arrive}=handoff([1,3]);
  click(/Все вопросы/); click("Закладки · 2"); click(/^№ 10 /);
  fireEvent.click(screen.getByLabelText("Второй")); click("Проверить ответ");
  click(/Все вопросы/);
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"10"}});
  arrive(3);
  expect(screen.getByRole("searchbox")).toHaveValue("10");
  expect(screen.queryByText(/Продолжить с вопроса/)).toBeNull();
  click("К вопросу");
  expect(screen.getByText(single.why)).toBeVisible();
  expect(screen.getByLabelText("Второй")).toBeChecked();
  click("Продолжить с вопроса № 194");
  expect(screen.getByText("Вопрос № 194 · Закладки")).toBeVisible();
  expect(screen.queryByText(single.why)).toBeNull();
  expect(hook.recordResult).toHaveBeenCalledExactlyOnceWith(1,true);
  expect(hook.recordPosition).toHaveBeenCalledTimes(1);
});

it("does not advertise an archive or a projected position as a saved destination",()=>{
  const archive=handoff([1],true);
  click(/Все вопросы/); click(/^№ 10 /);
  archive.arrive(3);
  expect(screen.queryByText(/Продолжить с вопроса/)).toBeNull();
  expect(archive.hook.recordPosition).not.toHaveBeenCalled();
  cleanup();
  const base=handoff([],false,{...handoffBook,code:"Б.2.1",total:405});
  click(/Все вопросы/); click(/^№ 11 /);
  base.arrive(1);
  expect(screen.queryByText(/Продолжить с вопроса/)).toBeNull();
});

it("opens the new checks as a focused set, keeps read-only items out, and hides the set in the archive",()=>{
  const extended={...book,addedChecks:[2]};
  const mounted=render(<Drill book={extended}/>);
  click(/Все вопросы/); click("Добавлена проверка · 1");
  expect(screen.getAllByRole("button",{name:/№/})).toHaveLength(1);
  expect(screen.getByText(/Эти вопросы уже были в перечне/)).toBeVisible();
  click(/Два ответа/);
  expect(screen.getByText("Условие задачи.")).toBeInTheDocument();
  expect(screen.getByText(/Вопрос № 2 · Добавлена проверка/)).toBeInTheDocument();
  mounted.unmount();
  render(<Drill book={extended} archive/>);
  click(/Все вопросы/);
  expect(screen.queryByRole("button",{name:/Добавлена проверка/})).toBeNull();
});

it("locates the archived PDF card independently of its old storage slot and leaves marks isolated",()=>{
  const archive:Workbook={...book,cards:[{...book.cards[2],number:1,sourceNumber:2,prompt:"Два ответа",page:1}]};
  const target=vi.fn();
  const from=render(<Drill book={archive} archive onRevisit={target}/>);
  click("Открыть № 2 в текущей редакции");
  expect(target).toHaveBeenCalledTimes(1);
  const ref=target.mock.calls[0][0];
  from.unmount();
  const current=render(<Drill book={book} target={ref}/>);
  expect(screen.getByText("Вопрос № 2")).toBeVisible();
  expect(screen.getAllByRole("checkbox")).toHaveLength(3);
  expect(screen.getByText("0 из 2")).toBeVisible();
  click("Предыдущий вопрос");
  expect(screen.getByText("Вопрос № 1")).toBeVisible();
  current.unmount();
  for (const changed of [{sourceNumber:1},{hash:"other"},{code:"other"},{page:3},{prompt:"Новая формулировка"}]) {
    const rejected=render(<Drill book={book} target={{...ref,...changed}}/>);
    expect(screen.getByText(/вопрос изменился или отсутствует/)).toBeVisible();
    expect(screen.getByText("Вопрос № 1")).toBeVisible();
    rejected.unmount();
  }
});

it("keeps archived results and bookmarks visible without changing them while browsing",()=>{
  const old=JSON.stringify({current:2,saved:[2],results:{1:true,2:false}});
  localStorage.setItem("archive",old);
  const view=render(<Drill book={book} storageKey="archive" archive/>);
  expect(screen.getByText("Ранее была ошибка")).toBeVisible();
  expect(screen.getByText("В закладках")).toBeVisible();
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"В закладках"})).not.toBeInTheDocument();
  click("Предыдущий вопрос");
  expect(screen.getByText("Ранее верно")).toBeVisible();
  expect(screen.queryByRole("button",{name:"Проверить ответ"})).not.toBeInTheDocument();
  click(/Все вопросы/); click("Закладки · 1"); click(/Два ответа/);
  expect(screen.getByText("Ранее была ошибка")).toBeVisible();
  view.unmount();
  expect(localStorage.getItem("archive")).toBe(old);
});

it("binds feedback only to a unique, visible, local copy of the pinned workbook",()=>{
  const area = releaseIndex.find(r=>r.sha256===clarificationIndex.books[0])!;
  const title="Требования промышленной безопасности к подъемным сооружениям";
  const base={id:String(area.document),name:String(area.label),course_id:String(area.course),documentType:WORKBOOK_TYPE,visible_to_students:true};
  const extra={...base,id:String(clarificationIndex.document),name:String(clarificationIndex.label)};
  const direct=(...docs:typeof base[])=>availableWorkbooks(area.course,[base,...docs],title)[0];
  expect(direct(extra).clarificationDocument).toBe(extra.id);
  expect(direct().document).toBe(base.id);
  expect(availableWorkbooks(area.course,[extra],title)).toHaveLength(0);
  for(const change of [{id:"other"},{name:"other"},{documentType:"other"},{file_url:"external"},
    {visible_to_students:false},{course_id:"other"}])
    expect(direct({...extra,...change}).clarificationDocument).toBeUndefined();
  const child=(...docs:typeof base[])=>availableWorkbooks("copy",[{...base,id:"local",course_id:"copy"},...docs],title,area.course)[0];
  const local={...extra,id:"local-feedback",course_id:"copy"};
  expect(child(extra).clarificationDocument).toBeUndefined();
  expect(child({...extra,course_id:"copy"}).clarificationDocument).toBeUndefined();
  expect(child(local).clarificationDocument).toBe(local.id);
  expect(child(local,local).clarificationDocument).toBeUndefined();
});

it("updates only the explanation for a graded source number on the exact edition",()=>{
  const [hash, other]=clarificationIndex.books;
  const current={...book,cards:[{...single,sourceNumber:22},book.cards[2]]};
  const entry={hash,number:22,why:"Пояснение с уточнением"};
  const data={schema:1,entries:[entry,{...entry,hash:other,why:"Иное обоснование"}]};
  const updated=applyClarifications(current,hash,data);
  expect(updated).toEqual({...current,clarifiedCount:1,cards:[{...single,sourceNumber:22,why:entry.why},book.cards[2]]});
  expect(current.cards[0]).toEqual({...single,sourceNumber:22});
  expect(applyClarifications(current,"other",data)).toBe(current);
  for(const invalid of [entry,{...entry,number:1},{...entry,number:3},{...entry,why:""},{...entry,hash:"other"}])
    expect(applyClarifications(current,hash,{schema:1,entries:[entry,invalid]})).toBe(current);
});

it("labels the existing option order before grading and spaces references only in feedback",()=>{
  const cards=[{...single,why:"ВариантB. В вариантеC пример, вC исключение. D1 и 20 °C.",choices:["Первый","Второй","Третий"]},book.cards[1]];
  render(<Drill book={{...book,cards,code:"Б.9.6"}}/>);
  expect(screen.queryByText(/Вариант B/)).toBeNull();
  fireEvent.click(screen.getByRole("radio",{name:"A. Первый"}));
  expect(screen.getByRole("radio",{name:"B. Второй"})).not.toBeChecked();
  click("Проверить ответ");
  expect(screen.getByText(/Есть ошибка/)).toBeVisible();
  expect(screen.getByText("Вариант B. В варианте C пример, в C исключение. D1 и 20 °C.")).toBeVisible();
  click("Далее");
  for(const name of ["A. А","C. В"]) fireEvent.click(screen.getByRole("checkbox",{name}));
  click("Проверить ответ");
  expect(screen.getByText("Верно")).toBeVisible();
});

it("binds reading only to its own visible assignment, including in a catalogue copy",()=>{
  const area = releaseIndex.find(x=>x.code==="Б.2.1")!;
  const title="Требования промышленной безопасности в нефтяной и газовой промышленности";
  const base={id:area.document,name:area.label,course_id:String(area.course),documentType:WORKBOOK_TYPE,visible_to_students:true};
  const extra={...base,id:"08c1237a-9b54-4a5b-8ecb-11e135594172",name:"Б.2.1 · Дополнение к перечню для чтения"};
  const direct=(doc:typeof extra)=>availableWorkbooks(area.course,[base,doc],title)[0];
  expect(direct(extra).readingDocument).toBe(extra.id);
  expect(availableWorkbooks(area.course,[extra],title)).toHaveLength(0);
  for(const change of [{id:"other"},{course_id:"other"},{visible_to_students:false},{documentType:"other"},{name:"other"}])
    expect(direct({...extra,...change}).readingDocument).toBeUndefined();
  const local={...base,id:"copy",course_id:"child"};
  const add={...extra,id:"local-extra",course_id:"child"};
  const child=(...docs:typeof extra[])=>availableWorkbooks("child",[local,...docs],title,area.course)[0];
  expect(child(extra).readingDocument).toBeUndefined();
  expect(child(add)).toMatchObject({document:"copy",readingDocument:add.id,course:"child"});
  expect(child(add,add).readingDocument).toBeUndefined();
});

it("preserves earlier marks, navigates in PDF order, and never scores the inserted question",()=>{
  const expanded:Workbook={...book,total:3,cards:[
    {...single,sourceNumber:1},
    {...single,number:2,sourceNumber:3,prompt:"Задание после пропуска"},
    {number:3,sourceNumber:2,prompt:"Дополнительный вопрос",page:7}
  ]};
  localStorage.setItem("expanded",JSON.stringify({current:2,saved:[2],results:{2:true,3:false}}));
  const view=render(<Drill book={expanded} storageKey="expanded"/>);
  expect(screen.getByText("Вопрос № 3")).toBeInTheDocument();
  expect(screen.getByText("В закладках")).toBeInTheDocument();
  click("Предыдущий вопрос");
  expect(screen.getByText("Вопрос № 2")).toBeInTheDocument();
  expect(screen.getByRole("link",{name:/Исходный вопрос/})).toHaveAttribute("href",book.source+"#page=7");
  expect(screen.queryByText("Проверить ответ")).not.toBeInTheDocument();
  click("В закладки"); click("Далее");
  expect(screen.getByText("Вопрос № 3")).toBeInTheDocument();
  click(/Все вопросы/);
  const buttons=screen.getAllByRole("button",{name:/№/});
  expect(buttons.map(b=>b.textContent?.slice(0,3))).toEqual(["№ 1","№ 2","№ 3"]);
  click("Для чтения");
  expect(screen.getAllByRole("button",{name:/№/})).toHaveLength(1);
  click(/Дополнительный вопрос/);
  view.unmount();
  expect(restoreDrill(expanded,"expanded")).toEqual({current:3,saved:[2,3],results:{2:true}});
});

it("requires the exact course and visible workbook",()=>{
  const id="03c82cee-b700-4f23-ac8f-d4ce8c9a6906";
  const course_id="3ef04715-2be1-4981-a5c1-c84e6b57087c";
  expect(findWorkbook(course_id,[{id,course_id,visible_to_students:true}])?.code).toBe("Б.9.3");
  expect(findWorkbook(course_id,[])).toBeUndefined();
  expect(findWorkbook("other",[{id,course_id,visible_to_students:true}])).toBeUndefined();
  expect(findWorkbook(course_id,[{id,course_id,visible_to_students:false}])).toBeUndefined();
});
it("gives immediate feedback, remembers only local marks per learner and allows correcting errors",()=>{
  render(<Drill book={book} storageKey="first"/>);
  expect(screen.queryByText(single.why)).not.toBeInTheDocument();
  expect(screen.getByText("Проверить ответ")).toBeDisabled();
  fireEvent.click(screen.getByLabelText("Первый"));
  click("Проверить ответ");
  expect(screen.getByText(single.why)).toBeInTheDocument();
  expect(screen.getByRole("link",{name:/Пункт 140/})).toHaveAttribute("href",source);
  click("В закладки"); click(/Все вопросы/); click(/Ошибки/);
  expect(screen.queryByText("Два ответа")).not.toBeInTheDocument();
  click(/Найдите документ/);
  fireEvent.click(screen.getByLabelText("Второй")); click("Проверить ответ");
  expect(within(screen.getByRole("status")).getByText("Верно")).toBeInTheDocument();
  expect(restoreDrill(book, "first")).toEqual({current:1,results:{1:true},saved:[1]});
  expect(restoreDrill(book, "second").saved).toEqual([]);
  expect(localStorage.getItem("first")).not.toMatch(/Второй|Пункт|документ/);
});
it("shows context first, checks the complete set in either order and skips scoring held questions",()=>{
  render(<Drill book={book} storageKey="second"/>);
  click(/Все вопросы/);
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"2"}});
  click(/Два ответа/);
  expect(screen.getByText(/Учебное условие/)).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("В"));
  expect(screen.getByText("Проверить ответ")).toBeDisabled();
  fireEvent.click(screen.getByLabelText("А")); click("Проверить ответ");
  expect(restoreDrill(book,"second").results[2]).toBe(true);
  click("Далее");
  expect(screen.getByText(/Только для чтения/)).toBeInTheDocument();
  expect(screen.queryByText("Проверить ответ")).not.toBeInTheDocument();
  expect(restoreDrill(book,"second").current).toBe(3);
});
it("reads expired editions without scoring and tolerates unavailable storage",()=>{
  vi.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw Error("storage")});
  render(<Drill book={{...book,expires:"2000-01-01T00:00:00Z"}} storageKey="first"/>);
  expect(screen.getByText(/на пересмотре/)).toBeInTheDocument();
  expect(screen.getByText(/не сохранил/)).toBeInTheDocument();
  expect(screen.queryByRole("radio")).not.toBeInTheDocument();
});

const cutoff = "2026-12-31T21:00:00Z";

it.each([
  ["Б.1.1","3958886072a2f6781c29e4a23cbd6c9bc4cb6d6aa5590912bf50ffb55635ef53","01.08.2024","72-рп"],
  ["Б.2.1","0f184dbaf5a992651b90197895a91b5b906662ea57910508e3775755da98776a","30.07.2024","70-рп"],
  ["Б.9.1","a4e7c18b0465b82b32f2c1ad82d8943fd7829d48c99952ecccfc05973751ddd4","10.07.2024","54-рп"],
])("uses the stamp of the specific PDF of %s, independently of receipt and review", (code,sourceHash,date,order)=>{
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-13T00:00:00Z"));
  const edition = {...book, code, sourceHash, observedAt:"2026-12-06T22:00:00Z"};
  render(<Drill book={edition}/>);
  const stamp=screen.getByRole("link",{name:"Перечень от "+date+" № "+order});
  expect(stamp).toHaveAttribute("href", book.source+"#page=1");
  expect(stamp).toHaveAttribute("rel","noopener noreferrer");
  expect(screen.getByText("PDF получен 07.12.2026 (МСК)")).toBeVisible();
  expect(screen.getByText(/Плановая сверка от 11.12.2026/)).toBeVisible();
  expect(screen.getByRole("link",{name:/Исходный вопрос/})).toHaveAttribute("href",book.source+"#page=1");
  click(/Все вопросы/);
  click(/Без ключа/);
  expect(screen.getByRole("link",{name:/Исходный вопрос/})).toHaveAttribute("href",book.source+"#page=2");
  expect(stamp).toHaveAttribute("href",book.source+"#page=1");
  expect(sourceApproval({...edition,code:"Б.9.3"})).toBeUndefined();
  expect(sourceApproval({...edition,sourceHash:"f".repeat(64)})).toBeUndefined();
  expect(sourceApproval({...edition,kind:"authored"})).toBeUndefined();
});
it("never calls a download an approval and keeps authored practices separate", ()=>{
  const view=render(<Drill book={book}/>);
  expect(screen.getByText("Дата утверждения не подтверждена")).toBeVisible();
  expect(screen.getByText("PDF получен 06.12.2026 (МСК)")).toBeVisible();
  expect(screen.getByRole("link",{name:"Первая страница перечня"})).toHaveAttribute("href",book.source+"#page=1");
  view.unmount();
  render(<Drill book={{...book,kind:"authored"}}/>);
  expect(screen.queryByText(/Дата утверждения|PDF получен/)).not.toBeInTheDocument();
  expect(screen.queryByRole("link",{name:/перечня/})).not.toBeInTheDocument();
});
it("only links reviewed notes to their verified ungraded numbers",()=>{
  const hash=(code:string)=>releaseIndex.find(r=>r.code===code)!.sha256;
  for(const number of [10,18,78,87,106]){
    const note=readingNoteFor(hash("Б.1.1"),number)!;
    expect(note.number).toBe(number);
    expect(note.sources.length).toBeGreaterThan(0);
    expect(note.sources.every(validCitation)).toBe(true);
    expect(note).not.toHaveProperty("solution");
  }
  for(const [local,other] of [[134,5],[115,108],[108,119],[71,172],[122,194]]){
    const note=readingNoteFor(hash("Б.9.5"),local)!;
    expect(note.number).toBe(local);
    expect(note.why).toBe(readingNoteFor(hash("Б.9.3"),other)?.why);
    expect(note.sources.every(validCitation)).toBe(true);
  }
  expect(readingNoteFor(hash("Б.9.5"),5)).toBeUndefined();
  expect(readingNoteFor(hash("Б.2.1"),10)).toBeUndefined();
  expect(readingNoteFor("f".repeat(64),108)).toBeUndefined();
});
  it("keeps the ropeway example and equipment scope in their ungraded editions only",()=>{
    const note=(code:string,n:number)=>readingNoteFor(releaseIndex.find(r=>r.code===code)!.sha256,n);
    const example=note("Б.9.6",213)!;
    expect(example.why).toContain("Срок службы известен и не истёк");
    expect(example.sources.every(validCitation)).toBe(true);
    expect(example.sources.map(s=>s.citation)).toEqual(["Приказ № 441, пп. 593–595, 599","Приказ № 441, п. 600"]);
    expect(note("Б.9.6",214)).toBeUndefined();
    expect(note("Б.9.3",213)).toBeUndefined();
    const equipment=note("Б.1.1",78)!;
    expect(equipment.sources).toHaveLength(3);
    expect(equipment.why).toContain("применимый регламент");
    for(const n of [example,equipment]){
      expect(n).not.toHaveProperty("choices");
      expect(n).not.toHaveProperty("solution");
    }
  });
it("matches all reading slots to their pinned edition without adding a grade", () => {
  const slots = [
    ["Б.9.5", "0940256fe91ff367f84d38e3da886cbb8e387ad91565444b30fbc7cad0f1e9e8", [9,15,47,71,91,92,93,94,95,96,97,98,99,100,101,102,103,104,105,106,108,115,122,134,142,161]],
    ["Б.9.6", "10f7c2b8591f29570e788af5bf1759b593d2eccd9e44b692684c54a424b23735", [6,10,19,53,75,82,99,101,107,108,112,117,144,150,164,170,213,294,296]],
    ["Б.9.8", "47f852e9a1885a81ab12c3422972ba45111d10a2b9c4880bc420dfdeaf719897", [1,3,28,44,59,60,63,66,69,70,88,90,99,100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,115]],
  ] as const;
  for (const [code, sha, expected] of slots) {
    const release = releaseIndex.find(r => r.sha256 === sha)!;
    expect(release.code).toBe(code);
    expect(release.total - release.graded).toBe(expected.length);
    const slotsFound: number[] = [];
    for (let n = 1; n <= release.total; n++) {
      const note = readingNoteFor(sha, n);
      if (!note) continue;
      slotsFound.push(n);
      expect(note.number).toBe(n);
      expect(Object.keys(note).sort()).toEqual(["number","sources","why"]);
      expect(note.why.trim()).not.toBe("");
      expect(note.sources.length).toBeGreaterThan(0);
      expect(note.sources.every(validCitation)).toBe(true);
    }
    expect(slotsFound).toEqual(expected);
  }
  const installation = (n: number) => readingNoteFor(slots[0][1], n);
  const cargo = (n: number) => readingNoteFor(slots[2][1], n);
  for (const [a,b] of [[91,99],[92,100],[93,101],[94,102],[95,103],[96,104],[97,105],[98,106],[99,107],[100,108],[102,110],[103,111],[104,113],[105,114],[106,115]]) {
    expect(cargo(b)).toEqual({...installation(a), number:b});
  }
  expect(cargo(109)?.why).toContain("1.6 ПБ");
  expect(cargo(112)?.why).toContain("утратила силу");
  expect(installation(101)?.why).not.toBe(cargo(104)?.why);
  expect(installation(109)).toBeUndefined();
  expect(installation(112)).toBeUndefined();
  expect(readingNoteFor("a".repeat(64), 99)).toBeUndefined();
});

it("matches the scanned pages for all 33 reading cards, including the distinct cargo cases", () => {
  const installation = [[6,7],[6],[8,10],[10,11],[12],[12],[5,10,11],[13,14,15],[14,15],[16],[6,12],[15,16],[12,13,15],[6],[8,9,10,15],[11]];
  const cargo = [...installation.slice(0,10),[6],installation[11],installation[12],[14],...installation.slice(13)];
  let total = 0;
  for (const [code, first, pages] of [["Б.9.5",91,installation],["Б.9.8",99,cargo]] as const) {
    const hash = releaseIndex.find(row => row.code === code)!.sha256;
    pages.forEach((expected, offset) => {
      const note = readingNoteFor(hash, first + offset)!;
      const ref = note.sources[0];
      expect(sourcePages(ref)).toMatchObject({pdf:"https://www.gosnadzor.ru/industrial/rukovodstva-po-bezopasnosti/Пр-212.pdf", pages:expected});
      expect(sourcePages({...ref,url:ref.url+"#other"})).toBeUndefined();
      expect(sourcePages({...ref,citation:ref.citation+"0"})).toBeUndefined();
      for (const other of note.sources.slice(1)) {
        if (other.citation.startsWith("Приказ № 519")) {
          expect(sourcePages(other)).toMatchObject({pdf:"https://minjust.consultant.ru/files/54606",pages:[1,2]});
        } else if (other.citation.startsWith("Приказ № 412")) {
          expect(sourcePages(other)).toMatchObject({pdf:"http://publication.pravo.gov.ru/file/pdf?eoNumber=0001202611300110",pages:[1]});
        } else expect(sourcePages(other)).toBeUndefined();
      }
      total += note.sources.filter(sourcePages).length;
    });
  }
  expect(total).toEqual(70);
});

it("keeps the text link and separates the guide, amended date and future order on an ungraded card", () => {
  const code="Б.9.8";
  const note=readingNoteFor(releaseIndex.find(row => row.code === code)!.sha256,112)!;
  const current = {...book,code,cards:[{number:1,sourceNumber:112,prompt:"Для чтения",page:1,note}]};
  const {rerender}=render(<Drill book={current} storageKey="source-pages"/>);
  const saved=localStorage.getItem("source-pages");
  const links=screen.getAllByRole("link",{name:/PDF, страница/});
  for (const ref of note.sources) expect(screen.getByRole("link",{name:ref.citation})).toHaveAttribute("href",ref.url);
  for (const [name,url] of [
    ["Руководство № 212, PDF, страница 14","https://www.gosnadzor.ru/industrial/rukovodstva-po-bezopasnosti/Пр-212.pdf#page=14"],
    ["Изменение срока по приказу № 4, PDF, страница 1","https://minjust.consultant.ru/files/54606#page=1"],
    ["Изменение срока по приказу № 4, PDF, страница 2","https://minjust.consultant.ru/files/54606#page=2"],
    ["Приказ № 412, PDF, страница 1","http://publication.pravo.gov.ru/file/pdf?eoNumber=0001202611300110#page=1"],
  ]) {
    const link=screen.getByRole("link",{name});
    expect(link).toHaveAttribute("href",url);
    expect(link).toHaveAttribute("rel","noopener noreferrer");
    expect(link).toHaveAttribute("target","_blank");
  }
  expect(links.filter(a=>a.getAttribute("href")?.includes("#page="))).toHaveLength(4);
  expect(screen.queryByRole("button",{name:"Проверить"})).toBeNull();
  expect(localStorage.getItem("source-pages")).toBe(saved);
  rerender(<Drill book={current} storageKey="source-pages" archive/>);
  expect(screen.queryByRole("link",{name:/PDF, страница/})).toBeNull();
});

it("binds the escalator references to the fourteen reading items without inventing a key",()=>{
  const sha="60dbcfde0718ad34a39200f4d8f48433ec3bc3ff964e6c532dcee90c8482cb92";
  const release=releaseIndex.find(r=>r.sha256===sha)!;
  expect(release).toMatchObject({code:"Б.9.1",graded:117,total:131});
  const expected=[1,2,32,49,57,67,74,92,107,120,123,124,130,131];
  const notes=Array.from({length:release.total},(_,i)=>readingNoteFor(sha,i+1)).filter(Boolean);
  expect(notes.map(n=>n!.number)).toEqual(expected);
  expect(notes.flatMap(n=>n!.sources)).toHaveLength(30);
  for(const note of notes){
    expect(Object.keys(note!).sort()).toEqual(["number","sources","why"]);
    expect(note!.sources.length).toBeGreaterThan(0);
    expect(note!.sources.every(validCitation)).toBe(true);
    expect(note!.why.trim().length).toBeGreaterThan(0);
  }
  const review=readingNoteFor(sha,49)!;
  expect(review.sources.map(s=>s.citation)).toEqual(["Федеральный закон № 116-ФЗ, ст. 7, п. 2, абз. 4","Приказ № 420, п. 4, абз. 4","Приказ № 488, п. 181, для сопоставления · PDF, с. 53"]);
  expect(review.why).toContain("свыше 10 лет");
  expect(readingNoteFor("a".repeat(64),49)).toBeUndefined();
});

it("binds oil and gas reading notes to the twenty ungraded slots of edition five only",()=>{
  const editions=releaseIndex.filter(r=>r.code==="Б.2.1");
  const current="1c31190f82dd8f134abdcc90c40a192042c4aa6e12949c6740d3e4887ea1ea61";
  const expected=[2,5,13,17,25,26,44,63,74,76,117,149,155,174,256,262,272,323,336,365];
  expect(editions.find(r=>r.sha256===current)).toMatchObject({total:405,graded:385});
  for(const edition of editions){
    const found:number[]=[];
    for(let n=1;n<=edition.total;n++){
      const note=readingNoteFor(edition.sha256,n);
      if(!note)continue;
      found.push(n);
      expect(note.number).toBe(n);
      expect(note.why.trim()).not.toBe("");
      expect(note.sources.length).toBeGreaterThan(0);
      expect(note.sources.every(validCitation)).toBe(true);
      expect(note).not.toHaveProperty("choices");
      expect(note).not.toHaveProperty("solution");
    }
    expect(found).toEqual(edition.sha256===current?expected:[]);
  }
});

it("shows the contradictory wording with the rule and bookmark but no grading action",()=>{
  const note=readingNoteFor("1c31190f82dd8f134abdcc90c40a192042c4aa6e12949c6740d3e4887ea1ea61",272)!;
  const sample:Workbook={...book,code:"Б.2.1",cards:[single,{number:2,sourceNumber:272,prompt:"Сопоставьте формулировки",page:31,note}]};
  render(<Drill book={sample}/>);
  click(/Все вопросы/);
  click(/Сопоставьте формулировки/);
  expect(screen.getByText(/Только для чтения.*В статистику/)).toBeVisible();
  expect(screen.getByText(note.why)).toBeVisible();
  expect(note.why).toContain("не должна исключать");
  expect(note.why).toContain("«должна исключать»");
  for(const ref of note.sources){
    const link=screen.getByRole("link",{name:ref.citation});
    expect(link).toHaveAttribute("href",ref.url);
    expect(link).toHaveAttribute("rel","noopener noreferrer");
  }
  expect(screen.queryByRole("button",{name:"Проверить ответ"})).toBeNull();
  click("В закладки");
  expect(screen.getByText("В закладках")).toBeVisible();
  expect(screen.getByText(/С проверкой 1 · Для чтения 1/)).toBeVisible();
});

const beforeCutoff = () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(Date.parse(cutoff) - 1500));
};
it("hides the time-limited explanation and all amendment links in an open oil card at expiry",()=>{
  beforeCutoff();
  const note=readingNoteFor("1c31190f82dd8f134abdcc90c40a192042c4aa6e12949c6740d3e4887ea1ea61",155)!;
  const prompt="Пределы применения правила";
  const sample:Workbook={...book,code:"Б.2.1",expires:cutoff,cards:[{number:1,sourceNumber:155,prompt,page:17,note}]};
  render(<Drill book={sample}/>);
  expect(note.sources).toHaveLength(4);
  expect(screen.getByText(note.why)).toBeVisible();
  for(const ref of note.sources)expect(screen.getByRole("link",{name:ref.citation})).toBeVisible();
  click("В закладки");
  act(()=>vi.advanceTimersByTime(1500));
  expect(screen.queryByText(note.why)).toBeNull();
  for(const ref of note.sources)expect(screen.queryByRole("link",{name:ref.citation})).toBeNull();
  expect(screen.getByText(prompt)).toBeVisible();
  expect(screen.getByText("В закладках")).toBeVisible();
});
it("keeps stable edition numbers in same-day copies and drops grading from the header at expiry",()=>{
  beforeCutoff();
  const rows=releaseIndex.filter(r=>r.code==="Б.2.1");
  const copy="copy", title="Требования промышленной безопасности в нефтяной и газовой промышленности (копия)";
  const docs=rows.map(r=>({course_id:copy,id:"local-"+r.document,documentType:WORKBOOK_TYPE,name:r.label,visible_to_students:true}));
  const [area]=availableWorkbooks(copy,docs,title,rows[0].course);
  const editions=[area,...area.previous!];
  expect(editions.map(practiceEditionNumber)).toEqual(rows.map((_,i)=>rows.length-i));
  expect(editions.slice(-5).map(practiceEditionNumber)).toEqual([5,4,3,2,1]);
  const third=editions.find(e=>practiceEditionNumber(e)===3)!;
  const [sparse]=availableWorkbooks(copy,docs.filter(d=>d.id===third.document),title,rows[0].course);
  expect(practiceEditionNumber(sparse)).toBe(3);
  expect(sparse.archived).toBe(true);
  expect(practiceEditionNumber({...area,sha256:"f".repeat(64)})).toBeUndefined();
  const switchTo=vi.fn();
  const view=render(<Drill book={{...book,expires:cutoff}} edition={{area,release:area,switchTo}}/>);
  const selectedLabel=`Редакция ${rows.length} от ${area.releasedOn!.split("-").reverse().join(".")}`;
  expect(screen.getByText(`${selectedLabel} · С проверкой ${area.graded} из 405`)).toBeVisible();
  expect(screen.getByText("Проверка ответов до 01.01.2027, 00:00 МСК.")).toBeVisible();
  fireEvent.click(screen.getByText("Предыдущие редакции"));
  expect(screen.getByText("Редакция 4 от 12.12.2026 · 315 из 405 · Мои отметки")).toBeVisible();
  click("Редакция 3 от 12.12.2026 · 307 из 405 · Мои отметки");
  expect(switchTo).toHaveBeenCalledWith(sparse.document);
  act(()=>vi.advanceTimersByTime(1500));
  expect(screen.queryByText(/С проверкой \d+ из 405|Проверка ответов до/)).toBeNull();
  expect(screen.getByText(`${selectedLabel} · На пересмотре · Только чтение`)).toBeVisible();
  view.unmount();
  render(<Drill book={book} archive edition={{area:sparse,release:sparse,switchTo}}/>);
  expect(screen.getByText("Архив · Редакция 3 от 12.12.2026 · Только чтение")).toBeVisible();
  expect(screen.queryByText("Предыдущие редакции")).toBeNull();
  expect(screen.queryByRole("button",{name:"Проверить ответ"})).toBeNull();
});
it("distinguishes newly authored cases from changes in checking an official list",()=>{
  beforeCutoff();
  render(<Drill book={{...book,kind:"authored",expires:cutoff,addedChecks:[2]}}/>);
  click(/Все вопросы/); click("Новые ситуации · 1");
  expect(screen.getAllByRole("button",{name:/№/})).toHaveLength(1);
  expect(screen.getByText(/добавлены учебные ситуации с разбором/)).toBeVisible();
  expect(screen.queryByText(/уже были в перечне/)).toBeNull();
  click(/Два ответа/);
  expect(screen.getByText("Вопрос № 2 · Новые ситуации")).toBeVisible();
  click(/Все вопросы/);
  act(()=>vi.advanceTimersByTime(1500));
  expect(screen.queryByRole("button",{name:/Новые ситуации/})).toBeNull();
  expect(screen.getByRole("button",{name:"Для чтения"})).toHaveAttribute("aria-pressed","true");
});
it("keeps the reviewed lifting answers until March midnight in the area picker",()=>{
  vi.useFakeTimers();
  vi.setSystemTime(new Date(Date.parse("2027-02-28T21:00:00Z") - 1500));
  const releases = releaseIndex.filter(r=>r.code==="Б.9.3" || r.code==="Б.9.8");
  render(<PracticeWorkbook releases={releases} close={()=>{}}/>);
  expect(screen.getByRole("button",{name:/Б\.9\.3 .*С проверкой ответа · 221 из 226/})).toBeVisible();
  expect(screen.getByRole("button",{name:/Б\.9\.8 .*С проверкой ответа · 87 из 116/})).toBeVisible();
  act(()=>vi.advanceTimersByTime(1500));
  expect(screen.getByRole("button",{name:/Б\.9\.3 .*На пересмотре · Для чтения 226/})).toBeVisible();
  expect(screen.getByRole("button",{name:/Б\.9\.8 .*На пересмотре · Для чтения 116/})).toBeVisible();
});
it("switches an unreviewed copy at January midnight and retains the later edition",()=>{
  beforeCutoff();
  const releases = releaseIndex.filter(r=>r.code==="Б.9.3" || r.code==="Б.1.1")
    .map(r=>r.code==="Б.9.3" ? {...r, course:"copy",document:"local-document"} : r);
  render(<PracticeWorkbook releases={releases} close={()=>{}}/>);
  expect(screen.getByRole("button",{name:/Б\.9\.3 .*С проверкой ответа · 221 из 226/})).toBeVisible();
  act(()=>vi.advanceTimersByTime(1500));
  expect(screen.getByRole("button",{name:/Б\.9\.3 .*На пересмотре · Для чтения 226/})).toBeVisible();
  expect(screen.getByRole("button",{name:/Б\.1\.1 .*С проверкой ответа · 171 из 176/})).toBeVisible();
});
it("keeps previous scores and bookmarks on expiry, moving the unanswered filter to read-only",()=>{
  beforeCutoff();
  localStorage.setItem("history",JSON.stringify({current:1,saved:[2],results:{1:false}}));
  const edition={...book,expires:cutoff};
  render(<Drill book={edition} storageKey="history"/>);
  click(/Все вопросы/); click("Без ответа");
  expect(screen.getByText("Два ответа")).toBeVisible();
  expect(screen.queryByText("Найдите документ")).not.toBeInTheDocument();
  act(()=>vi.advanceTimersByTime(1499));
  expect(screen.getByText(/С проверкой 2 · Для чтения 1/)).toBeVisible();
  act(()=>vi.advanceTimersByTime(1));
  expect(screen.getByText(/на пересмотре с 01\.01\.2027/)).toBeVisible();
  expect(screen.getByText(/С проверкой 0 · Для чтения 3/)).toBeVisible();
  expect(screen.getByRole("button",{name:"Для чтения"})).toHaveAttribute("aria-pressed","true");
  expect(screen.queryByRole("button",{name:"Без ответа"})).not.toBeInTheDocument();
  expect(screen.getAllByRole("button",{name:/Только чтение/})).toHaveLength(3);
  expect(screen.getByText(/Ранее отвечено/)).toBeVisible();
  click("Ошибки · 1");click(/Найдите документ/);
  expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  click(/Все вопросы/); click("Закладки · 1");
  expect(screen.getByText("Два ответа")).toBeVisible();
  expect(restoreDrill(edition, "history")).toEqual({current:1,saved:[2],results:{1:false}});
});
it("refuses to grade a previously selected answer if the timer was asleep at expiry",()=>{
  beforeCutoff();
  const edition={...book,expires:cutoff};
  render(<Drill book={edition} storageKey="pending"/>);
  fireEvent.click(screen.getByLabelText("Второй"));
  vi.setSystemTime(new Date(cutoff));
  click("Проверить ответ");
  expect(screen.getByText(/на пересмотре/)).toBeVisible();
  expect(screen.queryByText(single.why)).not.toBeInTheDocument();
  expect(restoreDrill(edition,"pending").results).toEqual({});
});
it("does not promise explanations or show a partial count after expiry",()=>{
  const numbered=Array.from({length:405},(_,i)=>i<278?{...single,number:i+1}:{number:i+1,page:5,prompt:"Чтение"});
  const past={...book,expires:"2020-01-01T00:00:00Z"};
  const view=render(<Drill book={{...past,cards:numbered,total:405}}/>);
  expect(screen.getByText(/В перечне 405 · С проверкой 0 · Для чтения 405/)).toBeVisible();
  view.unmount();
  render(<Drill book={{...past,kind:"authored"}}/>);
  expect(screen.queryByText(/Основание открывается/)).not.toBeInTheDocument();
});

function oilPractice() {
  vi.useFakeTimers({toFake:["Date"]});
  vi.setSystemTime(new Date("2026-12-14T08:00:00Z"));
  const release=releaseIndex.find(r=>r.sha256===oilRelease)!;
  const cards=oilExamples.map(({number,page},i)=>({
    number:i+1,sourceNumber:number,page,prompt:"Чтение "+number,note:readingNoteFor(oilRelease,number)
  }));
  const current:Workbook={...book,code:"Б.2.1",expires:release.expires!,sourceHash:oilSource,
    cards:[...cards,{...single,number:cards.length+1,sourceNumber:404}]};
  return {book:current,edition:{area:release,release,switchTo:vi.fn()}};
}

it("keeps the oil scenarios in their own edition and lists them without inflating the score",()=>{
  const props=oilPractice();
  render(<Drill {...props}/>);
  expect(screen.getByText("0 из 1")).toBeVisible();
  click(/Все вопросы/);
  click("Для чтения · 20");
  expect(screen.getAllByRole("button",{name:/Для чтения · Есть пример/})).toHaveLength(20);
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"155"}});
  click(/Чтение 155/);
  expect(screen.getByText("Разбор исходного вопроса и ссылки")).toBeVisible();
  click("Разобрать на примере");
  expect(screen.getByRole("group",{name:/применить исключение/})).toHaveAccessibleDescription(/не выполнено/);
  click(/Да, достаточно обоснования/);
  const feedback=screen.getByText(/Верный вариант — Нет/);
  expect(feedback).toBeVisible();
  expect(within(feedback.parentElement!).getByRole("link",{name:/Приказ № 88.*с\. 4/})).toHaveAttribute("href","https://minjust.consultant.ru/files/55102#page=4");
  click("Попробовать ещё раз");
  click(/Нет, все предусмотренные/);
  expect(screen.getByText("Верно")).toBeVisible();
  expect(screen.getByText("0 из 1")).toBeVisible();
  click("Далее");
  expect(screen.queryByText("Верно")).toBeNull();
  expect(screen.getByRole("button",{name:"Разобрать на примере"})).toHaveAttribute("aria-expanded","false");
});

it("retains the original reading note and shows a separate reason for the updated plan abbreviation",()=>{
  const props=oilPractice();
  render(<Drill {...props} storageKey="plan-case"/>);
  const before=localStorage.getItem("plan-case");
  fireEvent.click(screen.getByText("Разбор исходного вопроса и ссылки"));
  expect(screen.getByText(/Представьте, что в плане/)).toBeVisible();
  click("Разобрать на примере");
  click(/Указать пути выхода/);
  expect(screen.getByText("Верно")).toBeVisible();
  expect(screen.getByRole("link",{name:/замена сокращения/})).toHaveAttribute("href","https://minjust.consultant.ru/files/47314#page=3");
  expect(screen.getAllByRole("link").some(l=>l.getAttribute("href")?.includes("/25437"))).toBe(false);
  expect(localStorage.getItem("plan-case")).toBe(before);
});

it("never attaches an oil exercise to a graded, unrelated, expired or archived question",()=>{
  const props=oilPractice();
  const {book:current,edition}=props;
  const first=current.cards[0];
  for (const variant of [
    {...props,archive:true}, {...props,edition:undefined},
    {...props,edition:{...edition,area:{...edition.area,archived:true}}},
    {...props,edition:{...edition,release:{...edition.release,archived:true}}},
    {...props,edition:{...edition,area:{...edition.area,sha256:"other"}}},
    {...props,edition:{...edition,release:{...edition.release,sha256:"other"}}},
    {...props,book:{...current,code:"Б.9.3"}},
    {...props,book:{...current,sourceHash:"other"}},
    {...props,book:{...current,expires:"2099-01-01T00:00:00Z"}},
    ...[{...first,page:4},{...first,sourceNumber:1},{...first,note:undefined},{...single,sourceNumber:2}]
      .map(card=>({...props,book:{...current,cards:[card]}})),
  ]) {
    const view=render(<Drill {...variant}/>);
    expect(screen.queryByText("Разобрать на примере")).toBeNull();
    view.unmount();
  }
  render(<Drill {...props}/>);
  click("Разобрать на примере");
  vi.setSystemTime(new Date(current.expires));
  click(/Указать пути выхода/);
  expect(screen.queryByText("Верно")).toBeNull();
  expect(screen.queryByText("Скрыть пример")).toBeNull();
  expect(screen.getByText(/Редакция на пересмотре/)).toBeVisible();
});

it("limits the extra lifting cases to their reviewed book and source, separate from welding", () => {
  for (const code of ["Б.9.5", "Б.9.8"] as const) {
    const { release, source, cases } = liftingBooks[code];
    expect(liftingExamples(code, release, source)).toHaveLength(code === "Б.9.5" ? 10 : 12);
    expect(liftingExamples(code, release)).toBeUndefined();
    expect(liftingExamples(code, source, source)).toBeUndefined();
    expect(liftingExamples(code, release, release)).toBeUndefined();
    expect(liftingExamples("Б.9.3", release, source)).toBeUndefined();
    const covered = new Set(weldingExamples(code, release, source)!.map(e => e.number));
    for (const e of cases) {
      expect(covered.has(e.number)).toBe(false);
      covered.add(e.number);
      expect(readingNoteFor(release, e.number)).toBeDefined();
      expect(e.answers.filter(a => a.correct)).toHaveLength(1);
      expect(new Set(e.answers.map(a => a.text)).size).toBe(3);
      expect(e.links.length).toBeGreaterThan(0);
    }
  }
});

it("mixes the lifting examples in source order and changes guidance only on the welding cards", () => {
  const { book: current, edition } = weldingPractice("Б.9.5");
  const pin = liftingBooks["Б.9.5"];
  const items = pin.cases.map(({ number, page }) => ({
    number, sourceNumber: number, page, prompt: "Чтение " + number, note: readingNoteFor(pin.release, number),
  }));
  const cards = [...current.cards, ...items].sort((a,b) => a.sourceNumber! - b.sourceNumber!)
    .map((item,i) => ({...item, number:i+1}));
  const example = pin.cases.find(e => e.number === 71)!;
  render(<Drill edition={edition} book={{...current, cards}}/>);
  click(/Все вопросы/);
  click("Примеры · 26");
  click(/^№ 71 /);
  expect(screen.queryByText(/Разбираем общие рекомендации/)).toBeNull();
  expect(screen.queryByText(example.explanation)).toBeNull();
  click(example.answers.find(a => !a.correct)!.text);
  const feedback = within(screen.getByText(example.explanation).parentElement!);
  expect(feedback.getByRole("link", {name:example.links[1].title})).toHaveAttribute("href", example.links[1].url);
  click("Попробовать ещё раз");
  click(example.answers.find(a => a.correct)!.text);
  expect(screen.getByText(example.explanation)).toBeVisible();
  click("Далее");
  expect(screen.getByText("Вопрос № 91 · Примеры")).toBeVisible();
  expect(screen.getByText(/Разбираем общие рекомендации/)).toBeVisible();
  expect(screen.getByText("0 из 1")).toBeVisible();
});

it("preserves both introductory examples when a third matched reading case is available", () => {
  const props = readingEdition();
  render(<Drill {...props}/>);
  click(/Все вопросы/);
  click("Примеры · 3");
  expect(screen.getAllByRole("button", {name: /Задача без оценки/})).toHaveLength(3);
  click(/^№ 194 /);
  const task = areaBooks.find(a => a.code === "Б.9.3")!.cases.find(t => t.number === 194)!;
  expect(screen.queryByText(task.explanation)).toBeNull();
  click(task.answers.find(a => !a.correct)!.text);
  expect(screen.getByText(task.explanation)).toBeVisible();
  click("Попробовать ещё раз");
  click(task.answers.find(a => a.correct)!.text);
  expect(screen.getByText(task.explanation).parentElement).toHaveTextContent("Верно");
  expect(screen.getByText("0 из 1")).toBeVisible();
});

it.each(areaBooks)("only offers the verified reading cases of $code in their own edition", pin => {
  const props = practiceFor(pin);
  expect(pin.cases.length).toBe(({"Б.9.1":14, "Б.9.3":3, "Б.1.1":5})[pin.code]);
  for (const task of pin.cases) {
    expect(task.answers.filter(a => a.correct)).toHaveLength(1);
    expect(new Set(task.answers.map(a => a.text)).size).toBe(3);
    expect(task.links.length).toBeGreaterThan(0);
  }
  const {book: current, edition} = props;
  for (const data of [
    {...props, archive: true},
    {...props, book: {...current, sourceHash: "e".repeat(64)}},
    {...props, edition: {...edition, area: {...edition.area, code: "Б.8"}}},
    {...props, edition: {...edition, release: {...edition.release, expires: "2099-01-01T00:00:00Z"}}},
  ]) {
    const view = render(<Drill {...data}/>);
    expect(screen.queryByRole("button", {name:"Разобрать на примере"})).toBeNull();
    view.unmount();
  }
  render(<Drill {...props}/>);
  click(/Все вопросы/);
  click("Примеры · " + pin.cases.length);
  expect(screen.getAllByRole("button", {name:/Задача без оценки/})).toHaveLength(pin.cases.length);
});

it.each(areaBooks)("expires open practice for $code on that edition's boundary", pin => {
  const props = practiceFor(pin);
  vi.setSystemTime(new Date(Date.parse(pin.expires) - 60000));
  render(<Drill {...props}/>);
  click("Разобрать на примере");
  const task = pin.cases[0];
  click(task.answers[0].text);
  expect(screen.getByText(task.explanation)).toBeVisible();
  click("Попробовать ещё раз");
  vi.setSystemTime(new Date(pin.expires));
  click(task.answers[1].text);
  expect(screen.getByText(/Редакция на пересмотре/)).toBeVisible();
  expect(screen.queryByText(task.explanation)).toBeNull();
});

function practiceFor(pin: Omit<AreaBook, "expires">) {
  vi.useFakeTimers({toFake: ["Date"]});
  vi.setSystemTime(new Date("2026-12-14T10:00:00Z"));
  const {code, source, cases} = pin;
  const release = releaseIndex.find(r => r.sha256 === pin.release)!;
  const reading = cases.map(({number, page}, i) => ({
    number: i + 1, sourceNumber: number, page, prompt: "Пункт перечня " + number,
    note: readingNoteFor(release.sha256, number),
  }));
  const current: Workbook = {...book, code, expires: release.expires!, sourceHash: source,
    cards: [...reading, {...single, number: reading.length + 1, sourceNumber: 1}]};
  return {book: current, edition: {area: release, release, switchTo: vi.fn()}};
}

it("keeps all passenger ropeway cases separate from the official questions and scoring", () => {
  const props = practiceFor(passengerBook);
  const cases = passengerBook.cases;
  expect(cases.map(c => c.number)).toEqual([6,10,19,53,75,82,99,101,107,108,112,117,144,150,164,170,213,294,296]);
  for (const item of cases) {
    expect(item.answers.filter(a => a.correct)).toHaveLength(1);
    expect(new Set(item.answers.map(a => a.text)).size).toBe(3);
    expect(item.links.length).toBeGreaterThan(0);
  }
  const example = cases.find(c => c.number === 82)!;
  render(<Drill {...props}/>);
  click(/Все вопросы/);
  click("Примеры · 19");
  expect(screen.getAllByRole("button", {name: /Задача без оценки/})).toHaveLength(19);
  click(/^№ 82 /);
  expect(screen.getByText("Пункт перечня 82")).toBeVisible();
  expect(screen.getByText("Пример СИНТАГМЫ · без оценки")).toBeVisible();
  expect(screen.queryByText(example.explanation)).toBeNull();
  click(example.answers.find(a => !a.correct)!.text);
  const feedback = within(screen.getByText(example.explanation).parentElement!);
  expect(feedback.getByRole("link", {name: example.links[0].title})).toHaveAttribute("href", example.links[0].url);
  click("Попробовать ещё раз");
  expect(screen.queryByText(example.explanation)).toBeNull();
  click(example.answers.find(a => a.correct)!.text);
  expect(screen.getByText(example.explanation)).toBeVisible();
  click("Далее");
  expect(screen.getByText("Вопрос № 99 · Примеры")).toBeVisible();
  expect(screen.queryByText(example.explanation)).toBeNull();
  expect(screen.getByText("0 из 1")).toBeVisible();
});

it("hides passenger examples on unverified, archived, mismatched, graded and expired cards", () => {
  const {book: current, edition} = practiceFor(passengerBook);
  const [first] = current.cards;
  const show = "Разобрать на примере";
  const active = render(<Drill book={current} edition={edition}/>);
  expect(screen.getByRole("button", {name: show})).toBeVisible();
  active.unmount();
  for (const delta of [
    {archive: true}, {edition: undefined}, {book: {...current, sourceHash: "other"}},
    {book: {...current, code: "Б.9.8"}}, {book: {...current, kind: "authored" as const}},
    {book: {...current, cards: [{...first, page: 2}, {...single, number: 2}]}},
    {book: {...current, cards: [{...first, note: undefined}, {...single, number: 2}]}},
    {book: {...current, cards: [{...single, sourceNumber: 6, note: first.note}]}},
    {edition: {...edition, release: {...edition.release, archived: true}}},
    {edition: {...edition, area: {...edition.area, sha256: "replacement"}}},
    {book: {...current, expires: "2026-12-01T00:00:00Z"}},
  ]) {
    const view = render(<Drill book={current} edition={edition} {...delta}/>);
    expect(screen.queryByRole("button", {name: show})).toBeNull();
    click(/Все вопросы/);
    expect(screen.queryByRole("button", {name: /^Примеры/})).toBeNull();
    view.unmount();
  }
});

function weldingPractice(code: "Б.9.5" | "Б.9.8") {
  vi.useFakeTimers({toFake:["Date"]});
  vi.setSystemTime(new Date("2026-12-14T08:00:00Z"));
  const pin = weldingBooks[code];
  const release = releaseIndex.find(r=>r.sha256===pin.release)!;
  const cards = pin.slots.map(([number,page],i)=>({
    number:i+1, sourceNumber:number, page, prompt:"Чтение "+number, note:readingNoteFor(pin.release,number),
  }));
  const current:Workbook = {...book,code,expires:release.expires!,sourceHash:pin.source,
    cards:[...cards,{...single,number:cards.length+1,sourceNumber:2}]};
  return {book:current,edition:{area:release,release,switchTo:vi.fn()}};
}

it("opens ungraded welding cases directly, searches their context and keeps next within the selection",()=>{
  const props=weldingPractice("Б.9.8");
  render(<Drill {...props}/>);
  click(/Все вопросы/);
  click("Примеры · 17");
  expect(screen.getAllByRole("button",{name:/Задача без оценки/})).toHaveLength(17);
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"многопроходного"}});
  click(/^№ 112 /);
  expect(screen.getByText(/Разбираем общие рекомендации/)).toBeVisible();
  expect(screen.getByText("Пример СИНТАГМЫ · без оценки")).toBeVisible();
  click(/Срок действия удостоверения исполнителя/);
  expect(screen.getByText(/Верный вариант — Результаты сопоставления/)).toBeVisible();
  expect(screen.getByRole("link",{name:"Руководство № 212 · PDF, с. 14"}))
    .toHaveAttribute("href",expect.stringContaining("#page=14"));
  click("Далее");
  expect(screen.getByText("Вопрос № 113 · Примеры")).toBeVisible();
  expect(screen.queryByText(/Верный вариант/)).toBeNull();
  expect(screen.getByRole("button",{name:"Скрыть пример"})).toBeVisible();
  expect(screen.getByText("0 из 1")).toBeVisible();
});

it("maps both welding lists, keeping the three distinct topics and the original references",()=>{
  const [a,b]=(["Б.9.5","Б.9.8"] as const).map(code=>{
    const pin=weldingBooks[code];
    return weldingExamples(code,pin.release,pin.source)!;
  });
  expect([a.length,b.length]).toEqual([16,17]);
  expect(new Set([...a,...b].map(x=>x.question)).size).toBe(18);
  const question=(list:typeof a,n:number)=>list.find(x=>x.number===n)!.question;
  expect(question(a,91)).toBe(question(b,99));
  expect(question(a,101)).toContain("впервые");
  expect(question(b,109)).toContain("границах допуска");
  expect(question(b,112)).toContain("п. 32");
  expect(question(a,103)).toBe(question(b,111));
  expect(question(a,104)).toBe(question(b,113));
  const props=weldingPractice("Б.9.5");
  render(<Drill {...props}/>);
  click(/Все вопросы/);click("Для чтения · 16");click(/^№ 91 /);
  expect(screen.getByText("Разбор исходного вопроса и ссылки")).toBeVisible();
  expect(screen.getByRole("button",{name:"Разобрать на примере"})).toBeVisible();
});

it("hides standalone cases for mismatched, expired, archived or graded questions",()=>{
  const {book:current,edition}=weldingPractice("Б.9.5");
  const props={book:current,edition};
  const [row]=current.cards;
  for(const delta of [
    {archive:true},{edition:undefined},{book:{...current,sourceHash:"other"}},
    {book:{...current,code:"Б.9.8"}},{book:{...current,kind:"authored" as const}},
    {book:{...current,cards:[{...row,page:27},{...single,number:2}]}},
    {book:{...current,cards:[{...row,note:undefined},{...single,number:2}]}},
    {book:{...current,cards:[{...single,sourceNumber:91,page:9}]}},
    {edition:{...edition,release:{...edition.release,archived:true}}},
    {edition:{...edition,area:{...edition.area,sha256:"replacement"}}},
    {book:{...current,expires:"2026-12-01T00:00:00Z"}},
  ]){
    const view=render(<Drill {...props} {...delta}/>);
    expect(screen.queryByRole("button",{name:"Разобрать на примере"})).toBeNull();
    click(/Все вопросы/);
    expect(screen.queryByRole("button",{name:/^Примеры/})).toBeNull();
    view.unmount();
  }
});

it("repairs only the display of fused numbers for the pinned cargo edition",()=>{
  const props=weldingPractice("Б.9.8");
  const card={...single, choices:["Не более3,5 м/с.","Не более6 м/с."],why:"Пункт9. В20 указано не менее0,5 м."};
  render(<Drill {...props} book={{...props.book,cards:[card]}}/>);
  click(/Все вопросы/);click("К вопросу");
  fireEvent.click(screen.getByRole("radio",{name:/Не более 6 м/}));
  expect(screen.getByRole("radio",{name:/Не более 3,5 м/})).toBeVisible();
  click("Проверить ответ");
  expect(screen.getByText("Пункт 9. В 20 указано не менее 0,5 м.")).toBeVisible();
  expect(card.choices[0]).toBe("Не более3,5 м/с.");
  expect(screen.getByText("Верно")).toBeVisible();
});

it("jumps from a reading card to the next checked question in original order, including repeats", () => {
  const current = {...book, cards: [
    {...single,sourceNumber:9}, {...book.cards[2],number:2,sourceNumber:7},
    {...single,number:3,sourceNumber:2,prompt:"Уже решённый вопрос"},
  ]};
  render(<Drill book={current} storageKey="ordered-jump"/>);
  click(/Все вопросы/);
  click(/^№ 7 /);
  click("К вопросу с проверкой");
  expect(screen.getByText("Вопрос № 9 · С проверкой")).toBeVisible();
  expect(screen.getByRole("heading",{name:single.prompt})).toHaveFocus();
  fireEvent.click(screen.getByLabelText("Второй")); click("Проверить ответ");
  click("Далее");
  expect(screen.getByText("Вопрос № 2 · С проверкой")).toBeVisible();
  click(/Все вопросы/);
  expect(screen.getByRole("button",{name:"С проверкой · 2"})).toHaveAttribute("aria-pressed","true");
  expect(screen.queryByRole("button",{name:/^№ 7 /})).toBeNull();
  click(/^№ 9 /);
  expect(screen.getByText("1 из 2")).toBeVisible();
  expect(screen.getByRole("button",{name:"Проверить ответ"})).toBeDisabled();
});

it("keeps archived or expired reading cards out of the answer shortcut", () => {
  vi.useFakeTimers({toFake:["Date"]});
  vi.setSystemTime(new Date("2026-12-14T08:00:00Z"));
  const current = {...book,expires:"2026-12-31T21:00:00Z"};
  const archived = render(<Drill book={current} archive/>);
  click(/Все вопросы/);
  expect(screen.queryByRole("button",{name:/^С проверкой/})).toBeNull();
  click(/^№ 3 /);
  expect(screen.queryByRole("button",{name:"К вопросу с проверкой"})).toBeNull();
  archived.unmount();
  render(<Drill book={current}/>);
  click(/Все вопросы/); click(/^№ 3 /);
  vi.setSystemTime(new Date(current.expires));
  click("К вопросу с проверкой");
  expect(screen.getByText(/Редакция на пересмотре/)).toBeVisible();
  expect(screen.queryByRole("button",{name:"К вопросу с проверкой"})).toBeNull();
});

function readingEdition() {
  vi.useFakeTimers({toFake: ["Date"]});
  vi.setSystemTime(new Date("2026-12-14T08:00:00Z"));
  const release = releaseIndex.find(r => r.sha256 === "4ec4d81ee6935083ec9a78717036b7334b9ab867a021a42ee12967e2321016bd")!;
  const cards = [108,172,194].map((sourceNumber,i) => ({
    number:i+1, sourceNumber, prompt:"Перечень "+sourceNumber, page:[11,17,19][i],
    note:readingNoteFor(release.sha256,sourceNumber),
  }));
  const current:Workbook = {...book, expires:release.expires!, sourceHash:"7b99548c3efbcf7eac17172ca31820b11ae05bd4b57b75945284950fe0114c13",
    cards:[...cards,{...single,number:4,sourceNumber:225}]};
  return {book:current,edition:{area:release,release,switchTo:vi.fn()}};
}

it("keeps the plate example separate from the ungraded original and all saved results",()=>{
  const props=readingEdition();
  render(<Drill {...props} storageKey="reading-choice"/>);
  const before=localStorage.getItem("reading-choice");
  expect(screen.getByText(/Только для чтения. Проверенного/)).toBeVisible();
  expect(screen.getByRole("button",{name:"Разобрать на примере"})).toHaveAttribute("aria-expanded","false");
  click("Разобрать на примере");
  expect(screen.getByRole("group",{name:/Какого реквизита/})).toHaveAccessibleDescription(/и только они/);
  expect(screen.queryByText("ФНП № 461, п. 121")).toBeNull();
  click("Заводского номера");
  expect(screen.getByText(/По условию отсутствует/).parentElement).toHaveFocus();
  expect(screen.getByText(/Верный вариант — Учётного номера/)).toBeVisible();
  expect(screen.getByRole("link",{name:"ФНП № 461, п. 121"})).toHaveAttribute("href","https://www.consultant.ru/document/cons_doc_LAW_373321/f7815d9c6eac8483e35e0b74950da570d45ad998/");
  click("Попробовать ещё раз");
  click("Учётного номера");
  expect(screen.getByText(/По условию отсутствует/).parentElement).toHaveTextContent("Верно");
  click("Скрыть пример");
  click("Разобрать на примере");
  expect(screen.getByRole("button",{name:"Учётного номера"})).toBeEnabled();
  expect(screen.getByText("0 из 1")).toBeVisible();
  expect(localStorage.getItem("reading-choice")).toBe(before);
});

it("shows the hoist conditions before answering and resets the example when changing cards",()=>{
  const props=readingEdition();
  render(<Drill {...props} target={{code:"Б.9.3",hash:props.book.sourceHash!,sourceNumber:172,page:17,prompt:"Перечень 172"}}/>);
  click("Разобрать на примере");
  expect(screen.getByRole("group",{name:/Как соотносятся/})).toHaveAccessibleDescription(/Грузовые строительные подъёмники исключены.+В руководстве нет указаний/);
  click(/Предел в 150 мм/);
  expect(screen.getByText(/Пункт 177 относится/)).toHaveTextContent("ускорений из руководства");
  expect(screen.getByRole("link",{name:/пп. 164, 177 и 184/})).toHaveAttribute("href","https://www.consultant.ru/document/cons_doc_LAW_373321/ef926a625353500c8302246bb1067608fb2faf12/");
  expect(screen.getByRole("link",{name:/подп. «ф» п. 3/})).toHaveAttribute("href","https://www.consultant.ru/document/cons_doc_LAW_373321/57bec1a3747960be0b786bae8ff666f3c7c6f6e8/");
  click("Попробовать ещё раз");
  click(/В п. 177 указан/);
  expect(screen.getByText(/Пункт 177 относится/).parentElement).toHaveTextContent("Верно");
  click("Предыдущий вопрос");
  expect(screen.queryByText(/Пункт 177 относится/)).toBeNull();
  click("Разобрать на примере");
  expect(screen.getByRole("button",{name:"Учётного номера"})).toBeEnabled();
  expect(screen.getByText("0 из 1")).toBeVisible();
});

it("never transfers reading examples to another source, page, card, archive or release",()=>{
  const props=readingEdition();
  const {book:current,edition}=props;
  const first=current.cards[0];
  const variants = [
    {...props,archive:true}, {...props,edition:undefined},
    {...props,edition:{...edition,release:{...edition.release,archived:true}}},
    {...props,edition:{...edition,release:{...edition.release,sha256:"a".repeat(64)}}},
    {...props,book:{...current,code:"Б.9.5"}},
    {...props,book:{...current,sourceHash:"b".repeat(64)}},
    {...props,book:{...current,expires:"2099-01-01T00:00:00Z"}},
    ...[{...first,page:12},{...first,sourceNumber:194},{...first,note:undefined},{...single,sourceNumber:108,page:11}]
      .map(card=>({...props,book:{...current,cards:[card]}})),
  ];
  for (const variant of variants) {
    const view=render(<Drill {...variant}/>);
    expect(screen.queryByText("Разобрать на примере")).toBeNull();
    view.unmount();
  }
});

it("closes a reading example if the deadline arrives before a choice",()=>{
  const props=readingEdition();
  render(<Drill {...props}/>);
  click("Разобрать на примере");
  vi.setSystemTime(new Date(props.book.expires));
  click("Учётного номера");
  expect(screen.queryByText(/По условию отсутствует/)).toBeNull();
  expect(screen.queryByText("Скрыть пример")).toBeNull();
  expect(screen.getByText(/Редакция на пересмотре/)).toBeVisible();
});
