import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CourseStudyGuide, readStudyGuide, preserveStudyGuide } from "./CourseStudyGuide";

const sections = Array.from({length:6},(_,i)=>({title:"Раздел " + i, body:i===5?"Проверка приёмки":"Пояснение",ref:"Документ "+i,url:"https://www.consultant.ru/document/law/"}));
const guide = {version:1,date:"2026-12-16",heading:"Подготовка",sections,practice:"Сверьте порядок"};
const content=JSON.stringify({studyGuide:guide});
afterEach(cleanup);
describe("CourseStudyGuide",()=>{
  it("preserves a studied block on edits without overwriting the new slides", () => {
    const next = JSON.stringify({ slides: [{title:"Новый пример"}], pptxFileUrl:"f.pptx" });
    expect(JSON.parse(preserveStudyGuide(content, next))).toEqual({ ...JSON.parse(next), studyGuide:guide });
    expect(readStudyGuide(preserveStudyGuide(content, ""))).toEqual(guide);
  });
  it("leaves legacy and explicitly replaced material intact", () => {
    const updated = JSON.stringify({ studyGuide:{...guide,heading:"Пересмотрено"} });
    expect(preserveStudyGuide(content, updated)).toBe(updated);
    expect(preserveStudyGuide(null, "legacy")).toBe("legacy");
    expect(preserveStudyGuide(content, "<p>Текст</p>")).toBe("<p>Текст</p>");
    expect(preserveStudyGuide(content, "[]")).toBe("[]");
    expect(preserveStudyGuide(content, '{"studyGuide":null}')).toBe('{"studyGuide":null}');
  });
  it.each([null,"", "<p>Инструкция</p>", "{}", '{"studyGuide":null}', '{"studyGuide":false}', JSON.stringify({studyGuide:{...guide,date:"2026-02-31"}}),JSON.stringify({studyGuide:{...guide,sections:[null]}})])("does not replace old lessons or malformed data %s",value=>{
    expect(readStudyGuide(value)).toBeNull();
    render(<CourseStudyGuide mode="lesson" content={value}><p>Слайды</p></CourseStudyGuide>);
    expect(screen.getByText("Слайды")).toBeTruthy();
  });
  it("provides accessible paging, search and a return to the whole lesson",()=>{
    render(<CourseStudyGuide mode="lesson" content={content}><p>Архив</p></CourseStudyGuide>);
    expect(screen.queryByText("Архив")).toBeNull();
    expect(screen.getByText(/16.12.2026/)).toBeTruthy();
    fireEvent.click(screen.getByText("Далее"));
    expect(screen.getByText("Раздел 5")).toBeTruthy();
    fireEvent.click(screen.getByText("Назад"));
    const input=screen.getByRole("searchbox");
    fireEvent.change(input,{target:{value:"ПРИЕМКИ"}});
    expect(screen.getByText("Раздел 5")).toBeTruthy();
    expect(screen.queryByText("Раздел 0")).toBeNull();
    fireEvent.change(input,{target:{value:"??"}});
    expect(screen.getByText(/Тема не найдена/)).toBeTruthy();
    fireEvent.change(input,{target:{value:""}});
    expect(screen.getByText("Раздел 0")).toBeTruthy();
    expect(screen.getByText("Сверьте порядок")).toBeTruthy();
  });
  it("does not hide the original from an editor",()=>{
    render(<CourseStudyGuide mode="editor" content={content}><p>Архив</p></CourseStudyGuide>);
    expect(screen.getByText("Архив")).toBeTruthy();
    expect(screen.getByText("Материалы к тесту").closest("details")?.open).toBe(false);
  });
  it("renders references as text while media are held",()=>{
    render(<CourseStudyGuide mode="lesson" content={content} links={false}/>);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("Документ 1")).toBeTruthy();
  });
  it("keeps raw markup and untrusted sources inert, allows norm links",()=>{
    const sample=JSON.stringify({studyGuide:{...guide,sections:["https://mchs.gov.ru.evil.ru","javascript:alert(1)","https://evil.ru@consultant.ru","https://mchs.gov.ru/law"].map(url=>({...sections[0],url,body:"<img src=x>"}))}});
    const result=render(<CourseStudyGuide mode="lesson" content={sample}/>);
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link").getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(result.container.querySelector("img")).toBeNull();
  });
});
