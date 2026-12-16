import { afterEach, expect, it, vi } from "vitest";
import {cleanup,render,fireEvent,screen,waitFor} from "@testing-library/react";
import { StudentEditionAction } from "../StudentEditionAction";
import { PLATFORM_REVIEW_ORG_ID } from "@/lib/platformCoursePublication";
const rpc=vi.hoisted(()=>vi.fn());
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc}}));
const course="d61128fc-a63d-4b16-99dc-b9892eefc00b";
const row={id:"af456bc7-d4f0-48bc-b677-7c4026e52a41",course_id:course,
  organization_id:PLATFORM_REVIEW_ORG_ID,course:{id:course,title:"Тестовый курс",organization_id:PLATFORM_REVIEW_ORG_ID},
  is_active:true,is_validated:true};
afterEach(()=>{cleanup();rpc.mockReset()});
it("для неподтверждённых и чужих курсов выпуска нет",()=>{
  for(const item of [{...row,is_validated:false},{...row,is_active:false},{...row,course:{...row.course,organization_id:course}}]){
    const screen1=render(<StudentEditionAction item={item}/>);
    expect(screen1.container.innerHTML).toBe("");
  }
  expect(rpc).not.toHaveBeenCalled();
});
it("выпускает полную версию после проверки и подтверждения всех изменённых уроков",async()=>{
  rpc.mockResolvedValueOnce({data:{courseId:course,revision:4,fingerprint:"validated",lessons:[{id:'l1',title:'A'},{id:'l2',title:'Б'}],materials:{l2:'Сохранить'}},error:null})
    .mockResolvedValueOnce({data:"new-id",error:null});
  render(<StudentEditionAction item={row}/>);
  fireEvent.click(screen.getByText("Обновление для слушателей"));
  fireEvent.change(await screen.findByLabelText("Что изменилось"),{target:{value:"Уточнения"}});
  fireEvent.change(screen.getByLabelText("Материал к уроку"),{target:{value:"Новый текст"}});
  const save=screen.getByRole("button",{name:"Выпустить обновление"});
  expect(save).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox"));
  expect(save).toBeEnabled();
  fireEvent.change(screen.getByLabelText("Материал к уроку"),{target:{value:"Исправление"}});
  expect(save).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox"));fireEvent.click(save);
  await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
  expect(rpc).toHaveBeenLastCalledWith("admin_release_student_materials",expect.objectContaining({
    p_course:course,p_previous:4,p_fingerprint:"validated",p_summary:"Уточнения",p_materials:{l1:"Исправление",l2:"Сохранить"}
  }));
});
