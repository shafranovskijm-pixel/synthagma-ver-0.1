import { afterEach, expect, it, vi } from "vitest";
import {cleanup,render,fireEvent,screen,waitFor} from "@testing-library/react";
import {MemoryRouter,useLocation} from "react-router-dom";
import {TooltipProvider} from "@/components/ui/tooltip";
import {StudentNotifications} from "../StudentNotifications";
const {rpc,update}=vi.hoisted(()=>({rpc:vi.fn(),update:vi.fn()}));
vi.mock("@/hooks/useStudentSignatureInbox",()=>({useStudentSignatureInbox:()=>({pending:[],pendingCount:0})}));
vi.mock("@/integrations/supabase/client",()=>{
  const chain={select:()=>chain,eq:()=>chain,order:()=>chain,update:(v:unknown)=>{update(v);return chain},
    limit:async()=>({data:[{id:"n",user_id:"alice",type:"course_updates",title:"Обновление к уроку",message:"Переписка",
      related_id:"mail",is_read:false,created_at:"2026-12-16T10:00:00Z"}],error:null})};
  return {supabase:{rpc,from:()=>chain,channel:()=>({on:()=>({subscribe:()=>({})})}),removeChannel:vi.fn()}};
});
function Location(){
  const loc=useLocation();
  return <output>{loc.pathname+loc.search+" "+(loc.state?.updateCourse??"")}</output>;
}
afterEach(cleanup);
it("уведомление открывает нужный курс и не принимает обновление за ученика",async()=>{
  rpc.mockResolvedValue({data:{automatic:false,changedAt:null,courses:[]},error:null});
  render(<MemoryRouter><TooltipProvider><StudentNotifications userId="alice" organizationId="tenant"/><Location/></TooltipProvider></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button",{name:/Уведомления: 1/}));
  fireEvent.click(await screen.findByText("Обновление к уроку"));
  await waitFor(()=>expect(screen.getByText(/student\?tab=profile/)).toHaveTextContent("/student?tab=profile&section=notifications mail"));
  expect(update).toHaveBeenCalledWith({is_read:true});
  expect(rpc.mock.calls.every(([name,args])=>name==="student_course_updates"&&args.p_actor==="alice"&&!args.p_accept.length)).toBe(true);
});
