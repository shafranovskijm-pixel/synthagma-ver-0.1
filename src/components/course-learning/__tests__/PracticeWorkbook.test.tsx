import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import {afterEach, expect, it, vi} from "vitest";
import {Drill} from "../PracticeWorkbook";
import {findWorkbook, restoreDrill, type Workbook} from "@/lib/practiceWorkbook";

const source = "https://minjust.consultant.ru/files/25513#page=57";
const single = {number:1, prompt:"Найдите документ", page:1, choices:["Первый","Второй"], solution:[1],
  why:"Пояснение после выбора", context:null, sources:[{citation:"Пункт 140",url:source}]};
const book:Workbook = {schema:1, code:"Б.9.3", revision:"v", source:"https://www.gosnadzor.ru/file.pdf",
  sourceHash:"hash", observedAt:"2026-12-06T19:26:43Z", reviewDue:"2026-12-11", expires:"2099-01-01T00:00:00Z",
  cards:[single, {...single,number:2,prompt:"Два ответа",context:"Учебное условие",choices:["А","Б","В"],solution:[0,2]}, {number:3,prompt:"Без ключа",page:2}]};
const click = (name:string|RegExp) => fireEvent.click(screen.getByRole("button",{name}));
afterEach(()=>{ cleanup(); localStorage.clear(); vi.restoreAllMocks(); });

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
