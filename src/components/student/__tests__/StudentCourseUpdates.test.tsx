import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { StudentCourseUpdates, StudentEditionMaterial } from "../StudentCourseUpdates";
import { registerAutomatic } from "@/api/studentCourseUpdates";

const rpc = vi.hoisted(()=>vi.fn());
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc}}));
const course={id:"v2",courseId:"c",title:"Переписка",summary:"Уточнён пример",date:"2026-12-16",current:1,revision:2,via:null};
const feed={automatic:false,changedAt:null,courses:[course]};
const result=(data:unknown)=>({data,error:null});
function open(){
  return render(<MemoryRouter><StudentCourseUpdates actor="alice" /></MemoryRouter>);
}
beforeEach(()=>rpc.mockReset());
afterEach(cleanup);
describe("Согласие при регистрации",()=>{
  it("без галочки не отправляет команду",async()=>{
    await registerAutomatic(false,{success:true,user_id:"alice",is_existing:false},"alice");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("ждёт подтверждения новой учётной записи и той же сессии",async()=>{
    for(const [existing,signed] of [[true,"alice"],[false,"bob"],[false,undefined]] as const){
      await expect(registerAutomatic(true,{success:true,user_id:"alice",is_existing:existing},signed)).rejects.toThrow();
    }
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValue(result({automatic:true,changedAt:"now"}));
    await registerAutomatic(true,{success:true,user_id:"alice",is_existing:false},"alice");
    expect(rpc).toHaveBeenCalledWith("set_student_course_updates",{p_actor:"alice",p_automatic:true,p_origin:"registration",p_expected:null});
  });
});
describe("Обновления в профиле",()=>{
  it("открытие не устанавливает курс, кнопка применяет конкретную редакцию",async()=>{
    rpc.mockResolvedValueOnce(result(feed)).mockResolvedValueOnce(result({...feed,courses:[{...course,via:"manual",current:2}]}));
    open();
    const button=await screen.findByRole("button",{name:/Обновить курс «Переписка»/});
    expect(rpc).toHaveBeenCalledWith("student_course_updates",{p_actor:"alice",p_accept:[]});
    fireEvent.click(button);
    expect(await screen.findByRole("link",{name:"Открыть курс"})).toHaveAttribute("href","/course/c/learn");
    expect(rpc).toHaveBeenLastCalledWith("student_course_updates",{p_actor:"alice",p_accept:["v2"]});
  });
  it("массовое применение не включает уже принятые версии",async()=>{
    rpc.mockResolvedValueOnce(result({...feed,courses:[course,{...course,id:"b",courseId:"b"},{...course,id:"done",courseId:"d",current:2,via:"automatic"}]}))
      .mockResolvedValueOnce({data:null,error:Error("stale")});
    open();
    fireEvent.click(await screen.findByText("Обновить все (2)"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось подтвердить");
    expect(rpc).toHaveBeenLastCalledWith("student_course_updates",{p_actor:"alice",p_accept:["v2","b"]});
    expect(screen.queryByText("Материалы выбранных курсов обновлены.")).toBeNull();
  });
  it("отмена не меняет настройку, согласие и отключение используют последнюю версию",async()=>{
    rpc.mockResolvedValueOnce(result(feed)).mockResolvedValueOnce(result({automatic:true,changedAt:"a"})).mockResolvedValueOnce(result({automatic:false,changedAt:"b"}));
    open();
    const button=await screen.findByRole("switch");
    fireEvent.click(button);fireEvent.click(screen.getByText("Отмена"));
    expect(rpc).toHaveBeenCalledTimes(1);
    fireEvent.click(button);fireEvent.click(screen.getByText("Согласен, включить"));
    await waitFor(()=>expect(button).toHaveAttribute("aria-checked","true"));
    fireEvent.click(button);
    await waitFor(()=>expect(button).toHaveAttribute("aria-checked","false"));
    expect(rpc).toHaveBeenLastCalledWith("set_student_course_updates",{p_actor:"alice",p_automatic:false,p_origin:"settings",p_expected:"a"});
  });
  it("не переносит материал между уроками и отображает его только текстом",async()=>{
    let finish:(v:unknown)=>void=()=>{};
    rpc.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve})).mockResolvedValueOnce(result({revision:2,body:"<b>Новый</b>"}));
    const screen1=render(<StudentEditionMaterial actor="alice" course="c" enrollment="e" lesson="a"/>);
    screen1.rerender(<StudentEditionMaterial actor="alice" course="c" enrollment="e" lesson="b"/>);
    finish(result({revision:1,body:"Старый"}));
    expect(await screen.findByText("<b>Новый</b>")).toBeInTheDocument();
    expect(screen.queryByText("Старый")).toBeNull();
    expect(screen1.container.querySelector("b")).toBeNull();
  });
});
